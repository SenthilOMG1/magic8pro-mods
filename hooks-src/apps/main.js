// yoyo-spoof: make YOYO (com.hihonor.magicvoice) report the HONOR 600 Pro model, this process only.
import Java from "frida-java-bridge";
const MODEL = "VKP-NX9";
const LOG = "/data/data/com.hihonor.magicvoice/cache/yoyospoof.log";
function log(s) {
  try { const f = new File(LOG, "a"); f.write(new Date().toISOString() + " " + s + "\n"); f.close(); } catch (e) {}
}
const FEATS = ["stillImageEraseList", "videoEraseList", "imageLowLightEnhance", "imageEnhanceList", "chasingColorList", "imageGenerateList"];
Java.perform(() => {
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
