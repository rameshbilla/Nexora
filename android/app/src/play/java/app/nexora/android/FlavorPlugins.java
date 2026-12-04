package app.nexora.android;

import com.getcapacitor.Plugin;
import java.util.Collections;
import java.util.List;

/** Play Store flavour: no SMS code or permission. */
final class FlavorPlugins {
    private FlavorPlugins() {}

    static List<Class<? extends Plugin>> extra() {
        return Collections.emptyList();
    }
}
