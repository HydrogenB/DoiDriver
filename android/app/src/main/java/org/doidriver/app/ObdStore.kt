package org.doidriver.app

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject

// The WebView may be frozen for the entire drive. Keep readings in app-private
// SQLite and merge with older/imported IndexedDB samples when opening a trip.
internal object ObdStore {
    private var instance: SQLiteDatabase? = null
    @Synchronized private fun db(context: Context): SQLiteDatabase {
        instance?.let { return it }
        val db = SQLiteDatabase.openOrCreateDatabase(context.noBackupFilesDir.resolve("obd.db"),null)
        db.enableWriteAheadLogging()
        db.execSQL("CREATE TABLE IF NOT EXISTS samples(seq INTEGER PRIMARY KEY AUTOINCREMENT, trip TEXT NOT NULL, metric TEXT NOT NULL, utc INTEGER NOT NULL, reading REAL NOT NULL)")
        db.execSQL("CREATE INDEX IF NOT EXISTS samples_trip ON samples(trip,seq)")
        db.execSQL("CREATE INDEX IF NOT EXISTS samples_fuel ON samples(trip,metric,seq)")
        db.execSQL("CREATE TABLE IF NOT EXISTS trace(seq INTEGER PRIMARY KEY AUTOINCREMENT, trip TEXT NOT NULL, event TEXT NOT NULL)")
        db.execSQL("CREATE INDEX IF NOT EXISTS trace_trip ON trace(trip,seq)")
        instance = db
        return db
    }
    fun append(context: Context, trip: String, row: JSONObject) {
        db(context).execSQL("INSERT INTO samples(trip,metric,utc,reading) VALUES(?,?,?,?)",
            arrayOf(trip,row.getString("key"),row.getLong("utcMs"),row.getDouble("value")))
    }
    fun trace(context: Context, trip: String, event: JSONObject) {
        db(context).execSQL("INSERT INTO trace(trip,event) VALUES(?,?)",arrayOf(trip,event.toString()))
    }
    fun tracePage(context: Context, trip: String, after: Long): JSObject {
        val lines = StringBuilder()
        var cursor = after
        var count = 0
        db(context).rawQuery("SELECT seq,event FROM trace WHERE trip=? AND seq>? ORDER BY seq LIMIT 256",
            arrayOf(trip,after.toString())).use { result ->
            while (result.moveToNext()) {
                cursor = result.getLong(0)
                lines.append(result.getString(1)).append(10.toChar())
                count++
                if (lines.length >= 128*1024) break
            }
        }
        return JSObject().apply { put("lines",lines.toString()); put("cursor",cursor); put("count",count) }
    }
    fun clear(context: Context, trip: String) {
        require(Recording.tripId != trip)
        db(context).delete("trace","trip=?",arrayOf(trip))
        db(context).delete("samples","trip=?",arrayOf(trip))
    }
    fun page(context: Context, trip: String, after: Long, fuel: Boolean): JSObject {
        val filter = if (fuel) " AND metric IN ('speed','fuelRate','maf','fuelType')" else ""
        val rows = JSONArray()
        var cursor = after
        db(context).rawQuery("SELECT seq,metric,utc,reading FROM samples WHERE trip=? AND seq>?$filter ORDER BY seq LIMIT 512",
            arrayOf(trip,after.toString())).use { result ->
            while (result.moveToNext()) {
                cursor = result.getLong(0)
                rows.put(JSONObject().put("key",result.getString(1)).put("utcMs",result.getLong(2)).put("value",result.getDouble(3)))
            }
        }
        return JSObject().apply { put("rows",rows); put("cursor",cursor) }
    }
}
