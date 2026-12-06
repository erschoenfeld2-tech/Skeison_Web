package de.skeison.haushalt;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

/**
 * Der Haushaltsmanager als App: zeigt die Webseite skeison.de/haushalt (immer aktuell) und ergaenzt
 * Homescreen-Widget, Erinnerungen, Teilen und Kopieren. Die Seite spricht die App ueber window.HaushaltNative an
 * (siehe site/haushalt/haushalt.js: device, changed, share, copy, logout).
 */
public class MainActivity extends Activity {

    static final String ORIGIN = BuildConfig.ORIGIN;
    static final String APP_PATH = "/haushalt";
    static final String HOME = ORIGIN + APP_PATH + "/";
    static final int REQ_NOTIFY = 3;
    static final String PERM_NOTIFY = "android.permission.POST_NOTIFICATIONS";

    private final Handler ui = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private View offline;
    private volatile boolean pageReady;
    private boolean mainFrameFailed;
    private volatile String currentUrl = "";
    private long backgroundSince;
    private ConnectivityManager.NetworkCallback netCallback;

    @Override
    protected void onCreate(Bundle state) {
        final long start = SystemClock.uptimeMillis();
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        super.onCreate(state);
        splash.setKeepOnScreenCondition(() -> !pageReady && SystemClock.uptimeMillis() - start < 3000);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(false);

        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        offline = buildOfflineView();
        offline.setVisibility(View.GONE);
        root.addView(offline, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsetsCompat.CONSUMED;
        });

