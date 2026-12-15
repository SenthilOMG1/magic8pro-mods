// arrics: inject into cameraserver. Adds the Magic 9 Pro Max "Master Film" capability tags to
// every BACK camera's static characteristics as they are parcelled to an app, so the stock
// camera sees ARRI CINEMA support from its very first query (no app-side race).
// Only touches metadata that contains android.sensor.info.pixelArraySize (static-only key).
// Tags are only added when absent. Everything is wrapped in try/catch: never crash cameraserver.

const TAG_PIXEL_ARRAY = 0x000f0006;   // android.sensor.info.pixelArraySize (static only)
const TAG_LENS_FACING = 0x00080005;   // android.lens.facing, 1 = back
const ADD = [
  // [tag, type, values]  type: "i32" | "u8"
  [0x807a01f1, "i32", [3]],   // com.hihonor.device.capabilities.MasterFilmSupported (mode + lens switch)
  [0x807a01e7, "i32", [1]],   // com.hihonor.device.capabilities.colorModeSupported (LOG C3 / HLG / SDR)
  [0x807a01da, "u8", [1]],    // com.hihonor.device.capabilities.NormalVideoSupportArriLut
  [0x807a01e6, "i32", [1]],   // encoderSupported: H.264 / HEVC / APV picker (M8P has c2.qti.apv.encoder)
  [0x807a01e5, "i32", [1]],   // bitrateSupported: high / mid / low bitrate tiers
].concat(typeof EXTRA_CAPS !== "undefined" ? EXTRA_CAPS : []);   // extra hidden-mode tags (m8p-mods/camcaps.js)

const arricsLog = new NativeFunction(Process.getModuleByName("liblog.so").getExportByName("__android_log_write"), "int", ["int", "pointer", "pointer"]);
const ARRICS_TAG = Memory.allocUtf8String("m8p-arrics");
const conlog = console.log.bind(console);
console.log = m => { conlog(m); try { arricsLog(4, ARRICS_TAG, Memory.allocUtf8String(String(m))); } catch (e) { } };
const client = Process.getModuleByName("libcamera_client.so");
const meta = Process.getModuleByName("libcamera_metadata.so");
const writeToParcel = client.getExportByName("_ZNK7android14CameraMetadata13writeToParcelEPNS_6ParcelE");
const getAndLock = new NativeFunction(client.getExportByName("_ZNK7android14CameraMetadata10getAndLockEv"), "pointer", ["pointer"]);
const unlock = new NativeFunction(client.getExportByName("_ZNK7android14CameraMetadata6unlockEPK15camera_metadata"), "int", ["pointer", "pointer"]);
const updI32 = new NativeFunction(client.getExportByName("_ZN7android14CameraMetadata6updateEjPKim"), "int", ["pointer", "uint32", "pointer", "size_t"]);
const updU8 = new NativeFunction(client.getExportByName("_ZN7android14CameraMetadata6updateEjPKhm"), "int", ["pointer", "uint32", "pointer", "size_t"]);
const findEntry = new NativeFunction(meta.getExportByName("find_camera_metadata_ro_entry"), "int", ["pointer", "uint32", "pointer"]);

// camera_metadata_ro_entry (arm64): size_t index; uint32 tag; uint8 type; size_t count @16; data ptr @24
// allocated per call: writeToParcel runs on several binder threads at once
function has(buf, tag) { return findEntry(buf, tag, Memory.alloc(32)) === 0; }
function u8at(buf, tag) {
  const entry = Memory.alloc(32);
  if (findEntry(buf, tag, entry) !== 0) return -1;
  if (entry.add(16).readU64().toNumber() < 1) return -1;
  return entry.add(24).readPointer().readU8();
}

