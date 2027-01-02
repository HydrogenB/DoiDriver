package org.doidriver.app

import android.content.Context
import android.os.SystemClock
import org.json.JSONObject

// Owned by the OBD worker. Retain just setup/bitmap replies in memory if the
// driver connects before tapping Record. Never carry live PID history between trips.
internal class ObdTrace(private val context: Context, private val session: ObdSession) {
    private val setup = mutableListOf<JSONObject>()
    private var attached: String? = null
    private var attempt = 0
    private var scanning = true

    private fun entry(type: String) = JSONObject()
        .put("event",type).put("utcMs",System.currentTimeMillis())
        .put("elapsedMs",SystemClock.elapsedRealtime()).put("connection",attempt)
        .put("transport",session.device.optString("kind")).put("atfProfile",session.profile)

    private fun write(trip: String, row: JSONObject) {
        if (Recording.tripId != trip) return
        try { ObdStore.trace(context,trip,row) }
        catch (_: Exception) { session.storageError = true }
    }

    private fun attach(trip: String?) {
        if (trip == null || trip == attached) return
        attached = trip
        write(trip,entry("capture").put("priorSetup",org.json.JSONArray(setup)))
    }

    fun begin() {
        attempt++
        scanning = true
        attached = null
        setup.clear()
        event("connect")
    }

    fun ready() {
        scanning = false
        val row = entry("ready").put("supported",session.supported)
        val trip = Recording.tripId
        attach(trip)
        if (trip != null) write(trip,row)
        setup.add(row)
    }

    fun event(type: String, error: String? = null) {
        val trip = Recording.tripId ?: return
        attach(trip)
        write(trip,entry(type).put("error",error))
    }

    fun query(transport: ObdTransport, cmd: String): String {
        val trip = Recording.tripId
        val cache = scanning && (cmd.startsWith("AT") || cmd in listOf("0100","0120","0140"))
        val partial = StringBuilder()
        if (trip == null && !cache) return transport.query(cmd,partial)
        attach(trip)
        val row = entry(if (scanning) "discovery" else "poll").put("cmd",cmd)
        val start = SystemClock.elapsedRealtime()
        try {
            val reply = transport.query(cmd,partial)
            row.put("reply",reply)
            return reply
        } catch (e: Exception) {
            row.put("error",e.javaClass.simpleName).put("partial",partial.toString())
            throw e
        } finally {
            row.put("durationMs",SystemClock.elapsedRealtime()-start)
            if (cache) setup.add(row)
            if (trip != null) write(trip,row)
        }
    }
}
