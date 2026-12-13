import Java from "frida-java-bridge";
// com.hihonor.videoeditor: allow editing of 60fps LOG C3 clips on M8P.
Java.perform(() => {
  const V = Java.use("com.hihonor.videoeditor.utils.VideoEditorUtils");
  const T = Java.use("com.hihonor.videoeditor.model.utils.TemplateUtil");
  V.isSupportHighFrameRate.implementation = function (a, b, c) { return true; };
  V.isHighFrameLogVideo.overload("java.lang.String").implementation = function (s) { return false; };
  T.isSupportLogType.implementation = function (s) { return true; };
  try { Java.use("android.util.Log").i("glog", "hooks installed"); } catch (e) {}
});
