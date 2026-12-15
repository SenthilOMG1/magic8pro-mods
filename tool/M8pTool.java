import android.content.pm.ApplicationInfo;
import android.os.IBinder;
import java.io.File;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.xml.parsers.DocumentBuilderFactory;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * M8pTool: replaces the Python/Java helper scripts of the m8p-mods root module.
 * Run: CLASSPATH=m8ptool.dex app_process / M8pTool <subcommand> <args>
 * One static method per subcommand. Errors: message on stderr, exit 1.
 */
public class M8pTool {
  /** Thrown for user-facing failures (printed to stderr, exit 1). */
  static class Fail extends RuntimeException {
    Fail(String m) { super(m); }
  }

  static final String USAGE =
      "usage: M8pTool <subcommand> <args>\n"
    + "  beautyzero IN OUT\n"
    + "  gallerypatch IN OUT\n"
    + "  appcats\n"
    + "  bassrefresh [KEY]\n"
    + "  bassxml STOCK_XML OUT_XML MODE EXTRA_APPS SKIP_APPS LAUNCHABLE\n"
    + "  cube2dat IN.cube OUT.dat\n"
    + "  dat2cube IN.dat OUT.cube [TITLE]\n"
    + "  compose BASE.dat IN.cube OUT.dat\n"
    + "  testlut identity|swap|mono|invert OUT.dat\n"
    + "  mkhlg OUT.dat\n"
    + "  glut DB_COPY OUT_DIR THUMB_SRC.jpg TEMPLATE_DIR\n";

  public static void main(String[] a) {
    if (a.length < 1) { System.err.print(USAGE); System.exit(2); }
    String[] r = Arrays.copyOfRange(a, 1, a.length);
    try {
      switch (a[0]) {
        case "beautyzero":  need(r, 2); beautyzero(r[0], r[1]); break;
        case "gallerypatch": need(r, 2); gallerypatch(r[0], r[1]); break;
        case "appcats":     appcats(); break;
        case "bassrefresh": bassrefresh(r.length > 0 ? r[0] : "bt_bass_sound_effect_whitelist"); break;
        case "bassxml":     need(r, 6); bassxml(r[0], r[1], r[2], r[3], r[4], r[5]); break;
        case "cube2dat":    need(r, 2); cube2dat(r[0], r[1]); break;
        case "dat2cube":    need(r, 2); dat2cube(r[0], r[1], r.length > 2 ? r[2] : baseName(r[0])); break;
        case "compose":     need(r, 3); compose(r[0], r[1], r[2]); break;
        case "testlut":     need(r, 2); testlut(r[0], r[1]); break;
        case "mkhlg":       need(r, 1); mkhlg(r[0]); break;
        case "glut":        need(r, 4); GlutScan.run(r[0], r[1], r[2], r[3]); break;
        default: System.err.print(USAGE); System.exit(2);
      }
      System.out.flush();
    } catch (Throwable t) {
      Throwable c = t;
      while (c.getCause() != null && !(c instanceof Fail)) c = c.getCause();
      System.err.println(c instanceof Fail ? c.getMessage() : "error: " + c);
      System.exit(1);
    }
  }

  static void need(String[] r, int n) {
    if (r.length < n) { System.err.print(USAGE); System.exit(2); }
  }

  static String baseName(String p) { return p.substring(p.lastIndexOf('/') + 1); }

  // ---- file helpers ------------------------------------------------------

  static byte[] readBytes(String p) throws Exception { return Files.readAllBytes(new File(p).toPath()); }

  static void writeBytes(String p, byte[] b) throws Exception { Files.write(new File(p).toPath(), b); }

  /** Read UTF-8 text with universal-newline translation (like Python text mode). */
  static String readText(String p) throws Exception {
    return new String(readBytes(p), StandardCharsets.UTF_8).replace("\r\n", "\n").replace('\r', '\n');
  }

  /** Optional text file: missing -> empty list of lines. */
  static List<String> readLines(String p) throws Exception {
    List<String> out = new ArrayList<>();
    if (p == null || !new File(p).isFile()) return out;
    for (String l : readText(p).split("\n", -1)) out.add(l);
    return out;
  }

