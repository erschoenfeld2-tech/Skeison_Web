package de.skeison.games;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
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
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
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
 * Sammlung: Die Seite fragt die Kamera ueber getUserMedia an (Karten scannen). Die App gibt sie nur fuer die eigene
 * Seite frei, nur Video, und fragt dafuer einmal die Android-Berechtigung CAMERA ab. Dateiauswahl fuer eigene Fotos.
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
    private static final int REQ_CAMERA = 41, REQ_FILE = 42;
    private PermissionRequest pendingCamera;
    private ValueCallback<Uri[]> pendingFiles;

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
        boolean night = (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(!night);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightNavigationBars(!night);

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
        // Kamerabild (stummes Video) beim Scannen ohne extra Tipp abspielen
        s.setMediaPlaybackRequiresUserGesture(false);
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
        web.setWebChromeClient(new Chrome());
    }

    // ------------------------------------------------------------------ Kamera und Dateiauswahl (Sammlung)

    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest req) {
            ui.post(() -> {
                boolean video = false;
                for (String r : req.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true;
                Uri from = req.getOrigin();
                if (!video || from == null || !Uri.parse(ORIGIN).getAuthority().equalsIgnoreCase(from.getAuthority()) || !ours()) { req.deny(); return; }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    if (pendingCamera != null) pendingCamera.deny();
                    pendingCamera = req;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                }
            });
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest req) { if (pendingCamera == req) pendingCamera = null; }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (!ours()) return false;
            if (pendingFiles != null) pendingFiles.onReceiveValue(null);
            pendingFiles = callback;
            try { startActivityForResult(params.createIntent(), REQ_FILE); }
            catch (Exception e) { pendingFiles = null; callback.onReceiveValue(null); toast("Keine App zur Bildauswahl gefunden."); }
            return true;
        }
    }

    /**
     * WebView laesst getUserMedia ohne die Android-Berechtigung sofort scheitern (onPermissionRequest kommt dann nicht).
     * Die Seite fragt deshalb vorher {t:'camera'}; Antwort ueber window.SGCamera(true|false).
     */
    private void askCamera() {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) { cameraAnswer(true); return; }
        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
    }

    private void cameraAnswer(boolean ok) {
        if (web != null && ours()) web.evaluateJavascript("window.SGCamera && window.SGCamera(" + ok + ")", null);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != REQ_CAMERA) return;
        cameraAnswer(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
        if (pendingCamera == null) return;
        PermissionRequest req = pendingCamera; pendingCamera = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else req.deny();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_FILE || pendingFiles == null) return;
        pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        pendingFiles = null;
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
                case "camera": askCamera(); break;
                case "mode": applyMode(m.optBoolean("light")); break;
                default: break;
            }
        } catch (Exception ignored) { }
    }

    /** Waehrend eines Treffens liegt das Handy auf dem Tisch: Bildschirm nicht ausgehen lassen. */
    /** Hell/dunkel der Seite (auch eine Wahl im Konto-Fenster, die vom Geraet abweicht): Rand und Leisten-Symbole anpassen. */
    private void applyMode(boolean light) {
        int bg = light ? 0xFFECE6DA : 0xFF060605;
        root.setBackgroundColor(bg);
        web.setBackgroundColor(bg);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(light);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightNavigationBars(light);
    }

    private void keepScreenOn(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    // ------------------------------------------------------------------ Navigation

    private void openExternal(Uri u) {
        // nur Web-, Mail- und Telefon-Links nach aussen geben (keine intent:, file:, content: usw.)
        String s = u.getScheme() == null ? "" : u.getScheme().toLowerCase(java.util.Locale.ROOT);
        if (!s.equals("https") && !s.equals("http") && !s.equals("mailto") && !s.equals("tel")) return;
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
