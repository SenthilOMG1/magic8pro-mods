import Java from "frida-java-bridge";
// bprisk - Honor Health (com.hihonor.health, main process): show the Blood pressure risk
// assessment card in countries missing from the server whitelist `support_blood_pressure_risk_country`
// (Mauritius isn't on it). The card asks HealthModuleService.isSupportBloodPressureRiskAssessment();
// this hook answers true. Logs to logcat tag m8p-bprisk (the first call only, so it doesn't spam).
Java.perform(function () {
  var Log = Java.use('android.util.Log');
  var Bool = Java.use('java.lang.Boolean');
  var S = Java.use('com.hihonor.module.health.bridge.HealthModuleService');
  var calls = 0;
  S.isSupportBloodPressureRiskAssessment.implementation = function (c) {
    if (calls++ === 0) Log.i('m8p-bprisk', 'isSupportBloodPressureRiskAssessment -> true');
    return Bool.valueOf(true);
  };
  Log.i('m8p-bprisk', 'hooked pid ' + Java.use('android.os.Process').myPid());
});
