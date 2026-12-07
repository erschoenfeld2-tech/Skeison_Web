package de.skeison.haushalt;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/**
 * Holt die heutigen Aufgaben, aktualisiert das Widget und erinnert:
 * morgens ab der eingestellten Uhrzeit (Standard 8:00), was heute dran ist, und abends ab 19 Uhr, was noch offen ist.
 * Jede Erinnerung hoechstens einmal am Tag, nie zwischen 21 und 7 Uhr.
 */
public class SyncWorker extends Worker {
    static final int EVENING_HOUR = 19, QUIET_FROM = 21, QUIET_UNTIL = 7;

    public SyncWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        JSONObject j;
        try {
            j = Hh.refresh(c);
        } catch (Exception e) {
            Hh.updateWidgets(c);
            return Result.success();   // naechster Lauf versucht es wieder
        }
        Hh.updateWidgets(c);
        if (j != null) {
            maybeNotify(c, j, Calendar.getInstance());
            MachineWorker.check(c, j, System.currentTimeMillis());
        }
        return Result.success();
    }

    static void maybeNotify(Context c, JSONObject j, Calendar now) {
        JSONArray open = j.optJSONArray("open");
        int n = open == null ? 0 : open.length();
        String day = j.optString("today");
        int minutes = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE);
        if (n == 0 || minutes < QUIET_UNTIL * 60 || minutes >= QUIET_FROM * 60) return;

        SharedPreferences p = Hh.prefs(c);
        int remind = parseTime(j.optString("remind_at", "08:00"));
        if (!day.equals(p.getString("notifiedEvening", "")) && j.optBoolean("evening", true) && minutes >= EVENING_HOUR * 60) {
            if (show(c, n == 1 ? "Noch offen für heute" : "Noch " + n + " Aufgaben offen", open, 2))
                p.edit().putString("notifiedEvening", day).putString("notifiedMorning", day).apply();
        } else if (!day.equals(p.getString("notifiedMorning", "")) && minutes >= remind && minutes < EVENING_HOUR * 60) {
            if (show(c, n == 1 ? "Heute im Haushalt" : "Heute " + n + " Aufgaben im Haushalt", open, 1))
                p.edit().putString("notifiedMorning", day).apply();
        }
    }

    static int parseTime(String s) {
        try { String[] a = s.split(":"); return Integer.parseInt(a[0]) * 60 + Integer.parseInt(a[1]); } catch (Exception e) { return 8 * 60; }
    }

    /** false, wenn Mitteilungen nicht erlaubt sind (dann zaehlt die Erinnerung als noch nicht gezeigt). */
    private static boolean show(Context c, String title, JSONArray open, int id) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        Hh.ensureChannel(c);
        StringBuilder line = new StringBuilder();
        Notification.InboxStyle box = new Notification.InboxStyle();
        for (int i = 0; i < open.length(); i++) {
            JSONObject t = open.optJSONObject(i);
            if (t == null) continue;
            String s = (t.optString("emoji").isEmpty() ? "" : t.optString("emoji") + " ") + t.optString("title");
            if (i < 6) box.addLine(s);
            if (i < 3) line.append(i == 0 ? "" : ", ").append(t.optString("title"));
        }
        if (open.length() > 3) line.append(" …");
        if (open.length() > 6) box.setSummaryText("und " + (open.length() - 6) + " weitere");
        PendingIntent pi = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification note = new Notification.Builder(c, Hh.CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_haushalt)
                .setColor(0xFFFFCB05)
                .setContentTitle(title)
                .setContentText(line.toString())
                .setStyle(box.setBigContentTitle(title))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.cancel(1);
        nm.notify(id, note);
        return true;
    }
}
