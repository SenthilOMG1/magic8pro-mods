// The glass layer: one plain View in the tile scroller's OVERLAY. It draws above the
// tiles and inherits every scroller state (visibility, alpha, open/close, CC <-> notification
// slide) in both orientations. The header (Z=1) and status bar row (Z=2) still draw above it.
// Overlay children are positioned by hand (the overlay never lays them out) and scroll with
// the content, so main.js counters the scroll with translationY.
// History: v1 lived inside the CC header, but landscape hides the header (GONE) and the glass
// with it (seen 2026-12-12). An overlay test in landscape rendered correctly.
import Java from "frida-java-bridge";
import { CONFIG } from "./config.js";
import { density, isNight } from "./views.js";
import { applyGlass, clearGlass } from "./material.js";
import { applyLegacy, clearLegacy } from "./legacy.js";

const OLD_TAGS = ['ccglass', 'ccglass2'];   // header-hosted glass of earlier builds

let C = null;
function classes() {
  if (C) return C;
  C = {
    View: Java.use('android.view.View'),
    ViewGroup: Java.use('android.view.ViewGroup'),
    Overlay: Java.use('android.view.ViewOverlay'),
    JString: Java.use('java.lang.String'),
    ColorDrawable: Java.use('android.graphics.drawable.ColorDrawable'),
  };
  return C;
}

function tagOf(v) { const t = v.getTag(); return t === null ? null : t.toString(); }

function overlayHost(sv) {
  const c = classes();
  return Java.cast(Java.cast(sv.getOverlay(), c.Overlay).mOverlayViewGroup.value, c.ViewGroup);
}

// The render pipeline skips nodes that draw nothing, and Honor's effects ride on the node,
// so the glass needs *some* content: a 1/255-alpha fill, invisible to the eye.
function ensureContent(g) {
  const c = classes();
  if (g.getBackground() === null) g.setBackground(c.ColorDrawable.$new(0x01000000));
}

// Remove glass views older builds left inside the header (they would double the blur).
export function removeOldGlass(header) {
  if (header === null) return;
  const c = classes();
  const hg = Java.cast(header, c.ViewGroup);
  for (let i = hg.getChildCount() - 1; i >= 0; i--) {
    const ch = hg.getChildAt(i);
    if (OLD_TAGS.indexOf(tagOf(ch)) >= 0) {
      try { clearGlass(ch); } catch (e) {}
      hg.removeView(ch);
    }
  }
}

export function findGlass(sv) {
  const host = overlayHost(sv);
  for (let i = 0; i < host.getChildCount(); i++) {
    const ch = host.getChildAt(i);
    if (tagOf(ch) === CONFIG.glassTag) { ensureContent(ch); return Java.retain(ch); }
  }
  return null;
}

export function createGlass(sv) {
  const c = classes();
  const g = c.View.$new.overload('android.content.Context').call(c.View, sv.getContext());
  g.setTag(c.JString.$new(CONFIG.glassTag));
  g.setImportantForAccessibility(2);     // IMPORTANT_FOR_ACCESSIBILITY_NO
  g.setClickable(false);
  g.setFocusable(false);
  ensureContent(g);
  g.setVisibility(4);                    // INVISIBLE until tiles scroll under the header
  g.setAlpha(0);
  sv.getOverlay().add.overload('android.view.View').call(sv.getOverlay(), g);
  return Java.retain(g);
}

// Rect in the scroller's coordinates: full container width, from the top of the screen to
// extendBelowDp below the tile area's top edge. Returns true when it moved.
export function layoutGlass(g, sv, container) {
  const d = density(sv);
  const L = -sv.getLeft(), T = -sv.getTop();
  const R = L + container.getWidth(), B = Math.round(CONFIG.extendBelowDp * d);
  if (g.getLeft() === L && g.getTop() === T && g.getRight() === R && g.getBottom() === B) return false;
  g.layout(L, T, R, B);
  return true;
}

// Overlay content scrolls with the tiles; keep the glass pinned to the viewport.
export function pin(g, sv) {
  const y = sv.getScrollY();
  if (g.getTranslationY() !== y) g.setTranslationY(y);
}

export function paintGlass(g, ref, strength) {
  const d = density(ref), night = isNight(ref);
  if (CONFIG.engine === 'legacy') { try { clearGlass(g); } catch (e) {} applyLegacy(g, d, night, strength); }
  else { try { clearLegacy(g); } catch (e) {} applyGlass(g, d, night, strength); }
}

// p: 0..1 fade-in progress from the scroll position. Opacity only: the glass stays VISIBLE
// (alpha 0 nodes cost nothing to draw), so the material is never re-attached mid-scroll,
// which flashed during the top-of-list bounce.
export function setProgress(g, ref, p) {
  if (g.getVisibility() !== 0) g.setVisibility(0);
  if (CONFIG.progressMode === 'alpha') g.setAlpha(p);
  else { g.setAlpha(p > 0 ? 1 : 0); if (p > 0) paintGlass(g, ref, p); }
}

export function removeGlass(g, sv) {
  try { clearGlass(g); } catch (e) { /* view may be detached */ }
  try { clearLegacy(g); } catch (e) { /* idem */ }
  sv.getOverlay().remove.overload('android.view.View').call(sv.getOverlay(), g);
}