  // ---- 1. beautyzero -------------------------------------------------------

  // Same regex as beautyzero.py; file is GB2312 so work on Latin-1 (1 byte = 1 char).
  static final Pattern BZ_LINE = Pattern.compile(
      "(<(\\w+)\\s*>\\s*)(-?\\d+)(\\s+)(-?\\d+)(\\s+-?\\d+\\s+-?\\d+\\s*</)");

  /** Zero the 2nd number (the default) of every "<Tag>min def max prio</Tag>" line. */
  static void beautyzero(String in, String out) throws Exception {
    String s = new String(readBytes(in), StandardCharsets.ISO_8859_1);
    Matcher m = BZ_LINE.matcher(s);
    StringBuilder sb = new StringBuilder();
    int last = 0, count = 0;
    while (m.find()) {
      if (!m.group(5).equals("0")) count++;
      sb.append(s, last, m.start()).append(m.group(1)).append(m.group(3)).append(m.group(4)).append('0').append(m.group(6));
      last = m.end();
    }
    sb.append(s, last, s.length());
    writeBytes(out, sb.toString().getBytes(StandardCharsets.ISO_8859_1));
    System.out.println(in + ": " + count + " defaults zeroed");
  }

  // ---- 2. gallerypatch -----------------------------------------------------

  // Patch values only (diff stock -> merged). Country codes are appended if missing.
  static final String GP_COUNTRIES = "BR,AR,HT,JM,TT,BB,GD,LC,VC,BS,GY,SR,KN,BZ,AG,DM,CW";

  static JSONObject sub(JSONObject root, String key) throws Exception {
    JSONObject o = root.optJSONObject(key);
    if (o == null) { o = new JSONObject(); root.put(key, o); }
    return o;
  }

  /** Apply the Gallery AI patch to the stock config JSON; pretty-print with indent 4. */
  static void gallerypatch(String in, String out) throws Exception {
    String text = readText(in);
    if (text.contains("gallery_video_generator_ability_version")) {
      System.out.println("already patched");
      return;
    }
    JSONObject root = new JSONObject(text);
    sub(root, "cloud_ai_live_photo_ability").put("ai_live_photo_elimination_switch", true);
    JSONObject gv = sub(root, "cloud_gallery_video_generator_support");
    gv.put("gallery_video_generator_ability_version", 2);
    String cur = gv.optString("gallery_video_generator_support_country", "");
    List<String> codes = new ArrayList<>();
    for (String c : cur.split(",")) if (!c.trim().isEmpty()) codes.add(c.trim());
    for (String c : GP_COUNTRIES.split(",")) if (!codes.contains(c)) codes.add(c);
    gv.put("gallery_video_generator_support_country", String.join(",", codes));
    sub(root, "cloud_live_photos_collage_ability").put("live_photos_collage_matting_ability", true);
    writeBytes(out, (root.toString(4) + "\n").getBytes(StandardCharsets.UTF_8));
    System.out.println("gallery config patched");
  }

  // ---- 3. appcats / 4. bassrefresh ------------------------------------------

  static Object svc(String name, String stub) throws Exception {
    IBinder b = (IBinder) Class.forName("android.os.ServiceManager").getMethod("getService", String.class).invoke(null, name);
    return Class.forName(stub).getMethod("asInterface", IBinder.class).invoke(null, b);
  }

  /** All installed applications of user 0 (via IPackageManager, run as root). */
  static List<ApplicationInfo> installedApps() throws Exception {
    Object pm = svc("package", "android.content.pm.IPackageManager$Stub");
    Object slice = pm.getClass().getMethod("getInstalledApplications", long.class, int.class).invoke(pm, 0L, 0);
    List<?> list = (List<?>) slice.getClass().getMethod("getList").invoke(slice);
    List<ApplicationInfo> out = new ArrayList<>();
    for (Object o : list) out.add((ApplicationInfo) o);
    return out;
  }