// Lens switching in ARRI mode. The M8P HAL has no zoom tables for the Master Video scenes
// (89 ARRI CINEMA, 95 ARRI slow-mo), so the app runs them on one lens. Add rows, copied from
// the normal video scene (2), to the three per-scene tables. Toggle: setprop debug.arri.lens 0
const TAG_ZOOM_CAP = 0x807a0004;     // zoomCapability: 9-int rows [scene, 2, min*100, max*100, n, switch points...]
const TAG_ZOOM_FOCUS = 0x807a0006;   // zoomFocusCapability: fixed rows [scene, n, (zoom*100, mm*100, lensType) x5]
const TAG_CUSTOM_ZOOM = 0x807a0090;  // customZoomCapability: [count, 100, {scene, n, n x (lens, lo, hi) preview, same for recording}]
// lens type: 1 = ultra-wide, 3 = main, 2 = tele
const SCENES = {
  89: { cap: [89, 2, 50, 1000, 2, 370, 100, 0, 0],
        focus: [[50, 1200, 1], [100, 2300, 3], [370, 8500, 2]],
        custom: [[1, 50, 100], [3, 100, 370], [2, 370, 1000]] },
  95: { cap: [95, 2, 100, 1000, 2, 370, 100, 0, 0],
        focus: [[100, 2300, 3], [370, 8500, 2]],
        custom: [[3, 100, 370], [2, 370, 1000]] },
};
const propGet = new NativeFunction(Process.getModuleByName("libc.so").getExportByName("__system_property_get"), "int", ["pointer", "pointer"]);
const propName = Memory.allocUtf8String("debug.arri.lens");
function lensOn() {
  const v = Memory.alloc(92);
  propGet(propName, v);
  return v.readUtf8String() !== "0";
}
function readI32(buf, tag) {
  const e = Memory.alloc(32);
  if (findEntry(buf, tag, e) !== 0) return null;
  const n = e.add(16).readU64().toNumber();
  const p = e.add(24).readPointer();
  const a = [];
  for (let i = 0; i < n; i++) a.push(p.add(4 * i).readS32());
  return a;
}
// Gallery LogC3 LUTs in the ARRI looks list: the app lists a look only when its effect ids are in
// these two HAL lists. GLUT_N (written in front of this file by `mods`) = how many Gallery LUTs exist;
// ids 21001+i / 11001+i are never sent to the HAL (the painter rewrites them to plain LOGC3).
const TAG_SDR_FX = 0x807a0039, TAG_HDR_FX = 0x807a0038;   // sdr/hdrMovieVideoEffectSupported
const N_GLUT = typeof GLUT_N !== "undefined" ? GLUT_N : 0;
function patchEffects(a, base) {  // append base+1..base+N_GLUT when missing; null = unchanged
  if (!a || !N_GLUT) return null;
  const add = [];
  for (let i = 1; i <= N_GLUT; i++) if (a.indexOf(base + i) < 0) add.push(base + i);
  if (a.indexOf(base + 99) < 0) add.push(base + 99);   // the "Add LUT" tile
  return add.length ? a.concat(add) : null;
}
function patchZoomCap(a) {  // fill the first all-zero 9-int row; same length
  if (!a || a.length < 10) return null;
  let changed = false;
  for (const sc in SCENES) {
    const rows = (a.length - 1) / 9 | 0;
    let has = false, free = -1;
    for (let r = 0; r < rows; r++) {
      const o = 1 + 9 * r;
      if (a[o] === +sc && a[o + 2] !== 0) has = true;
      if (free < 0 && a.slice(o, o + 9).every(v => v === 0)) free = o;
    }
    if (has || free < 0) continue;
    SCENES[sc].cap.forEach((v, i) => { a[free + i] = v; });
    changed = true;
  }
  return changed ? a : null;
}
function patchZoomFocus(a) {  // write at the 0,0 terminator row (the parser stops there); same length
  if (!a || a.length < 4 || a[3] <= 0) return null;
  const row = a[3] * 3 + 2;
  let changed = false;
  for (const sc in SCENES) {
    let k = 2, has = false, term = -1;
    while (k + row <= a.length) {
      if (a[k] === +sc) { has = true; break; }
      if (k > 2 && a[k] === 0 && a[k + 1] === 0) { term = k; break; }
      k += row;
    }
    const f = SCENES[sc].focus;
    if (has || term < 0 || term + 2 * row > a.length || f.length > a[3]) continue;  // keep a terminator after it
    for (let i = 0; i < row; i++) a[term + i] = 0;
    a[term] = +sc; a[term + 1] = f.length;
    f.forEach((t, i) => { a[term + 2 + 3 * i] = t[0]; a[term + 3 + 3 * i] = t[1]; a[term + 4 + 3 * i] = t[2]; });
    changed = true;
  }
  return changed ? a : null;
}
function patchCustom(a) {  // append blocks; longer array
  if (!a || a.length < 2) return null;
  let out = a, changed = false;
  for (const sc in SCENES) {
    let has = false;
    for (let i = 2; i + 1 < out.length; i += 2 + 6 * out[i + 1]) if (out[i] === +sc) { has = true; break; }
    if (has) continue;
    const c = SCENES[sc].custom, block = [+sc, c.length];
    for (const l of c) block.push(...l);
    for (const l of c) block.push(...l);
    out = out.concat(block); out[0] = out[0] + 1; changed = true;
  }
  return changed ? out : null;
}

