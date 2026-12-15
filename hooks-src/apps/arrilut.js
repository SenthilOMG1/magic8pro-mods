// arrilut.js - stock camera app: the Gallery LogC3 LUTs in the ARRI CINEMA looks list, under their
// real names. `mods` publishes the names as props: debug.arrilut.n = count, debug.arrilut.<i> =
// "english<TAB>chinese" (a frida-compile bundle cannot take a prepended constant).
// The catalog (luttemplete/masterDescription.xml) lists them as titles GLUT1..GLUTn with effect ids
// 21000+i / 11000+i; arrics adds those ids to the HAL look lists; the painter (cameraserver) shows
// the LUT live. Here the app only learns a name per title: S4.d.a maps a look title to the string
// resource ids of its label, and it has no entry for GLUTi, so each gets a made-up id that
// Resources resolves to the Gallery name. Without this hook the GLUT looks are simply not listed.
// Class names are from com.hihonor.camera 171.0.10.708 (obfuscated: S4.d, V4.a, a5.k).
import Java from "frida-java-bridge";
const FAKE = 0x7f7f0100;   // no such resource type in the app: ids FAKE+1..FAKE+n are ours
const alog = new NativeFunction(Process.getModuleByName("liblog.so").getExportByName("__android_log_write"), "int", ["int", "pointer", "pointer"]);
const ALOG_TAG = Memory.allocUtf8String("m8p-arrilut");
const LOGF = "/data/data/com.hihonor.camera/cache/arrilut.log";   // Honor logd drops most info lines
function log(s) {
  console.log(s);
  try { alog(4, ALOG_TAG, Memory.allocUtf8String(s)); } catch (e) { }
  try { const f = new File(LOGF, "a"); f.write(new Date().toISOString().slice(11, 23) + " " + s + "\n"); f.close(); } catch (e) { }
}
log("arrilut: script loaded in pid " + Process.id);

const propGet = new NativeFunction(Process.getModuleByName("libc.so").getExportByName("__system_property_get"), "int", ["pointer", "pointer"]);
const propBuf = Memory.alloc(92);
function prop(name) { propGet(Memory.allocUtf8String(name), propBuf); return propBuf.readUtf8String() || ""; }
function glutNames() {
  const n = parseInt(prop("debug.arrilut.n")) || 0, r = [];
  for (let i = 1; i <= n; i++) { const v = prop("debug.arrilut." + i).split("\t"); r.push([v[0] || ("LUT " + i), v[1] || ""]); }
  return r;
}

function useApp(name) {   // no class-loader enumeration: it walks the heap and can stall the app's GC
  return Java.use(name);
}

function field(obj, name) {   // Frida prefixes a field with "_" when a method has the same name
  const f = obj["_" + name];
  return f !== undefined && f.value !== undefined ? f : obj[name];
}

let tries = 0, stage = "";
function retry(why) {
  if (why !== stage) { stage = why; log("arrilut: waiting - " + why); }
  if (++tries <= 150) setTimeout(install, 200); else log("arrilut: gave up (" + why + ")");
}
// Java.perform can wait forever when injected while the app starts: poll explicitly instead, and use
// the app's own class loader once the Application object exists
function install() {
  if (!Java.available) { retry("no Java VM yet"); return; }
  let ready = false;
  Java.performNow(() => {
    const app = Java.use("android.app.ActivityThread").currentApplication();
    if (app === null) { retry("app not created yet"); return; }
    Java.classFactory.loader = app.getClassLoader();
    try { Java.use("S4.d"); } catch (e) { retry("camera classes not loaded"); return; }
    ready = true;
    setup();
  });
  if (ready) log("arrilut: installed after " + tries + " retries");
}

const SLOTS = 32, ADD = FAKE + 40, LOGC3 = FAKE + 41;
const IMPORT_PKG = "com.hihonor.aimage.agent", IMPORT_CLS = "com.hihonor.imageagent.MediaSpaceActivity";
let label = [], lang = "en";
function loadNames() { label = glutNames().map(n => (lang === "zh" && n[1]) ? n[1] : n[0]); }
function nameOf(id) {
  if (id === ADD) return lang === "zh" ? "添加 LUT" : "Add LUT";
  if (id === LOGC3) return "LogC3";
  if (id > FAKE && id <= FAKE + SLOTS) return label[id - FAKE - 1] || ("LUT " + (id - FAKE));
  return null;
}

