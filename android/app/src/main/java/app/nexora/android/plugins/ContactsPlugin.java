package app.nexora.android.plugins;

import android.Manifest;
import android.content.ContentResolver;
import android.database.Cursor;
import android.provider.ContactsContract;
import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;

/**
 * Lists the phone's contacts on the device so the user can pick trip members.
 * Nothing is uploaded here; the web layer saves only the contacts the user selects.
 */
@CapacitorPlugin(name = "NexoraContacts", permissions = { @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }) })
public class ContactsPlugin extends Plugin {

    private static final class Entry {
        String id;
        String name;
        final LinkedHashSet<String> phones = new LinkedHashSet<>();
        final LinkedHashSet<String> emails = new LinkedHashSet<>();
    }

    @PluginMethod
    public void list(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            call.reject("Contacts permission not granted", "PERMISSION_DENIED");
            return;
        }
        String query = call.getString("query", "");
        int limit = Math.max(1, Math.min(call.getInt("limit", 500), 2000));
        ContentResolver cr = getContext().getContentResolver();
        String[] cols = {
            ContactsContract.Data.CONTACT_ID,
            ContactsContract.Data.DISPLAY_NAME_PRIMARY,
            ContactsContract.Data.MIMETYPE,
            ContactsContract.Data.DATA1
        };
        StringBuilder sel = new StringBuilder("(" + ContactsContract.Data.MIMETYPE + "=? OR " + ContactsContract.Data.MIMETYPE + "=?)");
        ArrayList<String> args = new ArrayList<>();
        args.add(Phone.CONTENT_ITEM_TYPE);
        args.add(Email.CONTENT_ITEM_TYPE);
        if (query != null && !query.trim().isEmpty()) {
            sel.append(" AND ").append(ContactsContract.Data.DISPLAY_NAME_PRIMARY).append(" LIKE ?");
            args.add("%" + query.trim() + "%");
        }
        Map<String, Entry> byId = new LinkedHashMap<>();
        try (Cursor c = cr.query(ContactsContract.Data.CONTENT_URI, cols, sel.toString(), args.toArray(new String[0]),
            ContactsContract.Data.DISPLAY_NAME_PRIMARY + " COLLATE NOCASE ASC")) {
            while (c != null && c.moveToNext()) {
                String id = c.getString(0);
                Entry e = byId.get(id);
                if (e == null) {
                    if (byId.size() >= limit) continue;
                    e = new Entry();
                    e.id = id;
                    e.name = c.isNull(1) ? "" : c.getString(1);
                    byId.put(id, e);
                }
                String value = c.isNull(3) ? null : c.getString(3);
                if (value == null || value.trim().isEmpty()) continue;
                if (Phone.CONTENT_ITEM_TYPE.equals(c.getString(2))) e.phones.add(value.trim());
                else e.emails.add(value.trim());
            }
        } catch (Exception ex) {
            call.reject("Could not read contacts", ex);
            return;
        }
        JSArray out = new JSArray();
        for (Entry e : byId.values()) {
            if (e.name.isEmpty()) continue;
            JSObject o = new JSObject();
            o.put("id", e.id);
            o.put("name", e.name);
            o.put("phones", new JSArray(e.phones));
            o.put("emails", new JSArray(e.emails));
            out.put(o);
        }
        JSObject ret = new JSObject();
        ret.put("contacts", out);
        call.resolve(ret);
    }
}
