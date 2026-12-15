package app.nexora.android.plugins

import android.Manifest
import android.database.ContentObserver
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Telephony
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * ONLY in the `smsEnabled` flavour, which must not be published until Google Play approves
 * the Permissions Declaration Form. Reads recent SMS from bank-style sender IDs (e.g.
 * "VM-HDFCBK") so they can be parsed ON THE DEVICE. SMS from phone numbers are read only when
 * the app asks with `includePersonal` (shown in the "Personal" group, never parsed as money).
 */
@CapacitorPlugin(
    name = "NexoraSmsInbox",
    permissions = [Permission(alias = "sms", strings = [Manifest.permission.READ_SMS])]
)
class SmsInboxPlugin : Plugin() {

    // Indian commercial sender IDs look like "AX-HDFCBK" / "VM-SBIINB-S": letters, not phone numbers.
    // Some phones and networks drop the 2-letter prefix ("HDFCBK", "SBICRD"), so a bare ID that
    // starts with a letter is accepted too. Personal numbers (+91..., digits) never match.
    // Short codes (5–6 digits, e.g. "567676") are business senders too; 10-digit numbers are people.
    private val senderPattern = Regex("^(?:(?:[A-Z]{2}[-:])?[A-Z][A-Z0-9]{3,11}(?:-[A-Z])?|\\d{5,6})$")

    // Tells the app the moment a new SMS lands (while the app process is alive), so OTPs and
    // bank alerts show up within a second instead of waiting for the next check.
    private var observer: ContentObserver? = null
    private val handler = Handler(Looper.getMainLooper())
    private var lastNotify = 0L

    override fun load() {
        startObserving()
    }

    @PluginMethod
    fun startWatching(call: PluginCall) {
        startObserving()
        call.resolve(JSObject().put("watching", observer != null))
    }

    private fun startObserving() {
        if (observer != null || getPermissionState("sms") != PermissionState.GRANTED) return
        val o = object : ContentObserver(handler) {
            override fun onChange(selfChange: Boolean, uri: Uri?) {
                val now = System.currentTimeMillis()
                // One SMS can fire several change events; coalesce them.
                if (now - lastNotify < 800) return
                lastNotify = now
                notifyListeners("smsChanged", JSObject().put("at", now))
            }
        }
        context.contentResolver.registerContentObserver(Telephony.Sms.CONTENT_URI, true, o)
        observer = o
    }

    override fun handleOnDestroy() {
        observer?.let { context.contentResolver.unregisterContentObserver(it) }
        observer = null
        super.handleOnDestroy()
    }

    @PluginMethod
    fun readBankMessages(call: PluginCall) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            requestPermissionForAlias("sms", call, "onPermission")
            return
        }
        read(call)
    }

    @PermissionCallback
    private fun onPermission(call: PluginCall) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            startObserving()
            read(call)
        } else call.reject("SMS permission denied")
    }

    private fun read(call: PluginCall) {
        val sinceMs = (call.getLong("sinceMs") ?: (System.currentTimeMillis() - 30L * 86_400_000L))
        val limit = (call.getInt("limit") ?: 200).coerceIn(1, 3000)
        val includePersonal = call.getBoolean("includePersonal") ?: false
        val out = JSArray()
        context.contentResolver.query(
            Telephony.Sms.Inbox.CONTENT_URI,
            arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
            "${Telephony.Sms.DATE} > ?",
            arrayOf(sinceMs.toString()),
            "${Telephony.Sms.DATE} DESC"
        )?.use { c ->
            while (c.moveToNext() && out.length() < limit) {
                val address = c.getString(1)?.uppercase() ?: continue
                if (!senderPattern.matches(address) && !(includePersonal && address.isNotBlank())) continue
                out.put(
                    JSObject()
                        .put("id", c.getString(0))
                        .put("sender", address)
                        .put("body", c.getString(2)?.take(1000) ?: "")
                        .put("receivedAt", c.getLong(3))
                )
            }
        }
        call.resolve(JSObject().put("messages", out))
    }
}
