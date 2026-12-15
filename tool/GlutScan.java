import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/**
 * glut: the LogC3 LUTs of the Gallery video editor (stored by com.hihonor.aimage.agent), made
 * ready for the ARRI CINEMA looks list of the stock camera.
 *   in : a COPY of the agent's materialDataBase.db (never the live one), a display-referred
 *        sample picture for the thumbnails
 *   out: OUT/<i>.lut  33^3 float32 RGB, red fastest, LogC3 in -> SDR Rec.709 display out
 *        TPL/GLUT<i>/masterLut/thumbnail.jpg  (the sample as if shot in LogC3, through the LUT)
 *        TPL/GLUTADD/masterLut/thumbnail.jpg  (the "Add LUT" tile: a plus)
 *        stdout: one line per LUT "i<TAB>english name<TAB>chinese name"
 * A material with an SDR and an HDR file uses the SDR one. A single-file LUT whose name ends in
 * _PQ outputs PQ: it is turned into SDR here (reference white 203 nits, BT.1886).
 */
final class GlutScan {
  static final int N = 33, FLOATS = N * N * N * 3, BYTES = FLOATS * 4;
  static final int MAX = 32;

  static void run(String db, String out, String thumbSrc, String tpl) throws Exception {
    new File(out).mkdirs();
    for (File f : new File(out).listFiles()) if (f.getName().endsWith(".lut")) f.delete();
    Bitmap sample = sample(thumbSrc);
    int i = 0;
    for (Material m : materials(db)) {
      if (i >= MAX) break;
      float[] lut = read(m.file);
      if (lut == null) continue;
      if (m.pq) pqToSdr(lut);
      i++;
      write(lut, new File(out, i + ".lut"));
      if (sample != null) thumb(sample, lut, new File(tpl, "GLUT" + i + "/masterLut/thumbnail.jpg"));
      System.out.println(i + "\t" + clean(m.en) + "\t" + clean(m.zh));
    }
    addTile(new File(tpl, "GLUTADD/masterLut/thumbnail.jpg"));
  }

