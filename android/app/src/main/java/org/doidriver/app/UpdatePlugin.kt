package org.doidriver.app

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

@CapacitorPlugin(name = "DoiUpdate")
class UpdatePlugin : Plugin() {
    private val working = AtomicBoolean()

    @PluginMethod
    fun install(call: PluginCall) {
        val version = call.getInt("version")
        if (context.packageName != "org.doidriver.app.preview" || version == null || version <= installedVersion()) {
            call.reject("Invalid update version")
            return
        }
        if (!working.compareAndSet(false, true)) {
            call.reject("Update in progress")
            return
        }
        try {
            if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
                activity.runOnUiThread {
                    try {
                        val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:${context.packageName}"))
                        startActivityForResult(call, intent, "permissionResult")
                    } catch (error: Exception) {
                        fail(call, "updateFailed")
                    }
                }
            } else {
                download(call, version)
            }
        } catch (error: Exception) {
            fail(call, "updateFailed")
        }
    }

    @ActivityCallback
    private fun permissionResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) {
            working.set(false)
            return
        }
        val version = call.getInt("version")
        if (version == null || Build.VERSION.SDK_INT < 26 || !context.packageManager.canRequestPackageInstalls()) {
            fail(call, "updatePermission")
            return
        }
        download(call, version)
    }

    private fun download(call: PluginCall, version: Int) {
        Thread({
            val apk = UpdateFinishedReceiver.updateFile(context)
            apk.parentFile?.mkdirs()
            try {
                fetch(version, apk)
                validate(apk, version)
                Recording.thread.post {
                    if (Recording.tripId != null) {
                        apk.delete()
                        fail(call, "afterTrip")
                    } else {
                        activity.runOnUiThread {
                            try {
                                val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", apk)
                                val install = Intent(Intent.ACTION_VIEW)
                                    .setDataAndType(uri, "application/vnd.android.package-archive")
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                UpdateFinishedReceiver.markPending(context, version)
                                activity.startActivity(install)
                                working.set(false)
                                call.resolve()
                            } catch (error: Exception) {
                                UpdateFinishedReceiver.clearPending(context)
                                apk.delete()
                                fail(call, "updateFailed")
                            }
                        }
                    }
                }
            } catch (error: Exception) {
                apk.delete()
                fail(call, "updateFailed")
            }
        }, "DoiUpdateDownload").start()
    }

    private fun fetch(version: Int, destination: File) {
        var url = URL("https://github.com/HydrogenB/DoiDriver/releases/download/v1.0.0-alpha.$version/DoiDriver-Preview.apk")
        repeat(5) {
            require(url.protocol == "https" && url.port == -1 && url.userInfo == null)
            require(url.host == "github.com" || url.host == "release-assets.githubusercontent.com")
            val connection = url.openConnection() as HttpsURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 10000
                connection.readTimeout = 20000
                val status = connection.responseCode
                if (status in 300..399) {
                    url = URL(url, connection.getHeaderField("Location") ?: error("Missing redirect"))
                } else {
                    check(status == 200)
                    connection.inputStream.use { input ->
                        destination.outputStream().use { output ->
                            val buffer = ByteArray(65536)
                            var bytes = 0L
                            while (true) {
                                val read = input.read(buffer)
                                if (read < 0) break
                                bytes += read
                                check(bytes <= 64L * 1024 * 1024)
                                output.write(buffer, 0, read)
                            }
                        }
                    }
                    return
                }
            } finally {
                connection.disconnect()
            }
        }
        error("Too many redirects")
    }

    @Suppress("DEPRECATION")
    private fun validate(apk: File, version: Int) {
        val manager = context.packageManager
        val current = manager.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES)
        val next = manager.getPackageArchiveInfo(apk.path, PackageManager.GET_SIGNATURES)
        require(next != null && next.packageName == context.packageName &&
            next.versionCode == version && version > current.versionCode)
        val expected = requireNotNull(current.signatures)
        val actual = requireNotNull(next.signatures)
        require(expected.isNotEmpty() && expected.toSet() == actual.toSet())
    }

    @Suppress("DEPRECATION")
    private fun installedVersion() = context.packageManager.getPackageInfo(context.packageName, 0).versionCode

    private fun fail(call: PluginCall, reason: String) {
        working.set(false)
        call.reject(reason)
    }
}
