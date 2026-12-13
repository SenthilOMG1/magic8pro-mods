// Fallback engine: Honor's older per-view real-time blur (uniform only), confined to the
// view's rect with a blur outline (without the outline it spreads over the whole panel).
import Java from "frida-java-bridge";
import { CONFIG } from "./config.js";

let C = null;
function classes() {
  if (C) return C;
  C = {
    Params: Java.use('com.hihonor.android.view.HnBlurParametersEx'),
    Mode: Java.use('com.hihonor.android.view.HnBlurParametersEx$BlurMode'),
    ViewEx: Java.use('com.hihonor.android.view.ViewEx'),
    Outline: Java.use('com.hihonor.android.graphics.BlurOutlineEx'),
    TileMode: Java.use('android.graphics.Shader$TileMode'),
  };
  return C;
}

export function applyLegacy(view, density, night, strength) {
  const c = classes();
  const s = strength === undefined ? 1 : strength;
  const p = c.Params.$new();
  p.radiusX.value = CONFIG.radiusDp * density * s;
  p.radiusY.value = CONFIG.radiusDp * density * s;
  p.skipFrameNum.value = 1;
  p.edgeTreatment.value = c.TileMode.MIRROR.value;
  p.blurMode.value = c.Mode.GaussianFilterBlur.value;
  p.saturation.value = CONFIG.saturation;
  p.maskColor.value = ((Math.round(CONFIG.stopAlphas[0] * s) & 0xff) << 24 | (CONFIG.tintRgb & 0xffffff)) | 0;
  c.ViewEx.setHnBlurParameters(view, p);
  const o = c.Outline.$new();
  o.setRect(0, 0, view.getWidth(), view.getHeight());
  c.ViewEx.setBlurOutline(view, o);
}

export function clearLegacy(view) {
  const c = classes();
  const p = c.Params.$new(); p.radiusX.value = 0; p.radiusY.value = 0;
  c.ViewEx.setHnBlurParameters(view, p);
  c.ViewEx.setBlurOutline(view, null);
}
