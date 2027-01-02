package org.doidriver.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.ClipData
import android.content.ContentValues
import android.os.Environment
import android.provider.MediaStore
import android.media.MediaScannerConnection
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File
import java.util.UUID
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
    @Volatile var tripId: String? = null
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
    Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    Permission(alias = "mediaLegacy", strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE])
])
class RecorderPlugin : Plugin() {
    private val shares = java.util.concurrent.ConcurrentHashMap<String,Pair<File,Long>>()

    // Capacitor serializes plugin calls off the UI thread. Only the chooser
    // needs the activity. Keep the FileProvider grant alive for async readers.
    private fun share(call: PluginCall) {
        try {
            val token = UUID.fromString(call.getString("token")).toString()
            val root = File(context.cacheDir, "DoiDriverShare")
            when (call.getString("op")) {
                "shareStart" -> {
                    val name = requireNotNull(call.getString("name"))
                    require(name.matches(Regex("[a-zA-Z0-9_-][a-zA-Z0-9_. -]{0,119}")))
                    val size = call.data.getLong("size")
                    root.mkdirs()
                    root.listFiles()?.filter { it.lastModified() < System.currentTimeMillis()-86400000L }
                        ?.forEach { it.deleteRecursively() }
                    require(size >= 0 && size < root.usableSpace)
                    val file = File(File(root,token),name)
                    require(file.parentFile!!.mkdir() && file.createNewFile())
                    shares[token] = Pair(file,size)
                }
                "shareChunk" -> {
                    val (file,size) = requireNotNull(shares[token])
                    val bytes = Base64.decode(requireNotNull(call.getString("data")),Base64.NO_WRAP)
                    require(bytes.size <= 262144 && file.length()+bytes.size <= size)
                    file.appendBytes(bytes)
                }
                "shareCancel" -> shares.remove(token)?.first?.parentFile?.deleteRecursively()
                "shareSave", "shareDownload" -> {
                    val (file,size) = requireNotNull(shares[token])
                    require(file.length() == size)
                    val type = requireNotNull(call.getString("type"))
                    val download = call.getString("op") == "shareDownload"
                    if (download) {
                        val formats = mapOf("zip" to "application/zip","json" to "application/json","csv" to "text/csv",
                            "png" to "image/png","gif" to "image/gif","mp4" to "video/mp4","webm" to "video/webm")
                        require(formats[file.extension.lowercase()] == type)
                    } else require(type == "image/png" || type == "video/mp4")
                    val folder = when {
                        download -> Environment.DIRECTORY_DOWNLOADS
                        type == "video/mp4" -> Environment.DIRECTORY_MOVIES
                        else -> Environment.DIRECTORY_PICTURES
                    }
                    val video = type == "video/mp4"
                    if (Build.VERSION.SDK_INT < 29) {
                        if (ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                            != PackageManager.PERMISSION_GRANTED) {
                            requestPermissionForAlias("mediaLegacy",call,"legacyMediaPermission")
                            return
                        }
                        @Suppress("DEPRECATION")
                        val directory = File(Environment.getExternalStoragePublicDirectory(folder),"DoiDriver")
                        require(directory.isDirectory || directory.mkdirs())
                        val published = if (download) File.createTempFile(file.nameWithoutExtension+"-", "."+file.extension,directory)
                            else File.createTempFile("DoiDriver-Story-",
                            if (video) ".mp4" else ".png",directory)
                        try {
                            published.outputStream().use { output -> file.inputStream().use { it.copyTo(output) } }
                        } catch (e: Exception) {
                            published.delete()
                            throw e
                        }
                        shares.remove(token)
                        file.parentFile?.deleteRecursively()
                        if (download) {
                            call.resolve(com.getcapacitor.JSObject().apply { put("name",published.name) })
                            return
                        }
                        MediaScannerConnection.scanFile(context,arrayOf(published.path),arrayOf(type)) { _,uri ->
                            if (uri != null) call.resolve() else call.reject("share")
                        }
                        return
                    }
                    val resolver = context.contentResolver
                    val target = when {
                        download -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
                        video -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                        else -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    }
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME,file.name)
                        put(MediaStore.MediaColumns.MIME_TYPE,type)
                        put(MediaStore.MediaColumns.RELATIVE_PATH,folder+"/DoiDriver")
                        put(MediaStore.MediaColumns.IS_PENDING,1)
                    }
                    val uri = requireNotNull(resolver.insert(target,values))
                    try {
                        requireNotNull(resolver.openOutputStream(uri)).use { output -> file.inputStream().use { it.copyTo(output) } }
                        val complete = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING,0) }
                        require(resolver.update(uri,complete,null,null) == 1)
                    } catch (e: Exception) {
                        resolver.delete(uri,null,null)
                        throw e
                    }
                    shares.remove(token)
                    file.parentFile?.deleteRecursively()
                    if (download) {
                        val actual = runCatching {
                            resolver.query(uri,arrayOf(MediaStore.MediaColumns.DISPLAY_NAME),null,null,null)?.use {
                                if (it.moveToFirst()) it.getString(0) else null
                            }
                        }.getOrNull()
                        call.resolve(com.getcapacitor.JSObject().apply { put("name",actual ?: file.name) })
                        return
                    }
                }
                "shareOpen" -> {
                    val (file,size) = requireNotNull(shares[token])
                    require(file.length() == size)
                    val uri = FileProvider.getUriForFile(context,context.packageName+".fileprovider",file)
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = call.getString("type")?.ifEmpty { null } ?: "application/octet-stream"
                        putExtra(Intent.EXTRA_STREAM,uri)
                        clipData = ClipData.newRawUri(file.name,uri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    shares.remove(token)
                    Handler(android.os.Looper.getMainLooper()).post {
                        try {
                            context.startActivity(Intent.createChooser(intent,null))
                            call.resolve()
                        } catch (error: Exception) {
                            file.parentFile?.deleteRecursively()
                            call.reject("share")
                        }
                    }
                    return
                }
                else -> throw IllegalArgumentException()
            }
            call.resolve()
        } catch (error: Exception) { call.reject("share") }
    }

    @PermissionCallback
    private fun legacyMediaPermission(call: PluginCall) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)
            == PackageManager.PERMISSION_GRANTED) execute { share(call) }
        else call.reject("mediaPermission")
    }

    @PluginMethod
    fun execute(call: PluginCall) {
        if (call.getString("op") == "locationPermission") {
            return call.resolve(com.getcapacitor.JSObject().apply {
                put("granted", Recording.allowed(context))
            })
        }
        if (call.getString("op") == "carTheme") {
            CarTheme.bridge = java.lang.ref.WeakReference(bridge)
            return call.resolve(com.getcapacitor.JSObject().apply { put("mode", CarTheme.mode) })
        }
        if (call.getString("op")?.startsWith("share") == true) return share(call)
        if (call.getString("op") !in setOf("start","authorize")) return submit(call)
        val permissions = mutableListOf<String>()
        if (!Recording.allowed(context)) permissions.add("gps")
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            permissions.add("notifications")
        }
        if (permissions.isEmpty()) afterPermission(call)
        else requestPermissionForAliases(permissions.toTypedArray(), call, "afterPermission")
    }

    @PermissionCallback
    private fun afterPermission(call: PluginCall) {
        if (!Recording.allowed(context)) return call.reject("permission")
        if (call.getString("op") == "authorize") call.resolve() else submit(call)
    }

    private fun submit(call: PluginCall) {
        val app = context.applicationContext
        val op = call.getString("op")
        if (op !in setOf("status","start","stop","changes","readTrip","page","list","remove","closeInterrupted","importPage","importCommit","importClear")) {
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
                        ContextCompat.startForegroundService(app, intent.putExtra("token", token).putExtra("language",call.getString("language")))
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