let patched = 0;
// Hot path in C: writeToParcel runs for every per-frame capture result, so JS (single
// isolate lock shared by all binder threads) must only see static characteristics.
// The CModule returns at once unless the buffer has pixelArraySize and lens.facing == back.
function patchStatic(self) {
  try {
    const buf = getAndLock(self);
    if (buf.isNull()) return;
    const todo = [];
    try {
      for (const a of ADD) if (!has(buf, a[0])) todo.push(a);
      const sfIn = readI32(buf, TAG_SDR_FX);
      if (patched < 3) console.log("arrics: sdr effects " + JSON.stringify(sfIn) + " (GLUT_N " + N_GLUT + ")");
      const sf = patchEffects(sfIn, 21000); if (sf) todo.push([TAG_SDR_FX, "i32", sf]);
      const hf = patchEffects(readI32(buf, TAG_HDR_FX), 11000); if (hf) todo.push([TAG_HDR_FX, "i32", hf]);
      if (lensOn()) {
        const zc = patchZoomCap(readI32(buf, TAG_ZOOM_CAP)); if (zc) todo.push([TAG_ZOOM_CAP, "i32", zc]);
        const zf = patchZoomFocus(readI32(buf, TAG_ZOOM_FOCUS)); if (zf) todo.push([TAG_ZOOM_FOCUS, "i32", zf]);
        const cz = patchCustom(readI32(buf, TAG_CUSTOM_ZOOM)); if (cz) todo.push([TAG_CUSTOM_ZOOM, "i32", cz]);
      }
    } finally {
      unlock(self, buf);
    }
    for (const [tag, type, vals] of todo) {
      if (type === "i32") {
        const m = Memory.alloc(4 * vals.length);
        vals.forEach((v, i) => m.add(4 * i).writeS32(v));
        updI32(self, tag, m, vals.length);
      } else {
        const m = Memory.alloc(vals.length);
        vals.forEach((v, i) => m.add(i).writeU8(v));
        updU8(self, tag, m, vals.length);
      }
    }
    if (todo.length) { patched++; if (patched <= 20) console.log("arrics: added " + todo.length + " ARRI tags to back camera characteristics (#" + patched + ")"); }
  } catch (e) {
    console.log("arrics error: " + e);
  }
}
const onStatic = new NativeCallback(self => { patchStatic(self); }, "void", ["pointer"]);
const cm = new CModule(`
#include <gum/guminterceptor.h>
typedef struct { unsigned long index; unsigned int tag; unsigned char type; unsigned long count; void * data; } entry_t;
extern void * getAndLock (void * self);
extern int unlock (void * self, void * buf);
extern int findEntry (void * buf, unsigned int tag, entry_t * e);
extern void onStatic (void * self);
void onEnter (GumInvocationContext * ic) {
  void * self = gum_invocation_context_get_nth_argument (ic, 0);
  void * buf = getAndLock (self);
  if (buf == 0) return;
  entry_t e;
  int isBack = 0;
  if (findEntry (buf, 0x000f0006, &e) == 0 && findEntry (buf, 0x00080005, &e) == 0 && e.count >= 1)
    isBack = *((unsigned char *) e.data) == 1;
  unlock (self, buf);
  if (isBack) onStatic (self);
}
`, {
  getAndLock: client.getExportByName("_ZNK7android14CameraMetadata10getAndLockEv"),
  unlock: client.getExportByName("_ZNK7android14CameraMetadata6unlockEPK15camera_metadata"),
  findEntry: meta.getExportByName("find_camera_metadata_ro_entry"),
  onStatic,
});
Interceptor.attach(writeToParcel, cm);
console.log("arrics: hooked CameraMetadata::writeToParcel in cameraserver " + Process.id);