  /** Print "pkg category flags" per installed app. */
  static void appcats() throws Exception {
    StringBuilder sb = new StringBuilder();
    for (ApplicationInfo ai : installedApps())
      sb.append(ai.packageName).append(' ').append(ai.category).append(' ').append(ai.flags).append('\n');
    System.out.print(sb);
  }

  /** Print the Honor audio HW parameter (default: the bass whitelist). */
  static void bassrefresh(String key) throws Exception {
    Object audio = svc("audio", "android.media.IAudioService$Stub");
    IBinder inner = (IBinder) audio.getClass().getMethod("getHwInnerService").invoke(audio);
    Object hw = Class.forName("com.hihonor.android.audio.IHwAudioServiceManager$Stub")
        .getMethod("asInterface", IBinder.class).invoke(null, inner);
    System.out.println(hw.getClass().getMethod("getHwParameters", String.class).invoke(hw, key));
  }

  // ---- 5. bassxml ------------------------------------------------------------

  /** Build hw_sound_effect_config.xml = stock list + extra apps (+ every launchable app in "all" mode). */
  static void bassxml(String stock, String out, String mode, String extra, String skip, String launchable) throws Exception {
    String src = readText(stock);
    Set<String> have = new HashSet<>();
    Matcher pm = Pattern.compile("package=\"([^\"]+)\"").matcher(src);
    while (pm.find()) have.add(pm.group(1));
    long idx = -1;
    Matcher im = Pattern.compile("index=\"(\\d+)\"").matcher(src);
    while (im.find()) idx = Math.max(idx, Long.parseLong(im.group(1)));
    if (idx < 0) throw new Fail("no index=\"N\" found in " + stock);
    idx++;

    List<String[]> wanted = new ArrayList<>();   // {pkg, type}; hand list first so its types win
    for (String line : readLines(extra)) {
      int h = line.indexOf('#');
      String t = (h >= 0 ? line.substring(0, h) : line).trim();
      if (t.isEmpty()) continue;
      String[] f = t.split("\\s+");
      wanted.add(new String[] { f[0], f.length > 1 ? f[1] : "music" });
    }
    if (mode.equals("all")) {
      Map<String, int[]> cats = new HashMap<>();
      for (ApplicationInfo ai : installedApps()) cats.put(ai.packageName, new int[] { ai.category, ai.flags });
      Set<String> skipSet = new HashSet<>();
      for (String l : readLines(skip)) skipSet.add(l.trim());
      List<String> pkgs = new ArrayList<>();
      for (String l : readLines(launchable)) if (!l.trim().isEmpty()) pkgs.add(l.trim());
      java.util.Collections.sort(pkgs);
      for (String pkg : pkgs) {
        if (skipSet.contains(pkg)) continue;
        int[] cf = cats.containsKey(pkg) ? cats.get(pkg) : new int[] { -1, 0 };
        String typ = (cf[0] == 0 || (cf[1] & (1 << 25)) != 0) ? "game" : cf[0] == 1 ? "music" : cf[0] == 2 ? "movie" : "video";
        wanted.add(new String[] { pkg, typ });
      }
    }

    StringBuilder add = new StringBuilder();
    int n = 0;
    for (String[] w : wanted) {
      String pkg = w[0], typ = w[1];
      if (have.contains(pkg)) continue;
      List<String> at = new ArrayList<>();
      at.add("index=\"" + idx + "\"");
      at.add("package=\"" + pkg + "\"");
      at.add("open_base_sound=\"1\"");
      at.add("ignore_aaudio=\"" + (typ.equals("fps") ? 1 : 0) + "\"");
      at.add("app_type_0=\"" + (typ.equals("game") || typ.equals("fps") ? "game" : typ) + "\"");
      if (typ.equals("fps")) at.add("app_type_1=\"fps\"");
      add.append("    <whiteapp\n        ").append(String.join("\n        ", at)).append(" />\n");
      have.add(pkg); idx++; n++;
    }
    String res = src.replace("</resources>", add.toString() + "</resources>");
    writeBytes(out, res.getBytes(StandardCharsets.UTF_8));
    System.out.println("mode " + mode + ": added " + n + " apps, total " + have.size());
    try {
      DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(out));
    } catch (Exception e) {
      throw new Fail("output is not well-formed XML: " + e.getMessage());
    }
  }

  // ---- 6. LUT conversion (port of cubeconv.py) ---------------------------------

  static final int N = 33;
  static final int DAT_BYTES = N * N * N * 3 * 4;

  /** Parsed .cube: size, rows (size^3 x 3, red fastest), domain min/max. */
  static class Cube {
    int size;
    double[][] rows;
    double[] dmin = { 0, 0, 0 }, dmax = { 1, 1, 1 };
  }

  static String pyList(double[] d) {
    return "[" + d[0] + ", " + d[1] + ", " + d[2] + "]";
  }

  static Cube readCube(String path) throws Exception {
    Cube c = new Cube();
    int size = -1;
    List<double[]> rows = new ArrayList<>();
    for (String raw : readText(path).split("\n")) {
      String line = raw.trim();
      if (line.isEmpty() || line.startsWith("#")) continue;
      String[] p = line.split("\\s+");
      String key = p[0].toUpperCase(Locale.ROOT);
      if (key.equals("LUT_3D_SIZE")) size = Integer.parseInt(p[1]);
      else if (key.equals("LUT_1D_SIZE")) throw new Fail("1D LUTs are not supported, export a 3D .cube");
      else if (key.equals("DOMAIN_MIN")) c.dmin = new double[] { d(p[1]), d(p[2]), d(p[3]) };
      else if (key.equals("DOMAIN_MAX")) c.dmax = new double[] { d(p[1]), d(p[2]), d(p[3]) };
      else if (key.equals("TITLE") || key.equals("LUT_3D_INPUT_RANGE") || key.equals("LUT_1D_INPUT_RANGE")) {
        if (key.equals("LUT_3D_INPUT_RANGE")) {
          double lo = d(p[1]), hi = d(p[2]);
          c.dmin = new double[] { lo, lo, lo };
          c.dmax = new double[] { hi, hi, hi };
        }
      } else if (p.length >= 3) rows.add(new double[] { d(p[0]), d(p[1]), d(p[2]) });
    }
    if (size < 0) throw new Fail("not a 3D .cube (no LUT_3D_SIZE)");
    long want = (long) size * size * size;
    if (rows.size() != want) throw new Fail("expected " + want + " rows for size " + size + ", got " + rows.size());
    if (!Arrays.equals(c.dmin, new double[] { 0, 0, 0 }) || !Arrays.equals(c.dmax, new double[] { 1, 1, 1 }))
      System.out.println("note: domain " + pyList(c.dmin) + ".." + pyList(c.dmax) + ", sampling inside that range");
    c.size = size;
    c.rows = rows.toArray(new double[0][]);
    return c;
  }

  static double d(String s) { return Double.parseDouble(s); }

  static double clamp(double v) { return Math.min(Math.max(v, 0.0), 1.0); }

  /** Trilinear lookup in a size^3 cube (red fastest), coords 0..1. Operation order matches Python. */
  static double[] sample(Cube c, double r, double g, double b) {
    int size = c.size;
    int[] ix = new int[3];
    double[] fr = new double[3];
    double[] in = { r, g, b };
    for (int k = 0; k < 3; k++) {
      double x = clamp(in[k]) * (size - 1);
      int i = size > 1 ? Math.min((int) x, size - 2) : 0;
      ix[k] = i;
      fr[k] = x - i;
    }
    double[] out = { 0, 0, 0 };
    for (int db = 0; db < 2; db++) {
      double wb = db == 0 ? 1 - fr[2] : fr[2];
      for (int dg = 0; dg < 2; dg++) {
        double wg = dg == 0 ? 1 - fr[1] : fr[1];
        for (int dr = 0; dr < 2; dr++) {
          double wr = dr == 0 ? 1 - fr[0] : fr[0];
          double w = wr * wg * wb;
          if (w == 0.0) continue;
          double[] v = c.rows[(ix[0] + dr) + (ix[1] + dg) * size + (ix[2] + db) * size * size];
          out[0] += v[0] * w;
          out[1] += v[1] * w;
          out[2] += v[2] * w;
        }
      }
    }
    return out;
  }

  /** Write a 33^3 grid (flat double[N^3*3], red fastest) as little-endian float32. */
  static void writeDat(double[] grid, String path) throws Exception {
    ByteBuffer bb = ByteBuffer.allocate(DAT_BYTES).order(ByteOrder.LITTLE_ENDIAN);
    for (double v : grid) bb.putFloat((float) v);
    writeBytes(path, bb.array());
  }

  static float[] readDat(String path) throws Exception {
    byte[] data = readBytes(path);
    if (data.length != DAT_BYTES) throw new Fail(path + ": " + data.length + " bytes, expected " + DAT_BYTES);
    ByteBuffer bb = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
    float[] f = new float[data.length / 4];
    for (int i = 0; i < f.length; i++) f[i] = bb.getFloat();
    return f;
  }

  static void cube2dat(String in, String out) throws Exception {
    Cube c = readCube(in);
    boolean defDomain = Arrays.equals(c.dmin, new double[] { 0, 0, 0 }) && Arrays.equals(c.dmax, new double[] { 1, 1, 1 });
    double[] grid = new double[N * N * N * 3];
    int o = 0;
    for (int b = 0; b < N; b++)
      for (int g = 0; g < N; g++)
        for (int r = 0; r < N; r++) {
          double[] v;
          if (c.size == N && defDomain) v = c.rows[r + g * N + b * N * N];
          else {
            int[] rgb = { r, g, b };
            double[] co = new double[3];
            for (int i = 0; i < 3; i++) co[i] = (((double) rgb[i] / (N - 1)) - c.dmin[i]) / (c.dmax[i] - c.dmin[i]);
            v = sample(c, co[0], co[1], co[2]);
          }
          for (int i = 0; i < 3; i++) grid[o++] = clamp(v[i]);
        }
    writeDat(grid, out);
    System.out.println("ok " + out);
  }

  static void compose(String base, String cube, String out) throws Exception {
    float[] bf = readDat(base);
    Cube c = readCube(cube);
    double[] grid = new double[bf.length];
    for (int p = 0; p < bf.length; p += 3) {
      double[] co = new double[3];
      for (int i = 0; i < 3; i++) co[i] = (bf[p + i] - c.dmin[i]) / (c.dmax[i] - c.dmin[i]);
      double[] v = sample(c, co[0], co[1], co[2]);
      for (int i = 0; i < 3; i++) grid[p + i] = clamp(v[i]);
    }
    writeDat(grid, out);
    System.out.println("ok " + out);
  }

  /** Python f"{v:.6f}" (exact decimal value, half-even rounding). */
  static String f6(double v) {
    if (Double.isNaN(v)) return "nan";
    if (Double.isInfinite(v)) return v > 0 ? "inf" : "-inf";
    boolean neg = Double.doubleToRawLongBits(v) < 0;
    String s = new BigDecimal(Math.abs(v)).setScale(6, RoundingMode.HALF_EVEN).toPlainString();
    return neg ? "-" + s : s;
  }

  static void dat2cube(String in, String out, String title) throws Exception {
    float[] f = readDat(in);
    StringBuilder sb = new StringBuilder("TITLE \"" + title + "\"\nLUT_3D_SIZE " + N + "\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n");
    for (int i = 0; i < f.length; i += 3)
      sb.append(f6(f[i])).append(' ').append(f6(f[i + 1])).append(' ').append(f6(f[i + 2])).append('\n');
    writeBytes(out, sb.toString().getBytes(StandardCharsets.UTF_8));
    System.out.println("ok " + out);
  }

  static void testlut(String kind, String out) throws Exception {
    if (!Arrays.asList("identity", "swap", "mono", "invert").contains(kind)) throw new Fail("kind: identity|swap|mono|invert");
    double[] grid = new double[N * N * N * 3];
    int o = 0;
    for (int b = 0; b < N; b++)
      for (int g = 0; g < N; g++)
        for (int r = 0; r < N; r++) {
          double rr = (double) r / (N - 1), gg = (double) g / (N - 1), bb = (double) b / (N - 1);
          double x, y, z;
          switch (kind) {
            case "identity": x = rr; y = gg; z = bb; break;
            case "swap": x = bb; y = gg; z = rr; break;
            case "mono": x = y = z = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb; break;
            default: x = 1 - rr; y = 1 - gg; z = 1 - bb;
          }
          grid[o++] = x; grid[o++] = y; grid[o++] = z;
        }
    writeDat(grid, out);
    System.out.println("ok " + out);
  }

  // ---- 7. mkhlg (port of gallery-log/log3/mkhlg.py) -----------------------------

  /** 3x3 inverse by Gauss-Jordan with partial pivoting (double). */
  static double[][] inv3(double[][] m) {
    double[][] a = new double[3][6];
    for (int i = 0; i < 3; i++) { for (int j = 0; j < 3; j++) a[i][j] = m[i][j]; a[i][3 + i] = 1; }
    for (int c = 0; c < 3; c++) {
      int p = c;
      for (int r = c + 1; r < 3; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      double[] t = a[c]; a[c] = a[p]; a[p] = t;
      double pv = a[c][c];
      for (int j = 0; j < 6; j++) a[c][j] /= pv;
      for (int r = 0; r < 3; r++) {
        if (r == c) continue;
        double f = a[r][c];
        for (int j = 0; j < 6; j++) a[r][j] -= f * a[c][j];
      }
    }
    double[][] o = new double[3][3];
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) o[i][j] = a[i][3 + j];
    return o;
  }

  /** ARRI LogC3 (EI800) / AWG3 -> HLG Rec.2020, 33^3 float32 LUT, red fastest. */
  static void mkhlg(String out) throws Exception {
    final double cut = 0.010591, a = 5.555556, b = 0.052272, c = 0.247190, d = 0.385537, e = 5.367655, f = 0.092809;
    double[][] awg = { { 0.638008, 0.214704, 0.097744 }, { 0.291954, 0.823841, -0.115795 }, { 0.002798, -0.067034, 1.153294 } };
    double[][] xyz = inv3(new double[][] { { 0.636958, 0.144617, 0.168881 }, { 0.262700, 0.677998, 0.059302 }, { 0.0, 0.028073, 1.060985 } });
    double[][] m = new double[3][3];                       // M = XYZ_2020 @ AWG3_XYZ
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++)
      m[i][j] = xyz[i][0] * awg[0][j] + xyz[i][1] * awg[1][j] + xyz[i][2] * awg[2][j];
    final double A = 0.17883277, B = 1 - 4 * A, C = 0.5 - A * Math.log(4 * A);
    final double k = (0.38 * 0.38 / 3) / 0.18, s = 0.6;
    double[] grid = new double[N * N * N * 3];
    int o = 0;
    for (int bi = 0; bi < N; bi++)
      for (int gi = 0; gi < N; gi++)
        for (int ri = 0; ri < N; ri++) {
          double[] t = { ri / 32.0, gi / 32.0, bi / 32.0 }, lin = new double[3];
          for (int q = 0; q < 3; q++)
            lin[q] = t[q] > e * cut + f ? (Math.pow(10, (t[q] - d) / c) - b) / a : (t[q] - f) / e;
          for (int j = 0; j < 3; j++) {
            double v = lin[0] * m[j][0] + lin[1] * m[j][1] + lin[2] * m[j][2];
            v = Math.max(v * k, 0);
            double over = Math.max(v - s, 0);                // knee
            v = v <= s ? v : s + (1 - s) * (1 - Math.exp(-over / (1 - s)));
            v = Math.min(Math.max(v, 0), 1);                // HLG OETF
            grid[o++] = v <= 1.0 / 12 ? Math.sqrt(3 * v) : A * Math.log(Math.max(12 * v - B, 1e-9)) + C;
          }
        }
    writeDat(grid, out);
    System.out.println("ok " + out);
  }
}
