package app.nexora.android.plugins

import android.content.Context
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * App text size (Settings → App Settings → Text size). Sets the WebView's text zoom, which
 * scales text everywhere, including sizes written in px. Saved on the phone and re-applied
 * every time the app starts.
 */
@CapacitorPlugin(name = "NexoraTextZoom")
class TextZoomPlugin : Plugin() {

    private val prefsName = "nexora_ui"
    private val key = "text_zoom"

    private fun stored(): Int = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE).getInt(key, 100)

    override fun load() {
        val zoom = stored()
        bridge.webView.post { bridge.webView.settings.textZoom = zoom }
    }

    @PluginMethod
    fun get(call: PluginCall) {
        call.resolve(JSObject().put("percent", stored()))
    }

    @PluginMethod
    fun set(call: PluginCall) {
        val percent = (call.getInt("percent") ?: 100).coerceIn(80, 150)
        context.getSharedPreferences(prefsName, Context.MODE_PRIVATE).edit().putInt(key, percent).apply()
        bridge.webView.post {
            bridge.webView.settings.textZoom = percent
            call.resolve(JSObject().put("percent", percent))
        }
    }
}
