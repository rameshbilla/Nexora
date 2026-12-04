package app.nexora.android.plugins;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import org.json.JSONObject;

/**
 * "Share to Nexora": receives ACTION_SEND for text (a bank SMS), PDFs and images.
 * Shared files are copied into the app cache so the web layer can read them after the
 * sharing app's temporary URI permission ends. Needs no permission.
 */
@CapacitorPlugin(name = "NexoraShareIntake")
public class ShareIntakePlugin extends Plugin {

    private static final long MAX_FILE_BYTES = 25L * 1024 * 1024;
    private JSObject pending;

    @Override
    public void load() {
        Intent intent = getActivity().getIntent();
        JSObject p = parse(intent);
        if (p != null) {
            pending = p;
            // Don't handle the same share again if the activity is recreated.
            intent.setAction(Intent.ACTION_MAIN);
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject p = parse(intent);
        if (p == null) return;
        intent.setAction(Intent.ACTION_MAIN);
        if (hasListeners("shared")) notifyListeners("shared", p);
        else pending = p;
    }

    @PluginMethod
    public void consume(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("payload", pending != null ? pending : JSONObject.NULL);
        pending = null;
        call.resolve(ret);
    }

    private JSObject parse(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return null;
        String type = intent.getType() == null ? "" : intent.getType();
        try {
            Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream != null && !type.startsWith("text/")) return copyFile(stream, type);
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (text != null && text.length() > 0) {
                JSObject p = new JSObject();
                p.put("kind", "text");
                p.put("text", text.toString());
                return p;
            }
            if (stream != null) return copyFile(stream, type);
        } catch (Exception ignored) {
            // A share we can't read is ignored rather than crashing the app.
        }
        return null;
    }

    private JSObject copyFile(Uri uri, String type) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        String mime = cr.getType(uri) != null ? cr.getType(uri) : type;
        String name = "shared";
        try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) name = c.getString(0);
        }
        name = name.replaceAll("[^A-Za-z0-9._ -]", "_");
        File dir = new File(getContext().getCacheDir(), "shared");
        if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("cache");
        File out = new File(dir, System.currentTimeMillis() + "-" + name);
        long total = 0;
        try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) throw new IllegalStateException("unreadable");
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_FILE_BYTES) throw new IllegalStateException("too large");
                os.write(buf, 0, n);
            }
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            out.delete();
            throw e;
        }
        JSObject p = new JSObject();
        p.put("kind", "file");
        p.put("fileUri", Uri.fromFile(out).toString());
        p.put("mimeType", mime);
        p.put("fileName", name);
        return p;
    }
}
