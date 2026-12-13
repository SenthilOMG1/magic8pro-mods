// frontcam: inject into cameraserver. Raises the quality of FRONT camera capture requests
// from every third-party app (any uid >= 10000 not in EXCLUDE) as they arrive over binder.
// Hook: android::hardware::camera2::CaptureRequest::readFromParcel (libcamera_client.so).
// After the app's request is unparcelled, the logical camera settings are edited in place
// with CameraMetadata::update before cameraserver hands the request to the HAL.
// Everything is wrapped in try/catch and checked: never crash cameraserver.
// Live switches (system properties, re-read every 2 s):
//   debug.frontcam.on    1 / 0              master switch
//   debug.frontcam.fps   keep|30|60|auto|LO-HI   30: [10,30] -> [30,30] (no indoor drop to 10-15 fps)
//                        60: [60,60] fixed   auto: [30,60], 60 in good light, AE drops to 30 in dim/flicker
//   debug.frontcam.nr    2 = high quality, 1 = fast, keep   (only overrides FAST / MINIMAL)
//   debug.frontcam.edge  2 = high quality, 1 = fast, keep   (only overrides FAST)
//   debug.frontcam.sharp keep | 0-6        ISP sharpness strength (org.codeaurora.qcamera3.sharpness;
//                                           apps send 2). Raised only, never lowered.
//   debug.frontcam.facebeauty keep | 0      0: send Honor faceBeautyMode = 0 (beauty off)
//   debug.frontcam.cams  all | comma list of camera ids (1,3,6,7 = front only)
// 60 fps (fps 60 / auto / LO-HI above 30) is only applied when every output the app configured
// is 16:9 or wider: all 60 fps sensor modes are 16:9, so a 4:3 session would be cropped. Such
// sessions get the 30 fps floor instead. Output sizes come from OutputConfiguration::readFromParcel.
// The launcher puts `const EXCLUDE = [...]` (uids) in front of this file.

