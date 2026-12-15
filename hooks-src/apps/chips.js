// yoyo-chips: report the 600 Pro and Magic 9 (WKL-N59/FTY-N59)-only AI Photo Agent tools as supported (YOYO process only)
import Java from "frida-java-bridge";
const LOG = "/data/data/com.hihonor.magicvoice/cache/yoyospoof.log";
function log(s) { try { const f = new File(LOG, "a"); f.write(new Date().toISOString() + " [chips] " + s + "\n"); f.close(); } catch (e) {} }
const UNLOCK = new Set([
  // HONOR 600 Pro (VKP-NX9)
  "videoEraseList", "imageLowLightEnhance", "stillImageEraseList", "chasingColorList", "imageAiEdit",
  // Magic 9 series only (bundled whitelist content[13..23])
  "imageSkyList", "imageBackgroundList", "imageAtmosphereList", "saveWasteImageList", "oneKeyBeauty",
  "oldPhotoSuperClearList", "oldPhotoAddColorList", "oldPhotoRepairList", "imageSegmentList",
  "aiCreationList", "liveEffectList", "livePhotoCoverStyleList",
]);
const seen = new Set();
Java.perform(() => {
  const H = Java.use("com.hihonor.magicvoice.retouch.network.manager.ImageAgentConfigHelper");
  H.isAbilitySupport.implementation = function (name) {
    const real = this.isAbilitySupport(name);
    if (!seen.has(name)) { seen.add(name); log("asked " + name + " real=" + real); }
    if (!real && UNLOCK.has(name)) { log("unlock " + name); return true; }
    return real;
  };
  // the visionkit SDK inside YOYO keeps its own copy of the lists (used by the tool processors)
  try {
    const V = Java.use("com.hihonor.mcs.intelligence.visionkit.config.ImageAgentConfigHelper");
    V.isAbilitySupport.overload("java.lang.String").implementation = function (name) {
      const real = this.isAbilitySupport(name);
      if (!real && UNLOCK.has(name)) { log("vk unlock " + name); return true; }
      return real;
    };
    V.isAbilitySupport.overload("java.lang.String", "java.lang.String").implementation = function (name, m) {
      const real = this.isAbilitySupport(name, m);
      if (!real && UNLOCK.has(name)) { log("vk unlock " + name + " (" + m + ")"); return true; }
      return real;
    };
    log("visionkit hook installed");
  } catch (e) { log("visionkit hook err " + e); }
  log("hook installed (" + UNLOCK.size + " lists)");
});
