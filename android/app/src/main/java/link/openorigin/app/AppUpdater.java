package link.openorigin.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.Settings;
import com.android.apksig.ApkVerifier;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A single private update task, separate from forum cookies, downloads and storage. */
public final class AppUpdater {
    public interface Listener { void onUpdateState(String json); }
    public static final int INSTALL_REQUEST = 5001;
    static final String PACKAGE_NAME = "link.openorigin.app";
    static final String MIME = "application/vnd.android.package-archive";
    static final Object FILE_LOCK = new Object();
    private static final String DIRECTORY = "app-updates";
    private static final String APK_NAME = "update.apk";
    private static final String SEAL_NAME = "verified.properties";
    private static AppUpdater instance;

    private final Application context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final CopyOnWriteArrayList<Listener> listeners = new CopyOnWriteArrayList<>();
    private volatile Task task;
    private String state = "idle";
    private String message = "";
    private long downloadedBytes;
    private long totalBytes;
    private long operation;
    private boolean permissionFlow;
    private boolean installerLaunched;
    private boolean installerWentAway;

    public static synchronized AppUpdater acquire(Application context, Listener listener) {
        if (instance == null) instance = new AppUpdater(context);
        instance.listeners.addIfAbsent(listener);
        instance.emit();
        return instance;
    }
    private AppUpdater(Application context) {
        this.context = context;
        worker.execute(() -> restoreReady(false));
    }
    public void release(Listener listener) {
        listeners.remove(listener);
        if (listeners.isEmpty() && "downloading".equals(stateName())) cancel();
    }
    private synchronized String stateName() { return state; }
    public synchronized String stateJson() {
        String version = BuildConfig.VERSION_NAME;
        long versionCode = BuildConfig.VERSION_CODE;
        try { PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0); version = info.versionName; versionCode = versionCode(info); }
        catch (PackageManager.NameNotFoundException ignored) { }
        try {
            return new JSONObject().put("state", state).put("downloadedBytes", downloadedBytes).put("totalBytes", totalBytes)
                    .put("message", message).put("currentVersion", version == null ? "" : version).put("currentVersionCode", versionCode).toString();
        } catch (Exception ignored) { return unavailableState(); }
    }
    public static String unavailableState() {
        return "{\"state\":\"error\",\"downloadedBytes\":0,\"totalBytes\":0,\"message\":\"更新状态暂不可用，请返回 App 页面重试。\",\"currentVersion\":\"\",\"currentVersionCode\":0}";
    }
    private void emit() {
        main.post(() -> { String snapshot = stateJson(); for (Listener listener : listeners) listener.onUpdateState(snapshot); });
    }
    private void change(String next, long downloaded, long total, String detail) {
        synchronized (this) { state = next; downloadedBytes = downloaded; totalBytes = total; message = detail; }
        emit();
    }
    private static final class Failure extends IOException { Failure(String message) { super(message); } }
    private static final class Cancelled extends IOException { }
    private static final class Task {
        final String url;
        final String expectedSha;
        final long expectedSize;
        final long deadline = android.os.SystemClock.elapsedRealtime() + 15L * 60 * 1000;
        volatile boolean cancelled;
        volatile HttpURLConnection connection;
        File temporary;
        boolean committed;
        Task(String url, String expectedSha, long expectedSize) { this.url = url; this.expectedSha = expectedSha; this.expectedSize = expectedSize; }
        void check() throws IOException {
            if (cancelled || Thread.currentThread().isInterrupted()) throw new Cancelled();
            if (android.os.SystemClock.elapsedRealtime() > deadline) throw new Failure("更新下载耗时过长，请检查网络后重试。");
        }
        void cancel() { cancelled = true; HttpURLConnection current = connection; if (current != null) current.disconnect(); }
    }

    public void download(String url, String sha256, long size) {
        synchronized (this) {
            if (installerLaunched || "installing".equals(state)) { message = "请先完成或取消系统安装，再重新下载。"; emit(); return; }
            if (task != null && !task.cancelled) { message = "更新正在下载，请稍候。"; emit(); return; }
        }
        final String digest;
        try {
            if (!Policy.initialUrl(url, BuildConfig.UPDATE_REPOSITORY) || !Policy.allowedSize(size)) throw new IllegalArgumentException();
            digest = Policy.publishedDigest(sha256);
        } catch (RuntimeException invalid) { change("error", 0, 0, "更新来源、大小或校验信息无效，请重新检查更新。"); return; }
        final Task next;
        synchronized (this) {
            if (installerLaunched || "installing".equals(state)) { message = "请先完成或取消系统安装，再重新下载。"; emit(); return; }
            if (task != null && !task.cancelled) { message = "更新正在下载，请稍候。"; emit(); return; }
            next = new Task(url, digest, size); task = next; operation++; permissionFlow = false;
            state = "downloading"; downloadedBytes = 0; totalBytes = size; message = "正在下载更新…";
        }
        emit();
        worker.execute(() -> downloadTask(next));
    }
    private void downloadTask(Task current) {
        try {
            current.check();
            synchronized (FILE_LOCK) { clearVerified(context); current.temporary = File.createTempFile("download-", ".apk", directory(context)); }
            String address = current.url;
            for (int redirects = 0; ; redirects++) {
                current.check();
                if (redirects > 5 || !Policy.releaseUrl(address, BuildConfig.UPDATE_REPOSITORY)) throw new Failure("更新下载地址校验失败，请重新检查更新。");
                HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection(); current.connection = connection;
                connection.setConnectTimeout(15000); connection.setReadTimeout(20000); connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false); connection.setAllowUserInteraction(false);
                connection.setRequestProperty("User-Agent", "openorigin-updater/" + BuildConfig.VERSION_NAME);
                connection.setRequestProperty("Accept", "application/octet-stream"); connection.setRequestProperty("Accept-Encoding", "identity");
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null || redirects == 5) throw new Failure("更新下载重定向无效，请重新检查更新。");
                    address = new URL(new URL(address), location).toString();
                    connection.disconnect(); current.connection = null;
                    continue;
                }
                if (status != 200) throw new Failure("更新下载失败（HTTP " + status + "），请稍后重试。");
                long declared = connection.getContentLengthLong();
                if (declared > 0 && declared != current.expectedSize) throw new Failure("更新包大小已变化，请重新检查更新。");
                String encoding = connection.getContentEncoding();
                if (encoding != null && !"identity".equalsIgnoreCase(encoding)) throw new Failure("更新下载编码不受支持，请重新检查更新。");
                String type = connection.getContentType();
                if (type != null && (type.toLowerCase(Locale.ROOT).contains("text/html") || type.toLowerCase(Locale.ROOT).contains("application/json"))) throw new Failure("下载返回了非 APK 内容，请稍后重试。");
                long received = 0, lastEvent = 0;
                try (InputStream source = connection.getInputStream(); FileOutputStream output = new FileOutputStream(current.temporary)) {
                    byte[] buffer = new byte[65536]; int count;
                    while ((count = source.read(buffer)) != -1) {
                        current.check();
                        if (received + count > current.expectedSize || received + count > Policy.MAX_BYTES) throw new Failure("更新包超过预期大小，已停止下载。");
                        output.write(buffer, 0, count); received += count;
                        long now = android.os.SystemClock.elapsedRealtime();
                        if (now - lastEvent >= 150) { lastEvent = now; progress(current, received, "正在下载更新…"); }
                    }
                    output.getFD().sync();
                }
                current.check();
                if (received != current.expectedSize) throw new Failure("更新包未下载完整，请重试。");
                progress(current, received, "正在校验更新包…");
                String actual = hash(current.temporary, current);
                if (current.expectedSha != null && !actual.equals(current.expectedSha)) throw new Failure("更新包 SHA-256 校验失败，已丢弃下载文件。");
                verifyArchive(context, current.temporary);
                current.check();
                synchronized (FILE_LOCK) {
                    current.check();
                    File target = apk(context);
                    if (!current.temporary.renameTo(target)) throw new Failure("无法保存已验证的更新包，请重新下载。");
                    current.committed = true;
                    writeSeal(context, new Seal(received, actual, current.expectedSha != null));
                    current.check();
                }
                synchronized (this) {
                    current.check();
                    if (task != current) throw new Cancelled();
                    task = null; state = "ready"; downloadedBytes = received; totalBytes = received; message = readyMessage(current.expectedSha != null);
                }
                emit();
                return;
            }
        } catch (Cancelled ignored) {
            if (current.committed) synchronized (FILE_LOCK) { clearVerified(context); }
        } catch (Exception failure) {
            if (current.committed) synchronized (FILE_LOCK) { clearVerified(context); }
            if (!current.cancelled) change("error", 0, current.expectedSize, failure instanceof Failure ? failure.getMessage() : "更新下载或校验失败，请重新下载。");
        } finally {
            HttpURLConnection connection = current.connection; if (connection != null) connection.disconnect(); current.connection = null;
            if (current.temporary != null && current.temporary.exists()) current.temporary.delete();
            synchronized (this) { if (task == current) task = null; }
        }
    }
    private void progress(Task current, long received, String detail) {
        synchronized (this) {
            if (task != current || current.cancelled || !"downloading".equals(state)) return;
            downloadedBytes = received; totalBytes = current.expectedSize; message = detail;
        }
        emit();
    }
    public void cancel() {
        synchronized (this) {
            if (installerLaunched) { message = "请在系统安装界面取消安装。"; emit(); return; }
            operation++; permissionFlow = false;
            if (task != null) task.cancel();
            state = "cancelled"; message = "已取消更新下载。";
        }
        emit();
        worker.execute(() -> { synchronized (FILE_LOCK) { clearVerified(context); } });
    }
    private static String readyMessage(boolean publishedHash) {
        return publishedHash ? "更新包已下载，并通过完整性、版本和签名校验。" : "更新包已验证包名、版本和签名；Release 未提供 SHA-256 校验值。";
    }
    public void install(Activity activity) {
        final long request;
        synchronized (this) {
            if (!("ready".equals(state) || "permission_required".equals(state)) || installerLaunched) return;
            request = ++operation;
            state = "installing"; message = "正在重新校验更新包…";
        }
        emit();
        WeakReference<Activity> owner = new WeakReference<>(activity);
        worker.execute(() -> {
            try {
                final Seal seal;
                synchronized (FILE_LOCK) { seal = verifyCached(context, null); }
                main.post(() -> {
                    Activity target = owner.get();
                    synchronized (AppUpdater.this) { if (operation != request) return; }
                    if (target == null || target.isDestroyed() || target.isFinishing() || listeners.isEmpty()) { change("ready", seal.size, seal.size, readyMessage(seal.publishedHash)); return; }
                    startInstaller(target, seal);
                });
            } catch (Exception ignored) {
                synchronized (FILE_LOCK) { clearVerified(context); }
                synchronized (AppUpdater.this) { if (operation != request) return; }
                change("error", 0, 0, "更新包已失效或校验失败，请重新下载后安装。");
            }
        });
    }
    private void startInstaller(Activity activity, Seal seal) {
        if (!canInstall()) {
            synchronized (this) { permissionFlow = true; }
            change("permission_required", seal.size, seal.size, "请在系统设置中允许 openorigin 安装应用，返回后再点击安装。");
            try { activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()))); }
            catch (RuntimeException ignored) { synchronized (this) { permissionFlow = false; } change("permission_required", seal.size, seal.size, "请在系统的安装未知应用设置中允许 openorigin，返回后再点击安装。"); }
            return;
        }
        Uri uri = new Uri.Builder().scheme("content").authority(context.getPackageName() + ".updates").path("/update.apk").appendQueryParameter("sha256", seal.sha256).build();
        Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE).setDataAndType(uri, MIME).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri("openorigin update", uri)); intent.putExtra(Intent.EXTRA_RETURN_RESULT, true);
        synchronized (this) { installerLaunched = true; installerWentAway = false; }
        change("installing", seal.size, seal.size, "请在系统安装界面确认更新。");
        try { activity.startActivityForResult(intent, INSTALL_REQUEST); }
        catch (ActivityNotFoundException ignored) {
            intent.setAction(Intent.ACTION_VIEW);
            try { activity.startActivityForResult(intent, INSTALL_REQUEST); }
            catch (RuntimeException missing) { synchronized (this) { installerLaunched = false; } change("ready", seal.size, seal.size, "未找到系统安装程序，请检查系统后重试。"); }
        } catch (RuntimeException ignored) { synchronized (this) { installerLaunched = false; } change("ready", seal.size, seal.size, "系统安装程序未能打开，请重试。"); }
    }
    public synchronized void onHostPause() { if (installerLaunched) installerWentAway = true; }
    public void onHostResume() {
        synchronized (this) {
            if (permissionFlow) {
                permissionFlow = false;
                if (canInstall()) { state = "ready"; message = "已允许安装，请点击安装继续。"; }
                else { state = "permission_required"; message = "尚未允许 openorigin 安装应用；允许后可再次点击安装。"; }
                emit(); return;
            }
            if (!(installerLaunched && installerWentAway)) return;
            installerLaunched = false; installerWentAway = false;
        }
        worker.execute(() -> restoreReady(true));
    }
    public void onInstallResult() {
        synchronized (this) { installerLaunched = false; installerWentAway = false; }
        worker.execute(() -> restoreReady(true));
    }
    private void restoreReady(boolean installationReturn) {
        final long expectedOperation;
        synchronized (this) { if (task != null || installerLaunched || "cancelled".equals(state)) return; expectedOperation = operation; }
        try {
            final Seal seal;
            synchronized (FILE_LOCK) {
                if (!apk(context).isFile() || !sealFile(context).isFile()) {
                    if (installationReturn) change("idle", 0, 0, "安装界面已返回，可重新检查更新。");
                    return;
                }
                seal = verifyCached(context, null);
            }
            synchronized (this) {
                if (operation != expectedOperation || task != null || installerLaunched || "cancelled".equals(state)) return;
                state = "ready"; downloadedBytes = seal.size; totalBytes = seal.size; message = installationReturn ? "安装界面已返回；如未完成安装，可再次点击安装。" : readyMessage(seal.publishedHash);
            }
            emit();
        } catch (Exception ignored) {
            synchronized (FILE_LOCK) { clearVerified(context); }
            synchronized (this) {
                if (operation != expectedOperation || task != null || installerLaunched || "cancelled".equals(state)) return;
                state = "idle"; downloadedBytes = 0; totalBytes = 0; message = installationReturn ? "安装界面已返回，请重新检查当前版本。" : "";
            }
            emit();
        }
    }
    private boolean canInstall() { try { return context.getPackageManager().canRequestPackageInstalls(); } catch (RuntimeException ignored) { return false; } }

    private static long versionCode(PackageInfo info) { return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode & 0xffffffffL; }
    private static void verifyArchive(Context context, File file) throws Exception {
        if (!PACKAGE_NAME.equals(context.getPackageName())) throw new Failure("当前应用标识不支持此更新。");
        List<byte[]> archiveSigners = verifiedSigners(file, Build.VERSION.SDK_INT);
        PackageManager manager = context.getPackageManager();
        PackageInfo archive = manager.getPackageArchiveInfo(file.getAbsolutePath(), 0);
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = manager.getPackageInfo(context.getPackageName(), flags);
        if (archive == null || !Policy.newerPackage(archive.packageName, versionCode(archive), versionCode(installed))) throw new Failure("更新包的应用标识或版本不匹配，已拒绝安装。");
        if (archive.applicationInfo == null || archive.applicationInfo.minSdkVersion > Build.VERSION.SDK_INT) throw new Failure("此更新不支持当前 Android 版本。");
        Signature[] signatures = Build.VERSION.SDK_INT >= 28 && installed.signingInfo != null ? installed.signingInfo.getApkContentsSigners() : installed.signatures;
        byte[][] current = signatures == null ? new byte[0][] : new byte[signatures.length][];
        for (int i = 0; i < current.length; i++) current[i] = signatures[i].toByteArray();
        if (!Policy.sameSigners(archiveSigners.toArray(new byte[0][]), current)) throw new Failure("更新包签名与当前安装不一致，已拒绝安装。");
    }
    static List<byte[]> verifiedSigners(File file, int platform) throws Exception {
        int checked = Math.max(26, Math.min(platform, 35));
        ApkVerifier.Result result = new ApkVerifier.Builder(file).setMinCheckedPlatformVersion(checked).setMaxCheckedPlatformVersion(checked).build().verify();
        if (!result.isVerified()) throw new Failure("APK 内容签名校验失败，已拒绝安装。");
        List<byte[]> certificates = new ArrayList<>();
        for (X509Certificate certificate : result.getSignerCertificates()) certificates.add(certificate.getEncoded());
        if (certificates.isEmpty()) throw new Failure("更新包没有可验证的签名。");
        return certificates;
    }
    /** Target of the single build-time API-26 backport; no newer Type default method is invoked. */
    public static String typeNameForAndroid(java.lang.reflect.Type type) {
        if (type instanceof Class<?>) {
            Class<?> value = (Class<?>) type;
            return value.isArray() ? typeNameForAndroid(value.getComponentType()) + "[]" : value.getName();
        }
        return type.toString();
    }
    private static String hash(File file, Task task) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[65536]; int count;
            while ((count = input.read(buffer)) != -1) { if (task != null) task.check(); digest.update(buffer, 0, count); }
        }
        return Policy.hex(digest.digest());
    }
    private static File directory(Context context) throws IOException {
        File base = context.getCacheDir().getCanonicalFile(), directory = new File(base, DIRECTORY);
        if (!directory.getCanonicalFile().equals(directory) || (!directory.isDirectory() && !directory.mkdirs())) throw new IOException("Invalid private update directory");
        return directory;
    }
    private static File apk(Context context) throws IOException {
        File file = new File(directory(context), APK_NAME);
        if (!Policy.fixedApk(context.getCacheDir(), file)) throw new IOException("Invalid private update file");
        return file;
    }
    private static File sealFile(Context context) throws IOException {
        File file = new File(directory(context), SEAL_NAME);
        if (!file.equals(file.getCanonicalFile())) throw new IOException("Invalid private verification file");
        return file;
    }
    private static void clearVerified(Context context) {
        try { sealFile(context).delete(); apk(context).delete(); new File(directory(context), "verified.tmp").delete(); }
        catch (IOException ignored) { }
    }
    private static final class Seal {
        final long size; final String sha256; final boolean publishedHash;
        Seal(long size, String sha256, boolean publishedHash) { this.size = size; this.sha256 = sha256; this.publishedHash = publishedHash; }
    }
    private static void writeSeal(Context context, Seal seal) throws IOException {
        Properties metadata = new Properties(); metadata.setProperty("size", Long.toString(seal.size)); metadata.setProperty("sha256", seal.sha256); metadata.setProperty("publishedHash", Boolean.toString(seal.publishedHash));
        File temporary = new File(directory(context), "verified.tmp");
        if (!temporary.equals(temporary.getCanonicalFile())) throw new IOException("Invalid private verification file");
        try (FileOutputStream output = new FileOutputStream(temporary)) { metadata.store(output, "Verified openorigin update"); output.getFD().sync(); }
        if (!temporary.renameTo(sealFile(context))) throw new IOException("Cannot commit verification metadata");
    }
    private static Seal verifyCached(Context context, String expectedHash) throws Exception {
        File file = apk(context), metadataFile = sealFile(context);
        if (!file.isFile() || !metadataFile.isFile() || metadataFile.length() > 1024) throw new IOException("No verified update");
        Properties metadata = new Properties(); try (FileInputStream input = new FileInputStream(metadataFile)) { metadata.load(input); }
        long size = Long.parseLong(metadata.getProperty("size", "0")); String digest = Policy.publishedDigest(metadata.getProperty("sha256"));
        if (!Policy.allowedSize(size) || digest == null || size != file.length() || (expectedHash != null && !expectedHash.equals(digest)) || !digest.equals(hash(file, null))) throw new IOException("Verified update changed");
        verifyArchive(context, file);
        return new Seal(size, digest, Boolean.parseBoolean(metadata.getProperty("publishedHash", "false")));
    }
    static ParcelFileDescriptor openVerified(Context context, String expectedHash) throws FileNotFoundException {
        synchronized (FILE_LOCK) {
            try { verifyCached(context, expectedHash); return ParcelFileDescriptor.open(apk(context), ParcelFileDescriptor.MODE_READ_ONLY); }
            catch (Exception ignored) { throw new FileNotFoundException("Verified update unavailable"); }
        }
    }
    static long verifiedSize(Context context, String expectedHash) throws FileNotFoundException {
        synchronized (FILE_LOCK) {
            try { return verifyCached(context, expectedHash).size; }
            catch (Exception ignored) { throw new FileNotFoundException("Verified update unavailable"); }
        }
    }
    static final class Policy {
        static final long MAX_BYTES = 256L * 1024 * 1024;
        static boolean allowedSize(long size) { return size > 0 && size <= MAX_BYTES; }
        static boolean repository(String repository) { return repository != null && repository.matches("[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*"); }
        static boolean repositoryShareUrl(String value, String repository) { return repository(repository) && ("https://github.com/" + repository).equals(value); }
        static boolean initialUrl(String value, String repository) {
            if (!repository(repository)) return false;
            try {
                URI uri = URI.create(value);
                if (!https(uri) || !"github.com".equalsIgnoreCase(uri.getHost()) || uri.getRawQuery() != null) return false;
                String prefix = "/" + repository + "/releases/download/", path = uri.getRawPath();
                if (path == null || !path.startsWith(prefix)) return false;
                String[] segments = path.substring(prefix.length()).split("/", -1);
                return segments.length == 2 && !segments[0].isEmpty() && !segments[1].isEmpty() && !segments[0].equals(".") && !segments[0].equals("..") && segments[1].toLowerCase(Locale.ROOT).endsWith(".apk") && cleanPath(uri);
            } catch (RuntimeException ignored) { return false; }
        }
        static boolean releaseUrl(String value, String repository) {
            if (initialUrl(value, repository)) return true;
            try {
                URI uri = URI.create(value); String host = uri.getHost(), path = uri.getRawPath();
                return https(uri) && ("release-assets.githubusercontent.com".equalsIgnoreCase(host) || "objects.githubusercontent.com".equalsIgnoreCase(host) || "github-releases.githubusercontent.com".equalsIgnoreCase(host))
                        && path != null && (path.startsWith("/github-production-release-asset/") || path.startsWith("/github-production-release-asset-")) && cleanPath(uri);
            } catch (RuntimeException ignored) { return false; }
        }
        private static boolean https(URI uri) { return "https".equalsIgnoreCase(uri.getScheme()) && uri.getRawUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getRawFragment() == null; }
        private static boolean cleanPath(URI uri) {
            String raw = uri.getRawPath(), decoded = uri.getPath();
            if (raw == null || decoded == null || !raw.equals(uri.normalize().getRawPath()) || raw.toLowerCase(Locale.ROOT).matches(".*%(?:2f|5c|00).*")) return false;
            for (String segment : decoded.split("/", -1)) if (segment.equals(".") || segment.equals("..") || segment.indexOf('\\') >= 0 || segment.codePoints().anyMatch(Character::isISOControl)) return false;
            return true;
        }
        static String publishedDigest(String value) {
            if (value == null || value.trim().isEmpty()) return null;
            String digest = value.trim().toLowerCase(Locale.ROOT); if (digest.startsWith("sha256:")) digest = digest.substring(7);
            if (!digest.matches("[0-9a-f]{64}")) throw new IllegalArgumentException("Invalid SHA-256");
            return digest;
        }
        static boolean newerPackage(String name, long candidate, long installed) { return PACKAGE_NAME.equals(name) && installed > 0 && candidate > installed; }
        static boolean sameSigners(byte[][] candidate, byte[][] installed) {
            if (candidate == null || installed == null || candidate.length == 0 || candidate.length != installed.length) return false;
            try {
                String[] a = new String[candidate.length], b = new String[installed.length];
                for (int i = 0; i < a.length; i++) { a[i] = hex(MessageDigest.getInstance("SHA-256").digest(candidate[i])); b[i] = hex(MessageDigest.getInstance("SHA-256").digest(installed[i])); }
                Arrays.sort(a); Arrays.sort(b); return Arrays.equals(a, b);
            } catch (Exception ignored) { return false; }
        }
        static boolean fixedApk(File cache, File candidate) {
            try {
                File directory = new File(cache.getCanonicalFile(), DIRECTORY), expected = new File(directory, APK_NAME);
                return directory.equals(directory.getCanonicalFile()) && expected.equals(expected.getCanonicalFile()) && candidate.getAbsoluteFile().equals(expected) && candidate.getCanonicalFile().equals(expected);
            } catch (IOException ignored) { return false; }
        }
        static String providerHash(String scheme, String authority, String path, String query, String fragment, String applicationId) {
            if (!"content".equals(scheme) || !(applicationId + ".updates").equals(authority) || !"/update.apk".equals(path) || fragment != null || query == null || !query.matches("sha256=[0-9a-f]{64}")) throw new IllegalArgumentException("Invalid update URI");
            return query.substring(7);
        }
        static String hex(byte[] bytes) { StringBuilder out = new StringBuilder(bytes.length * 2); for (byte value : bytes) out.append(String.format(Locale.ROOT, "%02x", value & 255)); return out.toString(); }
    }
}