function setup() {
  try {
    lang = Java.use("java.util.Locale").getDefault().getLanguage();
    loadNames();
    const Res = Java.use("android.content.res.Resources");
    Res.getText.overload("int").implementation = function (id) {
      const n = nameOf(id);
      return n !== null ? Java.use("java.lang.String").$new(n) : this.getText(id);
    };
    Res.getString.overload("int").implementation = function (id) {
      const n = nameOf(id);
      return n !== null ? n : this.getString(id);
    };
    const Ctx = Java.use("android.content.Context");
    Ctx.getString.overload("int").implementation = function (id) {
      const n = nameOf(id);
      return n !== null ? n : this.getString(id);
    };

    // title -> label ids: GLUT1..GLUT32 (all slots, so later imports need nothing), GLUTADD, LOGC3
    const HashMap = Java.use("java.util.HashMap"), Integer = Java.use("java.lang.Integer");
    const D = useApp("S4.d");
    const titles = field(D, "a").value;
    const put = (t, id) => { const m = HashMap.$new(2); m.put("thumbnail_desc", Integer.valueOf(id)); m.put("video_desc", Integer.valueOf(id)); titles.put(t, m); };
    for (let k = 1; k <= SLOTS; k++) put("GLUT" + k, FAKE + k);
    put("GLUTADD", ADD);
    put("LOGC3", LOGC3);   // stock maps LOGC3 to the shared "Video" label

    const V = useApp("V4.a");
    field(V, "b").value = null;   // catalog may be cached without our titles: re-read on next use

    // remember the looks function (a5.k) whenever it builds its list
    const K = useApp("a5.k");
    let kInst = null;
    // Java.retain: `this` is a JNI local ref that dies when the call returns (using it later = SIGSEGV)
    let kLogs = 0;
    K.k.implementation = function () {
      if (kInst === null) kInst = Java.retain(this);
      const r = this.k();
      if (kLogs++ < 6) { const l = field(this, "e").value; log("arrilut: looks list built: " + (l === null ? "null" : l.size() + " " + l.toString().slice(0, 400))); }
      return r;
    };
    let gLogs = 0;
    V.g.implementation = function () {
      const r = this.g();
      if (gLogs++ < 3) log("arrilut: catalog parsed " + r.size() + " looks");
      return r;
    };
    let aLogs = 0;
    D.a.overload("com.hihonor.camera2.api.cameraservice.SilentCameraCharacteristics", "java.lang.String", "int").implementation = function (c, kind, i) {
      const r = this.a(c, kind, i);
      if (aLogs++ < 4) log("arrilut: HAL " + kind + " look ids " + r.toString());
      return r;
    };

    // the "Add LUT" tile: open Gallery's LUT import page, keep the current look selected
    const H = useApp("a5.h");
    H.onScrollBarValueChanged.implementation = function (str, fromUser) {
      if (String(str) !== "GLUTADD") return this.onScrollBarValueChanged(str, fromUser);
      if (!fromUser) return;
      const k = field(this, "a").value;
      if (kInst === null) kInst = Java.retain(k);
      try {
        const ctx = field(k, "env").value.getContext();
        const Intent = Java.use("android.content.Intent");
        const it = Intent.$new();
        it.setClassName(IMPORT_PKG, IMPORT_CLS);
        it.putExtra("agent_page_id", "color_space");
        if (!Java.use("android.app.Activity").class.isInstance(ctx)) it.addFlags(0x10000000);
        ctx.startActivity(it);
        log("arrilut: opened the Gallery LUT import page");
      } catch (e) { log("arrilut: import page failed " + e); }
      try {   // put the strip back on the look in use
        const bar = field(k, "d").value;
        if (bar !== null) { bar.setValue(field(k, "f").value); bar.scrollToSelectItemPosition(field(bar, "e").value.getCurrentItemPosition()); }
      } catch (e) { log("arrilut: reselect failed " + e); }
    };

    // a Gallery import finished (the watcher ran `mods glut` and bumped debug.arrilut.gen): refresh in place
    let gen = prop("debug.arrilut.gen");
    setInterval(() => {
      const g = prop("debug.arrilut.gen");
      if (g === gen) return;
      gen = g; loadNames();
      log("arrilut: Gallery LUTs changed: " + label.length);
      Java.scheduleOnMainThread(() => {
        try {
          field(V, "b").value = null;
          if (kInst === null) return;
          const fl = field(kInst, "e"), old = fl.value;
          kInst.k();
          const fresh = fl.value;
          if (old !== null && fresh !== null) { old.clear(); old.addAll(fresh); fl.value = old; }
          const bar = field(kInst, "d").value;
          if (bar === null) return;
          const ad = field(bar, "e").value, flag = field(ad, "L");
          flag.value = !flag.value;   // force the adapter to rebuild its rows from the list
          kInst.m();
          ad.notifyDataSetChanged();
          log("arrilut: strip refreshed (" + old.size() + " looks)");
        } catch (e) { log("arrilut: strip refresh failed " + e); }
      });
    }, 1500);

    log("arrilut: " + label.length + " Gallery LUTs named (" + lang + ") in pid " + Process.id);
  } catch (e) {
    log("arrilut error: " + e);
  }
}
install();
