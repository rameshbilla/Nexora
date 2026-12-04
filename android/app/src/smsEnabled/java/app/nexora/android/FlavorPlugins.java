package app.nexora.android;

import app.nexora.android.plugins.SmsInboxPlugin;
import com.getcapacitor.Plugin;
import java.util.Collections;
import java.util.List;

/** smsEnabled flavour: adds on-device bank SMS reading. */
final class FlavorPlugins {
    private FlavorPlugins() {}

    static List<Class<? extends Plugin>> extra() {
        return Collections.singletonList(SmsInboxPlugin.class);
    }
}
