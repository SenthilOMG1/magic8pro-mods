// Scroll position -> glass strength. At rest (scrollY <= 0, incl. pull-down overscroll)
// the panel is pixel-identical to stock; the glass eases in over CONFIG.fadeDp of scroll.
import { CONFIG } from "./config.js";

export function progressFor(scrollY, density) {
  const t = Math.min(1, Math.max(0, scrollY / (CONFIG.fadeDp * density)));
  return t * t * (3 - 2 * t);   // smoothstep: no visible start/stop edge
}
