package app.nexora.android.plugins;

import android.Manifest;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.regex.Pattern;

/**
 * smsEnabled flavour only. Reads bank SMS on the device: only messages from commercial
 * sender IDs (letters, e.g. "VM-HDFCBK"), never from personal phone numbers. Parsing happens
 * in the app; nothing is sent from here.
 */
@CapacitorPlugin(name = "NexoraSmsInbox", permissions = { @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS }) })
public class SmsInboxPlugin extends Plugin {

    private static final Uri INBOX = Uri.parse("content://sms/inbox");
    /** Sender IDs with letters: "VM-HDFCBK", "AX-ICICIT-S", "HDFCBK". Plain phone numbers have none. */
    private static final Pattern COMMERCIAL = Pattern.compile("^(?=.*[A-Za-z])[A-Za-z0-9-]{3,20}$");

    private ContentObserver observer;

    @PluginMethod
    public void readBankMessages(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("SMS permission not granted", "PERMISSION_DENIED");
            return;
        }
        long since = call.getLong("sinceMs", 0L);
        int limit = Math.max(1, Math.min(call.getInt("limit", 500), 2000));
        JSArray out = new JSArray();
        String[] cols = { "_id", "address", "body", "date" };
        try (Cursor c = getContext().getContentResolver().query(INBOX, cols, "date > ?", new String[] { Long.toString(since) }, "date DESC")) {
            while (c != null && c.moveToNext() && out.length() < limit) {
                String sender = c.isNull(1) ? "" : c.getString(1).trim();
                if (!COMMERCIAL.matcher(sender).matches()) continue;
                JSObject m = new JSObject();
                m.put("id", c.getString(0));
                m.put("sender", sender);
                m.put("body", c.isNull(2) ? "" : c.getString(2));
                m.put("receivedAt", c.getLong(3));
                out.put(m);
            }
        } catch (Exception e) {
            call.reject("Could not read SMS", e);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("messages", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void startWatching(PluginCall call) {
        JSObject ret = new JSObject();
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            ret.put("watching", false);
            call.resolve(ret);
            return;
        }
        if (observer == null) {
            observer = new ContentObserver(new Handler(Looper.getMainLooper())) {
                @Override
                public void onChange(boolean selfChange) {
                    JSObject e = new JSObject();
                    e.put("at", System.currentTimeMillis());
                    notifyListeners("smsChanged", e);
                }
            };
            getContext().getContentResolver().registerContentObserver(Uri.parse("content://sms"), true, observer);
        }
        ret.put("watching", true);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        if (observer != null) {
            getContext().getContentResolver().unregisterContentObserver(observer);
            observer = null;
        }
        super.handleOnDestroy();
    }
}
