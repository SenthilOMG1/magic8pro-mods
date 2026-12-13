// Draw order + clipping so tiles can pass UNDER the header instead of being cut.
// Stock: HnControlCenterScrollView.onLayout sets mClipRect with top = 0 (hard cut at the
// tile area's top) and the scroll view is drawn after (above) the header.
// Here: clip top opened upward, header raised to Z=1 (draws above tiles, incl. its glass),
// status bar row raised to Z=2 (draws above the glass). Nothing is re-parented or re-ordered.
import { header, statusViews } from "./views.js";

const OPEN_TOP = -100000;   // effectively unbounded upward; the window clips the rest

export function openClip(sv) {
  const r = sv.mClipRect.value;
  if (r === null || r.top.value === OPEN_TOP) return;
  r.top.value = OPEN_TOP;
  sv.setClipBounds(r);
}

export function restoreClip(sv) {
  const r = sv.mClipRect.value;
  if (r === null || r.top.value === 0) return;
  r.top.value = 0;
  sv.setClipBounds(r);
}

function setZ(v, z) { if (v.getTranslationZ() !== z) v.setTranslationZ(z); }

export function raise(container) {
  const h = header(container);
  if (h !== null) setZ(h, 1);
  statusViews(container).forEach(v => setZ(v, 2));
}

export function lower(container) {
  const h = header(container);
  if (h !== null) setZ(h, 0);
  statusViews(container).forEach(v => setZ(v, 0));
}
