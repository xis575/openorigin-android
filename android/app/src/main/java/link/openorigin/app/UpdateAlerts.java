package link.openorigin.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Network;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.CookieHandler;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.HttpsURLConnection;

/** Optional local notification. A scheduled run reads only public GitHub metadata, never an APK. */
public final class UpdateAlerts extends JobService {
    static final String ACTION_OPEN = "link.openorigin.app.action.CHECK_UPDATE";
    private static final String CHANNEL = "app_updates";
    private static final String PREFS = "update_alerts";
    private static final String ENABLED = "enabled";
    private static final String NOTIFIED = "notified";
    private static final int ID = 65101;
    private static final long PERIOD_MS = TimeUnit.HOURS.toMillis(12);
    private static final long FLEX_MS = TimeUnit.HOURS.toMillis(1);
    private static final int TIMEOUT_MS = 15_000;
    private static final int MAX_BYTES = 1_048_576;

    // Invalidate pending callbacks even when the switch is turned off and on before onStopJob.
    private static volatile long generation;

    static boolean supported(Context context) {
        return !BuildConfig.DEBUG && "link.openorigin.app".equals(context.getPackageName())
                && UpdateAlertPolicy.validRepository(BuildConfig.UPDATE_REPOSITORY)
                && UpdateAlertPolicy.version(BuildConfig.VERSION_NAME) != null;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean enabled(Context context) {
        return supported(context) && prefs(context).getBoolean(ENABLED, false);
    }

    static boolean canNotify(Context context) {
        if (!supported(context) || (Build.VERSION.SDK_INT >= 33
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED)) return false;
        try {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager == null || !manager.areNotificationsEnabled()) return false;
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    private static synchronized void cancel(Context context) {
        generation++;
        try {
            JobScheduler scheduler = context.getSystemService(JobScheduler.class);
            if (scheduler != null) scheduler.cancel(ID);
        } catch (RuntimeException ignored) { /* A stale job still checks the preference before running. */ }
        try {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (manager != null) manager.cancel(ID);
        } catch (RuntimeException ignored) { /* The system may already have revoked access. */ }
    }

    private static boolean schedule(Context context) {
        try {
            JobScheduler scheduler = context.getSystemService(JobScheduler.class);
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            if (scheduler == null || manager == null) return false;
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,
                    context.getString(R.string.update_alert_channel), NotificationManager.IMPORTANCE_LOW));
            ComponentName component = new ComponentName(context, UpdateAlerts.class);
            JobInfo job = scheduler.getPendingJob(ID);
            if (job != null && component.equals(job.getService()) && job.isPersisted()
                    && job.isPeriodic() && job.getIntervalMillis() == PERIOD_MS) return true;
            JobInfo spec = new JobInfo.Builder(ID, component)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(PERIOD_MS, FLEX_MS).setPersisted(true).build();
            return scheduler.schedule(spec) == JobScheduler.RESULT_SUCCESS;
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    /** The preference records user intent, independently of OS notification permission. */
    static synchronized boolean setEnabled(Context context, boolean value) {
        if (value && !supported(context)) return false;
        boolean allowed = value && canNotify(context);
        boolean success = !allowed || schedule(context);
        prefs(context).edit().putBoolean(ENABLED, value && success).apply();
        if (!allowed || !success) cancel(context);
        return success;
    }

    static synchronized boolean reconcile(Context context) {
        if (!enabled(context)) return false;
        if (!canNotify(context)) {
            cancel(context);
        } else if (!schedule(context)) {
            prefs(context).edit().putBoolean(ENABLED, false).apply();
            cancel(context);
            return false;
        } else {
            String last = prefs(context).getString(NOTIFIED, null);
            if (last != null && !UpdateAlertPolicy.shouldNotify(last, BuildConfig.VERSION_NAME, null)) {
                try {
                    NotificationManager manager = context.getSystemService(NotificationManager.class);
                    if (manager != null) manager.cancel(ID);
                } catch (RuntimeException ignored) { /* A stale notification need not block the next check. */ }
            }
        }
        return true;
    }

    static synchronized void postIfNew(Context context, String version) {
        if (!enabled(context) || !canNotify(context)) return;
        SharedPreferences preferences = prefs(context);
        if (!UpdateAlertPolicy.shouldNotify(version, BuildConfig.VERSION_NAME,
                preferences.getString(NOTIFIED, null))) return;
        String stable = UpdateAlertPolicy.version(version);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        Intent intent = new Intent(context, MainActivity.class).setAction(ACTION_OPEN)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, ID, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_update_notification)
                .setContentTitle(context.getString(R.string.update_alert_title, stable))
                .setContentText(context.getString(R.string.update_alert_body))
                .setCategory(Notification.CATEGORY_STATUS)
                .setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).build();
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return;
        manager.notify(ID, notification);
        preferences.edit().putString(NOTIFIED, stable).apply();
    }

