package link.openorigin.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.text.TextUtils;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.animation.PathInterpolator;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class MainActivity extends Activity {
    private static final String FORUM_HOST = "openorigin.link";
    private static final String APP_PREFIX = "/__openorigin_android__/";
    private static final String APP_URL = "https://openorigin.link" + APP_PREFIX + "index.html";
    private static final int PICK_FILE = 4001;
    private static final int SAVE_FILE = 4002;
    private static final int SAVE_ACCOUNT_CARD = 4003;
    private static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "img-src https: data: blob:; connect-src 'self' https:; font-src 'self' data:; media-src https:; "
            + "frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";

    private InsetSurfaceLayout root;
    private PageWebView mainWebView;
    private WebView detailWebView;
    private LinearLayout detailPanel;
    private LinearLayout toolbar;
    private TextView toolbarTitle;
    private TextView toolbarSubtitle;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private TextView errorText;
    private String failedUrl;
    private boolean detailVisible;
    private volatile boolean githubOAuth;
    private volatile boolean githubProviderVisited;
    private String theme = "system";
    private SharedPreferences preferences;
    private ValueCallback<Uri[]> fileCallback;
    private Download pendingDownload;
    private AccountCard pendingCard;
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private FullscreenVideoLayout fullScreenVideo;
    private WebChromeClient.CustomViewCallback videoCallback;
    private int beforeVideoFlags;
    private String forumCss = "";
    private LinearLayout compatibilityPanel;
    private boolean detailClosing;
    private int detailMotionGeneration;
    private String forumMobileScript = "";
    private volatile int mainDocumentGeneration;
    private int detailDocumentGeneration;
    private WebView fileChooserOwner;
    private int fileChooserGeneration;
    private BlobTransfer activeBlob;
    private String pendingAppPath;
    private boolean appRouterReady;
    private boolean hostResumed;
    private boolean appNavigationInFlight;
    private boolean appNavigationRetryRequested;
    private Runnable unregisterSystemBack;
    private boolean systemBackInFlight;
    private static final String RESTART_HOME = "openorigin.recovery.home";
    private static final long STARTUP_TIMEOUT_MS = 20000L;
    private final List<WebView> popups = new ArrayList<>();
    private final Map<AlertDialog, WebView> pageDialogs = new HashMap<>();
    private LinearLayout recoveryContent;
    private Runnable startupWatchdog;
    private boolean retiring;

    private static final long MAX_BLOB_BYTES = 256L * 1024 * 1024;
    private AppUpdater appUpdater;
    private final AppUpdater.Listener updateListener = this::publishUpdateState;

    private static final class InsetSurfaceLayout extends FrameLayout {
        private final Paint statusBarPaint = new Paint();

        InsetSurfaceLayout(Activity activity) {
            super(activity);
            setWillNotDraw(false);
        }

        void setStatusBarSurfaceColor(int color) {
            statusBarPaint.setColor(color);
            invalidate();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            // Android 15 draws the transparent status bar over this inset.
            canvas.drawRect(0, 0, getWidth(), getPaddingTop(), statusBarPaint);
        }
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        preferences = getSharedPreferences("appearance", MODE_PRIVATE);
        theme = preferences.getString("theme", "system");
        try (InputStream stream = getAssets().open("forum-material.css")) {
            forumCss = new String(readAll(stream), StandardCharsets.UTF_8);
        } catch (IOException ignored) { }
        try (InputStream stream = getAssets().open("forum-mobile.js")) {
            forumMobileScript = new String(readAll(stream), StandardCharsets.UTF_8);
        } catch (IOException ignored) { }

        CookieManager.getInstance().setAcceptCookie(true);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        createLayout();
        configureWebView(mainWebView);
        configureWebView(detailWebView);
        mainWebView.addJavascriptInterface(new NativeBridge(), "OpenOriginAndroid");
        mainWebView.setWebViewClient(new MainClient());
        detailWebView.setWebViewClient(new DetailClient());
        mainWebView.setWebChromeClient(new BrowserChrome(true));
        detailWebView.setWebChromeClient(new BrowserChrome(false));
        appUpdater = AppUpdater.acquire(getApplication(), updateListener);
        applyTheme();
        if (!showWebViewCompatibilityNotice()) loadLocalApp();
        if (savedInstanceState == null || !savedInstanceState.getBoolean(RESTART_HOME)) handleIntent(getIntent());
        registerSystemBackCallback();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        if (recoveryContent != null) state.putBoolean(RESTART_HOME, true);
        super.onSaveInstanceState(state);
    }

    private void loadLocalApp() {
        if (mainWebView == null) return;
        appRouterReady = false;
        mainWebView.loadUrl(APP_URL);
        armStartupWatchdog();
    }

    private void cancelStartupWatchdog() {
        if (startupWatchdog != null) root.removeCallbacks(startupWatchdog);
        startupWatchdog = null;
    }

    // Time only the local shell, not forum requests. Background time is not a failure.
    private void armStartupWatchdog() {
        cancelStartupWatchdog();
        if (!hostResumed || retiring || appRouterReady || compatibilityPanel != null || mainWebView == null) return;
        final WebView expected = mainWebView;
        final int generation = mainDocumentGeneration;
        startupWatchdog = () -> {
            if (hostResumed && !appRouterReady && expected == mainWebView && generation == mainDocumentGeneration)
                recoverMain(expected, R.string.recovery_startup);
        };
        root.postDelayed(startupWatchdog, STARTUP_TIMEOUT_MS);
    }

    private void disposeWebView(WebView view) {
        if (view == null) return;
        if (fileChooserOwner == view) { fileChooserOwner = null; fileCallback = null; }
        // Dismiss without calling callbacks into a terminated document.
        for (AlertDialog dialog : new ArrayList<>(pageDialogs.keySet())) {
            if (pageDialogs.get(dialog) == view) {
                pageDialogs.remove(dialog);
                dialog.dismiss();
            }
        }
        if (pendingDownload != null && pendingDownload.blobOwner == view) pendingDownload = null;
        cancelBlobFor(view);
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        view.destroy();
    }

    private void releasePopup(WebView popup) {
        if (popups.remove(popup)) disposeWebView(popup);
    }

    private void recoverMain(WebView source, int titleRes) {
        if (source != mainWebView || source == null || retiring) return;
        cancelStartupWatchdog();
        mainWebView = null;
        ++mainDocumentGeneration;
        pendingCard = null;
        pendingAppPath = null;
        appNavigationInFlight = appNavigationRetryRequested = appRouterReady = systemBackInFlight = false;
        videoCallback = null;
        hideVideo();
        disposeWebView(source);
        if (isFinishing() || isDestroyed()) return;
        // No automatic retry: a failed renderer may have already submitted a form.
        // A user retry recreates the Activity without restoring the old destination.
        ++detailMotionGeneration;
        detailPanel.animate().cancel();
        detailVisible = detailClosing = false;
        detailPanel.setVisibility(View.GONE);
        if (compatibilityPanel != null) { root.removeView(compatibilityPanel); compatibilityPanel = null; }
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        recoveryContent = new LinearLayout(this);
        recoveryContent.setOrientation(LinearLayout.VERTICAL);
        recoveryContent.setGravity(Gravity.CENTER);
        recoveryContent.setPadding(dp(26), dp(24), dp(26), dp(24));
        TextView heading = new TextView(this);
        heading.setText(titleRes);
        heading.setTextSize(22);
        heading.setGravity(Gravity.CENTER);
        heading.setTypeface(null, Typeface.BOLD);
        heading.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        recoveryContent.addView(heading);
        TextView body = new TextView(this);
        body.setText(R.string.recovery_detail);
        body.setTextSize(15);
        body.setLineSpacing(dp(4), 1);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, dp(14), 0, dp(24));
        recoveryContent.addView(body);
        Button restart = new Button(this);
        restart.setTag("primary");
        restart.setText(R.string.recovery_home);
        restart.setOnClickListener(v -> {
            if (retiring || isFinishing() || isDestroyed()) return;
            retiring = true;
            v.setEnabled(false);
            recreate();
        });
        recoveryContent.addView(restart);
        Button leave = new Button(this);
        leave.setText(R.string.recovery_return);
        leave.setOnClickListener(v -> { if (!retiring) finish(); });
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        layout.topMargin = dp(10);
        recoveryContent.addView(leave, layout);
        scroll.addView(recoveryContent);
        root.addView(scroll, matchParent());
        applyTheme();
    }

    // Shared renderers notify all their WebViews, in no particular order. Never
    // tear down a healthy main page just because a secondary renderer exited.
    private abstract class RendererClient extends WebViewClient {
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view == mainWebView) {
                recoverMain(view, R.string.recovery_renderer);
            } else if (view == detailWebView) {
                detailWebView = null;
                failedUrl = null;
                ++detailDocumentGeneration;
                ++detailMotionGeneration;
                detailPanel.animate().cancel();
                detailPanel.setVisibility(View.GONE);
                boolean wasVisible = detailVisible;
                detailVisible = detailClosing = githubOAuth = githubProviderVisited = false;
                if (wasVisible) { videoCallback = null; hideVideo(); }
                disposeWebView(view);
                if (wasVisible) root.post(() -> {
                    if (mainWebView != null && !detailVisible && !retiring && !isDestroyed()) {
                        toast(getString(R.string.recovery_secondary));
                        notifyMainResume();
                    }
                });
            } else {
                releasePopup(view);
            }
            return true;
        }
    }

    private boolean showWebViewCompatibilityNotice() {
        String version;
        try {
            android.content.pm.PackageInfo info = WebView.getCurrentWebViewPackage();
            version = info == null || info.versionName == null ? getString(R.string.webview_unknown) : info.versionName;
            if (version != null && Integer.parseInt(version.split("\\.")[0]) >= 111) return false;
        } catch (RuntimeException ignored) { version = getString(R.string.webview_unknown); }
        compatibilityPanel = new LinearLayout(this);
        compatibilityPanel.setOrientation(LinearLayout.VERTICAL);
        compatibilityPanel.setGravity(Gravity.CENTER);
        compatibilityPanel.setPadding(dp(28), dp(28), dp(28), dp(28));
        TextView name = new TextView(this);
        name.setText(R.string.app_name);
        name.setTextSize(32);
        name.setTypeface(null, Typeface.BOLD);
        name.setGravity(Gravity.CENTER);
        compatibilityPanel.addView(name);
        TextView title = new TextView(this);
        title.setText(R.string.webview_require_title);
        title.setTextSize(21);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        titleParams.setMargins(0, dp(32), 0, dp(16));
        compatibilityPanel.addView(title, titleParams);
        TextView description = new TextView(this);
        description.setText(getString(R.string.webview_require_description, version));
        description.setTextSize(15);
        description.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams descriptionParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        descriptionParams.setMargins(0, 0, 0, dp(24));
        compatibilityPanel.addView(description, descriptionParams);
        Button update = new Button(this);
        update.setTag("primary");
        update.setAllCaps(false);
        update.setText(R.string.webview_update);
        update.setOnClickListener(v -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview"))); }
            catch (ActivityNotFoundException ignored) { openExternal(Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"), true); }
        });
        compatibilityPanel.addView(update);
        Button community = new Button(this);
        community.setText(R.string.webview_recheck);
        community.setOnClickListener(v -> {
            boolean modern = false;
            try {
                android.content.pm.PackageInfo info = WebView.getCurrentWebViewPackage();
                modern = info != null && info.versionName != null && Integer.parseInt(info.versionName.split("\\.")[0]) >= 111;
            } catch (RuntimeException ignored) { }
            if (!modern) { toast(getString(R.string.webview_recheck_hint)); return; }
            if (compatibilityPanel != null) { root.removeView(compatibilityPanel); compatibilityPanel = null; }
            loadLocalApp();
        });
        compatibilityPanel.addView(community);
        root.addView(compatibilityPanel, matchParent());
        applyTheme();
        return true;
    }

    private void createLayout() {
        root = new InsetSurfaceLayout(this);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets system = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(system.left, system.top, system.right, Math.max(system.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        mainWebView = new PageWebView(this);
        root.addView(mainWebView, matchParent());
        detailPanel = new LinearLayout(this);
        detailPanel.setOrientation(LinearLayout.VERTICAL);
        detailPanel.setVisibility(View.GONE);
        root.addView(detailPanel, matchParent());
        toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(6), 0, dp(6), 0);
        toolbar.addView(toolbarButton("‹", getString(R.string.detail_back_label), this::navigateBack));
        LinearLayout titleBlock = new LinearLayout(this);
        titleBlock.setOrientation(LinearLayout.VERTICAL);
        titleBlock.setGravity(Gravity.CENTER_VERTICAL);
        toolbarTitle = new TextView(this);
        toolbarTitle.setText(R.string.app_name);
        toolbarTitle.setTextSize(16);
        toolbarTitle.setTypeface(null, Typeface.BOLD);
        toolbarTitle.setSingleLine(true);
        toolbarTitle.setEllipsize(TextUtils.TruncateAt.END);
        titleBlock.addView(toolbarTitle);
        toolbarSubtitle = new TextView(this);
        toolbarSubtitle.setText(FORUM_HOST);
        toolbarSubtitle.setTextSize(11);
        titleBlock.addView(toolbarSubtitle);
        toolbar.addView(titleBlock, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        toolbar.addView(toolbarButton(getString(R.string.detail_share), getString(R.string.detail_share_label), () -> {
            if (detailWebView != null) shareUrl(toolbarTitle.getText().toString(), detailWebView.getUrl());
        }));
        toolbar.addView(toolbarButton("✕", getString(R.string.detail_close_label), this::closeDetail));
        detailPanel.addView(toolbar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(58)));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        detailPanel.addView(progress, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));
        FrameLayout content = new FrameLayout(this);
        detailPanel.addView(content, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        detailWebView = new PageWebView(this);
        content.addView(detailWebView, matchParent());
        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setPadding(dp(28), dp(28), dp(28), dp(28));
        TextView heading = new TextView(this);
        heading.setText(R.string.forum_unavailable);
        heading.setTextSize(22);
        heading.setGravity(Gravity.CENTER);
        errorPanel.addView(heading);
        errorText = new TextView(this);
        errorText.setGravity(Gravity.CENTER);
        errorText.setTextSize(15);
        LinearLayout.LayoutParams textParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        textParams.setMargins(0, dp(16), 0, dp(24));
        errorPanel.addView(errorText, textParams);
        Button retry = new Button(this);
        retry.setTag("primary");
        retry.setText(R.string.forum_reconnect);
        retry.setOnClickListener(v -> {
            String retryUrl = failedUrl;
            if (detailWebView != null && isDownloadUrl(retryUrl)) { errorPanel.setVisibility(View.GONE); detailWebView.loadUrl(retryUrl); }
        });
        errorPanel.addView(retry);
        errorPanel.setVisibility(View.GONE);
        content.addView(errorPanel, matchParent());
    }

    private Button toolbarButton(String text, String description, Runnable action) {
        Button button = new Button(this);
        button.setText(text);
        button.setTextSize(text.equals("‹") ? 30 : 13);
        button.setAllCaps(false);
        button.setContentDescription(description);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(dp(8), 0, dp(8), 0);
        button.setBackgroundColor(Color.TRANSPARENT);
        button.setLayoutParams(new LinearLayout.LayoutParams(text.length() > 1 ? dp(58) : dp(46), dp(48)));
        button.setOnClickListener(v -> action.run());
        return button;
    }

    // Zoom belongs to the media viewer, never to an entire browsing surface.
    private static void lockPageZoom(WebSettings settings) {
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setLoadWithOverviewMode(false);
    }

    @SuppressWarnings("deprecation")
    private void configureWebView(WebView view) {
        WebSettings settings = view.getSettings();
        // Required for the bundled React UI and provider-owned login flow. The
        // native bridge is installed on the local shell only, never on details.
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        // The picker grants access only to selected content URIs; filesystem URL access stays disabled.
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(true);
        settings.setGeolocationEnabled(false);
        settings.setSaveFormData(false);
        lockPageZoom(settings);
        settings.setUseWideViewPort(true);
        settings.setSafeBrowsingEnabled(true);
        if (Build.VERSION.SDK_INT >= 29) settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        settings.setUserAgentString(settings.getUserAgentString() + " OpenOriginAndroid/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
        view.setDownloadListener((url, userAgent, disposition, mime, length) -> requestDownload(view, url, userAgent, disposition, mime));
    }

    private static final int ALLOW_UPDATE_ALERTS = 4004;
    private boolean requestingAlertPermission;
    private boolean alertScheduleFailed;

    private String updateAlertStatus() {
        try {
            if (!UpdateAlerts.supported(this)) return "unsupported";
            if (requestingAlertPermission) return "asking";
            if (alertScheduleFailed) return "failed";
            if (!UpdateAlerts.enabled(this)) return "off";
            return UpdateAlerts.canNotify(this) ? "on" : "blocked";
        } catch (RuntimeException unavailable) { return "failed"; }
    }

    private void publishAlertStatus(String status) {
        if (appRouterReady && trustedMain()) {
            mainWebView.evaluateJavascript("window.dispatchEvent(new CustomEvent('openorigin:update-alerts',{detail:"
                    + JSONObject.quote(status) + "}))", null);
        }
    }

    private void changeUpdateAlerts(boolean wanted) {
        if (!trustedMain() || !hostResumed || !UpdateAlerts.supported(this) || requestingAlertPermission) return;
        try {
            alertScheduleFailed = !UpdateAlerts.setEnabled(this, wanted);
            if (wanted && !alertScheduleFailed && Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                       != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestingAlertPermission = true;
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, ALLOW_UPDATE_ALERTS);
                return;
            }
        } catch (RuntimeException unavailable) {
            requestingAlertPermission = false;
            alertScheduleFailed = true;
        }
        publishAlertStatus(updateAlertStatus());
    }

    private void refreshUpdateAlerts() {
        if (!UpdateAlerts.supported(this) || requestingAlertPermission) return;
        try {
            alertScheduleFailed = UpdateAlerts.enabled(this) && !UpdateAlerts.reconcile(this);
        } catch (RuntimeException unavailable) { alertScheduleFailed = true; }
        publishAlertStatus(updateAlertStatus());
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == ALLOW_UPDATE_ALERTS) {
            requestingAlertPermission = false;
            refreshUpdateAlerts();
        }
    }

    public final class NativeBridge {
        @JavascriptInterface public void setMediaSurface(float left, float top, float right, float bottom) {
            runOnUiThread(() -> {
                if (!isDestroyed() && hostResumed && !detailVisible && trustedMain()) {
                    mainWebView.setMediaSurface(left, top, right, bottom);
                }
            });
        }
        @JavascriptInterface public void downloadAppUpdate(String url, String sha256, long size) {
            runOnUiThread(() -> { if (trustedMain() && appUpdater != null) appUpdater.download(url, sha256, size); });
        }
        @JavascriptInterface public void cancelAppUpdate() {
            runOnUiThread(() -> { if (trustedMain() && appUpdater != null) appUpdater.cancel(); });
        }
        @JavascriptInterface public void installAppUpdate() {
            runOnUiThread(() -> { if (trustedMain() && appUpdater != null) appUpdater.install(MainActivity.this); });
        }
        @JavascriptInterface public String getUpdateAlerts() {
            AtomicReference<String> result = new AtomicReference<>("unsupported");
            CountDownLatch done = new CountDownLatch(1);
            runOnUiThread(() -> {
                try { if (trustedMain()) result.set(updateAlertStatus()); }
                finally { done.countDown(); }
            });
            try { done.await(1500, TimeUnit.MILLISECONDS); }
            catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            return result.get();
        }
        @JavascriptInterface public void setUpdateAlerts(boolean wanted) {
            runOnUiThread(() -> changeUpdateAlerts(wanted));
        }
        @JavascriptInterface public void openUpdateAlertSettings() {
            runOnUiThread(() -> {
                if (!hostResumed || !trustedMain() || !UpdateAlerts.supported(MainActivity.this)) return;
                try {
                    startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
                } catch (RuntimeException unavailable) {
                    try {
                        startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.parse("package:" + getPackageName())));
                    } catch (RuntimeException ignored) { publishAlertStatus("failed"); }
                }
            });
        }
        @JavascriptInterface public String getAppUpdateState() {
            AtomicReference<String> result = new AtomicReference<>(AppUpdater.unavailableState());
            CountDownLatch done = new CountDownLatch(1);
            runOnUiThread(() -> {
                try { if (trustedMain() && appUpdater != null) result.set(appUpdater.stateJson()); }
                finally { done.countDown(); }
            });
            try { done.await(1500, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            return result.get();
        }
        @JavascriptInterface public void openPage(String fullUrl) {
            if (isDownloadUrl(fullUrl)) runOnUiThread(() -> { if (trustedMain()) queueAppPath(fullUrl); });
        }
        @JavascriptInterface public void ready() {
            runOnUiThread(() -> {
                if (!trustedMain()) return;
                cancelStartupWatchdog();
                appRouterReady = true;
                if (appNavigationInFlight) appNavigationRetryRequested = true;
                else dispatchPendingAppPath();
            });
        }
        @JavascriptInterface public void share(String title, String fullUrl) {
            if (isShareUrl(fullUrl)) runOnUiThread(() -> { if (trustedMain()) shareUrl(title, fullUrl); });
        }
        @JavascriptInterface public void saveAccountCard(String uid, String requestId) {
            if (requestId == null || !requestId.matches("[a-f0-9]{32}")) return;
            int generation = mainDocumentGeneration;
            runOnUiThread(() -> beginAccountCard(uid, requestId, generation));
        }
        @JavascriptInterface public void download(String fullUrl, String fileName) {
            runOnUiThread(() -> {
                if (!trustedMain()) return;
                if (!isDownloadUrl(fullUrl)) { toast("附件链接无效，请重新加载帖子后重试"); return; }
                requestDownload(mainWebView, fullUrl, mainWebView.getSettings().getUserAgentString(), null, null, fileName);
            });
        }
        @JavascriptInterface public void beginGithub(String authorizeUrl) {
            if (!isGithubAuthorize(authorizeUrl)) return;
            runOnUiThread(() -> {
                if (!trustedMain()) return;
                githubOAuth = true;
                githubProviderVisited = false;
                toolbarTitle.setText(R.string.github_login);
                showDetailPanel();
                detailWebView.loadUrl(authorizeUrl);
            });
        }
        @JavascriptInterface public void setTheme(String value) {
            if (!"system".equals(value) && !"light".equals(value) && !"dark".equals(value)) return;
            runOnUiThread(() -> {
                if (!trustedMain()) return;
                theme = value;
                preferences.edit().putString("theme", value).apply();
                applyTheme();
            });
        }
    }
    private void publishUpdateState(String json) {
        if (!isDestroyed() && trustedMain()) mainWebView.evaluateJavascript("window.dispatchEvent(new CustomEvent('openorigin:update',{detail:" + json + "}))", null);
    }

    private final class MainClient extends RendererClient {
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && isLocalAsset(request.getUrl())) recoverMain(view, R.string.recovery_startup);
        }
        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && isLocalAsset(request.getUrl())) recoverMain(view, R.string.recovery_startup);
        }
        @Override public void onPageFinished(WebView view, String url) {
            if (isLocalAsset(Uri.parse(url))) notifyMainResume();
        }
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            if (view != mainWebView || retiring) return;
            ++mainDocumentGeneration;
            mainWebView.clearMediaSurface();
            appRouterReady = false;
            armStartupWatchdog();
            appNavigationInFlight = false;
            appNavigationRetryRequested = false;
            cancelBlobFor(view);
            if (!isLocalAsset(Uri.parse(url))) {
                view.stopLoading();
                routeFrom(view, Uri.parse(url), false);
                if (compatibilityPanel == null) view.loadUrl(APP_URL);
            }
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (request.isForMainFrame() && !isLocalAsset(uri)) return assetError(403, "Use in-app page viewer");
            if (!isLocalAsset(uri)) return null;
            if (!"GET".equals(request.getMethod())) return assetError(405, "Method Not Allowed");
            String path = uri.getPath().substring(APP_PREFIX.length());
            if (path.isEmpty()) path = "index.html";
            if (path.length() > 2048 || path.indexOf('\\') >= 0 || path.indexOf('\0') >= 0 || path.indexOf('%') >= 0) return assetError(403, "Forbidden");
            for (String segment : path.split("/")) if ("..".equals(segment) || ".".equals(segment)) return assetError(403, "Forbidden");
            try {
                InputStream stream = getAssets().open("app/" + path);
                Map<String, String> headers = new HashMap<>();
                headers.put("Content-Security-Policy", CSP);
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Cache-Control", "no-store");
                return new WebResourceResponse(mimeType(path), "UTF-8", 200, "OK", headers, stream);
            } catch (IOException ignored) { return assetError(404, "Not Found"); }
        }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return !isForum(request.getUrl().toString());
            if (isLocalAsset(request.getUrl())) return false;
            routeFrom(view, request.getUrl(), request.hasGesture());
            return true;
        }
        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) { handler.cancel(); }
    }

    private final class DetailClient extends RendererClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            // The site's OAuth start uses fetch(POST), which never reaches shouldOverrideUrlLoading.
            if (isForum(request.getUrl().toString()) && "/auth/github/start".equals(request.getUrl().getPath()) && "POST".equals(request.getMethod())) {
                githubProviderVisited = false;
                githubOAuth = true;
            }
            return null;
        }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!request.isForMainFrame()) return false;
            if (isSupportedBlob(uri.toString())) { requestDownload(view, uri.toString(), view.getSettings().getUserAgentString(), null, null); return true; }
            if (isForum(uri.toString()) && !isLocalAsset(uri)) {
                return false;
            }
            if (isOfficialMedia(uri)) return false;
            if (githubOAuth && isGithub(uri)) { githubProviderVisited = true; return false; }
            openExternal(uri, request.hasGesture());
            return true;
        }
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            if (view != detailWebView || retiring) return;
            ++detailDocumentGeneration;
            cancelBlobFor(view);
            if (githubOAuth && isGithub(Uri.parse(url))) githubProviderVisited = true;
            errorPanel.setVisibility(View.GONE);
            failedUrl = null;
            progress.setVisibility(View.VISIBLE);
            progress.setProgress(0);
            Uri location = Uri.parse(url);
            toolbarSubtitle.setText(isGithub(location) ? getString(R.string.github_authorization) : isOfficialMedia(location) ? "media.openorigin.link" : FORUM_HOST);
        }
        @Override public void onPageFinished(WebView view, String url) {
            if (view != detailWebView || retiring) return;
            progress.setVisibility(View.GONE);
            if (isForum(url)) {
                String path = Uri.parse(url).getPath();
                boolean returnedFromGithub = githubOAuth && (githubProviderVisited || (path.startsWith("/auth/github/") && !"/auth/github/start".equals(path)));
                if (returnedFromGithub) {
                    githubOAuth = false;
                    githubProviderVisited = false;
                }
                installForumCompatibility(view);
                CookieManager.getInstance().flush();
                if (returnedFromGithub) {
                    notifyMainResume();
                    String confirmSession = "(()=>{const account=document.querySelector('details.o-account,.o-account');"
                            + "const unfinished=/^\\/(login|register|setup|github|appeal|governance)(?:\\/|$)/.test(location.pathname);"
                            + "const error=Array.from(document.querySelectorAll('[role=alert],.alert-danger,.o-auth-error,form[data-github-form] output')).some(e=>e.getClientRects().length&&e.textContent.trim());"
                            + "return !!account&&!unfinished&&!error})()";
                    view.evaluateJavascript(confirmSession, signedIn -> {
                        if (view == detailWebView && "true".equals(signedIn) && detailVisible && url.equals(detailWebView.getUrl())) closeDetail();
                    });
                }
            }
        }
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (view == detailWebView && request.isForMainFrame()) showNetworkError(request.getUrl().toString(), "检查网络后重试。账号和论坛内容会保留。");
        }
        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            if (view == detailWebView) showNetworkError(error.getUrl(), "连接证书未通过验证。请稍后重试，或在浏览器中查看连接状态。");
        }
    }

    private final class BrowserChrome extends WebChromeClient {
        private final boolean main;
        BrowserChrome(boolean main) { this.main = main; }
        @Override public void onReceivedTitle(WebView view, String title) {
            if (!main && view == detailWebView && title != null && !title.isEmpty()) toolbarTitle.setText(title);
        }
        @Override public void onProgressChanged(WebView view, int newProgress) {
            if (!main && view == detailWebView) { progress.setProgress(newProgress); progress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE); }
        }
        @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message resultMsg) {
            if (!userGesture || retiring || mainWebView == null) return false;
            WebView popup = new WebView(MainActivity.this);
            lockPageZoom(popup.getSettings());
            popup.getSettings().setJavaScriptEnabled(false);
            popup.getSettings().setAllowFileAccess(false);
            popup.getSettings().setAllowContentAccess(false);
            popup.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            popups.add(popup);
            final int generation = documentGeneration(view);
            popup.setWebViewClient(new RendererClient() {
                private boolean routed;
                private void redirect(WebView source, String url) {
                    if (routed || "about:blank".equals(url)) return;
                    routed = true;
                    if (!popups.contains(source)) return;
                    WebView owner = main ? mainWebView : detailWebView;
                    if (owner != null && documentGeneration(owner) == generation) routeFrom(owner, Uri.parse(url), true);
                    source.stopLoading();
                    root.post(() -> releasePopup(source));
                }
                @Override public boolean shouldOverrideUrlLoading(WebView source, WebResourceRequest request) { redirect(source, request.getUrl().toString()); return true; }
                @Override public void onPageStarted(WebView source, String url, android.graphics.Bitmap favicon) { redirect(source, url); }
                @Override public void onReceivedSslError(WebView source, SslErrorHandler handler, SslError error) { handler.cancel(); releasePopup(source); }
            });
            ((WebView.WebViewTransport) resultMsg.obj).setWebView(popup);
            resultMsg.sendToTarget();
            return true;
        }
        @Override public void onCloseWindow(WebView window) { releasePopup(window); }
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (view != (main ? mainWebView : detailWebView) || pendingCard != null || !(main ? trustedMain() : isForum(view.getUrl()))) { callback.onReceiveValue(null); return true; }
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            fileChooserOwner = view;
            fileChooserGeneration = documentGeneration(view);
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            String[] types = acceptedMimeTypes(params.getAcceptTypes());
            String type = types.length == 1 ? types[0] : "*/*";
            pick.setType(type);
            if (types.length > 1) pick.putExtra(Intent.EXTRA_MIME_TYPES, types);
            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try { startActivityForResult(pick, PICK_FILE); }
            catch (ActivityNotFoundException ignored) { fileCallback.onReceiveValue(null); fileCallback = null; toast("未找到可用的文件选择器"); }
            return true;
        }
        private void showPageDialog(WebView view, AlertDialog.Builder builder) {
            if (retiring || isFinishing() || isDestroyed() || view != (main ? mainWebView : detailWebView)) return;
            AlertDialog dialog = builder.create();
            pageDialogs.put(dialog, view);
            dialog.setOnDismissListener(d -> pageDialogs.remove(dialog));
            dialog.show();
        }
        @Override public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
            showPageDialog(view, new AlertDialog.Builder(MainActivity.this).setTitle(R.string.app_name).setMessage(message)
                    .setPositiveButton(R.string.page_confirm, (d, w) -> result.confirm()).setOnCancelListener(d -> result.cancel()));
            return true;
        }
        @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            showPageDialog(view, new AlertDialog.Builder(MainActivity.this).setTitle(R.string.app_name).setMessage(message)
                    .setPositiveButton(R.string.page_confirm, (d, w) -> result.confirm()).setNegativeButton(R.string.page_cancel, (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel()));
            return true;
        }
        @Override public boolean onJsBeforeUnload(WebView view, String url, String message, JsResult result) {
            return onJsConfirm(view, url, getString(R.string.page_before_unload), result);
        }
        @Override public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
            EditText input = new EditText(MainActivity.this);
            input.setText(defaultValue);
            showPageDialog(view, new AlertDialog.Builder(MainActivity.this).setTitle(R.string.app_name).setMessage(message).setView(input)
                    .setPositiveButton(R.string.page_confirm, (d, w) -> result.confirm(input.getText().toString()))
                    .setNegativeButton(R.string.page_cancel, (d, w) -> result.cancel()).setOnCancelListener(d -> result.cancel()));
            return true;
        }
        @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) { callback.invoke(origin, false, false); }
        @Override public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullScreenVideo != null) { callback.onCustomViewHidden(); return; }
            fullScreenVideo = new FullscreenVideoLayout(MainActivity.this, view);
            videoCallback = callback;
            beforeVideoFlags = getWindow().getDecorView().getSystemUiVisibility();
            root.addView(fullScreenVideo, matchParent());
            if (Build.VERSION.SDK_INT >= 30) {
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) { controller.hide(WindowInsets.Type.systemBars()); controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); }
            } else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
        @Override public void onHideCustomView() { hideVideo(); }
    }

    private void routeFrom(WebView owner, Uri uri, boolean userGesture) {
        if (mainWebView == null || retiring || (owner != mainWebView && owner != detailWebView)) return;
        if (isSupportedBlob(uri.toString())) { requestDownload(owner, uri.toString(), owner.getSettings().getUserAgentString(), null, null); return; }
        if (owner == mainWebView && isDownloadUrl(uri.toString())) { queueAppPath(uri.toString()); return; }
        if (isOfficialMedia(uri)) { requestDownload(owner, uri.toString(), owner.getSettings().getUserAgentString(), null, null); return; }
        if (isDownloadUrl(uri.toString())) openDetail(uri.toString());
        else openExternal(uri, userGesture);
    }
    private void queueAppPath(String path) {
        if (!isDownloadUrl(path)) return;
        pendingAppPath = path;
        dispatchPendingAppPath();
    }
    private void dispatchPendingAppPath() {
        if (pendingAppPath == null || !appRouterReady || appNavigationInFlight || !trustedMain()) return;
        final String destination = pendingAppPath;
        if (isOfficialMedia(Uri.parse(destination))) {
            pendingAppPath = null;
            requestDownload(mainWebView, destination, mainWebView.getSettings().getUserAgentString(), null, null);
            return;
        }
        final int generation = mainDocumentGeneration;
        appNavigationInFlight = true;
        appNavigationRetryRequested = false;
        String script = "(()=>{const event=new CustomEvent('openorigin:navigate',{detail:{path:" + JSONObject.quote(destination) + "},cancelable:true});return !window.dispatchEvent(event)})()";
        mainWebView.evaluateJavascript(script, handled -> {
            if (generation != mainDocumentGeneration || isDestroyed()) return;
            appNavigationInFlight = false;
            boolean retry = appNavigationRetryRequested;
            appNavigationRetryRequested = false;
            if ("true".equals(handled) && destination.equals(pendingAppPath)) pendingAppPath = null;
            if (pendingAppPath != null && (retry || !destination.equals(pendingAppPath))) dispatchPendingAppPath();
        });
    }
    private boolean trustedMain() { String url = mainWebView == null || retiring ? null : mainWebView.getUrl(); return url != null && isLocalAsset(Uri.parse(url)); }
    private int documentGeneration(WebView view) { return view == mainWebView ? mainDocumentGeneration : detailDocumentGeneration; }
    private void installForumCompatibility(WebView view) {
        if (!isForum(view.getUrl()) || isLocalAsset(Uri.parse(view.getUrl()))) return;
        String bootstrap = "(()=>{let s=document.getElementById('openorigin-android-material');if(!s){s=document.createElement('style');s.id='openorigin-android-material';(document.head||document.documentElement).appendChild(s);}s.textContent="
                + JSONObject.quote(forumCss) + ";})()";
        view.evaluateJavascript(bootstrap + ";" + forumMobileScript + ";window.__openOriginMobile&&window.__openOriginMobile.applyTheme(" + JSONObject.quote(theme) + ")", null);
    }
    private static String[] acceptedMimeTypes(String[] accepted) {
        List<String> types = new ArrayList<>();
        if (accepted != null) for (String group : accepted) if (group != null) for (String raw : group.split(",")) {
            String type = raw.trim().toLowerCase(Locale.ROOT);
            if ("*/*".equals(type)) return new String[]{"*/*"};
            if (type.startsWith(".")) type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
            if (type != null && type.matches("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+*-]+") && !types.contains(type)) types.add(type);
        }
        return types.isEmpty() ? new String[]{"*/*"} : types.toArray(new String[0]);
    }
    private void openDetail(String url) {
        if (!isDownloadUrl(url)) return;
        githubOAuth = false;
        githubProviderVisited = false;
        toolbarTitle.setText(R.string.app_name);
        showDetailPanel();
        detailWebView.loadUrl(url);
    }
    private void showDetailPanel() {
        if (detailWebView == null) {
            // Only create a replacement when the user opens another detail page.
            detailWebView = new PageWebView(this);
            ((FrameLayout) errorPanel.getParent()).addView(detailWebView, 0, matchParent());
            configureWebView(detailWebView);
            detailWebView.setWebViewClient(new DetailClient());
            detailWebView.setWebChromeClient(new BrowserChrome(false));
            applyTheme();
        }
        boolean entering = !detailVisible || detailClosing;
        ++detailMotionGeneration;
        detailPanel.animate().cancel();
        detailClosing = false;
        detailVisible = true;
        notifyMainResume();
        detailPanel.setVisibility(View.VISIBLE);
        detailPanel.bringToFront();
        detailPanel.setAlpha(entering ? 0f : 1f);
        detailPanel.setTranslationX(entering ? getResources().getDisplayMetrics().widthPixels : 0f);
        if (entering) detailPanel.animate().translationX(0f).alpha(1f).setDuration(300)
                .setInterpolator(new PathInterpolator(0.4f, 0f, 0.2f, 1f)).withEndAction(null).start();
    }
    private void closeDetail() {
        if (!detailVisible || detailClosing) return;
        hideVideo();
        detailClosing = true;
        int generation = ++detailMotionGeneration;
        githubOAuth = false;
        githubProviderVisited = false;
        detailWebView.stopLoading();
        CookieManager.getInstance().flush();
        detailPanel.animate().cancel();
        detailPanel.animate().translationX(getResources().getDisplayMetrics().widthPixels).alpha(0f).setDuration(300)
                .setInterpolator(new PathInterpolator(0.4f, 0f, 0.2f, 1f)).withEndAction(() -> {
                    if (generation != detailMotionGeneration) return;
                    detailVisible = false;
                    detailClosing = false;
                    detailPanel.setVisibility(View.GONE);
                    detailPanel.setTranslationX(0f);
                    detailPanel.setAlpha(1f);
                    notifyMainResume();
                }).start();
    }
    private void notifyMainResume() {
        if (mainWebView == null || isDestroyed()) return;
        boolean active = hostResumed && !detailVisible;
        if (!active) mainWebView.clearMediaSurface();
        String event = active ? "openorigin:resume" : "openorigin:pause";
        mainWebView.evaluateJavascript("window.__openoriginNativeActive=" + active + ";window.dispatchEvent(new Event('" + event + "'))", null);
    }
    private void navigateBack() {
        if (fullScreenVideo != null) { hideVideo(); return; }
        if (detailVisible) {
            if (detailWebView.canGoBack()) { errorPanel.setVisibility(View.GONE); detailWebView.goBack(); }
            else closeDetail();
        } else if (mainWebView != null) mainWebView.evaluateJavascript("window.dispatchEvent(new Event('openorigin:back'))", null);
    }
    private void registerSystemBackCallback() {
        if (Build.VERSION.SDK_INT >= 33) {
            unregisterSystemBack = Api33BackNavigation.register(this, this::handleSystemBack);
        }
    }
    private static final class Api33BackNavigation {
        static Runnable register(Activity activity, Runnable onBack) {
            if (Build.VERSION.SDK_INT < 33) return null;
            android.window.OnBackInvokedDispatcher dispatcher = activity.getOnBackInvokedDispatcher();
            android.window.OnBackInvokedCallback callback = onBack::run;
            dispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            return () -> {
                if (Build.VERSION.SDK_INT >= 33) dispatcher.unregisterOnBackInvokedCallback(callback);
            };
        }
    }
    @Override public void onBackPressed() { handleSystemBack(); }
    private void handleSystemBack() {
        if (retiring || systemBackInFlight || isFinishing() || isDestroyed()) return;
        if (mainWebView == null || compatibilityPanel != null) { finish(); return; }
        if (detailVisible || fullScreenVideo != null) navigateBack();
        else {
            systemBackInFlight = true;
            mainWebView.evaluateJavascript("(()=>{const e=new Event('openorigin:back',{cancelable:true});return !window.dispatchEvent(e)})()", handled -> {
                systemBackInFlight = false;
                if (mainWebView == null || retiring) return;
                if (!"true".equals(handled) && !isFinishing() && !isDestroyed()) MainActivity.super.onBackPressed();
            });
        }
    }
    private void hideVideo() {
        if (fullScreenVideo == null) return;
        FullscreenVideoLayout container = fullScreenVideo;
        fullScreenVideo = null;
        container.releasePlayer();
        root.removeView(container);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) controller.show(WindowInsets.Type.systemBars());
        } else getWindow().getDecorView().setSystemUiVisibility(beforeVideoFlags);
        WebChromeClient.CustomViewCallback callback = videoCallback;
        videoCallback = null;
        if (callback != null) callback.onCustomViewHidden();
    }
    private void openExternal(Uri uri, boolean userGesture) {
        String scheme = uri.getScheme();
        boolean web = "https".equalsIgnoreCase(scheme) && uri.getHost() != null && uri.getUserInfo() == null;
        boolean contact = userGesture && ("mailto".equalsIgnoreCase(scheme) || "tel".equalsIgnoreCase(scheme));
        if (!web && !contact) { toast("此链接类型暂不支持"); return; }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            if (isForum(uri.toString())) {
                Intent chooser = Intent.createChooser(intent, "选择浏览器");
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[]{new ComponentName(this, MainActivity.class)});
                startActivity(chooser);
            } else startActivity(intent);
        } catch (ActivityNotFoundException ignored) { toast("未找到可打开此链接的应用"); }
    }
    private void shareUrl(String title, String url) {
        if (!isShareUrl(url) || isLocalAsset(Uri.parse(url))) return;
        Intent intent = new Intent(Intent.ACTION_SEND);
        intent.setType("text/plain");
        String safeTitle = title == null ? "openorigin" : title.replaceAll("[\\r\\n\\p{Cntrl}]", " ");
        if (safeTitle.length() > 160) safeTitle = safeTitle.substring(0, 160);
        intent.putExtra(Intent.EXTRA_SUBJECT, safeTitle);
        intent.putExtra(Intent.EXTRA_TEXT, safeTitle + "\n" + url);
        try { startActivity(Intent.createChooser(intent, "分享 openorigin")); }
        catch (ActivityNotFoundException ignored) { toast("未找到可用的分享应用"); }
    }
    private void showNetworkError(String url, String message) {
        runOnUiThread(() -> {
            failedUrl = isDownloadUrl(url) ? url : "https://openorigin.link/";
            errorText.setText(message);
            errorPanel.setVisibility(View.VISIBLE);
            progress.setVisibility(View.GONE);
        });
    }

    private void requestDownload(WebView owner, String url, String userAgent, String disposition, String mime) {
        requestDownload(owner, url, userAgent, disposition, mime, null);
    }
    private static final class AccountCard {
        final String uid;
        final String requestId;
        final int generation;

        AccountCard(String uid, String requestId, int generation) {
            this.uid = uid;
            this.requestId = requestId;
            this.generation = generation;
        }
    }

    private boolean currentCardPage(AccountCard card) {
        return !isFinishing() && !isDestroyed() && card.generation == mainDocumentGeneration && trustedMain();
    }

    private void finishAccountCard(AccountCard card, String status) {
        if (pendingCard == card) pendingCard = null;
        if (!currentCardPage(card)) return;
        mainWebView.evaluateJavascript("window.dispatchEvent(new CustomEvent('openorigin:account-card',{detail:{requestId:"
                + JSONObject.quote(card.requestId) + ",status:" + JSONObject.quote(status) + "}}))", null);
    }

    private void beginAccountCard(String uid, String requestId, int generation) {
        AccountCard card = new AccountCard(uid, requestId, generation);
        if (!currentCardPage(card)) return;
        if (uid == null || !uid.matches("[0-9]{6,10}")) { finishAccountCard(card, "failed"); return; }
        if (!hostResumed || detailVisible || pendingCard != null || pendingDownload != null || activeBlob != null || fileCallback != null) {
            finishAccountCard(card, "busy");
            return;
        }
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        create.addCategory(Intent.CATEGORY_OPENABLE);
        create.setType("text/plain");
        create.putExtra(Intent.EXTRA_TITLE, "openorigin-uid-" + uid + ".txt");
        pendingCard = card;
        try { startActivityForResult(create, SAVE_ACCOUNT_CARD); }
        catch (RuntimeException unavailable) { finishAccountCard(card, "failed"); }
    }

    private void saveAccountCardResult(int resultCode, Intent data) {
        AccountCard card = pendingCard;
        if (card == null) return;
        if (!currentCardPage(card)) { pendingCard = null; return; }
        if (resultCode == RESULT_CANCELED) { finishAccountCard(card, "cancelled"); return; }
        Uri destination = data == null ? null : data.getData();
        if (resultCode != RESULT_OK || destination == null || !"content".equalsIgnoreCase(destination.getScheme())) {
            finishAccountCard(card, "failed");
            return;
        }
        // Only export the public UID template, never a caller-supplied filename or payload.
        downloads.execute(() -> {
            if (card.generation != mainDocumentGeneration) {
                runOnUiThread(() -> finishAccountCard(card, "failed"));
                return;
            }
            String content = "openorigin / O站\n登录网站：https://openorigin.link/login\n登录 UID：" + card.uid
                    + "\n昵称不用于登录。\n此文件不包含密码，请独立妥善保管密码。\n";
            try (OutputStream stream = getContentResolver().openOutputStream(destination, "w")) {
                if (stream == null) throw new IOException("No output stream");
                stream.write(content.getBytes(StandardCharsets.UTF_8));
            } catch (IOException | RuntimeException failed) {
                runOnUiThread(() -> finishAccountCard(card, "failed"));
                return;
            }
            // A provider can report errors on close. Acknowledge only after close succeeds.
            runOnUiThread(() -> finishAccountCard(card, "saved"));
        });
    }

    private static String safeDownloadFilename(String value) {
        String filename = value == null ? "" : value.trim().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}\\p{Cf}]", "_");
        int count = filename.codePointCount(0, filename.length());
        if (count > 180) filename = filename.substring(filename.offsetByCodePoints(0, count - 180));
        filename = filename.replaceFirst("^\\.+", "").replaceFirst("[. ]+$", "");
        return filename.isEmpty() ? "openorigin-download" : filename;
    }
    private void requestDownload(WebView owner, String url, String userAgent, String disposition, String mime, String suggestedName) {
        if (retiring || mainWebView == null || (owner != mainWebView && owner != detailWebView)) return;
        boolean blob = isSupportedBlob(url);
        if ((!blob && !isDownloadUrl(url)) || !(owner == mainWebView ? trustedMain() : isDownloadUrl(owner.getUrl()))) { toast("附件链接不受支持，请重新加载帖子后重试"); return; }
        if (pendingCard != null || pendingDownload != null || activeBlob != null) { toast("请先完成当前文件的保存"); return; }
        String filename = safeDownloadFilename(suggestedName == null || suggestedName.trim().isEmpty() ? URLUtil.guessFileName(url, disposition, mime) : suggestedName);
        pendingDownload = new Download(url, userAgent, blob ? owner : null, documentGeneration(owner));
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime != null && mime.contains("/") ? mime : "application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, filename);
        try { startActivityForResult(intent, SAVE_FILE); }
        catch (ActivityNotFoundException ignored) { pendingDownload = null; toast("未找到可用的文件保存位置"); }
    }
    private final class Download {
        final String url;
        final String userAgent;
        final WebView blobOwner;
        final int documentGeneration;
        Download(String url, String userAgent, WebView blobOwner, int documentGeneration) { this.url = url; this.userAgent = userAgent; this.blobOwner = blobOwner; this.documentGeneration = documentGeneration; }
        void saveTo(Uri destination) {
            if (!"content".equalsIgnoreCase(destination.getScheme())) { toast("文件保存位置无效，请重新选择"); return; }
            if (blobOwner != null) {
                if (documentGeneration(blobOwner) != documentGeneration) { toast("页面已变化，请重新下载该文件"); return; }
                activeBlob = new BlobTransfer(blobOwner, url, destination, documentGeneration);
                activeBlob.start();
                return;
            }
            toast("正在下载附件…");
            downloads.execute(() -> {
                HttpURLConnection connection = null;
                try {
                    String current = url;
                    for (int redirects = 0; redirects <= 5; redirects++) {
                        if (!isDownloadUrl(current)) throw new IOException("Unapproved download origin");
                        connection = (HttpURLConnection) new URL(current).openConnection();
                        connection.setConnectTimeout(15000);
                        connection.setReadTimeout(30000);
                        connection.setInstanceFollowRedirects(false);
                        connection.setRequestProperty("User-Agent", userAgent == null ? "OpenOriginAndroid/" + BuildConfig.VERSION_NAME : userAgent);
                        String cookies = CookieManager.getInstance().getCookie(current);
                        if (cookies != null) connection.setRequestProperty("Cookie", cookies);
                        connection.setRequestProperty("Referer", "https://openorigin.link/");
                        int status = connection.getResponseCode();
                        if (status >= 300 && status < 400) {
                            String location = connection.getHeaderField("Location");
                            if (location == null || redirects == 5) throw new IOException("Invalid redirect");
                            String next = new URL(new URL(current), location).toString();
                            connection.disconnect();
                            connection = null;
                            current = next;
                            continue;
                        }
                        if (status == 401 || status == 403) throw new DownloadPageException();
                        if (status < 200 || status >= 300) throw new IOException("HTTP " + status);
                        String contentType = connection.getContentType();
                        String mitigation = connection.getHeaderField("cf-mitigated");
                        if (isDownloadInterstitial(current, contentType, mitigation, "")) throw new DownloadPageException();
                        try (InputStream source = connection.getInputStream()) {
                            byte[] buffer = new byte[65536];
                            int headSize = 0;
                            while (headSize < buffer.length) {
                                if (Thread.currentThread().isInterrupted()) throw new IOException("Interrupted");
                                int size = source.read(buffer, headSize, buffer.length - headSize);
                                if (size < 0) break;
                                if (size == 0) {
                                    int next = source.read();
                                    if (next < 0) break;
                                    buffer[headSize++] = (byte) next;
                                } else headSize += size;
                            }
                            String head = new String(buffer, 0, headSize, StandardCharsets.UTF_8);
                            if (isDownloadInterstitial(current, contentType, mitigation, head)) throw new DownloadPageException();
                            try (OutputStream output = getContentResolver().openOutputStream(destination, "wt")) {
                                if (output == null) throw new IOException("Save destination unavailable");
                                output.write(buffer, 0, headSize);
                                int size;
                                long received = headSize;
                                while ((size = source.read(buffer)) != -1) {
                                    if (Thread.currentThread().isInterrupted()) throw new IOException("Interrupted");
                                    output.write(buffer, 0, size);
                                    received += size;
                                }
                                long expected = connection.getContentLengthLong();
                                if (expected >= 0 && received != expected) throw new IOException("Incomplete response");
                            }
                        }
                        toast("附件已保存");
                        return;
                    }
                } catch (DownloadPageException ignored) {
                    toast("附件需要登录、权限或访问验证，请回到论坛处理后重试。" + cleanupFailedDownload(destination));
                } catch (IOException | RuntimeException ignored) {
                    toast("下载未完成，请检查网络后重试。" + cleanupFailedDownload(destination));
                }
                finally { if (connection != null) connection.disconnect(); }
            });
        }
    }
    private static final class DownloadPageException extends IOException { }
    private static boolean isDownloadInterstitial(String url, String contentType, String mitigation, String prefix) {
        String path = URI.create(url).getPath();
        path = path == null ? "" : path.toLowerCase(Locale.ROOT);
        if (path.equals("/login") || path.startsWith("/login/") || path.equals("/register") || path.startsWith("/register/")) return true;
        if ("challenge".equalsIgnoreCase(mitigation == null ? "" : mitigation.trim())) return true;
        String html = prefix.toLowerCase(Locale.ROOT);
        String type = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
        if (!(type.contains("text/html") || type.contains("application/xhtml+xml") || html.contains("<html") || html.contains("<!doctype html"))) return false;
        // Match known interstitial identities; ordinary downloadable HTML remains valid.
        boolean forumAuth = html.matches("(?s).*<body\\b[^>]*\\bdata-page\\s*=\\s*[\"']?(?:login|register)(?:[\"'\\s>]).*")
                || (html.contains("data-auth-form") && html.matches("(?s).*<form\\b[^>]*\\baction\\s*=\\s*[\"']?(?:https://openorigin\\.link)?/actions/(?:login|register)(?:[?\"'\\s>]).*"));
        boolean cloudflare = html.contains("/cdn-cgi/challenge-platform/") && (html.contains("_cf_chl_opt") || html.contains("cf-chl-"));
        boolean challengeForm = html.contains("just a moment") && html.matches("(?s).*\\bid\\s*=\\s*[\"']challenge-(?:running|form)[\"'].*");
        boolean browserCheck = html.contains("checking your browser") && html.contains("cf-browser-verification");
        return forumAuth || cloudflare || challengeForm || browserCheck;
    }
    private String cleanupFailedDownload(Uri destination) {
        try {
            if (DocumentsContract.isDocumentUri(this, destination) && DocumentsContract.deleteDocument(getContentResolver(), destination)) return "";
        } catch (Exception ignored) { }
        try { if (getContentResolver().delete(destination, null, null) > 0) return ""; }
        catch (RuntimeException ignored) { }
        try (OutputStream output = getContentResolver().openOutputStream(destination, "wt")) {
            if (output != null) return "保存位置不允许删除，已清空失败文件。";
        } catch (IOException | RuntimeException ignored) { }
        return "保存位置未能清理，请删除失败文件后重试。";
    }
    private void cancelBlobFor(WebView owner) { if (activeBlob != null && activeBlob.owner == owner) activeBlob.cancel(true); }
    private final class BlobTransfer {
        final WebView owner;
        final String url;
        final Uri destination;
        final int generation;
        final String id = UUID.randomUUID().toString();
        volatile boolean active = true;
        OutputStream output;
        WebMessagePort nativePort;
        WebMessagePort pagePort;
        long expected = -1;
        long received;
        int nextIndex;
        boolean writing;
        long lastProgress = SystemClock.uptimeMillis();
        final Runnable timeout = new Runnable() {
            @Override public void run() {
                if (!active) return;
                if (SystemClock.uptimeMillis() - lastProgress > 30000) cancel(true);
                else root.postDelayed(this, 5000);
            }
        };
        BlobTransfer(WebView owner, String url, Uri destination, int generation) { this.owner = owner; this.url = url; this.destination = destination; this.generation = generation; }
        boolean validOwner() {
            if (isDestroyed() || documentGeneration(owner) != generation || owner.getUrl() == null) return false;
            Uri current = Uri.parse(owner.getUrl());
            Uri blob = Uri.parse(url.substring(5));
            return (owner == mainWebView ? trustedMain() : isDownloadUrl(owner.getUrl())) && current.getHost() != null && current.getHost().equalsIgnoreCase(blob.getHost());
        }
        void start() {
            if (!validOwner()) { cancel(true); return; }
            toast("正在保存页面生成的文件…");
            downloads.execute(() -> {
                try {
                    output = getContentResolver().openOutputStream(destination, "wt");
                    if (output == null) throw new IOException("No output stream");
                    runOnUiThread(this::connect);
                } catch (IOException | RuntimeException ignored) { runOnUiThread(() -> cancel(true)); }
            });
        }
        void connect() {
            if (!active || !validOwner() || forumMobileScript.isEmpty()) { cancel(true); return; }
            owner.evaluateJavascript(forumMobileScript, ignored -> {
                if (!active || !validOwner()) { cancel(true); return; }
                try {
                    WebMessagePort[] ports = owner.createWebMessageChannel();
                    nativePort = ports[0]; pagePort = ports[1];
                    nativePort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                        @Override public void onMessage(WebMessagePort port, WebMessage message) { receive(message.getData()); }
                    });
                    JSONObject request = new JSONObject().put("type", "openorigin:blob-download").put("id", id).put("url", url).put("limit", MAX_BLOB_BYTES);
                    Uri current = Uri.parse(owner.getUrl());
                    Uri origin = Uri.parse("https://" + current.getHost());
                    owner.postWebMessage(new WebMessage(request.toString(), new WebMessagePort[]{pagePort}), origin);
                    root.postDelayed(timeout, 5000);
                } catch (Exception failure) { cancel(true); }
            });
        }
        void acknowledge(String type, int index) {
            if (!active || nativePort == null) return;
            try { nativePort.postMessage(new WebMessage(new JSONObject().put("type", type).put("index", index).toString())); }
            catch (Exception ignored) { cancel(true); }
        }
        void receive(String text) {
            if (!active) return;
            if (!validOwner() || text == null || text.length() > 65536) { cancel(true); return; }
            try {
                JSONObject message = new JSONObject(text);
                if (!id.equals(message.optString("id"))) { cancel(true); return; }
                lastProgress = SystemClock.uptimeMillis();
                String type = message.optString("type");
                if ("begin".equals(type)) {
                    long size = message.getLong("size");
                    if (expected != -1 || size < 0 || size > MAX_BLOB_BYTES) { cancel(true); return; }
                    expected = size;
                    acknowledge("ready", -1);
                } else if ("chunk".equals(type)) {
                    int index = message.getInt("index");
                    if (expected < 0 || writing || index != nextIndex) { cancel(true); return; }
                    byte[] bytes = Base64.decode(message.getString("data"), Base64.NO_WRAP);
                    if (bytes.length > 32768 || received + bytes.length > expected) { cancel(true); return; }
                    writing = true;
                    downloads.execute(() -> {
                        try {
                            if (!active) return;
                            output.write(bytes);
                            runOnUiThread(() -> { if (active) { received += bytes.length; nextIndex++; writing = false; acknowledge("ack", index); } });
                        } catch (IOException | RuntimeException ignored) { runOnUiThread(() -> cancel(true)); }
                    });
                } else if ("end".equals(type) && !writing && expected >= 0 && received == expected) {
                    active = false;
                    releasePorts();
                    activeBlob = null;
                    downloads.execute(() -> { try { output.close(); toast("文件已保存"); } catch (IOException ignored) { toast("保存未完成，请重试"); } });
                } else cancel(true);
            } catch (Exception ignored) { cancel(true); }
        }
        void releasePorts() {
            root.removeCallbacks(timeout);
            if (nativePort != null) { try { nativePort.close(); } catch (RuntimeException ignored) { } }
            if (pagePort != null) { try { pagePort.close(); } catch (RuntimeException ignored) { } }
        }
        void cancel(boolean inform) {
            if (!active) return;
            active = false;
            releasePorts();
            if (activeBlob == this) activeBlob = null;
            downloads.execute(() -> { if (output != null) try { output.close(); } catch (IOException ignored) { } });
            if (inform) toast("文件未保存完成，请重试；页面生成文件最多支持256 MB，保存位置可能存在未完整文件。");
        }
    }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == AppUpdater.INSTALL_REQUEST) { if (appUpdater != null) appUpdater.onInstallResult(); return; }
        if (requestCode == SAVE_ACCOUNT_CARD) { saveAccountCardResult(resultCode, data); return; }
        if (requestCode == PICK_FILE) {
            if (fileCallback == null) return;
            Uri[] selected = null;
            if (resultCode == RESULT_OK && data != null && fileChooserOwner != null && documentGeneration(fileChooserOwner) == fileChooserGeneration) {
                ClipData clip = data.getClipData();
                List<Uri> uris = new ArrayList<>();
                if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri uri = clip.getItemAt(i).getUri();
                    if (uri != null && "content".equalsIgnoreCase(uri.getScheme())) uris.add(uri);
                }
                else if (data.getData() != null && "content".equalsIgnoreCase(data.getData().getScheme())) uris.add(data.getData());
                if (!uris.isEmpty()) selected = uris.toArray(new Uri[0]);
            }
            fileCallback.onReceiveValue(selected);
            fileCallback = null;
            fileChooserOwner = null;
        } else if (requestCode == SAVE_FILE) {
            Download download = pendingDownload;
            pendingDownload = null;
            if (download != null && resultCode == RESULT_OK && data != null && data.getData() != null) download.saveTo(data.getData());
        }
    }

    @SuppressWarnings("deprecation")
    private void applyTheme() {
        boolean dark = "dark".equals(theme) || ("system".equals(theme) && (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        int background = Color.parseColor(dark ? "#101010" : "#F2F2F6");
        int surface = Color.parseColor(dark ? "#1C1C1E" : "#FFFFFF");
        int text = Color.parseColor(dark ? "#CCFFFFFF" : "#DE000000");
        int secondary = Color.parseColor(dark ? "#B3FFFFFF" : "#8A000000");
        int accent = Color.parseColor(dark ? "#2A67B5" : "#005DD1");
        root.setBackgroundColor(background);
        root.setStatusBarSurfaceColor(surface);
        if (mainWebView != null) mainWebView.setBackgroundColor(background);
        if (detailWebView != null) detailWebView.setBackgroundColor(surface);
        if (recoveryContent != null) {
            for (int i = 0; i < recoveryContent.getChildCount(); i++) {
                View child = recoveryContent.getChildAt(i);
                if (child instanceof Button) styleActionButton((Button) child, dark, text);
                else if (child instanceof TextView) ((TextView) child).setTextColor(text);
            }
        }
        toolbar.setBackgroundColor(surface);
        errorPanel.setBackgroundColor(background);
        if (compatibilityPanel != null) {
            compatibilityPanel.setBackgroundColor(background);
            for (int i = 0; i < compatibilityPanel.getChildCount(); i++) {
                View child = compatibilityPanel.getChildAt(i);
                if (child instanceof TextView) ((TextView) child).setTextColor(text);
                if (child instanceof Button) styleActionButton((Button) child, dark, text);
            }
        }
        toolbarTitle.setTextColor(text);
        toolbarSubtitle.setTextColor(secondary);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(accent));
        for (int i = 0; i < toolbar.getChildCount(); i++) if (toolbar.getChildAt(i) instanceof Button) ((Button) toolbar.getChildAt(i)).setTextColor(text);
        for (int i = 0; i < errorPanel.getChildCount(); i++) {
            View child = errorPanel.getChildAt(i);
            if (child instanceof TextView) ((TextView) child).setTextColor(text);
            if (child instanceof Button) styleActionButton((Button) child, dark, text);
        }
        getWindow().setStatusBarColor(surface);
        getWindow().setNavigationBarColor(surface);
        int flags = getWindow().getDecorView().getSystemUiVisibility();
        flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (!dark) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        getWindow().getDecorView().setSystemUiVisibility(flags);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int appearance = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(dark ? 0 : appearance, appearance);
            }
        }
        if (mainWebView != null && detailWebView != null && isForum(detailWebView.getUrl())) installForumCompatibility(detailWebView);
    }
    private void styleActionButton(Button button, boolean dark, int textColor) {
        GradientDrawable background = new GradientDrawable();
        boolean primary = "primary".equals(button.getTag());
        background.setColor(Color.parseColor(primary ? (dark ? "#2A67B5" : "#005DD1") : (dark ? "#3A3A3C" : "#E5E5EA")));
        background.setCornerRadius(dp(24));
        button.setBackground(background);
        button.setTextColor(primary ? Color.WHITE : textColor);
        button.setMinHeight(dp(48));
        button.setPadding(dp(20), dp(10), dp(20), dp(10));
    }
    @Override public void onConfigurationChanged(Configuration configuration) { super.onConfigurationChanged(configuration); if ("system".equals(theme)) applyTheme(); }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); handleIntent(intent); }
    private void handleIntent(Intent intent) {
        if (intent != null && UpdateAlerts.ACTION_OPEN.equals(intent.getAction()) && UpdateAlerts.supported(this)) {
            // No URL, filename or download parameters are accepted from the notification.
            setIntent(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN));
            queueAppPath("https://openorigin.link/__openorigin_app__/about#release-notice");
            return;
        }
        if (intent != null && intent.getData() != null && isDownloadUrl(intent.getData().toString())) queueAppPath(intent.getData().toString());
    }
    @Override protected void onPause() {
        hostResumed = false;
        cancelStartupWatchdog();
        if (mainWebView != null) mainWebView.clearMediaSurface();
        if (mainWebView != null) mainWebView.evaluateJavascript("window.__openoriginNativeActive=false;window.dispatchEvent(new Event('openorigin:pause'))", null);
        if (appUpdater != null) appUpdater.onHostPause(); CookieManager.getInstance().flush(); super.onPause();
    }
    @Override protected void onResume() {
        super.onResume(); hostResumed = true; if (appUpdater != null) appUpdater.onHostResume();
        refreshUpdateAlerts();
        armStartupWatchdog();
        if (mainWebView != null) notifyMainResume();
    }
    @Override protected void onDestroy() {
        retiring = true;
        cancelStartupWatchdog();
        ++mainDocumentGeneration;
        pendingCard = null;
        if (unregisterSystemBack != null) { unregisterSystemBack.run(); unregisterSystemBack = null; }
        if (appUpdater != null) { appUpdater.release(updateListener); appUpdater = null; }
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        hideVideo();
        if (activeBlob != null) activeBlob.cancel(false);
        ++detailMotionGeneration;
        detailPanel.animate().cancel();
        for (WebView popup : new ArrayList<>(popups)) releasePopup(popup);
        if (mainWebView != null) mainWebView.removeJavascriptInterface("OpenOriginAndroid");
        WebView oldMain = mainWebView, oldDetail = detailWebView;
        mainWebView = null;
        detailWebView = null;
        disposeWebView(oldMain);
        disposeWebView(oldDetail);
        downloads.shutdown();
        super.onDestroy();
    }

    private static boolean isForum(String url) {
        if (url == null || url.length() > 8192) return false;
        try {
            Uri uri = Uri.parse(url);
            return "https".equalsIgnoreCase(uri.getScheme()) && FORUM_HOST.equalsIgnoreCase(uri.getHost())
                    && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
        } catch (RuntimeException ignored) { return false; }
    }
    private static boolean isShareUrl(String url) { return isForum(url) || AppUpdater.Policy.repositoryShareUrl(url, BuildConfig.UPDATE_REPOSITORY); }
    private static boolean isLocalAsset(Uri uri) { return uri != null && isForum(uri.toString()) && uri.getPath() != null && uri.getPath().startsWith(APP_PREFIX); }
    private static boolean isGithub(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme()) && "github.com".equalsIgnoreCase(uri.getHost())
                && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }
    private static boolean isGithubAuthorize(String url) {
        if (url == null || url.length() > 8192) return false;
        try {
            Uri uri = Uri.parse(url);
            if (!isGithub(uri) || !"/login/oauth/authorize".equals(uri.getPath()) || uri.getFragment() != null) return false;
            String redirect = uri.getQueryParameter("redirect_uri");
            return redirect == null || (isForum(redirect) && Uri.parse(redirect).getPath().startsWith("/auth/github/"));
        } catch (RuntimeException ignored) { return false; }
    }
    private static boolean isDownloadUrl(String url) {
        if (isForum(url)) return !isLocalAsset(Uri.parse(url));
        if (url == null || url.length() > 8192) return false;
        try {
            return isOfficialMedia(Uri.parse(url));
        } catch (RuntimeException ignored) { return false; }
    }
    private static boolean isOfficialMedia(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme()) && "media.openorigin.link".equalsIgnoreCase(uri.getHost())
                && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }
    private static boolean isSupportedBlob(String url) {
        return url != null && url.startsWith("blob:") && isDownloadUrl(url.substring(5));
    }
    private static String mimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }
    private static WebResourceResponse assetError(int code, String reason) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", CSP);
        headers.put("X-Content-Type-Options", "nosniff");
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, headers, new ByteArrayInputStream(reason.getBytes(StandardCharsets.UTF_8)));
    }
    private static byte[] readAll(InputStream stream) throws IOException {
        java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = stream.read(buffer)) != -1) output.write(buffer, 0, count);
        return output.toByteArray();
    }
    private FrameLayout.LayoutParams matchParent() { return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT); }
    private int dp(int value) { return Math.round(getResources().getDisplayMetrics().density * value); }
    private void toast(String message) { runOnUiThread(() -> { if (!isDestroyed()) Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }); }
}

