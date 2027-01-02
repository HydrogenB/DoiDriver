package org.doidriver.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.javascript.BaseFunction
import org.mozilla.javascript.Context as Rhino
import org.mozilla.javascript.Function
import org.mozilla.javascript.Scriptable
import java.io.IOException
import java.util.ArrayDeque
import java.util.UUID

internal class ObdSession(val device: JSONObject, @Volatile var profile: String, val thai: Boolean, val recover: Boolean) {
    val token = UUID.randomUUID().toString()
    @Volatile var cancelled = false
    @Volatile var transport: ObdTransport? = null
    @Volatile var worker: Thread? = null
    @Volatile var status = "connecting"
    @Volatile var retrying = false
    @Volatile var storageError = false
    @Volatile var supported = JSONArray()
    private var stream = ""
    private var seq = 0L
    private var fuel: JSONObject? = null
    private val recent = ArrayDeque<JSONObject>()

    @Synchronized fun reset() {
        recent.clear()
        stream = UUID.randomUUID().toString()
    }
    @Synchronized fun publish(row: JSONObject) {
        row.optJSONArray("supported")?.let { supported = it }
        row.remove("supported")
        row.optJSONObject("fuel")?.let { fuel = it }
        row.remove("fuel")
        row.put("seq",++seq)
        recent.addLast(row)
        while (recent.size>680 || recent.first.getLong("utcMs")<row.getLong("utcMs")-60000) recent.removeFirst()
        if (!row.isNull("value")) status = "connected"
    }
    @Synchronized fun snapshot(after: Long): JSObject {
        val rows = JSONArray()
        for (row in recent) if (row.getLong("seq")>after) rows.put(row)
        return JSObject().apply {
            put("device",device); put("token",token); put("stream",stream); put("status",status)
            put("supported",supported); put("profile",profile); put("retrying",retrying)
            put("storageError",storageError); put("rows",rows); put("cursor",seq); put("fuel",fuel)
        }
    }
    fun cancel() {
        cancelled = true
        worker?.interrupt()
        runCatching { transport?.close() }
    }
}

class ObdService : Service() {
    companion object {
        @Volatile internal var current: ObdSession? = null
        @Synchronized internal fun start(context: Context, session: ObdSession) {
            current?.cancel()
            current = session
            try {
                ContextCompat.startForegroundService(context,
                    Intent(context,ObdService::class.java).putExtra("token",session.token))
            } catch (error: Exception) {
                current = null
                throw error
            }
        }
        @Synchronized internal fun stop(context: Context) {
            val old = current
            current = null
            old?.cancel()
            context.stopService(Intent(context,ObdService::class.java))
        }
    }

