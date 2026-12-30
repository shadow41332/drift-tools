/*
 * Jollys Loader - App Safety Bypass
 * Hooks com.oculus.appsafety to hide root/mod from Meta
 *
 * Injected into the com.oculus.appsafety process (NOT the game).
 * Based on TruffleLoader's approach (retry loop for class loading).
 */

'use strict';
(function () {
  var TARGET_CLASS = 'com.oculus.appsafety.signals.SuperUserSafetySignal';
  var installed = false;

  function installHooks() {
    if (installed) return true;
    Java.perform(function () {
      var Signal = Java.use(TARGET_CLASS);
      var ArrayList = Java.use('java.util.ArrayList');

      Signal.checkPackages.implementation = function (_packages) {
        return ArrayList.$new();
      };
      Signal.checkBinaries.implementation = function (_binaries) {
        return ArrayList.$new();
      };

      // Also hook other safety signals
      try {
        var adb = Java.use('com.oculus.appsafety.signals.AdbEnabledSignal');
        adb.check.implementation = function () { return false; };
      } catch (e) {}

      try {
        var dev = Java.use('com.oculus.appsafety.signals.DeveloperModeSignal');
        dev.check.implementation = function () { return false; };
      } catch (e) {}

      installed = true;
      console.log('[JL] AppSafety hooks installed (root hidden from Meta)');
    });
    return installed;
  }

  // Retry loop: class may not be loaded yet when we inject
  var attempts = 0;
  var timer = setInterval(function () {
    attempts++;
    try {
      if (typeof Java !== 'undefined' && Java.available && installHooks()) {
        clearInterval(timer);
        return;
      }
    } catch (e) {}
    if (attempts >= 600) {
      console.log('[JL] AppSafety: gave up after 600 attempts');
      clearInterval(timer);
    }
  }, 100);
})();
