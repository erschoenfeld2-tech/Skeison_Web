package de.skeison.haushalt;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

/** Liefert die Zeilen des Widgets aus den zuletzt geladenen Daten (Hh.cache). */
public class TodayWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) { return new Rows(getApplicationContext()); }

    static class Rows implements RemoteViewsFactory {
        private final Context c;
        private JSONArray open = new JSONArray();
        Rows(Context c) { this.c = c; }

        @Override public void onCreate() { }
        @Override public void onDestroy() { }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public boolean hasStableIds() { return true; }
        @Override public int getCount() { return open.length(); }
        @Override public long getItemId(int i) { JSONObject t = open.optJSONObject(i); return t == null ? i : t.optString("id").hashCode(); }

        @Override
        public void onDataSetChanged() {
            JSONObject j = Hh.cache(c);
            JSONArray a = j == null || Hh.prefs(c).getString("token", null) == null ? null : j.optJSONArray("open");
            open = a == null ? new JSONArray() : a;
        }

        @Override
        public RemoteViews getViewAt(int i) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_item);
            JSONObject t = open.optJSONObject(i);
            if (t == null) return v;
            String emoji = t.optString("emoji");
            v.setTextViewText(R.id.i_title, (emoji.isEmpty() ? "" : emoji + "  ") + t.optString("title"));
            int due = t.optInt("due_in"), level = Math.max(1, Math.min(3, t.optInt("level", 1)));
            String bars = "●●●".substring(0, level) + "○○○".substring(0, 3 - level);   // Intensitaet 1-3
            // Etagen-Aufgabe raumweise: Fortschritt, z. B. "2/5 Räume"
            int rt = t.optInt("rooms_total"), rd = t.optInt("rooms_done");
            String rooms = rt > 0 ? rd + "/" + rt + " Räume  " : "";
            v.setTextViewText(R.id.i_meta, (due < 0 ? (-due == 1 ? "seit gestern  " : "seit " + (-due) + " T.  ") : "") + rooms + bars);
            v.setTextColor(R.id.i_meta, due < 0 ? 0xFFFFCB05 : 0xFFA09E96);
            v.setOnClickFillInIntent(R.id.i_check, new Intent().putExtra(TodayWidget.EXTRA_TASK, t.optString("id")));
            return v;
        }
    }
}
