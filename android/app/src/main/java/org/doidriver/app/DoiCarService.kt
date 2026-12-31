package org.doidriver.app

import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import androidx.car.app.*
import androidx.car.app.model.Action
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import androidx.car.app.validation.HostValidator
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.getcapacitor.Bridge
import java.lang.ref.WeakReference
import org.json.JSONArray
import org.json.JSONObject

internal object CarTheme {
    @Volatile var bridge: WeakReference<Bridge>? = null
    @Volatile var mode = "auto"
    fun update(value: String) {
        mode = value
        bridge?.get()?.triggerWindowJSEvent("carThemeChanged")
    }
}

class DoiCarService : CarAppService() {
    override fun createHostValidator(): HostValidator =
        HostValidator.Builder(this).addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample).build()

    override fun onCreateSession(): Session = object : Session() {
        override fun onCreateScreen(intent: Intent): Screen {
            lifecycle.addObserver(object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) = reportTheme()
                override fun onStop(owner: LifecycleOwner) = CarTheme.update("auto")
            })
            return Stops(carContext)
        }
        private fun reportTheme() = CarTheme.update(if (carContext.isDarkMode) "dark" else "light")
        override fun onCarConfigurationChanged(newConfiguration: Configuration) {
            super.onCarConfigurationChanged(newConfiguration)
            reportTheme()
        }
    }
}

private fun JSONArray.objects() = List(length()) { getJSONObject(it) }

private class Stops(
    ctx: CarContext,
    private val park: JSONObject? = null,
    private val pins: List<JSONObject>? = null,
    private val category: String? = null
) : Screen(ctx) {
    private val thai = ctx.resources.configuration.locales[0].language == "th"
    private val language = if (thai) "th" else "en"
    private val labels = mapOf("viewpoint" to "จุดชมวิว", "park" to "ด่านอุทยาน", "toilet" to "ห้องน้ำ", "shops" to "จุดขายของ")
    private val english = mapOf("viewpoint" to "Viewpoints", "park" to "Park gates", "toilet" to "Toilets", "shops" to "Shops")
    private fun label(key:String) = (if (thai) labels else english).getValue(key)
    private fun read(path:String) = carContext.assets.open("public$path").bufferedReader().use { it.readText() }
    private fun name(item:JSONObject) = item.getJSONObject("name").optString(language).ifBlank { item.getJSONObject("name").optString("th") }

    override fun onGetTemplate(): Template {
        val list = ItemList.Builder().setNoItemsMessage(if(thai) "ยังไม่มีข้อมูล" else "No stops available")
        fun add(title:String,subtitle:String,click:()->Unit) {
            list.addItem(Row.Builder().setTitle(title).addText(subtitle).setOnClickListener { click() }.build())
        }
        val preview = if(thai) "ข้อมูลทดลอง · © OpenStreetMap" else "Preview · © OpenStreetMap"
        if (park == null) {
            for (area in JSONArray(read("/areas/manifest.json")).objects()) {
                add(name(area),preview) {
                    val all = JSONObject(read(area.getString("path"))).getJSONArray("pins").objects()
                        .filter { !it.optBoolean("closed") && it.optString("kind")!="crossing" }
                    screenManager.push(Stops(carContext,area,all))
                }
            }
        } else if (category == null) {
            for (key in labels.keys) {
                val group = pins.orEmpty().filter { it.getString("category")==key }
                if(group.isNotEmpty()) add(label(key),name(park)) {
                    screenManager.push(Stops(carContext,park,group,key))
                }
            }
        } else {
            pins.orEmpty().forEachIndexed { i, pin ->
                val point = pin.getJSONArray("point")
                val coords = "${point.getDouble(1)},${point.getDouble(0)}"
                add(name(pin).ifBlank { label(category)+" "+(i+1) },coords) {
                    runCatching {
                        carContext.startCarApp(Intent(CarContext.ACTION_NAVIGATE,Uri.parse("geo:0,0?q=$coords")))
                    }.onFailure {
                        CarToast.makeText(carContext,if(thai) "เปิดแผนที่ไม่ได้" else "Navigation unavailable",CarToast.LENGTH_SHORT).show()
                    }
                }
            }
        }
        return ListTemplate.Builder().setTitle(category?.let { label(it) } ?: park?.let { name(it) } ?: "DoiDriver")
            .setHeaderAction(if(park==null) Action.APP_ICON else Action.BACK)
            .setSingleList(list.build()).build()
    }
}
