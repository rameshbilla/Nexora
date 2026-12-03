package app.nexora.android.plugins

import android.content.Context
import app.nexora.android.widget.NexoraWidgetProvider
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Receives this month's totals from the app and refreshes the home-screen widget.
 * Only display strings are stored (no transactions, messages or account numbers), in the
 * app's private SharedPreferences. When the user hides amounts, the amounts are removed.
 */
@CapacitorPlugin(name = "NexoraWidget")
class WidgetPlugin : Plugin() {

    @PluginMethod
    fun update(call: PluginCall) {
        val hidden = call.getBoolean("hidden", false) ?: false
        val prefs = context.getSharedPreferences(NexoraWidgetProvider.PREFS, Context.MODE_PRIVATE)
        val e = prefs.edit()
        e.putBoolean("hidden", hidden)
        e.putString("month", call.getString("month", "") ?: "")
        e.putString("updated", call.getString("updated", "") ?: "")
        if (hidden) {
            e.remove("spent")
            e.remove("income")
            e.remove("budget")
            e.putInt("budgetPct", -1)
        } else {
            e.putString("spent", call.getString("spent", "") ?: "")
            e.putString("income", call.getString("income", "") ?: "")
            e.putString("budget", call.getString("budget", "") ?: "")
            e.putInt("budgetPct", call.getInt("budgetPct", -1) ?: -1)
        }
        e.apply()
        NexoraWidgetProvider.refreshAll(context)
        call.resolve()
    }
}
