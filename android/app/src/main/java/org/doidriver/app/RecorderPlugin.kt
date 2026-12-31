package org.doidriver.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.HandlerThread
import android.os.Build
import androidx.core.content.ContextCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject

internal object Recording {
    val thread = Handler(HandlerThread("DoiRecorder").apply { start() }.looper)
    private var instance: RecorderCore? = null
    fun core(app: Context) = instance ?: RecorderCore(app).also { instance = it }
    var generation: String? = null
    var tripId: String? = null
    fun allowed(app: Context) = app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED

    fun interrupt(app: Context, token: String, reason: String) {
        if (generation != token) return
        tripId = null
        generation = null
        app.stopService(Intent(app, RecorderService::class.java))
        runCatching {
            core(app).run(JSONObject().put("op","interrupt").put("reason",reason).put("generation",token))
        }.onFailure { instance = null } // Boot reconciles the abandoned writer on next open.
    }
}

@CapacitorPlugin(name = "DoiRecorder", permissions = [
    Permission(alias = "gps", strings = [Manifest.permission.ACCESS_COARSE_LOCATION,
        Manifest.permission.ACCESS_FINE_LOCATION]),
    Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])
])
class RecorderPlugin : Plugin() {
    @PluginMethod
    fun execute(call: PluginCall) {
        if (call.getString("op") != "start") return submit(call)
        val permissions = mutableListOf<String>()
        if (!Recording.allowed(context)) permissions.add("gps")
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            permissions.add("notifications")
        }
        if (permissions.isEmpty()) submit(call)
        else requestPermissionForAliases(permissions.toTypedArray(), call, "afterPermission")
    }

    @PermissionCallback
    private fun afterPermission(call: PluginCall) {
        if (Recording.allowed(context)) submit(call) else call.reject("permission")
    }

    private fun submit(call: PluginCall) {
        val app = context.applicationContext
        val op = call.getString("op")
        if (op !in setOf("status","start","stop","changes","readTrip","page","list","remove","closeInterrupted")) {
            call.reject("unsupported")
            return
        }
        Recording.thread.post {
            try {
                val result = Recording.core(app).run(call.data)
                val intent = Intent(app, RecorderService::class.java)
                if (op == "start" && result.has("generation")) {
                    val token = result.getString("generation")!!
                    Recording.tripId = result.getString("tripId")
                    Recording.generation = token
                    try {
                        ContextCompat.startForegroundService(app, intent.putExtra("token", token))
                    } catch (error: Exception) {
                        Recording.interrupt(app, token, "interrupted")
                        throw error
                    }
                }
                if (result.optBoolean("stopped")) {
                    Recording.tripId = null
                    Recording.generation = null
                    app.stopService(intent)
                }
                call.resolve(result)
            } catch (error: Exception) {
                // GPS callbacks run on this same thread, so none can slip between
                // the failed transaction and invalidating the matching generation.
                if (op == "stop" && Recording.tripId == call.getString("id")) {
                    Recording.generation?.let { Recording.interrupt(app,it,"storage") }
                }
                call.reject(if (error.message?.contains("Error: active") == true) "active" else "storage")
            }
        }
    }

    override fun handleOnResume() {
        val app = context.applicationContext
        Recording.thread.post {
            if (!Recording.allowed(app)) Recording.generation?.let {
                Recording.interrupt(app,it,"permission")
            }
        }
    }
}
