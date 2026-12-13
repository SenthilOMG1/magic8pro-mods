// hbcn: let a Chinese Honor ID use global HiBoard. Global HiBoard only accepts accounts from
// IntelligentApplication.n = {RU, KZ, BY, TR}; add CN (and keep the rest) to the live set, and clear the
// "restricted" flag. Plain field writes: nothing stays hooked, the agent can unload right after.
import Java from "frida-java-bridge";
const OUT = "/data/data/com.hihonor.hiboard/cache/hblog.txt";
function w(s) { try { const f = new File(OUT, "a"); f.write(new Date().toISOString().slice(11, 23) + " " + s + "\n"); f.close(); } catch (e) {} }
Java.perform(function () {
  try {
    const A = Java.use("com.hihonor.servicecore.account.util.a");
    const HS = Java.use("java.util.HashSet");
    const FB = A._b || A.b; const cur = FB.value;
    const s = HS.$new();
    if (cur !== null) s.addAll(Java.cast(cur, Java.use("java.util.Collection")));
    ["CN", "MU"].forEach(function (c) { s.add(c); });
    FB.value = s;
    const D = Java.use("com.hihonor.intelligent.dispatch.util.a");
    const dd = (D.a && D.a.value) || D._a.value;
    w("HBCN before restricted=" + dd.g() + " codes=" + cur + " -> " + FB.value);
    if (dd.g()) dd.k(false);
    // HiBoard decided "restricted" at startup and skipped loading cards: replay a sign-in so it reloads
    Java.scheduleOnMainThread(function () {
      try {
        const Bus = Java.use("com.hihonor.servicecore.liveeventbus.LiveEventBus");
        const bus = Bus.INSTANCE.value;
        bus.get("ACCOUNT_EVENT", Java.use("java.lang.String").class).post("ACCOUNT_LOGIN_IN");
        w("HBCN posted ACCOUNT_LOGIN_IN");
      } catch (e) { w("HBCN post err " + e); }
    });
    w("HBCN done pid " + Process.id + " restricted=" + dd.g());
  } catch (e) { w("HBCN err " + e); }
});
