package app.nexora.android.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import app.nexora.android.MainActivity
import app.nexora.android.R

/**
 * Home-screen widget: "December spending · ₹12,345 · Income ₹50,000 · ₹7,655 left of ₹20,000".
 * Values are written by WidgetPlugin whenever the app's data changes; tapping opens Nexora.
 */
class NexoraWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, views(context))
    }

    companion object {
        const val PREFS = "nexora_widget"

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, NexoraWidgetProvider::class.java))
            for (id in ids) manager.updateAppWidget(id, views(context))
        }

        private fun views(context: Context): RemoteViews {
            val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val v = RemoteViews(context.packageName, R.layout.nexora_widget)
            val hidden = p.getBoolean("hidden", false)
            val spent = p.getString("spent", null)
            val month = p.getString("month", "") ?: ""

            v.setTextViewText(R.id.w_title, if (month.isNotEmpty()) "$month spending" else "Nexora")
            if (hidden || spent == null) {
                v.setTextViewText(R.id.w_spent, if (hidden) "Amounts hidden" else "Open Nexora")
                v.setViewVisibility(R.id.w_income, View.GONE)
                v.setViewVisibility(R.id.w_budget, View.GONE)
                v.setViewVisibility(R.id.w_bar, View.GONE)
            } else {
                v.setTextViewText(R.id.w_spent, spent)
                v.setViewVisibility(R.id.w_income, View.VISIBLE)
                v.setTextViewText(R.id.w_income, "Income " + (p.getString("income", "") ?: ""))
                val budget = p.getString("budget", "") ?: ""
                val pct = p.getInt("budgetPct", -1)
                if (budget.isNotEmpty() && pct >= 0) {
                    v.setViewVisibility(R.id.w_budget, View.VISIBLE)
                    v.setViewVisibility(R.id.w_bar, View.VISIBLE)
                    v.setTextViewText(R.id.w_budget, budget)
                    v.setProgressBar(R.id.w_bar, 100, pct, false)
                } else {
                    v.setViewVisibility(R.id.w_budget, View.GONE)
                    v.setViewVisibility(R.id.w_bar, View.GONE)
                }
            }
            val updated = p.getString("updated", "") ?: ""
            v.setTextViewText(R.id.w_updated, if (updated.isNotEmpty()) "Updated $updated" else "")

            val open = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pi = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            v.setOnClickPendingIntent(R.id.w_root, pi)
            return v
        }
    }
}