        setupWebView();
        watchNetwork();
        if (state == null || web.restoreState(state) == null) web.loadUrl(startUrl(getIntent()));
        // Widget und Erinnerungen laufen weiter, auch wenn die App laenger nicht geoeffnet wird
        if (Hh.prefs(this).getString("token", null) != null) Hh.schedule(this);
    }

    @SuppressWarnings("deprecation")
    private void setupWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " SkeisonHaushaltApp/" + BuildConfig.VERSION_NAME);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, false);
        CookieManager.getInstance().setAcceptCookie(true);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        // Schnittstelle fuer die Seite; Nachrichten zaehlen nur, solange die eigene Seite geladen ist (siehe ours())
        web.addJavascriptInterface(new Bridge(), "HaushaltNative");
        web.setWebViewClient(new Client());
    }

    private String startUrl(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        return data != null && isAppUrl(data) ? data.toString() : HOME;
    }

    static boolean isAppUrl(Uri u) {
        if (u == null) return false;
        Uri o = Uri.parse(ORIGIN);
        String path = u.getPath() == null ? "" : u.getPath();
        return o.getScheme().equals(u.getScheme()) && o.getAuthority() != null && o.getAuthority().equalsIgnoreCase(u.getAuthority())
                && (path.equals(APP_PATH) || path.startsWith(APP_PATH + "/"));
    }

    private boolean ours() {
        String u = currentUrl;
        return u != null && isAppUrl(Uri.parse(u));
    }

    // ------------------------------------------------------------------ Schnittstelle zur Webseite

    private class Bridge {
        @JavascriptInterface
        public void postMessage(String raw) {
            if (!ours()) return;
            ui.post(() -> onMessage(raw));
        }

        /** Hat die App schon einen Geraete-Schluessel fuer dieses Konto? Sonst legt die Seite einen an. */
        @JavascriptInterface
        public boolean hasDevice(String user) {
            return ours() && Hh.hasDevice(MainActivity.this, user);
        }
    }

    private void onMessage(String raw) {
        try {
            JSONObject m = new JSONObject(raw);
            switch (m.optString("t")) {
                case "device":
                    Hh.saveDevice(this, m.getString("token"), m.getString("url"), m.getString("key"), m.optString("user"));
                    Hh.schedule(this);
                    Hh.syncSoon(this);
                    askNotificationPermissionOnce();
                    break;
                case "changed": Hh.syncSoon(this); break;
                case "share": share(m.optString("text")); break;
                case "copy": copy(m.optString("text")); break;
                case "logout": Hh.logout(this); break;
                case "widget": pinWidget(); break;
                default: break;
            }
        } catch (Exception ignored) { }
    }

    private void askNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(PERM_NOTIFY) == android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences p = getSharedPreferences("app", MODE_PRIVATE);
        if (p.getBoolean("askedNotify", false)) return;
        p.edit().putBoolean("askedNotify", true).apply();
        requestPermissions(new String[]{PERM_NOTIFY}, REQ_NOTIFY);
    }

    /** Fragt den Startbildschirm, ob er das Widget aufnimmt (Android zeigt dazu eine eigene Rueckfrage). */
    private void pinWidget() {
        android.appwidget.AppWidgetManager m = getSystemService(android.appwidget.AppWidgetManager.class);
        if (m != null && m.isRequestPinAppWidgetSupported()) {
            m.requestPinAppWidget(new android.content.ComponentName(this, TodayWidget.class), null, null);
        } else {
            toast("Lange auf den Startbildschirm drücken › Widgets › Haushalt");
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        // Gerade erlaubt: die heutige Erinnerung gleich nachholen
        if (requestCode == REQ_NOTIFY && results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) Hh.syncSoon(this);
    }

    private void share(String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        try { startActivity(Intent.createChooser(send, "Einladung teilen")); } catch (Exception e) { toast("Teilen nicht möglich."); }
    }

    private void copy(String text) {
        ClipboardManager cm = getSystemService(ClipboardManager.class);
        if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Haushalt", text));
    }

    // ------------------------------------------------------------------ Navigation

    private void openExternal(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { toast("Dafür ist keine passende App installiert."); }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (isAppUrl(u) || "about".equals(u.getScheme())) return false;
            if (!req.isForMainFrame()) return false;
            openExternal(u);   // Hauptseite, Datenschutz usw. im Browser
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            currentUrl = url;
            mainFrameFailed = false;
        }

        @Override
        public void onPageCommitVisible(WebView view, String url) { pageReady = true; }

        @Override
        public void onPageFinished(WebView view, String url) {
            currentUrl = url;
            pageReady = true;
            if (!mainFrameFailed) offline.setVisibility(View.GONE);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
            if (req.isForMainFrame()) showOffline();
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            root.removeView(web);
            web.destroy();
            web = null;
            recreate();
            return true;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Offene Fenster der Seite schliessen sich ueber den Verlauf (history.pushState in haushalt.js)
        if (web != null && !mainFrameFailed && web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri data = intent.getData();
        if (data != null && isAppUrl(data)) web.loadUrl(data.toString());
        else if (web != null) web.evaluateJavascript("window.HaushaltPage && window.HaushaltPage.reload()", null);
    }

    @Override
    protected void onPause() {
        super.onPause();
        backgroundSince = SystemClock.elapsedRealtime();
        if (web == null) return;
        web.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web == null) return;
        web.onResume();
        if (backgroundSince == 0) return;
        long away = SystemClock.elapsedRealtime() - backgroundSince;
        backgroundSince = 0;
        if (mainFrameFailed) retry();
        else if (away > 30 * 60_000L) web.reload();   // neue Version der Webseite
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (netCallback != null) {
            try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCallback); } catch (Exception ignored) { }
        }
        if (web != null) { web.stopLoading(); web.destroy(); }
        super.onDestroy();
    }

    // ------------------------------------------------------------------ Ohne Verbindung

    private View buildOfflineView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(32), dp(32), dp(32), dp(32));
        box.setBackgroundColor(getColor(R.color.bg));
        box.setClickable(true);

        TextView title = new TextView(this);
        title.setText("Keine Verbindung");
        title.setTextColor(getColor(R.color.text));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView text = new TextView(this);
        text.setText("Der Haushalt braucht Internet. Sobald du wieder online bist, lädt er von selbst weiter. Das Widget zeigt solange den letzten Stand.");
        text.setTextColor(getColor(R.color.muted));
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        text.setGravity(Gravity.CENTER);
        text.setPadding(0, dp(8), 0, 0);
        box.addView(text);

        Button retry = new Button(this);
        retry.setText("Erneut versuchen");
        retry.setAllCaps(false);
        retry.setTextColor(Color.rgb(0x1a, 0x15, 0x00));
        retry.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(getColor(R.color.accent));
        shape.setCornerRadius(dp(12));
        retry.setBackground(shape);
        retry.setPadding(dp(24), 0, dp(24), 0);
        retry.setOnClickListener(v -> retry());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(48));
        lp.topMargin = dp(24);
        box.addView(retry, lp);
        return box;
    }

    private void showOffline() {
        mainFrameFailed = true;
        pageReady = true;
        offline.setVisibility(View.VISIBLE);
    }

    private void retry() {
        String url = web.getUrl();
        offline.setVisibility(View.GONE);
        mainFrameFailed = false;
        web.loadUrl(url != null && isAppUrl(Uri.parse(url)) ? url : HOME);
    }

    private void watchNetwork() {
        try {
            netCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    ui.postDelayed(() -> { if (mainFrameFailed && !isFinishing()) retry(); }, 800);
                }
            };
            getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(netCallback);
        } catch (Exception ignored) { }
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_SHORT).show(); }
}
