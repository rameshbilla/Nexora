package app.nexora.android

import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import app.nexora.android.plugins.BiometricPlugin
import app.nexora.android.plugins.ContactsPlugin
import app.nexora.android.plugins.DocumentRefPlugin
import app.nexora.android.plugins.ScreenPrivacyPlugin
import app.nexora.android.plugins.SecureStorePlugin
import app.nexora.android.plugins.ShareIntakePlugin
import app.nexora.android.plugins.TextScanPlugin
import app.nexora.android.plugins.TextZoomPlugin
import app.nexora.android.plugins.TranslatePlugin
import app.nexora.android.plugins.WidgetPlugin
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Custom plugins must be registered before the bridge starts.
        registerPlugin(SecureStorePlugin::class.java)
        registerPlugin(BiometricPlugin::class.java)
        registerPlugin(ShareIntakePlugin::class.java)
        registerPlugin(ContactsPlugin::class.java)
        registerPlugin(WidgetPlugin::class.java)
        registerPlugin(TextZoomPlugin::class.java)
        registerPlugin(DocumentRefPlugin::class.java)
        registerPlugin(TranslatePlugin::class.java)
        registerPlugin(TextScanPlugin::class.java)
        registerPlugin(ScreenPrivacyPlugin::class.java)
        if (BuildConfig.SMS_ENABLED) {
            // Only present in the `smsEnabled` flavour (loaded by name so `play` has no SMS code path).
            @Suppress("UNCHECKED_CAST")
            val sms = Class.forName("app.nexora.android.plugins.SmsInboxPlugin") as Class<out com.getcapacitor.Plugin>
            registerPlugin(sms)
            // In-app updates (sideloaded build only; Play updates through the store).
            @Suppress("UNCHECKED_CAST")
            val updater = Class.forName("app.nexora.android.plugins.AppUpdaterPlugin") as Class<out com.getcapacitor.Plugin>
            registerPlugin(updater)
        }
        super.onCreate(savedInstanceState)

        // Keep financial screens out of screenshots, screen recordings and the recent-apps preview.
        // ScreenPrivacyPlugin lifts this while a super admin is signed in.
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }
}
