package app.nexora.android.plugins

import android.view.WindowManager
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Screenshots and screen recording. MainActivity blocks them for everyone when the app starts;
 * the app lifts the block only while a super admin is signed in. Nothing is saved, so every
 * start is blocked again until the signed-in account is known.
 */
@CapacitorPlugin(name = "NexoraScreenPrivacy")
class ScreenPrivacyPlugin : Plugin() {

    @PluginMethod
    fun setScreenshots(call: PluginCall) {
        val allowed = call.getBoolean("allowed") ?: false
        activity.runOnUiThread {
            val secure = WindowManager.LayoutParams.FLAG_SECURE
            if (allowed) activity.window.clearFlags(secure) else activity.window.addFlags(secure)
            call.resolve()
        }
    }
}
