package link.openorigin.app;

import android.content.Context;
import android.view.MotionEvent;
import android.webkit.WebView;

/**
 * Refuse pinch streams before they reach the browser's viewport recognizer.
 * The only exceptions are touches starting inside one mounted media surface.
 * Fullscreen video has its own Android view and never goes through this class.
 */
final class PageWebView extends WebView {
    private float left, top, right, bottom;
    private boolean mediaStart, mediaPair, blocked;

    PageWebView(Context context) {
        super(context);
    }

    void clearMediaSurface() {
        left = top = right = bottom = 0;
        mediaStart = mediaPair = false;
    }

    // Fractions of the WebView: independent of Android density and window insets.
    void setMediaSurface(float l, float t, float r, float b) {
        if (!(l >= 0 && t >= 0 && r <= 1 && b <= 1 && l < r && t < b)) {
            clearMediaSurface();
            return;
        }
        left = l;
        top = t;
        right = r;
        bottom = b;
    }

    private boolean inside(float x, float y) {
        return x >= left * getWidth() && x < right * getWidth()
                && y >= top * getHeight() && y < bottom * getHeight();
    }

    @Override public boolean dispatchTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            blocked = mediaPair = false;
            mediaStart = inside(e.getX(), e.getY());
        }
        if (blocked) return true; // Consume the trailing one-finger MOVE/UP as well.

        if (action == MotionEvent.ACTION_POINTER_DOWN) {
            mediaPair = mediaStart && e.getPointerCount() == 2
                    && inside(e.getX(0), e.getY(0)) && inside(e.getX(1), e.getY(1));
        }
        if (e.getPointerCount() > 1 && (!mediaPair || e.getPointerCount() != 2)) {
            blocked = true;
            // A pending click, long press, scroll or pull-to-refresh must be cancelled, not ended.
            // Keep the device, source and pointer IDs, including when a third finger interrupts a pinch.
            MotionEvent cancel = MotionEvent.obtain(e);
            cancel.setAction(MotionEvent.ACTION_CANCEL);
            try {
                super.dispatchTouchEvent(cancel);
            } finally {
                cancel.recycle();
            }
            return true;
        }
        if (action == MotionEvent.ACTION_POINTER_UP) mediaPair = false;
        return super.dispatchTouchEvent(e);
    }
}
