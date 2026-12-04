package app.nexora.android.plugins

import android.Manifest
import android.provider.ContactsContract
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
 * Lets the user pick trip members from the phone's contacts. READ_CONTACTS is requested only
 * when the user taps "From contacts" on the Add people screen. Contacts are read on the device
 * and returned to the app's screen; only the contacts the user then selects are saved to the
 * trip (name plus one phone number or email). The address book is never uploaded.
 */
@CapacitorPlugin(
    name = "NexoraContacts",
    permissions = [Permission(alias = "contacts", strings = [Manifest.permission.READ_CONTACTS])]
)
class ContactsPlugin : Plugin() {

    @PluginMethod
    fun list(call: PluginCall) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "onPermission")
            return
        }
        read(call)
    }

    @PermissionCallback
    private fun onPermission(call: PluginCall) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) read(call) else call.reject("Contacts permission denied")
    }

    private fun read(call: PluginCall) {
        val query = call.getString("query")?.trim()?.lowercase().orEmpty()
        val limit = (call.getInt("limit") ?: 3000).coerceIn(1, 5000)
        // Reading can take a moment on large address books: keep it off the UI thread.
        bridge.execute {
            try {
                data class Entry(val name: String, val phones: LinkedHashSet<String> = LinkedHashSet(), val emails: LinkedHashSet<String> = LinkedHashSet())
                val byId = LinkedHashMap<Long, Entry>()
                context.contentResolver.query(
                    ContactsContract.Data.CONTENT_URI,
                    arrayOf(ContactsContract.Data.CONTACT_ID, ContactsContract.Data.DISPLAY_NAME_PRIMARY, ContactsContract.Data.MIMETYPE, ContactsContract.Data.DATA1),
                    "${ContactsContract.Data.MIMETYPE} IN (?, ?)",
                    arrayOf(ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE, ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE),
                    "${ContactsContract.Data.DISPLAY_NAME_PRIMARY} COLLATE NOCASE ASC"
                )?.use { c ->
                    while (c.moveToNext()) {
                        val id = c.getLong(0)
                        val name = c.getString(1)?.trim().orEmpty()
                        val value = c.getString(3)?.trim().orEmpty()
                        if (name.isEmpty() || value.isEmpty()) continue
                        val e = byId.getOrPut(id) { Entry(name) }
                        if (c.getString(2) == ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE) e.emails.add(value.lowercase())
                        else e.phones.add(value.replace(Regex("[^0-9+]"), ""))
                    }
                }
                val out = JSArray()
                for ((id, e) in byId) {
                    if (out.length() >= limit) break
                    if (query.isNotEmpty() && !e.name.lowercase().contains(query) && e.phones.none { it.contains(query) } && e.emails.none { it.contains(query) }) continue
                    out.put(
                        JSObject()
                            .put("id", id.toString())
                            .put("name", e.name.take(60))
                            .put("phones", JSArray(e.phones.filter { it.length >= 6 }.take(3)))
                            .put("emails", JSArray(e.emails.take(3)))
                    )
                }
                call.resolve(JSObject().put("contacts", out))
            } catch (t: Throwable) {
                call.reject("Could not read contacts")
            }
        }
    }
}
