// Tunables for the control-centre scroll-edge glass. All sizes in dp unless noted.
// Defaults tuned on the Magic 8 Pro (dark mode) on 2026-12-12.
export const CONFIG = {
  // Scroll distance over which the glass fades in (0 = stock look, 1 = full glass).
  fadeDp: 48,
  // How far the glass reaches below the top of the tile area, so the soft edge
  // finishes under the first row instead of exactly at the header line.
  extendBelowDp: 60,
  // Blur strength (Honor GradientBlurParam convention: dp, downscaled internally).
  radiusDp: 22,
  // Render scale of the blur. Honor's rule picks 0.2 for this radius, and that low-res sampling
  // shimmers as sharp tiles scroll under it (the flicker reported 2026-12-12). null = Honor's rule.
  blurScale: 0.33,
  saturation: 1.15,
  sigma: 2.0,
  blurMode: 2,
  // Progressive edge: colour stops from top (0) to bottom (1) of the glass.
  // Alpha carries the strength. The tint is the same in light and dark mode: the glass is a
  // pure blur, never a white frost (user preference, 2026-12-12).
  tintRgb: 0x000000,
  // Light: near-zero tint = pure blur (user OK 13:03; 0x80 looked like a grey band on white).
  // Dark: a gentle dim under the status icons so the clock stays readable over bright tiles.
  // Four stops = strongest at the top and a long, eased falloff (no visible bottom edge).
  stopAlphas: [22, 14, 6, 0],
  stopAlphasNight: [72, 44, 14, 0],
  stopPositions: [0.0, 0.3, 0.65, 1.0],
  // Progressive (gradient) edge on/off; off = uniform blur over the whole glass.
  gradient: true,
  // Render engine: 'material' (HnMaterialManager, supports gradient) or 'legacy'
  // (ViewEx.setHnBlurParameters + blur outline, uniform only) as a fallback.
  engine: 'material',
  // How progress is applied: 'alpha' fades the glass view, 'params' re-issues the material.
  progressMode: 'alpha',
  // Kill switch + live tuning: Android system properties, settable from shell (setprop).
  stateProperty: 'debug.ccglass.state',  // "off" = stock behaviour, glass removed
  cfgProperty: 'debug.ccglass.cfg',      // short-key JSON overrides, see ALIASES
  // Hand-over between injected copies: `ccblur apply` bumps this before injecting; a copy
  // whose generation is no longer current goes fully passive (stock code only).
  genProperty: 'debug.ccglass.gen',
  glassTag: 'ccglass3',
};

// Live tuning: short-key JSON in `debug.ccglass.cfg` (props are max 91 chars), merged over
// the defaults on every layout, e.g. setprop debug.ccglass.cfg '{"r":20,"a":[128,90,0]}'
const ALIASES = { k: 'blurScale', ad: 'stopAlphasNight', r: 'radiusDp', s: 'saturation', x: 'sigma', b: 'blurMode', a: 'stopAlphas',
  p: 'stopPositions', f: 'fadeDp', e: 'extendBelowDp', m: 'progressMode', g: 'gradient', n: 'engine' };
const DEFAULTS = JSON.stringify(CONFIG);
let lastOverride = null;
// Returns true when the effective config changed.
export function mergeOverrides(json) {
  if (json === lastOverride) return false;
  lastOverride = json;
  Object.assign(CONFIG, JSON.parse(DEFAULTS));
  if (!json) return true;
  try {
    const o = JSON.parse(json);
    Object.keys(o).forEach(k => {
      const key = ALIASES[k] || k;
      let v = o[k];
      if (key === 'progressMode') v = (v === 'p' || v === 'params') ? 'params' : 'alpha';
      if (key === 'engine') v = (v === 'l' || v === 'legacy') ? 'legacy' : 'material';
      if (key === 'gradient') v = !!v;
      CONFIG[key] = v;
    });
  } catch (e) { /* ignore bad JSON, keep defaults */ }
  return true;
}
