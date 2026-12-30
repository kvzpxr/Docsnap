package com.docsnap.app;
import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.*;

public class ShotProvider extends ContentProvider {
  File file(Uri u) {
    String seg = u != null ? u.getLastPathSegment() : null;
    if (seg == null || !seg.matches("[a-zA-Z0-9._-]+\\.jpg")) seg = "shot.jpg";
    File dir = getContext().getCacheDir();
    // Clean up older temporary shot files
    File[] old = dir.listFiles();
    if (old != null) {
      long cutoff = System.currentTimeMillis() - 600_000L;
      for (File f : old) {
        if (f.getName().startsWith("shot_") && !f.getName().equals(seg) && f.lastModified() < cutoff) {
          f.delete();
        }
      }
    }
    return new File(dir, seg);
  }
  public boolean onCreate() { return true; }
  public String getType(Uri u) { return "image/jpeg"; }
  @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
    int m = mode.contains("w")
      ? ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE
      : ParcelFileDescriptor.MODE_READ_ONLY;
    return ParcelFileDescriptor.open(file(u), m);
  }
  public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
    File f = file(u);
    String[] cols = p != null ? p : new String[]{"_display_name", "_size"};
    Object[] row = new Object[cols.length];
    for (int i = 0; i < cols.length; i++) {
      if ("_display_name".equals(cols[i])) row[i] = f.getName();
      if ("_size".equals(cols[i])) row[i] = f.length();
    }
    MatrixCursor c = new MatrixCursor(cols);
    c.addRow(row);
    return c;
  }
  public Uri insert(Uri u, ContentValues v) { return null; }
  public int delete(Uri u, String s, String[] a) { return 0; }
  public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