    private var owner: ObdSession? = null
    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val session = current
        if (session == null || session.token != intent?.getStringExtra("token")) {
            if (session == null) stopSelf(startId)
            return START_NOT_STICKY
        }
        if (owner === session) return START_NOT_STICKY
        owner = session
        try {
            val channel = "obd"
            val builder = if (Build.VERSION.SDK_INT >= 26) {
                getSystemService(NotificationManager::class.java).createNotificationChannel(
                    NotificationChannel(channel,"OBD",NotificationManager.IMPORTANCE_LOW))
                Notification.Builder(this,channel)
            } else Notification.Builder(this)
            val open = PendingIntent.getActivity(this,2,packageManager.getLaunchIntentForPackage(packageName)!!,PendingIntent.FLAG_IMMUTABLE)
            val notification = builder.setSmallIcon(R.drawable.ic_recording)
                .setContentTitle("DoiDriver OBD")
                .setContentText(if (session.thai) "เชื่อมต่อหัวอ่านเบื้องหลัง · แตะเพื่อเปิดแอป" else "Background OBD connection · Tap to open")
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE).build()
            startForeground(2,notification)
            session.worker = Thread({
                try { runSession(session) }
                catch (_: InterruptedException) { }
                catch (_: Exception) { session.status = "error" }
                finally {
                    session.retrying = false
                    if (current === session) stopSelf(startId)
                }
            },"DoiObd").also { it.start() }
        } catch (_: Exception) {
            session.status = "permission"
            stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    private fun runSession(s: ObdSession) {
        val wake = getSystemService(PowerManager::class.java).newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,"DoiDriver:OBD").apply { setReferenceCounted(false) }
        val commands = Regex("AT(Z|E0|L0|H0|H1|AT1|SP0|DPN|SH(7E0|7E1|7DF|701|700|7E2|621|DA1DF1|DB33F1))|01[0-9A-F]{2}|22(1310|1E1C|1627|2201|1940|8042|110C)")
        val trace = ObdTrace(applicationContext,s)
        Rhino.enter().use { js ->
            js.languageVersion = Rhino.VERSION_ES6
            js.setInterpretedMode(true)
            val scope = js.initSafeStandardObjects()
            scope.put("wire",scope,object : BaseFunction() {
                override fun call(cx: Rhino, context: Scriptable, self: Scriptable?, args: Array<out Any>): Any {
                    val cmd = args[0].toString()
                    if (s.cancelled || !commands.matches(cmd)) throw IOException("unsupported")
                    return trace.query(requireNotNull(s.transport),cmd)
                }
            })
            val source = assets.open("public/obd-core.js").bufferedReader().use { it.readText() }
            js.evaluateString(scope,source,"obd",1,null)
            val dispatch = js.evaluateString(scope,"Obd.dispatch","init",1,null) as Function
            fun invoke(op: String) = dispatch.call(js,scope,scope,arrayOf(op)).toString()
            var failures = 0
            var live = false
            while (!s.cancelled) {
                try {
                    wake.acquire(180000L)
                    var renewed = SystemClock.elapsedRealtime()
                    s.reset()
                    trace.begin()
                    s.status = "connecting"
                    val transport = ObdTransport.create(applicationContext,s.device.getString("kind"),s.device.getString("id"))
                    s.transport = transport
                    if (s.cancelled) return
                    transport.connect()
                    s.status = "checking"
                    s.supported = JSONArray(invoke("begin"))
                    trace.ready()
                    s.retrying = false
                    while (!s.cancelled) {
                        if (SystemClock.elapsedRealtime()-renewed >= 60000L) {
                            wake.acquire(180000L)
                            renewed = SystemClock.elapsedRealtime()
                        }
                        val trip = Recording.tripId
                        val profile = s.profile
                        val op = if (profile.isNotEmpty() && s.status=="connected") profile else "poll"
                        val row = JSONObject(invoke(if (trip != null) "$op-record" else op))
                        if (s.cancelled) return
                        if (!row.optBoolean("oem") || profile == s.profile) {
                            if (row.optBoolean("oem")) row.put("profile",profile)
                            if (!row.isNull("value")) {
                                live = true
                                failures = 0
                                if (trip != null && trip == Recording.tripId) {
                                    try { ObdStore.append(applicationContext,trip,row) }
                                    catch (_: Exception) { s.storageError = true }
                                }
                            }
                            s.publish(row)
                        }
                        Thread.sleep(90)
                    }
                } catch (error: Exception) {
                    trace.event(if (s.cancelled) "disconnect" else "error",error.javaClass.simpleName)
                    if (s.cancelled || error is InterruptedException) return
                    val message = error.message.orEmpty()
                    s.status = when {
                        error is SecurityException -> "permission"
                        message.contains("unsupported") -> "unsupported"
                        message.contains("noECU") -> "noECU"
                        live -> "lost"
                        else -> "error"
                    }
                    if ((!live && !s.recover) || s.status in listOf("unsupported","permission") || ++failures>12) return
                    s.retrying = true
                } finally {
                    runCatching { s.transport?.close() }
                    s.transport = null
                    if (wake.isHeld) runCatching { wake.release() }
                }
                if (!s.cancelled) Thread.sleep(15000L)
            }
        }
    }

    override fun onDestroy() {
        owner?.let {
            it.cancel()
            if (it.status in listOf("connecting","checking","connected")) it.status = "lost"
        }
        super.onDestroy()
    }
}
