/*
 * Jollys Loader - Root Hide
 * Based on TruffleLoader v3.0.3's root_hide.js (Java-only)
 * + Process.attachModuleObserver polyfill for pre-16 Frida
 *
 * NO native Interceptor hooks. Those destroy performance by
 * hooking read/open/stat/strstr on every call in the process.
 * TruffleLoader handles Frida detection at IL2CPP level instead.
 */

'use strict';

// ===================================================================
// POLYFILL: Process.attachModuleObserver (for Frida < 16)
// Without this, TruffleLoader's IL2CPP bridge can't initialize.
// Simulates the observer by polling enumerateModulesSync.
// Auto-stops after 60 seconds to avoid permanent CPU drain.
// ===================================================================
if (typeof Process !== 'undefined' && typeof Process.attachModuleObserver !== 'function') {
    (function() {
        var known = {};
        var startTime = Date.now();
        var TIMEOUT = 60000;
        Process.attachModuleObserver = function(observer) {
            try {
                Process.enumerateModulesSync().forEach(function(mod) {
                    known[mod.path] = true;
                    try { if (observer.onModuleLoaded) observer.onModuleLoaded(mod); } catch(e) {}
                });
            } catch(e) {}
            var iv = setInterval(function() {
                if (Date.now() - startTime > TIMEOUT) {
                    clearInterval(iv);
                    return;
                }
                try {
                    Process.enumerateModulesSync().forEach(function(mod) {
                        if (!known[mod.path]) {
                            known[mod.path] = true;
                            try { if (observer.onModuleLoaded) observer.onModuleLoaded(mod); } catch(e) {}
                        }
                    });
                } catch(e) {}
            }, 250);
            return { detach: function() { clearInterval(iv); } };
        };
        console.log('[hide] polyfill: Process.attachModuleObserver installed (60s timeout)');
    })();
}

