package link.openorigin.app;

import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.util.regex.Pattern;

/** Stable release and universal APK rules shared conceptually with src/lib/app-update.ts. */
final class UpdateAlertPolicy {
    private static final Pattern REPOSITORY = Pattern.compile(
            "[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9][A-Za-z0-9._-]{0,99}");
    private static final Pattern VERSION = Pattern.compile(
            "[vV]?(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)"
                    + "(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?");
    private static final Pattern INVALID_NAME = Pattern.compile("[\\\\/%?#\\x00-\\x1f\\x7f]");
    private static final Pattern ARCH = token("arm(?:64(?:-?v8a)?|32|v[5-9][a-z0-9-]*|eabi(?:-v7a)?)?"
            + "|aarch64|x86(?:[_-]64)?|x64|amd64|mips(?:64)?|riscv(?:64)?");
    private static final Pattern UNIVERSAL = token("universal");
    private static final Pattern RELEASE = token("release");
    private static final Pattern BRAND = Pattern.compile("(?i)^openorigin(?:[._\\s-]|$)");
    private static final Pattern SHA256 = Pattern.compile("(?i)sha256:[a-f0-9]{64}");

    private UpdateAlertPolicy() {}

    private static Pattern token(String options) {
        return Pattern.compile("(?i)(?:^|[._\\s-])(?:" + options + ")(?=$|[._\\s-])");
    }

    static boolean validRepository(String repository) {
        return repository != null && REPOSITORY.matcher(repository).matches();
    }

    /** Prereleases are never announced. Build metadata does not affect precedence or deduplication. */
    static String version(String tag) {
        if (tag == null || tag.length() > 128 || !VERSION.matcher(tag).matches()) return null;
        int plus = tag.indexOf('+');
        return tag.substring(tag.startsWith("v") || tag.startsWith("V") ? 1 : 0,
                plus < 0 ? tag.length() : plus);
    }

    private static boolean newer(String candidate, String baseline) {
        String[] a = candidate.split("\\."), b = baseline.split("\\.");
        for (int i = 0; i < 3; i++) {
            int diff = a[i].length() - b[i].length();
            if (diff != 0) return diff > 0;
            diff = a[i].compareTo(b[i]);
            if (diff != 0) return diff > 0;
        }
        return false;
    }

    static boolean shouldNotify(String tag, String installed, String notified) {
        String next = version(tag), current = version(installed), prior = version(notified);
        return next != null && current != null && newer(next, current) && (prior == null || newer(next, prior));
    }

    private static String segment(String text) {
        try {
            return URLEncoder.encode(text, "UTF-8").replace("+", "%20").replace("*", "%2A").replace("%7E", "~");
        } catch (UnsupportedEncodingException impossible) {
            throw new AssertionError(impossible);
        }
    }

    static Release release(String repo, Object draft, Object prerelease, Object tag,
                           Object page, Object notes) {
        if (!validRepository(repo) || !Boolean.FALSE.equals(draft) || !Boolean.FALSE.equals(prerelease)
                || !(tag instanceof String) || (notes != null && (!(notes instanceof String)
                || ((String) notes).length() > 200_000))) return null;
        String normalized = version((String) tag);
        if (normalized == null) return null;
        String base = "https://github.com/" + repo + "/releases/";
        String encodedTag = segment((String) tag);
        if (!(base + "tag/" + encodedTag).equals(page)) return null;
        return new Release(normalized, base + "download/" + encodedTag + "/");
    }

    /** Choose the same APK as the foreground updater, then check that exact asset's digest. */
    static final class Release {
        private final String version, prefix;
        private int bestScore = -1;
        private String bestName;
        private boolean validDigest;

        private Release(String version, String prefix) {
            this.version = version;
            this.prefix = prefix;
        }

        void consider(Object rawName, Object state, Object size, Object url, Object digest) {
            if (!(rawName instanceof String) || !(size instanceof Number)
                    || (state != null && !"uploaded".equals(state))) return;
            String name = (String) rawName;
            double bytes = ((Number) size).doubleValue();
            if (!(bytes > 0 && bytes <= 256 * 1024 * 1024 && bytes == Math.rint(bytes))
                    || name.length() > 240 || !name.regionMatches(true, name.length() - 4, ".apk", 0, 4)
                    || !name.trim().equals(name) || INVALID_NAME.matcher(name).find()
                    || ARCH.matcher(name).find() || !(prefix + segment(name)).equals(url)) return;
            int score = (UNIVERSAL.matcher(name).find() ? 100 : 0)
                    + (RELEASE.matcher(name).find() ? 20 : 0) + (BRAND.matcher(name).find() ? 5 : 0);
            if (score < bestScore || (score == bestScore && name.compareTo(bestName) >= 0)) return;
            bestScore = score;
            bestName = name;
            validDigest = digest == null || (digest instanceof String && SHA256.matcher((String) digest).matches());
        }

        String eligibleVersion() {
            return validDigest ? version : null;
        }
    }
}
