package de.skeison.games;

import android.app.Activity;
import android.content.Intent;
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
import android.view.WindowManager;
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
 * Skeison Games als App ("SK Games"): zeigt die Webseite skeison.de/games (immer aktuell, wie die Wunschliste-App).
 * Die Seite speichert Tipps selbst offline (localStorage) und sendet sie nach. Die App ergaenzt: Bildschirm bleibt an,
 * solange ein Treffen laeuft (window.GamesNative.postMessage({t:'awake', on:true})), Zurueck-Taste schliesst Fenster
 * der Seite, Links auf andere Seiten oeffnen im Browser. Muster: Modul :haushalt.
 */
public class MainActivity extends Activity {

    static final String ORIGIN = BuildConfig.ORIGIN;
    static final String APP_PATH = "/games";
    static final String HOME = ORIGIN + APP_PATH + "/";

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
    }

    @SuppressWarnings("deprecation")
    private void setupWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // Zuletzt geladene Seite aus dem Cache, wenn kein Netz da ist (Bar mit schlechtem Empfang)
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " SkeisonGamesApp/" + BuildConfig.VERSION_NAME);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, false);
        CookieManager.getInstance().setAcceptCookie(true);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Bridge(), "GamesNative");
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
    }

    private void onMessage(String raw) {
        try {
            JSONObject m = new JSONObject(raw);
            switch (m.optString("t")) {
                case "awake": keepScreenOn(m.optBoolean("on")); break;
                case "logout": keepScreenOn(false); break;
                default: break;
            }
        } catch (Exception ignored) { }
    }

    /** Waehrend eines Treffens liegt das Handy auf dem Tisch: Bildschirm nicht ausgehen lassen. */
    private void keepScreenOn(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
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
            openExternal(u);   // Hauptseite, Hub, Wunschliste usw. im Browser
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
        // Offene Fenster der Seite schliessen sich ueber den Verlauf (history.pushState in games.js)
        if (web != null && !mainFrameFailed && web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri data = intent.getData();
        if (data != null && isAppUrl(data) && web != null) web.loadUrl(data.toString());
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
        text.setText("Skeison Games lädt beim ersten Start aus dem Internet. Läuft die Seite einmal, speichert sie Tipps auch ohne Netz und sendet sie später.");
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
