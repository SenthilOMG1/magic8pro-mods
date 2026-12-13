// yoyo-chips: report the 600 Pro-only AI Photo Agent tools as supported (YOYO process only)
import Java from "frida-java-bridge";
const LOG = "/data/data/com.hihonor.magicvoice/cache/yoyospoof.log";
function log(s) { try { const f = new File(LOG, "a"); f.write(new Date().toISOString() + " [chips] " + s + "\n"); f.close(); } catch (e) {} }
const UNLOCK = new Set(["videoEraseList", "imageLowLightEnhance", "stillImageEraseList", "chasingColorList", "imageAiEdit"]);
Java.perform(() => {
  const H = Java.use("com.hihonor.magicvoice.retouch.network.manager.ImageAgentConfigHelper");
  H.isAbilitySupport.implementation = function (name) {
    const real = this.isAbilitySupport(name);
    if (!real && UNLOCK.has(name)) { log("unlock " + name); return true; }
    return real;
  };
  log("hook installed");
});
