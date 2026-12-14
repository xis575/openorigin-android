package link.openorigin.app;

/** Local transform for a full-screen player with a centre pivot, in viewport pixels. */
final class VideoZoom {
    static final float MAX = 4f;
    float scale = 1f;
    float x, y;

    void reset() {
        scale = 1f;
        x = y = 0f;
    }

    void move(float factor, float oldFocusX, float oldFocusY, float focusX, float focusY,
              int width, int height) {
        if (width <= 0 || height <= 0 || !Float.isFinite(factor) || factor <= 0) return;
        float next = Math.min(MAX, scale * factor);
        if (next <= 1f) {
            reset();
            return;
        }
        // Keep the point beneath the two fingers pinned as their midpoint moves.
        float ratio = next / scale;
        x = bound((focusX - width * .5f) - (oldFocusX - width * .5f - x) * ratio, width, next);
        y = bound((focusY - height * .5f) - (oldFocusY - height * .5f - y) * ratio, height, next);
        scale = next;
    }

    private static float bound(float offset, int extent, float scale) {
        float limit = extent * (scale - 1) * .5f;
        return Math.max(-limit, Math.min(limit, offset));
    }
}
