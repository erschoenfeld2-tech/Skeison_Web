package de.skeison.haushalt;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * Gemeinsames fuer App, Widget und Erinnerungen: der Geraete-Schluessel (von der Webseite einmal angelegt,
 * siehe hh_device_create), der Abruf von hh_widget und die zuletzt geladenen Daten.
 * Ohne Anmeldung im Hintergrund: Der Schluessel erlaubt nur, die heutigen Aufgaben zu lesen und abzuhaken.
 */
final class Hh {
    static final String PREFS = "hh";
    static final String CHANNEL = "heute";
    private Hh() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static boolean hasDevice(Context c, String user) {
        SharedPreferences p = prefs(c);
        return p.getString("token", null) != null && user != null && user.equals(p.getString("user", null));
    }

    static void saveDevice(Context c, String token, String url, String key, String user) {
        prefs(c).edit().putString("token", token).putString("url", url).putString("key", key).putString("user", user).apply();
    }

    /** Abgemeldet: Schluessel auch auf dem Server loeschen (hh_device_forget), dann alles vergessen. */
    static void logout(Context c) {
        SharedPreferences p = prefs(c);
        final String url = p.getString("url", null), key = p.getString("key", null), token = p.getString("token", null);
        forget(c);
        if (url == null || key == null || token == null) return;
        new Thread(() -> {
            try {
                post(url, key, "hh_device_forget", new JSONObject().put("p_token", token));
            } catch (Exception ignored) { }   // bleibt sonst in den Einstellungen unter "Verbundene Handys" stehen
        }).start();
    }

    /** Abgemeldet oder Schluessel ungueltig: alles vergessen, Widget leeren, Erinnerungen stoppen. */
    static void forget(Context c) {
        prefs(c).edit().clear().apply();
        WorkManager.getInstance(c).cancelUniqueWork("hh-sync");
        updateWidgets(c);
    }

    static JSONObject cache(Context c) {
        try { String s = prefs(c).getString("cache", null); return s == null ? null : new JSONObject(s); } catch (Exception e) { return null; }
    }

    static void saveCache(Context c, JSONObject j) {
        prefs(c).edit().putString("cache", j.toString()).putLong("cacheAt", System.currentTimeMillis()).apply();
    }

    /** Heute faellige Aufgaben neu holen (blockiert; nicht im UI-Thread aufrufen). */
    static JSONObject refresh(Context c) throws Exception {
        JSONObject j = rpc(c, "hh_widget", new JSONObject());
        if (j != null) saveCache(c, j);
        return j;
    }

    static JSONObject done(Context c, String task) throws Exception {
        JSONObject j = rpc(c, "hh_widget_done", new JSONObject().put("p_task", task));
        if (j != null) saveCache(c, j);
        return j;
    }

    /** Sofort im Widget ausblenden, bevor der Server antwortet. */
    static void markLocally(Context c, String task) {
        JSONObject j = cache(c);
        if (j == null) return;
        try {
            JSONArray open = j.optJSONArray("open"), keep = new JSONArray();
            if (open != null) for (int i = 0; i < open.length(); i++) {
                JSONObject t = open.optJSONObject(i);
                if (t != null && !task.equals(t.optString("id"))) keep.put(t);
            }
            j.put("open", keep);
            j.put("done", j.optInt("done") + 1);
            saveCache(c, j);
        } catch (Exception ignored) { }
    }

    private static JSONObject rpc(Context c, String fn, JSONObject args) throws Exception {
        SharedPreferences p = prefs(c);
        String url = p.getString("url", null), key = p.getString("key", null), token = p.getString("token", null);
        if (url == null || key == null || token == null) return null;
        args.put("p_token", token);
        try {
            String body = post(url, key, fn, args);
            return body.isEmpty() ? null : new JSONObject(body);
        } catch (IllegalStateException e) {
            // Geraet wurde in den Einstellungen entfernt: Schluessel vergessen, die Webseite legt beim naechsten Oeffnen einen neuen an
            if (String.valueOf(e.getMessage()).contains("invalid_token")) forget(c);
            throw e;
        }
    }

    private static String post(String url, String key, String fn, JSONObject args) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url + "/rest/v1/rpc/" + fn).openConnection();
        try {
            h.setConnectTimeout(10000);
            h.setReadTimeout(10000);
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("apikey", key);
            h.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = h.getOutputStream()) { os.write(args.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = h.getResponseCode();
            String body = readAll(code < 400 ? h.getInputStream() : h.getErrorStream());
            if (code >= 400) throw new IllegalStateException("HTTP " + code + " " + body);
            return body;
        } finally {
            h.disconnect();
        }
    }

    static String readAll(InputStream in) throws java.io.IOException {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toString(StandardCharsets.UTF_8.name());
    }

    // ------------------------------------------------------------------ Hintergrund

    /** Alle 30 Minuten abgleichen (Widget, Erinnerungen); bei Netz. */
    static void schedule(Context c) {
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        WorkManager.getInstance(c).enqueueUniquePeriodicWork("hh-sync", ExistingPeriodicWorkPolicy.KEEP,
                new PeriodicWorkRequest.Builder(SyncWorker.class, 30, TimeUnit.MINUTES).setConstraints(net).build());
    }

    /** Einmal gleich abgleichen, z. B. nachdem in der App etwas abgehakt wurde. Mehrere Anstoesse kurz hintereinander zaehlen einmal. */
    static void syncSoon(Context c) {
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        WorkManager.getInstance(c).enqueueUniqueWork("hh-now", ExistingWorkPolicy.REPLACE,
                new OneTimeWorkRequest.Builder(SyncWorker.class).setInitialDelay(800, TimeUnit.MILLISECONDS).setConstraints(net).build());
    }

    static void updateWidgets(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, TodayWidget.class));
        if (ids.length > 0) TodayWidget.render(c, m, ids);
    }

    static void ensureChannel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Heute im Haushalt", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("Morgens, was heute dran ist; abends, was noch offen ist");
        nm.createNotificationChannel(ch);
    }
}
