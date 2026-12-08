package de.skeison.haushalt;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

/** Homescreen-Widget: Kopf mit Haushalt und Zaehler, darunter die heute faelligen Aufgaben mit Haken. */
public class TodayWidget extends AppWidgetProvider {
    static final String ACTION_DONE = "de.skeison.haushalt.DONE", ACTION_REFRESH = "de.skeison.haushalt.REFRESH", EXTRA_TASK = "task";

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        render(c, m, ids);
        Hh.syncSoon(c);
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        super.onReceive(c, intent);
        String a = intent.getAction();
        if (ACTION_REFRESH.equals(a)) { Hh.syncSoon(c); return; }
        if (!ACTION_DONE.equals(a)) return;
        String task = intent.getStringExtra(EXTRA_TASK);
        if (task == null) return;
        Hh.markLocally(c, task);
        Hh.updateWidgets(c);
        final PendingResult r = goAsync();
        new Thread(() -> {
            try {
                Hh.done(c, task);
            } catch (Exception e) {
                android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
                h.post(() -> Toast.makeText(c, "Abhaken hat nicht geklappt – bitte in der App versuchen.", Toast.LENGTH_SHORT).show());
                try { Hh.refresh(c); } catch (Exception ignored) { }
            } finally {
                Hh.updateWidgets(c);
                r.finish();
            }
        }).start();
    }

    static void render(Context c, AppWidgetManager m, int[] ids) {
        JSONObject j = Hh.cache(c);
        boolean linked = Hh.prefs(c).getString("token", null) != null;
        JSONArray open = j == null ? null : j.optJSONArray("open");
        int n = open == null ? 0 : open.length();
        JSONObject house = j == null ? null : j.optJSONObject("household");

        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
            String name = house == null ? "Haushalt heute" : (house.optString("emoji", "🏠") + " " + house.optString("name", "Haushalt"));
            v.setTextViewText(R.id.w_title, name);
            v.setTextViewText(R.id.w_count, !linked ? "" : n == 0 ? (j == null ? "" : "✓ " + j.optInt("done")) : n + " offen");
            v.setTextViewText(R.id.w_empty, !linked ? "In der App anmelden, dann erscheinen hier deine Aufgaben."
                    : j == null ? "Lädt …" : j.optInt("done") > 0 ? "Alles erledigt ✨" : "Heute ist nichts fällig.");

            PendingIntent openApp = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            v.setOnClickPendingIntent(R.id.w_title, openApp);
            v.setOnClickPendingIntent(R.id.w_empty, openApp);
            v.setOnClickPendingIntent(R.id.w_refresh, PendingIntent.getBroadcast(c, 1,
                    new Intent(c, TodayWidget.class).setAction(ACTION_REFRESH), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));

            Intent svc = new Intent(c, TodayWidgetService.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
            v.setRemoteAdapter(R.id.w_list, svc);
            v.setEmptyView(R.id.w_list, R.id.w_empty);
            v.setViewVisibility(R.id.w_empty, n == 0 ? View.VISIBLE : View.GONE);
            // Vorlage fuer die Haken in der Liste (die Aufgabe kommt je Zeile als Extra dazu)
            v.setPendingIntentTemplate(R.id.w_list, PendingIntent.getBroadcast(c, 2,
                    new Intent(c, TodayWidget.class).setAction(ACTION_DONE), PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            m.updateAppWidget(id, v);
        }
        m.notifyAppWidgetViewDataChanged(ids, R.id.w_list);
    }
}
