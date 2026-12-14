package link.openorigin.app;

/** Dependency-free regression checks for the geometry used by FullscreenVideoLayout. */
public final class VideoZoomCheck {
    private static int checks;

    private static void check(VideoZoom zoom, float scale, float x, float y) {
        if (zoom.scale != scale || zoom.x != x || zoom.y != y) {
            throw new AssertionError("Unexpected transform: " + zoom.scale + " at " + zoom.x + ", " + zoom.y);
        }
        checks++;
    }

    public static void main(String[] args) {
        VideoZoom zoom = new VideoZoom();
        check(zoom, 1, 0, 0);
        zoom.move(1, 0, 0, 200, 100, 400, 800);
        check(zoom, 1, 0, 0);
        zoom.move(2, 100, 200, 100, 200, 400, 800);
        check(zoom, 2, 100, 200);
        zoom.move(1, 100, 200, 40, 100, 400, 800);
        check(zoom, 2, 40, 100);
        zoom.move(1, 0, 0, -900, 900, 400, 800);
        check(zoom, 2, -200, 400);
        zoom.move(10, 200, 400, 200, 400, 400, 800);
        check(zoom, 4, -400, 800);
        zoom.move(Float.NaN, 0, 0, 0, 0, 400, 800);
        check(zoom, 4, -400, 800);
        zoom.move(.5f, 0, 0, 0, 0, 0, 0);
        check(zoom, 4, -400, 800);
        zoom.move(.1f, 0, 0, 0, 0, 400, 800);
        check(zoom, 1, 0, 0);
        zoom.move(3, 400, 200, 300, 150, 800, 400);
        check(zoom, 3, -100, -50);
        zoom.reset();
        check(zoom, 1, 0, 0);
        System.out.println("Video zoom: " + checks + " checks passed");
    }
}
