// ccglass: control-centre tiles scroll under a soft, native Honor glass edge.
// Two hooks on HnControlCenterScrollView (stock code always runs first):
//   onLayout        -> keep clip/draw order/glass geometry in sync (re-attaches if Honor rebuilds the header)
//   onScrollChanged -> glass strength follows the logical scroll position
// Kill switch: `setprop debug.ccglass.state off` restores stock on the next layout (reopen the CC).
// Generation: the copy whose number matches debug.ccglass.gen is in charge; older copies still
// injected in the same SystemUI go passive (they only run stock code) and leave the glass view,
// which shares one tag, to the current copy. Logs go to SystemUI's cache dir, ccglass.log.
import Java from "frida-java-bridge";
import { CONFIG, mergeOverrides } from "./config.js";
import { SCROLL_CLASS, containerOf, header, density, isNight } from "./views.js";
import { findGlass, createGlass, layoutGlass, paintGlass, setProgress, removeGlass, removeOldGlass, pin } from "./glass.js";
import { openClip, restoreClip, raise, lower } from "./layering.js";
import { progressFor } from "./progress.js";

const st = { sv: null, glass: null, painted: false, night: null, size: '', lastP: -1, failed: false,
  myGen: null, passive: false, geo: '' };
let SysProps, logPath = null;

// Honor encrypts logcat, so the injected copy logs to SystemUI's cache dir (read via `ccblur log`).
function log(m) {
  const line = new Date().toISOString().slice(11, 19) + ' [gen ' + st.myGen + '] ' + m + '\n';
  try { if (logPath !== null) { const f = new File(logPath, 'a'); f.write(line); f.close(); } } catch (e) {}
  try { send('[ccglass] ' + m); } catch (e) {}
}
function prop(name) { const v = SysProps.get.overload('java.lang.String').call(SysProps, name); return v ? String(v) : null; }
function isOff() { return prop(CONFIG.stateProperty) === 'off'; }
// True once a newer copy has taken over: from then on this copy never touches anything again.
function superseded() {
  if (st.passive) return true;
  if (prop(CONFIG.genProperty) !== st.myGen) { st.passive = true; log('newer copy took over - passive'); }
  return st.passive;
}

function teardown(sv, container) {
  restoreClip(sv);
  lower(container);
  const g = st.glass !== null ? st.glass : findGlass(sv);
  if (g !== null) removeGlass(g, sv);
  st.sv = null; st.glass = null; st.painted = false; st.lastP = -1;
}

function updateProgress(sv) {
  if (st.glass === null) return;
  pin(st.glass, sv);
  const p = progressFor(sv.getScrollY(), density(sv));
  if (Math.abs(p - st.lastP) < 0.01 && p !== 0 && p !== 1) return;
  if (p === st.lastP) return;
  st.lastP = p;
  setProgress(st.glass, sv, p);
}

function ensure(sv) {
  if (superseded()) return;
  const container = containerOf(sv);
  if (isOff()) { teardown(sv, container); return; }
  const cfgChanged = mergeOverrides(prop(CONFIG.cfgProperty));
  openClip(sv);
  raise(container);
  if (st.sv === null || !st.sv.equals(sv)) {
    removeOldGlass(header(container));
    st.sv = Java.retain(sv);
    st.glass = findGlass(sv) || createGlass(sv);
    st.painted = false; st.lastP = -1;
    log('glass attached to tile overlay');
  }
  layoutGlass(st.glass, sv, container);
  const geo = container.getWidth() + 'x' + container.getHeight() + ' tiles ' + sv.getLeft() + ',' + sv.getTop() +
    ' ' + sv.getWidth() + 'x' + sv.getHeight();
  if (geo !== st.geo) { st.geo = geo; log('layout ' + geo); }
  const night = isNight(sv);
  const size = st.glass.getWidth() + 'x' + st.glass.getHeight();
  // The material follows the view's size by itself: re-apply only for theme/config changes
  // (re-applying on every open-animation resize could drop a frame). The legacy engine's blur
  // outline is size-bound, so it still repaints on resize.
  const resized = CONFIG.engine === 'legacy' && size !== st.size;
  if (!st.painted || night !== st.night || resized || cfgChanged) {
    if (CONFIG.progressMode === 'alpha') paintGlass(st.glass, sv, 1);
    st.painted = true; st.night = night; st.size = size; st.lastP = -1;
    log('painted ' + size + ' engine=' + CONFIG.engine + ' r=' + CONFIG.radiusDp + ' a=' + CONFIG.stopAlphas);
  }
  updateProgress(sv);
}

function guarded(fn, sv) {
  if (st.failed) return;
  try { fn(sv); } catch (e) {
    st.failed = true;
    log('disabled after error: ' + e);
    try { teardown(sv, containerOf(sv)); } catch (e2) { log('teardown failed: ' + e2); }
  }
}

Java.perform(function () {
  SysProps = Java.use('android.os.SystemProperties');
  try {
    const app = Java.use('android.app.ActivityThread').currentApplication();
    logPath = app.getCacheDir().getAbsolutePath() + '/ccglass.log';
  } catch (e) { logPath = null; }
  st.myGen = prop(CONFIG.genProperty);
  const SV = Java.use(SCROLL_CLASS);

  SV.onLayout.implementation = function (changed, l, t, r, b) {
    this.onLayout(changed, l, t, r, b);
    guarded(ensure, this);
  };
  SV.onScrollChanged.implementation = function (l, t, ol, ot) {
    this.onScrollChanged(l, t, ol, ot);
    if (st.glass !== null && !st.passive) guarded(updateProgress, this);
  };

  Java.scheduleOnMainThread(function () {
    let n = 0;
    Java.choose(SCROLL_CLASS, {
      onMatch: function (sv) {
        if (n++ > 0) return;
        try {
          log('loaded, density=' + density(sv) + ' night=' + isNight(sv));
        } catch (e) { log('probe: ' + e); }
        guarded(ensure, sv);
        sv.requestLayout();
      },
      onComplete: function () { log('ready (' + n + ' scroll view)'); }
    });
  });
});
