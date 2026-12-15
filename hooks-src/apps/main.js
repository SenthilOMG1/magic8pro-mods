// yoyo-spoof: make YOYO (com.hihonor.magicvoice) report another Honor model, this process only.
// Default WKL-N59 (Magic 9 Pro Max: on every 600 Pro list + the Magic 9-only tools). Override: setprop debug.yoyo.model VKP-NX9
import Java from "frida-java-bridge";
let MODEL = "WKL-N59";
const LOG = "/data/data/com.hihonor.magicvoice/cache/yoyospoof.log";
function log(s) {
  try { const f = new File(LOG, "a"); f.write(new Date().toISOString() + " " + s + "\n"); f.close(); } catch (e) {}
}
const FEATS = ["stillImageEraseList", "videoEraseList", "imageLowLightEnhance", "chasingColorList", "imageSkyList", "imageBackgroundList", "oldPhotoAddColorList", "oneKeyBeauty"];
Java.perform(() => {
  try { const o = Java.use("android.os.SystemProperties").get("debug.yoyo.model", ""); if (o) MODEL = o; } catch (e) {}
  const Build = Java.use("android.os.Build");
  log("before MODEL=" + Build.MODEL.value);
  Build.MODEL.value = MODEL;
  log("after MODEL=" + Build.MODEL.value);
  const SP = Java.use("android.os.SystemProperties");
  SP.get.overload("java.lang.String").implementation = function (k) {
    return k === "ro.product.model" ? MODEL : this.get(k);
  };
  SP.get.overload("java.lang.String", "java.lang.String").implementation = function (k, d) {
    return k === "ro.product.model" ? MODEL : this.get(k, d);
  };
  try {
    const H = Java.use("com.hihonor.magicvoice.retouch.network.manager.ImageAgentConfigHelper");
    const h = H.getInstance();
    log("support before: " + FEATS.map(f => f + "=" + h.isAbilitySupport(f)).join(" "));
    h.isLoading.value.set(false);
    h.loadDataFromCloud();
    log("refetch requested");
    let n = 0;
    const t = setInterval(() => {
      n++;
      Java.perform(() => { try { log("t" + n + " " + FEATS.map(f => f + "=" + h.isAbilitySupport(f)).join(" ")); } catch (e) { log("poll err " + e); } });
      if (n >= 4) clearInterval(t);
    }, 3000);
  } catch (e) { log("helper err " + e); }
});
