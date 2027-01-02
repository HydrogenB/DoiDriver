package org.doidriver.app

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject

@CapacitorPlugin(name="DoiObd", permissions=[
    Permission(alias="connect",strings=[Manifest.permission.BLUETOOTH_CONNECT]),
    Permission(alias="alerts",strings=[Manifest.permission.POST_NOTIFICATIONS])
])
class ObdPlugin : Plugin() {
    @Volatile private var pending: PluginCall? = null
    @PluginMethod fun start(call: PluginCall) {
        val requests = mutableListOf<String>()
        if (Build.VERSION.SDK_INT>=31 && getPermissionState("connect")!=PermissionState.GRANTED) requests.add("connect")
        if (Build.VERSION.SDK_INT>=33 && getPermissionState("alerts")!=PermissionState.GRANTED &&
            call.getBoolean("recover",false)!=true) requests.add("alerts")
        pending = call
        if (requests.isEmpty()) granted(call)
        else requestPermissionForAliases(requests.toTypedArray(),call,"granted")
    }
    @PermissionCallback private fun granted(call: PluginCall) {
        if (pending !== call) return call.reject("cancel")
        pending = null
        if (Build.VERSION.SDK_INT>=31 && getPermissionState("connect")!=PermissionState.GRANTED)
            return call.reject("permission")
        try {
            val address = requireNotNull(call.getString("id"))
            val kind = requireNotNull(call.getString("kind"))
            require(BluetoothAdapter.checkBluetoothAddress(address) && kind in listOf("classic","ble"))
            val device = JSONObject().put("id",address).put("kind",kind).put("name",call.getString("name") ?: "OBD")
            val session = ObdSession(device,profile(call),call.getString("language")=="th",
                call.getBoolean("recover",false)==true)
            ObdService.start(context.applicationContext,session)
            call.resolve()
        } catch (_: Exception) { call.reject("bluetooth") }
    }
    private fun profile(call: PluginCall) = call.getString("profile").orEmpty().takeIf {
        it in setOf("mazda","toyota","toyota700","honda","isuzu","isuzu21","nissan")
    }.orEmpty()
    @PluginMethod fun status(call: PluginCall) {
        val s = ObdService.current
        if (s == null) call.resolve(JSObject().apply { put("status","idle") })
        else call.resolve(s.snapshot(if (call.getString("token")==s.token) call.data.optLong("after") else 0L))
    }
    @PluginMethod fun configure(call: PluginCall) {
        val s = ObdService.current
        if (s == null || call.getString("token")!=s.token) return call.reject("lost")
        s.profile = profile(call)
        call.resolve()
    }
    @PluginMethod fun stop(call: PluginCall) {
        pending = null
        ObdService.stop(context.applicationContext)
        call.resolve()
    }
    @PluginMethod fun samples(call: PluginCall) {
        try {
            val trip = requireNotNull(call.getString("trip"))
            call.resolve(ObdStore.page(context,trip,call.data.optLong("after"),call.data.optBoolean("fuel")))
        } catch (_: Exception) { call.reject("storage") }
    }
    @PluginMethod fun trace(call: PluginCall) {
        try {
            val trip = requireNotNull(call.getString("trip"))
            call.resolve(ObdStore.tracePage(context,trip,call.data.optLong("after")))
        } catch (_: Exception) { call.reject("storage") }
    }
    @PluginMethod fun clear(call: PluginCall) {
        try {
            ObdStore.clear(context,requireNotNull(call.getString("trip")))
            call.resolve()
        } catch (_: Exception) { call.reject("storage") }
    }
}
