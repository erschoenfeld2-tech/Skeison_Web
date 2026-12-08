package de.skeison.haushalt;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

/**
 * Meldet, wenn eine selbst gestartete Maschine (Spuel-, Waschmaschine ...) ungefaehr fertig ist.
 * Fuer jeden laufenden Durchgang wird ein einmaliger Auftrag zum Endzeitpunkt geplant (beim Abgleich neu, falls die Dauer geaendert wurde).
 * Zum Zeitpunkt wird nachgesehen, ob der Durchgang noch offen ist; jede Endzeit wird hoechstens einmal gemeldet.
 * Keine Ruhezeit: Die Maschine wurde ja gerade selbst gestartet.
 */
public class MachineWorker extends Worker {
    static final String CHANNEL = "maschinen";
    /** Verpasste Meldungen (Handy aus, kein Netz) nur nachholen, wenn die Maschine hoechstens so lange fertig ist. */
    static final long LATE_MS = 60 * 60 * 1000L;

    public MachineWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        try {
            JSONObject j = Hh.refresh(c);
            Hh.updateWidgets(c);
            if (j != null) check(c, j, System.currentTimeMillis());
        } catch (Exception e) {
            return getRunAttemptCount() < 3 ? Result.retry() : Result.success();
        }
        return Result.success();
    }

    /** Fertige Durchgaenge melden, laufende zum Endzeitpunkt einplanen. Wird auch vom regelmaessigen Abgleich aufgerufen. */
    static void check(Context c, JSONObject j, long now) {
        JSONArray runs = j.optJSONArray("machines");
        if (runs == null) return;
        boolean wanted = j.optBoolean("machine_notify", true);
        for (int i = 0; i < runs.length(); i++) {
            JSONObject r = runs.optJSONObject(i);
            if (r == null) continue;
            long id = r.optLong("id"), end = r.optLong("ends_at");
            if (end > now) plan(c, id, end - now);
            else if (wanted && now - end < LATE_MS) notifyOnce(c, r, id, end);
        }
    }

    private static void plan(Context c, long id, long delay) {
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        WorkManager.getInstance(c).enqueueUniqueWork("hh-run-" + id, ExistingWorkPolicy.REPLACE,
                new OneTimeWorkRequest.Builder(MachineWorker.class)
                        .setInitialDelay(delay + 5000, TimeUnit.MILLISECONDS)   // kurz nach dem Ende, damit der Server "fertig" meldet
                        .setConstraints(net)
                        .setInputData(new Data.Builder().putLong("run", id).build())
                        .build());
    }

    private static void notifyOnce(Context c, JSONObject r, long id, long end) {
        SharedPreferences p = Hh.prefs(c);
        String key = "run-" + id + "-" + end;
        if (p.getBoolean(key, false)) return;
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Maschinen", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Wenn eine gestartete Maschine ungefähr fertig ist");
            nm.createNotificationChannel(ch);
        }
        String emoji = r.optString("emoji"), name = r.optString("name", "Maschine");
        PendingIntent pi = PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification note = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_haushalt)
                .setColor(0xFFFFCB05)
                .setContentTitle((emoji.isEmpty() ? "" : emoji + " ") + name + " ist fertig")
                .setContentText("Zeit zum Ausräumen. In der App abhaken, dann zählt sie mit.")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        nm.notify(1000 + (int) (id % 100000), note);
        // alte Merker aufraeumen, damit die Einstellungen nicht wachsen
        SharedPreferences.Editor e = p.edit();
        for (String k : p.getAll().keySet()) if (k.startsWith("run-") && !k.equals(key)) {
            try { if (Long.parseLong(k.substring(k.lastIndexOf('-') + 1)) < end - 2 * 86400000L) e.remove(k); } catch (Exception x) { e.remove(k); }
        }
        e.putBoolean(key, true).apply();
    }
}
