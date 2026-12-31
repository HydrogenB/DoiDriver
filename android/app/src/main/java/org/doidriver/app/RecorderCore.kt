package org.doidriver.app

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.javascript.BaseFunction
import org.mozilla.javascript.Context as Rhino
import org.mozilla.javascript.Function
import org.mozilla.javascript.Scriptable
import org.mozilla.javascript.ScriptableObject
import java.util.UUID

// Accessed only on the recorder thread. Survives Activity and WebView recreation.
internal class RecorderCore(context: Context) {
    private val db = SQLiteDatabase.openOrCreateDatabase(
        context.noBackupFilesDir.resolve("trips.db"), null)
    private val scope: ScriptableObject
    private val dispatch: Function

    init {
        Rhino.enter().use { js ->
            js.languageVersion = Rhino.VERSION_ES6
            js.setInterpretedMode(true)
            scope = js.initSafeStandardObjects()
            scope.put("sql", scope, object : BaseFunction() {
                override fun call(cx: Rhino, s: Scriptable, self: Scriptable?, args: Array<out Any>): Any {
                    val query = args[0].toString()
                    val params = JSONArray(args[1].toString())
                    val values = Array(params.length()) { params.getString(it) }
                    val rows = JSONArray()
                    if (query.startsWith("SELECT")) {
                        db.rawQuery(query, values).use { cursor ->
                            while (cursor.moveToNext()) rows.put(cursor.getString(0))
                        }
                    } else db.execSQL(query, values)
                    return rows.toString()
                }
            })
            val bundle = context.assets.open("public/recorder-core.js").bufferedReader().use { it.readText() }
            js.evaluateString(scope, bundle, "core", 1, null)
            dispatch = js.evaluateString(scope, "Recorder.dispatch", "init", 1, null) as Function
        }
        run(JSONObject().put("op","boot"))
    }

    fun run(command: JSONObject): JSObject {
        command.put("source","android").put("now", System.currentTimeMillis())
            .put("uuid", UUID.randomUUID().toString())
        db.beginTransaction()
        try {
            val result = Rhino.enter().use { js ->
                js.languageVersion = Rhino.VERSION_ES6
                js.setInterpretedMode(true)
                JSObject(dispatch.call(js, scope, scope, arrayOf(command.toString())).toString())
            }
            db.setTransactionSuccessful()
            return result
        } finally {
            db.endTransaction()
        }
    }
}
