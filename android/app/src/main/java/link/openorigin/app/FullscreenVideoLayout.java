package link.openorigin.app;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.widget.FrameLayout;
import android.widget.TextView;

/** Owns only the custom player supplied by WebChromeClient, never the page behind it. */
final class FullscreenVideoLayout extends FrameLayout {
    private final View player;
    private final TextView restore;
    private final VideoZoom zoom = new VideoZoom();
    private final int slop;
    private boolean tracking;
    private float focusX, focusY, span;
    private int lastPercent;

    FullscreenVideoLayout(Context context, View player) {
        super(context);
        this.player = player;
        slop = ViewConfiguration.get(context).getScaledTouchSlop();
        setBackgroundColor(Color.BLACK);
        addView(player, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        // Remains reachable even when the player's own controls have moved out of view.
        restore = new TextView(context);
        restore.setGravity(Gravity.CENTER);
        restore.setTextColor(Color.WHITE);
        restore.setTextSize(14);
        restore.setPadding(dp(14), 0, dp(14), 0);
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(0xC8282828);
        pill.setCornerRadius(dp(24));
        restore.setBackground(pill);
        restore.setOnClickListener(v -> reset());
        restore.setVisibility(GONE);
        LayoutParams params = new LayoutParams(LayoutParams.WRAP_CONTENT, dp(48), Gravity.TOP | Gravity.END);
        params.topMargin = params.rightMargin = params.leftMargin = dp(12);
        addView(restore, params);
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        int count = event.getPointerCount();
        if (action == MotionEvent.ACTION_DOWN) {
            tracking = false;
            focusX = event.getX();
            focusY = event.getY();
            span = 0;
        }
        boolean pan = action == MotionEvent.ACTION_MOVE && zoom.scale > 1f
                && Math.hypot(event.getX() - focusX, event.getY() - focusY) > slop;
        if (!tracking && (action == MotionEvent.ACTION_POINTER_DOWN || pan)) {
            // Cancel the pending player tap/seek once. Never pass a stray UP after a pinch.
            MotionEvent cancel = MotionEvent.obtain(event);
            cancel.setAction(MotionEvent.ACTION_CANCEL);
            try {
                super.dispatchTouchEvent(cancel);
            } finally {
                cancel.recycle();
            }
            tracking = true;
        }
        if (!tracking) {
            super.dispatchTouchEvent(event);
            return true; // Also receive a second pointer if the first landed on a black bar.
        }
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            tracking = false;
            span = 0;
            return true;
        }
        if (action == MotionEvent.ACTION_POINTER_UP) {
            // Re-anchor rather than jumping when a finger leaves the screen.
            int remaining = event.getActionIndex() == 0 ? 1 : 0;
            focusX = event.getX(remaining);
            focusY = event.getY(remaining);
            span = 0;
            return true;
        }
        if (count > 2) {
            span = 0;
            return true;
        }

        float x = event.getX(), y = event.getY(), distance = 0;
        if (count == 2) {
            distance = (float) Math.hypot(x - event.getX(1), y - event.getY(1));
            x = (x + event.getX(1)) * .5f;
            y = (y + event.getY(1)) * .5f;
        }
        if (action == MotionEvent.ACTION_MOVE && (count == 1 || span > 0)) {
            zoom.move(count == 2 ? distance / span : 1f, focusX, focusY, x, y, getWidth(), getHeight());
            render();
        }
        focusX = x;
        focusY = y;
        span = distance;
        return true;
    }

    private void render() {
        player.setTranslationX(zoom.x);
        player.setTranslationY(zoom.y);
        player.setScaleX(zoom.scale);
        player.setScaleY(zoom.scale);
        restore.setVisibility(zoom.scale > 1f ? VISIBLE : GONE);
        int percent = Math.round(zoom.scale * 100);
        if (lastPercent != percent) {
            restore.setText(getResources().getString(R.string.video_zoom_reset, percent));
            lastPercent = percent;
        }
    }

    private void reset() {
        zoom.reset();
        span = 0;
        render();
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        reset();
    }

    void releasePlayer() {
        reset();
        removeView(player);
    }
}