    // Only the main looper completes jobs. A stopped or timed-out run cannot complete a later run.
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService workers = Executors.newFixedThreadPool(2);
    private Check active;

    @Override public boolean onStartJob(JobParameters params) {
        if (params.getJobId() != ID || active != null) return false;
        if (!enabled(this) || !canNotify(this)) {
            cancel(this);
            return false;
        }
        Check check = new Check(params);
        active = check;
        main.postDelayed(check.timeout, TIMEOUT_MS);
        workers.execute(check);
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (active != null && active.params.getJobId() == params.getJobId()) stop();
        return false;
    }

    @Override public void onDestroy() {
        stop();
        workers.shutdown();
        super.onDestroy();
    }

    private void stop() {
        Check check = active;
        if (check == null) return;
        active = null;
        main.removeCallbacks(check.timeout);
        check.stopped = true;
        HttpsURLConnection request = check.connection;
        if (request != null) workers.execute(() -> {
            try { request.disconnect(); } catch (RuntimeException ignored) { /* Already closed. */ }
        });
    }

    private void finish(Check check, String version) {
        if (active != check) return;
        stop();
        try {
            synchronized (UpdateAlerts.class) {
                if (version != null && check.generationAtStart == generation) postIfNew(this, version);
            }
        } catch (RuntimeException ignored) {
            // Permission can be revoked between checking it and posting. Do not mark this version sent.
        } finally {
            jobFinished(check.params, false);
        }
    }

    private final class Check implements Runnable {
        final long generationAtStart = generation;
        final JobParameters params;
        final Runnable timeout = () -> finish(this, null);
        volatile HttpsURLConnection connection;
        volatile boolean stopped;

        Check(JobParameters params) {
            this.params = params;
        }

        private boolean cancelled() {
            return stopped || generationAtStart != generation;
        }

        @Override public void run() {
            String version = null;
            try {
                if (!cancelled()) version = fetch();
            } catch (IOException | JSONException | RuntimeException ignored) {
                // No retry storm on transient failures, rate limiting or malformed release metadata.
            }
            String result = version;
            main.post(() -> finish(this, result));
        }

        private String fetch() throws IOException, JSONException {
            // WebView cookies aren't used. Also refuse a process-wide HTTP cookie handler.
            if (CookieHandler.getDefault() != null) return null;
            URL url = new URL("https://api.github.com/repos/" + BuildConfig.UPDATE_REPOSITORY + "/releases/latest");
            HttpsURLConnection request;
            if (Build.VERSION.SDK_INT >= 28) {
                Network network = params.getNetwork();
                if (network == null) return null;
                request = (HttpsURLConnection) network.openConnection(url);
            } else {
                request = (HttpsURLConnection) url.openConnection();
            }
            connection = request;
            try {
                if (cancelled()) return null;
                request.setUseCaches(false);
                request.setInstanceFollowRedirects(false);
                request.setConnectTimeout(TIMEOUT_MS);
                request.setReadTimeout(TIMEOUT_MS);
                request.setRequestMethod("GET");
                request.setRequestProperty("Accept", "application/vnd.github+json");
                request.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                request.setRequestProperty("User-Agent", "OpenOriginAndroid/" + BuildConfig.VERSION_NAME);
                if (request.getResponseCode() != 200 || request.getContentLengthLong() > MAX_BYTES) return null;
                String type = request.getContentType();
                if (type == null || !"application/json".equalsIgnoreCase(type.split(";", 2)[0].trim())) return null;
                try (InputStream stream = request.getInputStream()) {
                    ByteArrayOutputStream data = new ByteArrayOutputStream();
                    byte[] buffer = new byte[8192];
                    int read;
                    while (!cancelled() && (read = stream.read(buffer)) != -1) {
                        if (data.size() + read > MAX_BYTES) return null;
                        data.write(buffer, 0, read);
                    }
                    if (cancelled()) return null;
                    String json = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data.toByteArray())).toString();
                    return parse(new JSONObject(json));
                }
            } finally {
                connection = null;
                request.disconnect();
            }
        }

        private String parse(JSONObject json) throws JSONException {
            UpdateAlertPolicy.Release release = UpdateAlertPolicy.release(BuildConfig.UPDATE_REPOSITORY,
                    json.opt("draft"), json.opt("prerelease"), json.opt("tag_name"), json.opt("html_url"),
                    json.isNull("body") ? null : json.opt("body"));
            if (release == null) return null;
            JSONArray assets = json.getJSONArray("assets");
            for (int i = 0; !cancelled() && i < assets.length(); i++) {
                JSONObject asset = assets.optJSONObject(i);
                if (asset != null) release.consider(asset.opt("name"), asset.opt("state"),
                        asset.opt("size"), asset.opt("browser_download_url"),
                        asset.isNull("digest") ? null : asset.opt("digest"));
            }
            return release.eligibleVersion();
        }
    }
}
