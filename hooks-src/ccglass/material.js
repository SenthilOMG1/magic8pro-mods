// Honor's native progressive-blur material, built the same way the Honor UI kit's
// GradientBlurEffect does: liquid-glass material, INVALID shape (plain rect),
// BlurParamEx(radius, saturation, sigma, mode) + scale + gradient colours/positions/direction/type,
// attached with HnMaterialManager.setHnMaterial(view, material, opt).
import Java from "frida-java-bridge";
import { CONFIG } from "./config.js";

const M = 'com.hihonor.android.graphics.material.';
let C = null;
function classes() {
  if (C) return C;
  C = {
    Manager: Java.use(M + 'HnMaterialManager'),
    Liquid: Java.use(M + 'HnLiquidGlassMaterial'),
    Opt: Java.use(M + 'HnMaterialOpt'),
    Blur: Java.use(M + 'atomiceffect.BlurParamEx'),
    Shape: Java.use(M + 'atomiceffect.ShapeParamEx'),
    ShapeType: Java.use(M + 'atomiceffect.ShapeParamEx$Shape'),
  };
  C.set = C.Manager.setHnMaterial.overload('android.view.View', M + 'HnMaterial', M + 'HnMaterialOpt');
  return C;
}

// Honor's GradientBlurParam.convertRadius: dp -> px, then downscale for cheap large blurs.
function radiusAndScale(dp, density) {
  const px = dp * density;
  const honor = dp === 0 ? 1.0 : px < 25 ? 0.5 : px < 80 ? 0.2 : 0.1;
  const scale = CONFIG.blurScale ? Math.max(honor, CONFIG.blurScale) : honor;
  return { radius: px * scale, scale };
}

function stopColors(strength, night) {
  const rgb = CONFIG.tintRgb & 0xffffff;
  const alphas = night ? CONFIG.stopAlphasNight : CONFIG.stopAlphas;
  return alphas.map(a => ((Math.round(a * strength) & 0xff) << 24 | rgb) | 0);
}

// strength 0..1 scales radius and stop alphas (used by progressMode 'params'; 1 otherwise).
export function applyGlass(view, density, night, strength) {
  const c = classes();
  const s = strength === undefined ? 1 : strength;
  const rs = radiusAndScale(CONFIG.radiusDp * s, density);
  const blur = c.Blur.$new.overload('float', 'float', 'float', 'int')
    .call(c.Blur, rs.radius, CONFIG.saturation, CONFIG.sigma, CONFIG.blurMode);
  blur.setScale(rs.scale);
  if (CONFIG.gradient) {
    blur.setGradientColors(Java.array('int', stopColors(s, night)));
    blur.setGradientPos(Java.array('float', CONFIG.stopPositions));
    blur.setGradientDirection(0);   // 0 = top container: strongest at the top edge
    blur.setGradientType(0);
  } else {
    // uniform: single tint layer at the first stop's alpha
    const tint = stopColors(s, night)[0];
    blur.setMultiMaskColors(Java.array('int', [tint]),
      Java.array('android.graphics.BlendMode', [Java.use('android.graphics.BlendMode').SRC_OVER.value]));
  }
  const mat = c.Liquid.$new();
  mat.setShapeParamEx(c.Shape.$new.overload(M + 'atomiceffect.ShapeParamEx$Shape', 'float')
    .call(c.Shape, c.ShapeType.INVALID.value, 0.0));
  mat.setBlurParamEx(blur);
  c.set.call(c.Manager, view, mat, c.Opt.$new());
}

export function clearGlass(view) {
  const c = classes();
  c.set.call(c.Manager, view, null, null);
}
