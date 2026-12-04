package app.nexora.android.plugins;

import android.content.Context;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Receives the widget's figures from the app (WidgetService) and redraws the home-screen widget. */
@CapacitorPlugin(name = "NexoraWidget")
public class NexoraWidgetPlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        getContext()
            .getSharedPreferences(NexoraWidgetProvider.PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString("month", call.getString("month", ""))
            .putString("spent", call.getString("spent", ""))
            .putString("income", call.getString("income", ""))
            .putString("budget", call.getString("budget", ""))
            .putInt("budgetPct", call.getInt("budgetPct", -1))
            .putString("updated", call.getString("updated", ""))
            .putBoolean("hidden", Boolean.TRUE.equals(call.getBoolean("hidden", false)))
            .apply();
        NexoraWidgetProvider.refreshAll(getContext());
        call.resolve();
    }
}
