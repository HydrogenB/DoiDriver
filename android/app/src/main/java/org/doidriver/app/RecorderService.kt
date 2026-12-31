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
            startForeground(1,builder.setContentTitle("DoiDriver · กำลังบันทึก GPS")
                .setContentIntent(open).setOngoing(true).setSmallIcon(android.R.drawable.ic_menu_mylocation).build())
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
            Recording.core(applicationContext).run(JSONObject().put("op","location")
                .put("generation",token).put("fix",fix))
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
