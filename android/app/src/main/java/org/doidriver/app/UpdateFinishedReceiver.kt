package org.doidriver.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import java.io.File

/**
 * Runs in the new process after Android replaces the package. A notification
 * provides a user-initiated return path when Android blocks a foreground launch.
 */
class UpdateFinishedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (context.packageName != "org.doidriver.app.preview") return
        val shouldOpen = runCatching { completedUpdate(context) }.getOrDefault(false)
        if (!shouldOpen) return

        val launch = Intent(context, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        runCatching { notifyUpdated(context, launch) }
        runCatching { context.startActivity(launch) }
    }

    companion object {
        private const val channelId = "doidriver_updates"
        private const val notificationId = 421
        private const val pendingKey = "pending_version"

        fun updateFile(context: Context) = File(context.cacheDir, "DoiDriverUpdates/update.apk")

        private fun preferences(context: Context) =
            context.getSharedPreferences("doidriver_update", Context.MODE_PRIVATE)

        fun markPending(context: Context, version: Int) {
            // Persist before launching the installer, which can end this process.
            check(preferences(context).edit().putInt(pendingKey, version).commit())
        }

        fun clearPending(context: Context) {
            preferences(context).edit().remove(pendingKey).apply()
        }

        @Suppress("DEPRECATION")
        private fun completedUpdate(context: Context): Boolean {
            val installed = context.packageManager.getPackageInfo(context.packageName, 0).versionCode
            val pending = preferences(context).getInt(pendingKey, 0)
            val apk = updateFile(context)
            val legacy = if (apk.isFile) {
                context.packageManager.getPackageArchiveInfo(apk.absolutePath, 0)
            } else null
            val cachedVersion = legacy?.takeIf { it.packageName == context.packageName }?.versionCode
            if (pending in 1..installed || (cachedVersion != null && cachedVersion <= installed)) apk.delete()
            if (pending in 1..installed) clearPending(context)
            // Alpha 20 and earlier left the download in this same private cache
            // directory, without writing a pending update marker.
            return pending == installed || cachedVersion == installed
        }

        @JvmStatic
        fun onAppVisible(context: Context) {
            context.getSystemService(NotificationManager::class.java).cancel(notificationId)
            if (context.packageName == "org.doidriver.app.preview" && updateFile(context).isFile) {
                runCatching { completedUpdate(context) }
            }
        }

        private fun notifyUpdated(context: Context, launch: Intent) {
            if (Build.VERSION.SDK_INT >= 33 &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
            val manager = context.getSystemService(NotificationManager::class.java)
            if (!manager.areNotificationsEnabled()) return
            if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(NotificationChannel(
                    channelId, context.getString(R.string.update_channel), NotificationManager.IMPORTANCE_DEFAULT
                ))
            }
            val open = PendingIntent.getActivity(context, notificationId, launch,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val notice = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(context.getString(R.string.update_completed))
                .setContentText(context.getString(R.string.update_open))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            manager.notify(notificationId, notice)
        }
    }
}