(function () {
  const T_FPS = 0x00010005;      // android.control.aeTargetFpsRange int32[2]
  const T_INTENT = 0x0001000d;   // android.control.captureIntent byte
  const T_NR = 0x000a0000;       // android.noiseReduction.mode byte
  const T_EDGE = 0x00030000;     // android.edge.mode byte
  const T_SHARP = 0x80ab0000;    // org.codeaurora.qcamera3.sharpness.strength int32, range 0-6
  const T_BEAUTY = 0x80820011;   // com.hihonor.capture.metadata.faceBeautyMode byte

  const client = Process.getModuleByName("libcamera_client.so");
  const metaLib = Process.getModuleByName("libcamera_metadata.so");
  const binder = Process.getModuleByName("libbinder.so");
  const libc = Process.getModuleByName("libc.so");
  const exp = (m, n) => m.getExportByName(n);

  const readFromParcel = exp(client, "_ZN7android8hardware7camera214CaptureRequest14readFromParcelEPKNS_6ParcelE");
  const outReadFromParcel = exp(client, "_ZN7android8hardware7camera26params19OutputConfiguration14readFromParcelEPKNS_6ParcelE");
  const OC_WIDTH = 0x2c, OC_HEIGHT = 0x30;   // OutputConfiguration mWidth/mHeight (stores @0x8a17c/0x8a188)
  const metaVtable = exp(client, "_ZTVN7android14CameraMetadataE").add(16);
  const getAndLock = new NativeFunction(exp(client, "_ZNK7android14CameraMetadata10getAndLockEv"), "pointer", ["pointer"]);
  const unlock = new NativeFunction(exp(client, "_ZNK7android14CameraMetadata6unlockEPK15camera_metadata"), "int", ["pointer", "pointer"]);
  const updI32 = new NativeFunction(exp(client, "_ZN7android14CameraMetadata6updateEjPKim"), "int", ["pointer", "uint32", "pointer", "size_t"]);
  const updU8 = new NativeFunction(exp(client, "_ZN7android14CameraMetadata6updateEjPKhm"), "int", ["pointer", "uint32", "pointer", "size_t"]);
  const findEntry = new NativeFunction(exp(metaLib, "find_camera_metadata_ro_entry"), "int", ["pointer", "uint32", "pointer"]);
  const ipcSelf = new NativeFunction(exp(binder, "_ZN7android14IPCThreadState4selfEv"), "pointer", []);
  const callingUid = new NativeFunction(exp(binder, "_ZNK7android14IPCThreadState13getCallingUidEv"), "uint32", ["pointer"]);
  const propGet = new NativeFunction(exp(libc, "__system_property_get"), "int", ["pointer", "pointer"]);

  const EXCL = new Set(typeof EXCLUDE !== "undefined" ? EXCLUDE : []);

  // ---- config from props, cached 2 s ----
  let cfg = null, cfgAt = 0;
  function prop(name, def) {
    const v = Memory.alloc(92);
    propGet(Memory.allocUtf8String(name), v);
    const s = v.readUtf8String();
    return s ? s : def;
  }
  function config() {
    const now = Date.now();
    if (cfg && now - cfgAt < 2000) return cfg;
    cfg = {
      on: prop("debug.frontcam.on", "1") === "1",
      fps: prop("debug.frontcam.fps", "auto"),
      nr: prop("debug.frontcam.nr", "2"),
      edge: prop("debug.frontcam.edge", "2"),
      sharp: prop("debug.frontcam.sharp", "4"),
      facebeauty: prop("debug.frontcam.facebeauty", "0"),
      cams: prop("debug.frontcam.cams", "all").split(","),
    };
    cfgAt = now;
    return cfg;
  }

  // ---- metadata helpers (camera_metadata_ro_entry: count @16, data ptr @24) ----
  function readEntry(buf, tag, kind) {
    const e = Memory.alloc(32);
    if (findEntry(buf, tag, e) !== 0) return null;
    const n = e.add(16).readU64().toNumber();
    const p = e.add(24).readPointer();
    const a = [];
    for (let i = 0; i < n; i++) a.push(kind === "i32" ? p.add(4 * i).readS32() : p.add(i).readU8());
    return a;
  }
  // libc++ std::string (short: byte0 = size << 1, data @1; long: size @8, data ptr @16)
  function readStdString(p) {
    const b0 = p.readU8();
    if ((b0 & 1) === 0) return p.add(1).readUtf8String(b0 >> 1);
    const n = p.add(8).readU64().toNumber();
    return n > 0 && n < 64 ? p.add(16).readPointer().readUtf8String(n) : "";
  }

  // auto = [30,60]: the sensor runs its 16:9 60 fps mode and AE itself lowers the frame rate
  // (down to 30, never below) when it needs exposures longer than 16.6 ms: dim light, or
  // anti-flicker steps of 10 ms under 50 Hz lights. "LO-HI" sets any custom range.
  // per app uid: sizes of the outputs in its latest stream configuration (a burst of
  // OutputConfiguration parcels; a gap over 1 s starts a new configuration)
  const outs = new Map();
  function noteOutput(uid, w, h) {
    const now = Date.now();
    let o = outs.get(uid);
    if (!o || now - o.t > 1000) { o = { t: now, sizes: [] }; outs.set(uid, o); }
    o.t = now;
    if (o.sizes.length < 16) o.sizes.push([w, h]);
  }
  function allWide(uid) {
    const o = outs.get(uid);
    if (!o || o.sizes.length === 0) return false;
    return o.sizes.every(([w, h]) => w > 0 && h > 0 && Math.max(w, h) / Math.min(w, h) >= 1.7);
  }

  function fpsTarget(mode, cur, wide) {
    if (!wide && mode !== "keep" && mode !== "30") {   // 4:3 or unknown: 60 fps would crop
      const m = /^(\d+)-(\d+)$/.exec(mode);
      if (!(m && +m[2] <= 30)) mode = "30";
    }
    if (!cur || cur.length !== 2) return null;
    const [lo, hi] = cur;
    if (hi < 30) return null;                       // app asked for a low-rate stream on purpose
    let want = null;
    if (mode === "30") want = [30, 30];
    else if (mode === "60") want = [60, 60];
    else if (mode === "auto") want = [30, 60];
    else {
      const m = /^(\d+)-(\d+)$/.exec(mode);
      if (m && +m[1] >= 10 && +m[2] <= 60 && +m[1] <= +m[2]) want = [+m[1], +m[2]];
    }
    if (!want || (want[0] === lo && want[1] === hi)) return null;
    if (mode === "30" && hi !== 30) return null;    // 30 = only lift the floor of [x,30] requests
    return want;
  }
  function modeTarget(setting, cur, fromVals) {
    if (setting === "keep" || !cur || cur.length !== 1) return null;
    const t = parseInt(setting, 10);
    if (!(t >= 0 && t <= 4) || cur[0] === t || fromVals.indexOf(cur[0]) < 0) return null;
    return t;
  }

  let edits = 0, skipped = 0;
  function patch(req) {
    const c = config();
    if (!c.on) return;
    const uid = callingUid(ipcSelf());
    if (uid < 10000 || EXCL.has(uid % 100000)) return;
    // std::vector<PhysicalCameraSettings> at +8: begin, end. Element 0 = logical camera.
    const begin = req.add(8).readPointer(), end = req.add(16).readPointer();
    if (begin.isNull() || end.compare(begin) <= 0) return;
    if (req.add(0xa0).readU8() !== 0) return;                    // mIsReprocess (readFromParcel @0x87ec8)
    const md = begin.add(24);                                    // CameraMetadata after std::string id
    if (!md.readPointer().equals(metaVtable)) { skipped++; return; }  // layout guard
    if (c.cams[0] !== "all" && c.cams.indexOf(readStdString(begin)) < 0) return;
    const buf = getAndLock(md);
    if (buf.isNull()) return;
    let fps, intent, nr, edge, sharp, beauty;
    try {
      fps = readEntry(buf, T_FPS, "i32");
      intent = readEntry(buf, T_INTENT, "u8");
      nr = readEntry(buf, T_NR, "u8");
      edge = readEntry(buf, T_EDGE, "u8");
      sharp = readEntry(buf, T_SHARP, "i32");
      beauty = readEntry(buf, T_BEAUTY, "u8");
    } finally { unlock(md, buf); }
    if (intent && (intent[0] === 5 || intent[0] === 6)) return;  // ZSL / manual: app owns the pipeline
    const f = fpsTarget(c.fps, fps, allWide(uid));
    if (f) { const m = Memory.alloc(8); m.writeS32(f[0]); m.add(4).writeS32(f[1]); updI32(md, T_FPS, m, 2); }
    const n = modeTarget(c.nr, nr, [1, 3]);       // FAST, MINIMAL
    if (n !== null) { const m = Memory.alloc(1); m.writeU8(n); updU8(md, T_NR, m, 1); }
    const e = modeTarget(c.edge, edge, [1]);      // FAST
    if (e !== null) { const m = Memory.alloc(1); m.writeU8(e); updU8(md, T_EDGE, m, 1); }
    const sv = parseInt(c.sharp, 10);
    const s = sv >= 0 && sv <= 6 && (!sharp || sharp[0] < sv) ? sv : null;
    if (s !== null) { const m = Memory.alloc(4); m.writeS32(s); updI32(md, T_SHARP, m, 1); }
    const b = c.facebeauty === "0" && (!beauty || beauty[0] !== 0);
    if (b) { const m = Memory.alloc(1); m.writeU8(0); updU8(md, T_BEAUTY, m, 1); }
    if (f || n !== null || e !== null || s !== null || b) edits++;
  }

  Interceptor.attach(outReadFromParcel, {
    onEnter(args) { this.oc = args[0]; },
    onLeave(ret) {
      if (ret.toInt32() !== 0) return;
      try {
        const uid = callingUid(ipcSelf());
        if (uid >= 10000) noteOutput(uid, this.oc.add(OC_WIDTH).readS32(), this.oc.add(OC_HEIGHT).readS32());
      } catch (err) { skipped++; }
    },
  });

  Interceptor.attach(readFromParcel, {
    onEnter(args) { this.req = args[0]; },
    onLeave(ret) {
      if (ret.toInt32() !== 0) return;
      try { patch(this.req); } catch (err) { skipped++; }
    },
  });
})();