// ===================================================================
// JAVA ROOT HIDING (from TruffleLoader v3.0.3)
// Lightweight: only hooks Java framework methods, no native overhead.
// ===================================================================
(function () {
  if (typeof Java === 'undefined' || !Java.available) {
    return;
  }

  var seen = {};
  function once(tag) {
    if (seen[tag]) return false;
    seen[tag] = true;
    return true;
  }

  var ROOT_PATHS = [
    '/su', '/system/bin/su', '/system/xbin/su', '/sbin/su',
    '/data/local/xbin/su', '/data/local/bin/su', '/system/sd/xbin/su',
    '/system/bin/failsafe/su', '/data/local/su', '/su/bin/su',
    '/vendor/bin/su', '/cache/su', '/data/su',
    '/system/app/Superuser.apk', '/system/etc/init.d/99SuperSUDaemon',
    '/dev/com.koushikdutta.superuser.daemon/', '/system/xbin/daemonsu',
    '/data/adb/magisk', '/data/adb/ksu', '/system/bin/magisk'
  ];

  var ROOT_PACKAGES = [
    'com.koushikdutta.superuser', 'com.thirdparty.superuser',
    'eu.chainfire.supersu', 'com.noshufou.android.su',
    'com.zachspong.temprootremovejb', 'com.ramdroid.appquarantine',
    'com.ramdroid.appquarantinepro', 'com.koushikdutta.rommanager',
    'com.koushikdutta.rommanager.license', 'com.dimonvideo.luckypatcher',
    'com.chelpus.lackypatch', 'com.topjohnwu.magisk',
    'me.weishu.kernelsu', 'com.sukisu.nova', 'tir.am.isu',
    'io.github.vvb2060.magisk', 'com.formyhm.hideroot'
  ];

  function isRootPath(path) {
    if (!path) return false;
    for (var i = 0; i < ROOT_PATHS.length; i++) {
      if (path.indexOf(ROOT_PATHS[i]) !== -1) return true;
    }
    if (path.indexOf('frida') !== -1) return true;
    return false;
  }

  function isRootCommand(cmd) {
    if (!cmd) return false;
    var c = String(cmd).toLowerCase();
    if (c.indexOf('which su') !== -1) return true;
    if (c.indexOf('/su') !== -1) return true;
    if (c.indexOf('superuser') !== -1) return true;
    if (c.indexOf('magisk') !== -1) return true;
    if (c.indexOf('kernelsu') !== -1) return true;
    if (c.indexOf('ksud') !== -1) return true;
    if (c.indexOf('su -c') !== -1) return true;
    if (c.indexOf('frida') !== -1) return true;
    return false;
  }

  function isRootPackage(pkg) {
    if (!pkg) return false;
    return ROOT_PACKAGES.indexOf(String(pkg)) !== -1;
  }

  var silent;

  Java.perform(function () {
    try {
      var Runtime = Java.use('java.lang.Runtime');
      var StringArray = Java.array('java.lang.String', ['/system/bin/true']);
      silent = Runtime.getRuntime().exec(StringArray);
    } catch (e) {
      silent = null;
    }

    function fakeProcess() {
      return silent;
    }

    // File.exists: hide root paths
    try {
      var File = Java.use('java.io.File');
      File.exists.implementation = function () {
        var path = null;
        try { path = this.getAbsolutePath(); } catch (e) { return this.exists(); }
        if (isRootPath(path)) {
          if (once('exists:' + path)) console.log('[hide] file hidden: ' + path);
          return false;
        }
        return this.exists();
      };
    } catch (e) {}

    // Runtime.exec: block root commands
    try {
      var Runtime2 = Java.use('java.lang.Runtime');
      var overloads = Runtime2.exec.overloads;
      for (var i = 0; i < overloads.length; i++) {
        (function (over) {
          over.implementation = function () {
            var first = arguments.length > 0 ? arguments[0] : null;
            var text = '';
            try {
              if (first !== null && first !== undefined) {
                text = first.getClass().isArray()
                  ? Array.prototype.join.call(first, ' ')
                  : String(first);
              }
            } catch (e) { text = ''; }
            if (isRootCommand(text)) {
              if (once('exec:' + text)) console.log('[hide] exec blocked: ' + text.slice(0, 90));
              var fp = fakeProcess();
              if (fp !== null) return fp;
            }
            return over.apply(this, arguments);
          };
        })(overloads[i]);
      }
    } catch (e) {}

    // ProcessBuilder.start: block root commands
    try {
      var PB = Java.use('java.lang.ProcessBuilder');
      PB.start.implementation = function () {
        var text = '';
        try { text = String(this.command()); } catch (e) { text = ''; }
        if (isRootCommand(text)) {
          if (once('pb:' + text)) console.log('[hide] builder blocked: ' + text.slice(0, 90));
          var fp = fakeProcess();
          if (fp !== null) return fp;
        }
        return this.start();
      };
    } catch (e) {}

    // Build properties
    try {
      var Build = Java.use('android.os.Build');
      Build.TAGS.value = 'release-keys';
      Build.TYPE.value = 'user';
    } catch (e) {}

    // SystemProperties
    try {
      var Props = Java.use('android.os.SystemProperties');
      var getters = Props.get.overloads;
      for (var j = 0; j < getters.length; j++) {
        (function (over) {
          if (over.argumentTypes.length !== 1) return;
          over.implementation = function (key) {
            var k = String(key);
            if (k === 'ro.debuggable') return '0';
            if (k === 'ro.secure') return '1';
            if (k === 'ro.build.tags') return 'release-keys';
            if (k === 'ro.build.type') return 'user';
            if (k === 'service.adb.root') return '0';
            if (k === 'init.svc.adbd') return 'stopped';
            return over.call(this, key);
          };
        })(getters[j]);
      }
    } catch (e) {}

    // PackageManager: hide root packages
    try {
      var PM = Java.use('android.app.ApplicationPackageManager');
      var gi = PM.getPackageInfo.overloads;
      for (var n = 0; n < gi.length; n++) {
        (function (over) {
          over.implementation = function () {
            var pkg = arguments.length > 0 ? String(arguments[0]) : '';
            if (isRootPackage(pkg)) {
              if (once('pkg:' + pkg)) console.log('[hide] package hidden: ' + pkg);
              var NNF = Java.use('android.content.pm.PackageManager$NameNotFoundException');
              throw NNF.$new(pkg);
            }
            return over.apply(this, arguments);
          };
        })(gi[n]);
      }
    } catch (e) {}

    // UnixFileSystem: hide root paths from access checks
    try {
      var UFS = Java.use('java.io.UnixFileSystem');
      UFS.checkAccess.implementation = function (file, access) {
        var path = '';
        try { path = String(file); } catch (e) { path = ''; }
        if (isRootPath(path)) return false;
        return this.checkAccess(file, access);
      };
    } catch (e) {}

    // Debug: hide debugger
    try {
      var Debug = Java.use('android.os.Debug');
      Debug.isDebuggerConnected.implementation = function () { return false; };
      Debug.waitingForDebugger.implementation = function () { return false; };
    } catch (e) {}

    // TelephonyManager: spoof carrier info
    try {
      var TM = Java.use('android.telephony.TelephonyManager');
      TM.getNetworkOperatorName.implementation = function () { return 'T-Mobile'; };
      TM.getSimOperatorName.implementation = function () { return 'T-Mobile'; };
      TM.getLine1Number.implementation = function () { return '+1234567890'; };
    } catch (e) {}

    // SSL: bypass certificate verification
    try {
      var TMI = Java.use('com.android.org.conscrypt.TrustManagerImpl');
      TMI.verifyChain.implementation = function (untrustedChain) {
        return untrustedChain;
      };
    } catch (e) {}

    try {
      var TMI2 = Java.use('com.android.org.conscrypt.TrustManagerImpl');
      TMI2.checkTrustedRecursive.implementation = function () {
        return Java.use('java.util.ArrayList').$new();
      };
    } catch (e) {}

    console.log('[hide] root hiding active (java-only, no native overhead)');
  });
})();
