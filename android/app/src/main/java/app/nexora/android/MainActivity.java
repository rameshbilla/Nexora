package app.nexora.android;

import android.os.Bundle;
import app.nexora.android.plugins.BiometricPlugin;
import app.nexora.android.plugins.ContactsPlugin;
import app.nexora.android.plugins.NexoraWidgetPlugin;
import app.nexora.android.plugins.SecureStorePlugin;
import app.nexora.android.plugins.ShareIntakePlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Nexora's own plugins must be registered before the bridge starts.
        registerPlugin(SecureStorePlugin.class);
        registerPlugin(BiometricPlugin.class);
        registerPlugin(ShareIntakePlugin.class);
        registerPlugin(ContactsPlugin.class);
        registerPlugin(NexoraWidgetPlugin.class);
        registerPlugins(FlavorPlugins.extra());
        super.onCreate(savedInstanceState);
    }
}
