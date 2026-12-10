package link.openorigin.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.FileNotFoundException;

/** Exposes one hash-bound verified APK; no filesystem path or writable mode is accepted. */
public final class UpdateProvider extends ContentProvider {
    @Override public boolean onCreate() { return getContext() != null; }
    private String hash(Uri uri) {
        if (getContext() == null) throw new IllegalStateException("Provider unavailable");
        return AppUpdater.Policy.providerHash(uri.getScheme(), uri.getEncodedAuthority(), uri.getEncodedPath(), uri.getEncodedQuery(), uri.getEncodedFragment(), getContext().getPackageName());
    }
    @Override public String getType(Uri uri) { hash(uri); return AppUpdater.MIME; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("Read-only update");
        return AppUpdater.openVerified(getContext(), hash(uri));
    }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] arguments, String sortOrder) {
        String digest = hash(uri);
        if (selection != null || (arguments != null && arguments.length != 0) || sortOrder != null) throw new IllegalArgumentException("Unsupported query");
        String[] columns = projection == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
        for (String column : columns) if (!OpenableColumns.DISPLAY_NAME.equals(column) && !OpenableColumns.SIZE.equals(column)) throw new IllegalArgumentException("Unsupported column");
        Object[] values = new Object[columns.length];
        final long size;
        try { size = AppUpdater.verifiedSize(getContext(), digest); } catch (FileNotFoundException unavailable) { return new MatrixCursor(columns); }
        for (int index = 0; index < columns.length; index++) {
            if (OpenableColumns.DISPLAY_NAME.equals(columns[index])) values[index] = "openorigin-update.apk";
            else if (OpenableColumns.SIZE.equals(columns[index])) values[index] = size;
            else throw new IllegalArgumentException("Unsupported column");
        }
        MatrixCursor cursor = new MatrixCursor(columns, 1); cursor.addRow(values); return cursor;
    }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException("Read-only update"); }
    @Override public int delete(Uri uri, String selection, String[] arguments) { throw new UnsupportedOperationException("Read-only update"); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] arguments) { throw new UnsupportedOperationException("Read-only update"); }
    @Override public Bundle call(String method, String argument, Bundle extras) { throw new UnsupportedOperationException("Read-only update"); }
}