  static void addTile(File out) throws Exception {
    Bitmap b = Bitmap.createBitmap(512, 288, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(b);
    c.drawColor(0xff2a2a2a);
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    p.setColor(0xffe8e8e8);
    p.setStrokeWidth(14);
    p.setStrokeCap(Paint.Cap.ROUND);
    c.drawLine(256, 94, 256, 194, p);
    c.drawLine(206, 144, 306, 144, p);
    out.getParentFile().mkdirs();
    try (FileOutputStream f = new FileOutputStream(out)) { b.compress(Bitmap.CompressFormat.JPEG, 92, f); }
  }

  static final class Material { String en, zh, file; boolean pq; }

  static List<Material> materials(String db) {
    Map<String, Material> byId = new LinkedHashMap<>();
    Map<String, Map<String, String>> files = new LinkedHashMap<>();
    SQLiteDatabase d = SQLiteDatabase.openDatabase(db, null,
        SQLiteDatabase.OPEN_READONLY | SQLiteDatabase.NO_LOCALIZED_COLLATORS);
    try {
      try (Cursor c = d.rawQuery("select materialInfoId, materialName, language from material_basic "
          + "where materialType = 10001 order by rowid", null)) {
        while (c.moveToNext()) {
          Material m = new Material();
          String name = c.getString(1) == null ? "" : c.getString(1);
          m.en = brief(c.getString(2), "en", name);
          m.zh = brief(c.getString(2), "zh", m.en);
          byId.put(c.getString(0), m);
        }
      }
      try (Cursor c = d.rawQuery("select materialInfoId, resourceType, filePath from material_file", null)) {
        while (c.moveToNext()) {
          if (!byId.containsKey(c.getString(0)) || c.getString(2) == null) continue;
          files.computeIfAbsent(c.getString(0), k -> new LinkedHashMap<>())
              .put(String.valueOf(c.getString(1)), c.getString(2));
        }
      }
    } finally {
      d.close();
    }
    List<Material> list = new ArrayList<>();
    for (Map.Entry<String, Material> e : byId.entrySet()) {
      Map<String, String> f = files.get(e.getKey());
      if (f == null) continue;
      Material m = e.getValue();
      if (f.containsKey("SDR")) m.file = f.get("SDR");
      else if (f.size() == 1 && !f.containsKey("HDR")) {
        m.file = f.values().iterator().next();
        m.pq = m.file.toUpperCase().endsWith("_PQ");
      } else continue;
      list.add(m);
    }
    return list;
  }

  /** materialBriefName/materialName of one language from the JSON column, else a cleaned file name */
  static String brief(String json, String lang, String fallback) {
    try {
      JSONObject o = new JSONObject(json).getJSONObject(lang);
      String n = o.optString("materialName", "");
      if (!n.isEmpty()) return n;
    } catch (Exception ignored) { }
    if (!fallback.contains("_")) return fallback;
    StringBuilder b = new StringBuilder();            // MG01_golden_lush_fpe_1000N_... -> Golden Lush
    String[] t = fallback.split("_");
    for (int k = 1; k < t.length && t[k].matches("[A-Za-z]{4,}"); k++)
      b.append(b.length() > 0 ? " " : "").append(Character.toUpperCase(t[k].charAt(0))).append(t[k].substring(1));
    return b.length() > 0 ? b.toString() : fallback;
  }

  static String clean(String s) { return s.replaceAll("[\\t\\r\\n\"\\\\]", " ").trim(); }

  static float[] read(String path) {
    try {
      byte[] b = Files.readAllBytes(new File(path).toPath());
      if (b.length != BYTES) return null;
      float[] v = new float[FLOATS];
      ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(v);
      for (float x : v) if (Float.isNaN(x) || x < -0.5f || x > 1.5f) return null;
      return v;
    } catch (Exception e) {
      return null;
    }
  }

  static void write(float[] v, File f) throws Exception {
    ByteBuffer b = ByteBuffer.allocate(BYTES).order(ByteOrder.LITTLE_ENDIAN);
    b.asFloatBuffer().put(v);
    try (FileOutputStream o = new FileOutputStream(f)) { o.write(b.array()); }
  }

  /** PQ code -> nits -> SDR display (203 nits = 1.0), BT.1886 gamma 2.4 */
  static void pqToSdr(float[] v) {
    final double m1 = 0.1593017578125, m2 = 78.84375, c1 = 0.8359375, c2 = 18.8515625, c3 = 18.6875;
    for (int k = 0; k < v.length; k++) {
      double e = Math.pow(Math.max(v[k], 0), 1 / m2);
      double nits = 10000 * Math.pow(Math.max(e - c1, 0) / (c2 - c3 * e), 1 / m1);
      v[k] = (float) Math.pow(Math.min(nits / 203.0, 1.0), 1 / 2.4);
    }
  }

  // ---- thumbnails ----
  static final double[][] R709_TO_AWG3 = {
      {0.631321, 0.270801, 0.097878}, {0.036820, 0.793037, 0.170143}, {0.017370, 0.148789, 0.833841}};

  static Bitmap sample(String path) {
    Bitmap b = BitmapFactory.decodeFile(path);
    if (b == null) return null;
    int w = b.getWidth(), h = b.getHeight(), ch = w * 288 / 512;
    if (ch <= h) b = Bitmap.createBitmap(b, 0, (h - ch) / 2, w, ch);
    return Bitmap.createScaledBitmap(b, 512, 288, true);
  }

  static double logc3(double x) {   // ARRI LogC3, EI 800
    return x > 0.010591 ? 0.247190 * Math.log10(5.555556 * x + 0.052272) + 0.385537 : 5.367655 * x + 0.092809;
  }

  static void thumb(Bitmap src, float[] lut, File out) throws Exception {
    int w = src.getWidth(), h = src.getHeight();
    int[] px = new int[w * h];
    src.getPixels(px, 0, w, 0, 0, w, h);
    double k = 0.18 / Math.pow(0.46, 2.4);           // display grey 0.46 -> scene 0.18
    double[] lin = new double[3], c = new double[3], o = new double[3];
    for (int p = 0; p < px.length; p++) {
      for (int j = 0; j < 3; j++) lin[j] = Math.pow(((px[p] >> (16 - 8 * j)) & 255) / 255.0, 2.4) * k;
      for (int j = 0; j < 3; j++)
        c[j] = logc3(R709_TO_AWG3[j][0] * lin[0] + R709_TO_AWG3[j][1] * lin[1] + R709_TO_AWG3[j][2] * lin[2]);
      apply(lut, c, o);
      int r = q(o[0]), g = q(o[1]), b = q(o[2]);
      px[p] = 0xff000000 | (r << 16) | (g << 8) | b;
    }
    Bitmap t = Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888);
    out.getParentFile().mkdirs();
    try (FileOutputStream f = new FileOutputStream(out)) { t.compress(Bitmap.CompressFormat.JPEG, 90, f); }
  }

  static int q(double v) { return (int) Math.round(Math.max(0, Math.min(1, v)) * 255); }

  /** trilinear lookup, red fastest */
  static void apply(float[] lut, double[] in, double[] out) {
    double[] f = new double[3];
    int[] i0 = new int[3];
    for (int j = 0; j < 3; j++) {
      double x = Math.max(0, Math.min(1, in[j])) * (N - 1);
      i0[j] = Math.min((int) x, N - 2);
      f[j] = x - i0[j];
    }
    for (int ch = 0; ch < 3; ch++) {
      double s = 0;
      for (int corner = 0; corner < 8; corner++) {
        int dr = corner & 1, dg = (corner >> 1) & 1, db = (corner >> 2) & 1;
        double wgt = (dr == 1 ? f[0] : 1 - f[0]) * (dg == 1 ? f[1] : 1 - f[1]) * (db == 1 ? f[2] : 1 - f[2]);
        int idx = (((i0[2] + db) * N + (i0[1] + dg)) * N + (i0[0] + dr)) * 3 + ch;
        s += wgt * lut[idx];
      }
      out[ch] = s;
    }
  }
}
