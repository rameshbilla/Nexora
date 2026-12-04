package app.nexora.android.plugins;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;
import app.nexora.android.MainActivity;
import app.nexora.android.R;

/** Home-screen widget: this month's spending, income and budget, as last sent by the app. */
public class NexoraWidgetProvider extends AppWidgetProvider {

    static final String PREFS = "nexora_widget";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) manager.updateAppWidget(id, views(context));
    }

    /** Redraws every placed widget from the saved payload. */
    static void refreshAll(Context context) {
        AppWidgetManager m = AppWidgetManager.getInstance(context);
        int[] ids = m.getAppWidgetIds(new ComponentName(context, NexoraWidgetProvider.class));
        for (int id : ids) m.updateAppWidget(id, views(context));
    }

    private static RemoteViews views(Context context) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_nexora);
        String month = p.getString("month", "");
        boolean hasData = p.contains("spent");
        boolean hidden = p.getBoolean("hidden", false) || !hasData;

        v.setTextViewText(R.id.widget_title, month.isEmpty() ? "Nexora" : "Nexora · " + month);
        v.setViewVisibility(R.id.widget_amounts, hidden ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.widget_message, hidden ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.widget_spent, p.getString("spent", ""));
        v.setTextViewText(R.id.widget_income, p.getString("income", ""));

        String budget = p.getString("budget", "");
        int pct = p.getInt("budgetPct", -1);
        boolean showBudget = !hidden && !budget.isEmpty();
        v.setViewVisibility(R.id.widget_budget, showBudget ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.widget_budget, budget);
        v.setViewVisibility(R.id.widget_progress, showBudget && pct >= 0 ? View.VISIBLE : View.GONE);
        v.setProgressBar(R.id.widget_progress, 100, Math.max(0, Math.min(100, pct)), false);

        String updated = p.getString("updated", "");
        v.setTextViewText(R.id.widget_updated, hidden || updated.isEmpty() ? "" : "Updated " + updated);

        Intent open = new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.widget_root, pi);
        return v;
    }
}
