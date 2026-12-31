package org.doidriver.app

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import org.json.JSONObject

class RecorderService : Service() {
    private lateinit var gps: LocationManager
    private var listener: LocationListener? = null
    private var owner: String? = null
    private var lastUpdate = -10000L
    private var thai = false
    private lateinit var card: Notification.Builder

    private fun refreshCard(result: JSONObject) {
        if (!result.has("distance")) return
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - lastUpdate < 5000L) return
        lastUpdate = now
        val km = result.getDouble("distance") / 1000
        val distance = String.format(java.util.Locale.US,"%.1f",km)
        val altitude = if (result.isNull("altitude")) "—" else Math.round(result.getDouble("altitude")).toString()
        val speed = if (result.isNull("kmh")) "—" else Math.round(result.getDouble("kmh")).toString()
        card.setContentText(if (thai) "$distance กม.  ·  สูง $altitude ม.  ·  $speed กม./ชม."
            else "$distance km  ·  $altitude m  ·  $speed km/h")
        if (Build.VERSION.SDK_INT >= 36) {
            val chip = if (km < 100) distance else km.toInt().toString()
            card.setShortCriticalText("${chip}km")
        }
        getSystemService(NotificationManager::class.java).notify(1,card.build())
    }

    override fun onBind(intent: Intent?) = null

    @SuppressLint("MissingPermission")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val token = intent?.getStringExtra("token") ?: return START_NOT_STICKY
        val notifications = getSystemService(NotificationManager::class.java)
        val channel = "recording"
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            notifications.createNotificationChannel(NotificationChannel(channel,"GPS",NotificationManager.IMPORTANCE_LOW))
            Notification.Builder(this,channel)
        } else Notification.Builder(this)
        val open = PendingIntent.getActivity(this,0,packageManager.getLaunchIntentForPackage(packageName)!!,PendingIntent.FLAG_IMMUTABLE)
        try {
            thai = intent.getStringExtra("language") == "th"
            card = builder.setContentTitle(if (thai) "กำลังบันทึกทริป" else "Recording trip")
                .setContentText(if (thai) "กำลังหาตำแหน่ง GPS" else "Finding GPS")
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
                .setSmallIcon(R.drawable.ic_recording).setColor(0xff106854.toInt())
                .setUsesChronometer(true).setWhen(System.currentTimeMillis())
                .setVisibility(Notification.VISIBILITY_PRIVATE)
            if (Build.VERSION.SDK_INT >= 36) {
                // The builder setter requires 36.1. Use the platform extras key on SDK 36.
                card.addExtras(Bundle().apply { putBoolean("android.requestPromotedOngoing",true) })
                    .setShortCriticalText("GPS")
            }
            startForeground(1,card.build())
        } catch (error: Exception) {
            Recording.thread.post { Recording.interrupt(applicationContext,token,"permission") }
            stopSelf(startId)
            return START_NOT_STICKY
        }
        gps = getSystemService(LocationManager::class.java)
        Recording.thread.post {
            if (token != Recording.generation) {
                stopSelf(startId)
                return@post
            }
            if (token == owner) return@post
            owner = token
            try {
                listener?.let { gps.removeUpdates(it) }
                val subscriber = object : LocationListener {
                    override fun onLocationChanged(location: Location) = append(token,location)
                    override fun onProviderDisabled(provider: String) {
                        Recording.interrupt(applicationContext,token,"interrupted")
                    }
                    override fun onProviderEnabled(provider: String) {}
                    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                }
                listener = subscriber
                if (!gps.isProviderEnabled(LocationManager.GPS_PROVIDER)) throw IllegalStateException()
                gps.requestLocationUpdates(LocationManager.GPS_PROVIDER,1000L,0f,subscriber,Recording.thread.looper)
            } catch (error: Exception) {
                Recording.interrupt(applicationContext,token,if (error is SecurityException) "permission" else "interrupted")
            }
        }
        return START_NOT_STICKY
    }

    private fun append(token: String, location: Location) {
        if (token != Recording.generation || !location.hasAccuracy()) return
        if (!Recording.allowed(this)) return Recording.interrupt(applicationContext,token,"permission")
        try {
            val fix = JSONObject().put("lat",location.latitude).put("lon",location.longitude)
                .put("utcMs",location.time).put("accuracyM",location.accuracy.toDouble())
                .put("altitudeRef","WGS84")
            if (location.hasAltitude()) fix.put("altitudeM",location.altitude)
            if (Build.VERSION.SDK_INT >= 26 && location.hasVerticalAccuracy())
                fix.put("verticalAccuracyM",location.verticalAccuracyMeters.toDouble())
            if (location.hasSpeed()) fix.put("speedMps",location.speed.toDouble())
            if (location.hasBearing()) fix.put("headingDeg",location.bearing.toDouble())
            val result = Recording.core(applicationContext).run(JSONObject().put("op","location")
                .put("generation",token).put("fix",fix))
            // A notification restriction must never interrupt a committed GPS fix.
            runCatching { refreshCard(result) }
        } catch (error: Exception) {
            Recording.interrupt(applicationContext,token,"storage")
        }
    }

    override fun onDestroy() {
        Recording.thread.post {
            listener?.let { runCatching { gps.removeUpdates(it) } }
            owner?.let { Recording.interrupt(applicationContext,it,"interrupted") }
        }
        super.onDestroy()
    }
}
