package link.openorigin.app;

/** Run with javac + java only; no credentials, requests, Android runtime or APKs. */
public final class UpdateAlertPolicyCheck {
    private static final String REPO = "Example/OpenOrigin-Android";
    private static final String RELEASES = "https://github.com/" + REPO + "/releases/";
    private static final String PAGE = RELEASES + "tag/v1.5.13";
    private static final String URL = RELEASES + "download/v1.5.13/";
    private static final String APK = "OpenOrigin-1.5.13-release.apk";
    private static int checks;

    private static void check(boolean value, String message) {
        checks++;
        if (!value) throw new AssertionError(message);
    }

    private static UpdateAlertPolicy.Release release() {
        return UpdateAlertPolicy.release(REPO, false, false, "v1.5.13", PAGE, "notes");
    }

    private static void versions() {
        check(UpdateAlertPolicy.shouldNotify("v1.5.13", "1.5.12", null), "first update");
        check(UpdateAlertPolicy.shouldNotify("V1.10.0", "1.9.99", "1.9.100"), "numeric minor");
        check(UpdateAlertPolicy.shouldNotify("2.0.0", "1.99.9", "1.199.99"), "major");
        check(UpdateAlertPolicy.shouldNotify("9999999999999999999999.0.0", "999999999999999999999.0.0", null), "no overflow");
        check(!UpdateAlertPolicy.shouldNotify("1.5.13", "1.5.13", null), "installed");
        check(!UpdateAlertPolicy.shouldNotify("1.5.12", "1.5.13", null), "older");
        check(!UpdateAlertPolicy.shouldNotify("1.5.13", "1.5.12", "1.5.13"), "duplicate");
        check(!UpdateAlertPolicy.shouldNotify("1.5.13", "1.5.12", "1.6.0"), "release rollback");
        check(!UpdateAlertPolicy.shouldNotify("1.5.13+2", "1.5.12", "V1.5.13+1"), "build-only change");
        check(!UpdateAlertPolicy.shouldNotify("1.5.13", "unknown", null), "unknown installed version");
        for (String tag : new String[] {null, "", "1.5", "1.5.013", "1.5.13-alpha", " v1.5.13",
                "1.5.13/other", "v1.5.13\n", "1.5.13+", "1.5.13+bad..id", "1.5.13+" + "a".repeat(122)}) {
            check(!UpdateAlertPolicy.shouldNotify(tag, "1.5.12", null), "invalid version " + tag);
        }
    }

    private static void releases() {
        check(UpdateAlertPolicy.validRepository(REPO), "repository");
        for (String repo : new String[] {null, "a/b/c", "a/b?token=bad", "foo/../bar", "-abc/repo", "a/%20", "abc/"}) {
            check(!UpdateAlertPolicy.validRepository(repo), "invalid repository " + repo);
        }
        for (Object flag : new Object[] {true, "false", null}) {
            check(UpdateAlertPolicy.release(REPO, flag, false, "v1.5.13", PAGE, null) == null, "invalid draft");
            check(UpdateAlertPolicy.release(REPO, false, flag, "v1.5.13", PAGE, null) == null, "invalid prerelease");
        }
        check(UpdateAlertPolicy.release(REPO, false, false, "v1.5.13-rc", PAGE + "-rc", null) == null, "release candidate");
        check(UpdateAlertPolicy.release(REPO, false, false, "v1.5.13", PAGE, 5) == null, "invalid notes");
        check(UpdateAlertPolicy.release(REPO, false, false, "v1.5.13", PAGE, "x".repeat(200001)) == null, "long notes");
        check(UpdateAlertPolicy.release(REPO, false, false, "v1.5.13", PAGE + "?test", null) == null, "query");
        check(UpdateAlertPolicy.release(REPO, false, false, "v1.5.13", PAGE.replace(REPO, "a/b"), null) == null, "other repo");
        check(UpdateAlertPolicy.release(REPO, false, false, "v1.5.13", PAGE.replace("https:", "http:"), null) == null, "http");
        UpdateAlertPolicy.Release build = UpdateAlertPolicy.release(REPO, false, false, "v1.5.13+2", PAGE + "%2B2", null);
        build.consider("App name.apk", null, 1, URL.replace("13/", "13%2B2/App%20name.apk"), null);
        check("1.5.13".equals(build.eligibleVersion()), "encoded name");
    }

    private static void assets() {
        UpdateAlertPolicy.Release item = release();
        check(item.eligibleVersion() == null, "empty assets");
        for (String suffix : new String[] {"arm", "arm64-v8a", "armeabi-v7a", "AARCH64", "armv7", "x86_64", "X64",
                "amd64", "mips64", "riscv", "riscv64"}) {
            String name = "App-" + suffix + "-release.apk";
            item.consider(name, "uploaded", 1, URL + name, null);
            check(item.eligibleVersion() == null, "architecture " + suffix);
        }
        for (Object size : new Object[] {0, -1, 0.9, "42", null, Double.NaN, 256 * 1024 * 1024 + 1}) {
            item.consider(APK, "uploaded", size, URL + APK, null);
            check(item.eligibleVersion() == null, "invalid size " + size);
        }
        for (String url : new String[] {URL + APK + "#other", "https://elsewhere.invalid/" + APK,
                URL.replace("v1.5.13", "v1.5.12") + APK, URL + "other.apk", URL + APK + "?download"}) {
            item.consider(APK, "uploaded", 30, url, null);
            check(item.eligibleVersion() == null, "wrong url " + url);
        }
        item.consider(APK, "started", 30, URL + APK, null);
        item.consider("notes.txt", null, 30, URL + "notes.txt", null);
        check(item.eligibleVersion() == null, "unavailable");
        item.consider(APK, "uploaded", 256 * 1024 * 1024, URL + APK, "sha256:" + "ab".repeat(32));
        check("1.5.13".equals(item.eligibleVersion()), "normal apk");
        String universal = "App-universal.apk";
        item.consider(universal, "uploaded", 10, URL + universal, "sha256:bad");
        check(item.eligibleVersion() == null, "corrupt preferred asset");
        item.consider("A-universal.apk", null, 10, URL + "A-universal.apk", null);
        check("1.5.13".equals(item.eligibleVersion()), "tie by name, missing optional digest");
    }

    public static void main(String[] args) {
        versions();
        releases();
        assets();
        System.out.println("UpdateAlertPolicyCheck: " + checks + " checks passed");
    }
}
