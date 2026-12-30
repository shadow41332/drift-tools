/*
 * v27 - root hooks
 * 150 dmg + head5x + rapid3x + anti-cheat + discord bypass always on
 * in-game menu: X cycle, Y toggle
 */
'use strict';
(function() {

var TAG = '[np]';
var hooks = 0;
var installed = false;
function log(msg) { console.log(TAG + ' ' + msg); }

// ============================================================
// TOGGLE CONFIG  (changed in-game via menu)
// ============================================================
var CFG = {
    ammo:1, reload:1, credits:1, speed:1, auto:1,
    rapid:1, silent:1, range:1, esp:1, godMode:0
};
var MK = ['ammo','reload','credits','speed','auto','rapid','silent','range','esp','godMode'];
var ML = ['INF AMMO','NO RELOAD','MAX CREDS','SPEED+FLY','FULL AUTO','RAPID FIRE','SILENT','MAX RANGE','ESP','GOD MODE'];
var mIdx = 0, mShow = 0;

// ============================================================
// IL2CPP API
// ============================================================
var api = {};
function initApi() {
    var names = [
        'il2cpp_domain_get','il2cpp_domain_get_assemblies',
        'il2cpp_assembly_get_image','il2cpp_image_get_name',
        'il2cpp_image_get_class_count','il2cpp_image_get_class',
        'il2cpp_class_get_name','il2cpp_class_get_namespace',
        'il2cpp_class_get_method_from_name',
        'il2cpp_class_get_methods','il2cpp_method_get_name',
        'il2cpp_method_get_param_count',
        'il2cpp_string_new','il2cpp_object_new',
        'il2cpp_class_get_type','il2cpp_type_get_object',
        'il2cpp_init'
    ];
    var sigs = {
        il2cpp_domain_get:['pointer',[]],
        il2cpp_domain_get_assemblies:['pointer',['pointer','pointer']],
        il2cpp_assembly_get_image:['pointer',['pointer']],
        il2cpp_image_get_name:['pointer',['pointer']],
        il2cpp_image_get_class_count:['uint32',['pointer']],
        il2cpp_image_get_class:['pointer',['pointer','uint32']],
        il2cpp_class_get_name:['pointer',['pointer']],
        il2cpp_class_get_namespace:['pointer',['pointer']],
        il2cpp_class_get_method_from_name:['pointer',['pointer','pointer','int']],
        il2cpp_class_get_methods:['pointer',['pointer','pointer']],
        il2cpp_method_get_name:['pointer',['pointer']],
        il2cpp_method_get_param_count:['uint32',['pointer']],
        il2cpp_string_new:['pointer',['pointer']],
        il2cpp_object_new:['pointer',['pointer']],
        il2cpp_class_get_type:['pointer',['pointer']],
        il2cpp_type_get_object:['pointer',['pointer']],
        il2cpp_init:['pointer',['pointer']]
    };
    var ok = 0;
    for (var i = 0; i < names.length; i++) {
        var n = names[i];
        var a = Module.findExportByName('libil2cpp.so', n);
        if (a) { api[n] = new NativeFunction(a, sigs[n][0], sigs[n][1]); ok++; }
    }
    log('api ' + ok + '/17');
    return ok;
}

// ============================================================
// UTILS
// ============================================================
function rs(p) {
    if (!p || p.isNull()) return '';
    try { return p.readUtf8String(); } catch(e) { return ''; }
}
function safe(p) {
    if (!p || p.isNull()) return false;
    return p.compare(ptr(0x10000)) > 0;
}
function getImg() {
    var dom = api.il2cpp_domain_get();
    if (!dom || dom.isNull()) return null;
    var sp = Memory.alloc(8);
    var asms = api.il2cpp_domain_get_assemblies(dom, sp);
    if (!asms || asms.isNull()) return null;
    var c = sp.readU32();
    for (var i = 0; i < c; i++) {
        var a = asms.add(i * 8).readPointer();
        if (!a || a.isNull()) continue;
        var im = api.il2cpp_assembly_get_image(a);
        if (!im || im.isNull()) continue;
        if (rs(api.il2cpp_image_get_name(im)).indexOf('Assembly-CSharp') !== -1) return im;
    }
    return null;
}
function findCls(img, ns, name) {
    try {
        var c = api.il2cpp_image_get_class_count(img);
        for (var i = 0; i < c; i++) {
            var k = api.il2cpp_image_get_class(img, i);
            if (k.isNull()) continue;
            if (rs(api.il2cpp_class_get_name(k)) === name &&
                rs(api.il2cpp_class_get_namespace(k)) === ns) return k;
        }
    } catch(e) {}
    return null;
}
function findAllCls(ns, name) {
    try {
        var dom = api.il2cpp_domain_get();
        var sp = Memory.alloc(8);
        var asms = api.il2cpp_domain_get_assemblies(dom, sp);
        var ac = sp.readU32();
        for (var i = 0; i < ac; i++) {
            var a = asms.add(i * 8).readPointer();
            if (!a || a.isNull()) continue;
            var im = api.il2cpp_assembly_get_image(a);
            if (!im || im.isNull()) continue;
            var cc = api.il2cpp_image_get_class_count(im);
            for (var j = 0; j < cc; j++) {
                var k = api.il2cpp_image_get_class(im, j);
                if (k.isNull()) continue;
                if (rs(api.il2cpp_class_get_name(k)) === name &&
                    rs(api.il2cpp_class_get_namespace(k)) === ns) return k;
            }
        }
    } catch(e) {}
    return null;
}
function getImpl(klass, name, pc) {
    try {
        var s = Memory.allocUtf8String(name);
        var m = api.il2cpp_class_get_method_from_name(klass, s, pc);
        if (m && !m.isNull()) {
            var p = m.readPointer();
            if (p && !p.isNull()) return p;
        }
    } catch(e) {}
    return null;
}
function getMI(klass, name, pc) {
    try {
        var s = Memory.allocUtf8String(name);
        return api.il2cpp_class_get_method_from_name(klass, s, pc);
    } catch(e) { return null; }
}
function ilStr(t) {
    if (!api.il2cpp_string_new) return ptr(0);
    try { return api.il2cpp_string_new(Memory.allocUtf8String(t)); }
    catch(e) { return ptr(0); }
}
function scanMethods(klass, label) {
    if (!api.il2cpp_class_get_methods) return;
    try {
        var iter = Memory.alloc(8); iter.writePointer(ptr(0));
        var out = [], m;
        while (!(m = api.il2cpp_class_get_methods(klass, iter)).isNull()) {
            out.push(rs(api.il2cpp_method_get_name(m)) + '(' +
                      api.il2cpp_method_get_param_count(m) + ')');
        }
        log('[SCAN] ' + label + ': ' + out.join(', '));
    } catch(e) {}
}

// ============================================================
// IN-GAME MENU (X=cycle Y=toggle)
// ============================================================
var selfRig = null;
var ovrGetDown = null, ovrGDMI = null;
var dazzleFn = null, dazzleMI = null;
var menuTextMesh = null, setTextFn = null, setTextMI = null;
var menuBuilt = false;

function setupMenu(PlayerRig) {
    // find OVRInput
    var OVR = findAllCls('', 'OVRInput');
    if (OVR) {
        scanMethods(OVR, 'OVRInput');
        // try 2-param GetDown(Button,Controller)
        var p = getImpl(OVR, 'GetDown', 2);
        var mi = getMI(OVR, 'GetDown', 2);
        if (p && mi && !mi.isNull()) {
            ovrGetDown = new NativeFunction(p, 'bool', ['int','int','pointer']);
            ovrGDMI = mi;
            log('MENU: OVRInput.GetDown(2) OK');
        } else {
            // try 1-param
            p = getImpl(OVR, 'GetDown', 1);
            mi = getMI(OVR, 'GetDown', 1);
            if (p && mi && !mi.isNull()) {
                ovrGetDown = new NativeFunction(p, 'bool', ['int','pointer']);
                ovrGDMI = mi;
                log('MENU: OVRInput.GetDown(1) OK');
            }
        }
    }
    if (!ovrGetDown) log('MENU: no OVRInput (menu wont work in-game)');

    // dazzle for feedback flash
    var di = getImpl(PlayerRig, 'Dazzle', 1);
    var dm = getMI(PlayerRig, 'Dazzle', 1);
    if (di && dm && !dm.isNull()) {
        dazzleFn = new NativeFunction(di, 'void', ['pointer','float','pointer']);
        dazzleMI = dm;
    }

    // try build TextMesh display
    try { buildTextMesh(PlayerRig); } catch(e) { log('MENU: textmesh err ' + e.message); }

    // hook Update for menu tick
    var ui = getImpl(PlayerRig, 'Update', 0);
    if (ui) {
        Interceptor.attach(ui, { onEnter: function(a) {
            if (safe(a[0])) { selfRig = a[0]; try { menuTick(); } catch(e) {} }
        }});
        hooks++;
        log('MENU: Update hook OK');
    }
}

function buildTextMesh(PlayerRig) {
    if (!api.il2cpp_object_new || !api.il2cpp_string_new) return;
    var GOCls = findAllCls('UnityEngine', 'GameObject');
    var TMCls = findAllCls('UnityEngine', 'TextMesh');
    if (!GOCls || !TMCls) { log('MENU: no GO/TM class'); return; }

    // resolve TextMesh.set_text
    var sti = getImpl(TMCls, 'set_text', 1);
    var stm = getMI(TMCls, 'set_text', 1);
    if (sti && stm && !stm.isNull()) {
        setTextFn = new NativeFunction(sti, 'void', ['pointer','pointer','pointer']);
        setTextMI = stm;
        log('MENU: set_text OK');
    }

    // resolve AddComponent, Transform, etc for creating the mesh
    var addImpl = getImpl(GOCls, 'AddComponent', 1);
    var addMI = getMI(GOCls, 'AddComponent', 1);
    var ctorImpl = getImpl(GOCls, '.ctor', 1);
    var ctorMI = getMI(GOCls, '.ctor', 1);
    if (!addImpl || !ctorImpl) {
        // try 0-param ctor
        ctorImpl = getImpl(GOCls, '.ctor', 0);
        ctorMI = getMI(GOCls, '.ctor', 0);
    }
    if (!addImpl) { log('MENU: no AddComponent'); return; }

    // get_HeadT for parenting
    var htImpl = getImpl(PlayerRig, 'get_HeadT', 0);
    var htMI = getMI(PlayerRig, 'get_HeadT', 0);

    // Transform methods
    var TransCls = findAllCls('UnityEngine', 'Transform');
    var CompCls = findAllCls('UnityEngine', 'Component');

    // store everything for deferred creation (must happen on main thread from Update)
    menuBuildData = {
        GOCls:GOCls, TMCls:TMCls,
        addImpl:addImpl, addMI:addMI,
        ctorImpl:ctorImpl, ctorMI:ctorMI, ctorPC: ctorImpl ? (getImpl(GOCls,'.ctor',1) ? 1 : 0) : -1,
        htImpl:htImpl, htMI:htMI,
        TransCls:TransCls, CompCls:CompCls
    };
    log('MENU: build data ready (deferred to Update)');
}

var menuBuildData = null;

function createMenuNow() {
    if (menuBuilt || !menuBuildData || !selfRig) return;
    menuBuilt = true;
    var d = menuBuildData;
    try {
        var go = api.il2cpp_object_new(d.GOCls);
        if (!safe(go)) { log('MENU: object_new fail'); return; }

        // call constructor
        if (d.ctorPC === 1) {
            var fn = new NativeFunction(d.ctorImpl, 'void', ['pointer','pointer','pointer']);
            fn(go, ilStr('_menu'), d.ctorMI || ptr(0));
        } else if (d.ctorPC === 0) {
            var fn0 = new NativeFunction(d.ctorImpl, 'void', ['pointer','pointer']);
            fn0(go, d.ctorMI || ptr(0));
        }

        // AddComponent(Type) for TextMesh
        var tmType = api.il2cpp_class_get_type(d.TMCls);
        var tmTypeObj = api.il2cpp_type_get_object(tmType);
        if (!safe(tmTypeObj)) { log('MENU: type_get fail'); return; }
        var addFn = new NativeFunction(d.addImpl, 'pointer', ['pointer','pointer','pointer']);
        var tm = addFn(go, tmTypeObj, d.addMI || ptr(0));
        if (!safe(tm)) { log('MENU: AddComponent fail'); return; }
        menuTextMesh = tm;

        // set font size
        var sfImpl = getImpl(d.TMCls, 'set_fontSize', 1);
        var sfMI = getMI(d.TMCls, 'set_fontSize', 1);
        if (sfImpl) new NativeFunction(sfImpl,'void',['pointer','int','pointer'])(tm, 28, sfMI||ptr(0));

        var scImpl = getImpl(d.TMCls, 'set_characterSize', 1);
        var scMI = getMI(d.TMCls, 'set_characterSize', 1);
        if (scImpl) new NativeFunction(scImpl,'void',['pointer','float','pointer'])(tm, 0.4, scMI||ptr(0));

        var saImpl = getImpl(d.TMCls, 'set_anchor', 1);
        var saMI = getMI(d.TMCls, 'set_anchor', 1);
        if (saImpl) new NativeFunction(saImpl,'void',['pointer','int','pointer'])(tm, 4, saMI||ptr(0));

        // parent to head
        if (d.htImpl && d.CompCls && d.TransCls) {
            var headT = new NativeFunction(d.htImpl,'pointer',['pointer','pointer'])(selfRig, d.htMI||ptr(0));
            var gtImpl = getImpl(d.CompCls, 'get_transform', 0);
            var gtMI = getMI(d.CompCls, 'get_transform', 0);
            if (gtImpl && safe(headT)) {
                var menuT = new NativeFunction(gtImpl,'pointer',['pointer','pointer'])(go, gtMI||ptr(0));
                if (safe(menuT)) {
                    var spImpl = getImpl(d.TransCls, 'SetParent', 2);
                    var spMI = getMI(d.TransCls, 'SetParent', 2);
                    if (spImpl) new NativeFunction(spImpl,'void',['pointer','pointer','int','pointer'])(menuT, headT, 0, spMI||ptr(0));

                    var lpImpl = getImpl(d.TransCls, 'set_localPosition', 1);
                    var lpMI = getMI(d.TransCls, 'set_localPosition', 1);
                    if (lpImpl) new NativeFunction(lpImpl,'void',['pointer','float','float','float','pointer'])(menuT, 0.0, -0.15, 1.5, lpMI||ptr(0));

                    var lsImpl = getImpl(d.TransCls, 'set_localScale', 1);
                    var lsMI = getMI(d.TransCls, 'set_localScale', 1);
                    if (lsImpl) new NativeFunction(lsImpl,'void',['pointer','float','float','float','pointer'])(menuT, 0.008, 0.008, 0.008, lsMI||ptr(0));
                }
            }
        }
        log('MENU: TextMesh created');
    } catch(e) { log('MENU: create err ' + e.message); }
}

function getMenuStr() {
    var t = '== MODS v27 ==\n';
    t += '[ALWAYS] 150DMG HEAD5x RAPID3x LASER AUTH\n';
    for (var i = 0; i < MK.length; i++) {
        t += (i === mIdx ? '> ' : '  ') + ML[i] + ' ' + (CFG[MK[i]] ? '[ON]' : '[OFF]') + '\n';
    }
    t += 'A/X=next B/Y=toggle';
    return t;
}

function updateMenu() {
    if (menuTextMesh && setTextFn) {
        try { setTextFn(menuTextMesh, ilStr(getMenuStr()), setTextMI); } catch(e) {}
    }
}

function hideMenu() {
    if (menuTextMesh && setTextFn) {
        try { setTextFn(menuTextMesh, ilStr(''), setTextMI); } catch(e) {}
    }
}

function menuTick() {
    if (!menuBuilt && selfRig) createMenuNow();
    if (!ovrGetDown) return;

    var xDown = false, yDown = false;
    try {
        if (ovrGDMI) {
            // A(0x1) or X(0x100) = cycle, B(0x2) or Y(0x200) = toggle
            var is2p = ovrGetDown.length === 3;
            xDown = is2p
                ? (ovrGetDown(0x1, -1, ovrGDMI) || ovrGetDown(0x100, -1, ovrGDMI))
                : (ovrGetDown(0x1, ovrGDMI) || ovrGetDown(0x100, ovrGDMI));
        }
    } catch(e) {}
    try {
        if (ovrGDMI) {
            var is2p2 = ovrGetDown.length === 3;
            yDown = is2p2
                ? (ovrGetDown(0x2, -1, ovrGDMI) || ovrGetDown(0x200, -1, ovrGDMI))
                : (ovrGetDown(0x2, ovrGDMI) || ovrGetDown(0x200, ovrGDMI));
        }
    } catch(e) {}

    if (xDown) {
        mIdx = (mIdx + 1) % MK.length;
        mShow = 240;
        updateMenu();
        log('MENU: -> ' + ML[mIdx] + ' ' + (CFG[MK[mIdx]] ? 'ON' : 'OFF'));
    }

    if (yDown && mShow > 0) {
        CFG[MK[mIdx]] = CFG[MK[mIdx]] ? 0 : 1;
        mShow = 240;
        updateMenu();
        log('MENU: ' + ML[mIdx] + ' = ' + (CFG[MK[mIdx]] ? 'ON' : 'OFF'));
        if (dazzleFn && selfRig && safe(selfRig)) {
            try { dazzleFn(selfRig, 0.08, dazzleMI); } catch(e) {}
        }
    }

    if (mShow > 0) { mShow--; if (mShow === 0) hideMenu(); }
}

// ============================================================
// DISCORD AUTH BYPASS (always on) - v2 deep scan
// ============================================================
var authBypassed = false;

function setupAuth(Account, img) {
    // 1) FULL Account dump - log every method so we can see what exists
    if (Account) {
        log('AUTH: === FULL ACCOUNT DUMP ===');
        scanMethods(Account, 'Account');

        // hook all boolean-looking getters to true
        var trueNames = [
            'get_IsLoggedIn','get_LoggedIn','get_IsAuthenticated','get_Authenticated',
            'get_IsConnected','get_Connected','get_HasSession','get_IsOnline',
            'get_IsSignedIn','get_SignedIn','get_Valid','get_IsValid',
            'get_Ready','get_IsReady','get_IsLinked','get_Linked',
            'get_Alive','get_IsAlive','get_Active','get_IsActive'
        ];
        // hook all lock/error getters to false
        var falseNames = [
            'get_IsLocked','get_Locked','get_IsBanned','get_Banned',
            'get_IsBlocked','get_Blocked','get_IsSuspended','get_Suspended',
            'get_IsOffline','get_Offline','get_IsDead','get_Dead',
            'get_NeedsLogin','get_NeedsAuth','get_RequiresLogin'
        ];
        for (var i = 0; i < trueNames.length; i++) {
            var ai = getImpl(Account, trueNames[i], 0);
            if (ai) {
                try {
                    Interceptor.attach(ai, { onLeave: function(r) { r.replace(ptr(1)); } });
                    hooks++; log('  AUTH: ' + trueNames[i] + ' -> true');
                } catch(e) {}
            }
        }
        for (var i2 = 0; i2 < falseNames.length; i2++) {
            var fi = getImpl(Account, falseNames[i2], 0);
            if (fi) {
                try {
                    Interceptor.attach(fi, { onLeave: function(r) { r.replace(ptr(0)); } });
                    hooks++; log('  AUTH: ' + falseNames[i2] + ' -> false');
                } catch(e) {}
            }
        }
    }

    // 2) broad class scan: Discord, Auth, Login, Lock, Server, Connect, Net, Scene, UI, Lobby
    var searchTerms = ['Discord','Auth','Login','OAuth','Token','Credential',
                       'Lock','Server','Connect','Lobby','Scene','Menu',
                       'Network','Net','Session','Social','Platform','Web'];
    var foundClasses = [];
    try {
        var dom = api.il2cpp_domain_get();
        var sp = Memory.alloc(8);
        var asms = api.il2cpp_domain_get_assemblies(dom, sp);
        var ac = sp.readU32();
        for (var ai2 = 0; ai2 < ac; ai2++) {
            var a = asms.add(ai2 * 8).readPointer();
            if (!a || a.isNull()) continue;
            var im = api.il2cpp_assembly_get_image(a);
            if (!im || im.isNull()) continue;
            var cc = api.il2cpp_image_get_class_count(im);
            for (var ci = 0; ci < cc; ci++) {
                var k = api.il2cpp_image_get_class(im, ci);
                if (k.isNull()) continue;
                var cn = rs(api.il2cpp_class_get_name(k));
                var ns = rs(api.il2cpp_class_get_namespace(k));
                if (!cn) continue;
                var hit = false;
                for (var si = 0; si < searchTerms.length; si++) {
                    if (cn.indexOf(searchTerms[si]) !== -1) { hit = true; break; }
                }
                if (hit) {
                    log('  AUTH-SCAN: ' + ns + '.' + cn);
                    scanMethods(k, ns + '.' + cn);
                    foundClasses.push({k:k, cn:cn, ns:ns});
                }
            }
        }
    } catch(e) { log('AUTH-SCAN err: ' + e.message); }

    // 3) hook auth/lock getters on ALL found classes
    for (var fc = 0; fc < foundClasses.length; fc++) {
        hookAuthGetters(foundClasses[fc].k, foundClasses[fc].cn);
    }

    // 4) hook Discord Game SDK native lib if present
    hookDiscordSDK();

    // 5) hook UnityWebRequest to intercept/log auth calls
    hookWebRequests();

    authBypassed = true;
    log('AUTH: bypass v2 installed (found ' + foundClasses.length + ' classes)');
}

function hookAuthGetters(klass, label) {
    // force auth-looking getters true, lock-looking getters false
    try {
        var iter = Memory.alloc(8); iter.writePointer(ptr(0));
        var m;
        while (!(m = api.il2cpp_class_get_methods(klass, iter)).isNull()) {
            var mn = rs(api.il2cpp_method_get_name(m));
            var pc = api.il2cpp_method_get_param_count(m);
            if (pc !== 0) continue;
            var forceTrue = false, forceFalse = false;
            // true: anything with Login/Auth/Connect/Valid/Ready/Online/Active/Alive/Signed
            if (/^get_.*(?:Login|Auth|Connect|Valid|Ready|Online|Active|Alive|Signed|Link|Verified)/.test(mn)) forceTrue = true;
            // false: anything with Lock/Ban/Block/Suspend/Offline/Error/Fail/Dead/Need
            if (/^get_.*(?:Lock|Ban|Block|Suspend|Offline|Error|Fail|Dead|Need|Require|Kick)/.test(mn)) forceFalse = true;
            if (!forceTrue && !forceFalse) continue;
            var p = m.readPointer();
            if (!p || p.isNull() || !safe(p)) continue;
            var val = forceTrue ? 1 : 0;
            try {
                Interceptor.attach(p, { onLeave: (function(v) { return function(r) { r.replace(ptr(v)); }; })(val) });
                hooks++; log('  AUTH: ' + label + '.' + mn + ' -> ' + val);
            } catch(e) {}
        }
    } catch(e) {}
}

function hookDiscordSDK() {
    var discordMod = Process.findModuleByName('libdiscord_game_sdk.so');
    if (!discordMod) {
        var sym = Module.findExportByName(null, 'DiscordCreate');
        if (sym) {
            try {
                Interceptor.attach(sym, { onLeave: function(r) { r.replace(ptr(0)); } });
                log('AUTH: DiscordCreate -> OK'); hooks++;
            } catch(e) {}
        } else { log('AUTH: no Discord SDK lib'); }
        return;
    }
    log('AUTH: Discord SDK at ' + discordMod.base);
    var exports = discordMod.enumerateExports();
    for (var i = 0; i < exports.length; i++) {
        var n = exports[i].name;
        log('AUTH-SDK: ' + n);
        if (n.indexOf('Create') !== -1 || n.indexOf('GetCurrentUser') !== -1 ||
            n.indexOf('get_current_user') !== -1) {
            try {
                Interceptor.attach(exports[i].address, { onLeave: function(r) { r.replace(ptr(0)); } });
                hooks++; log('AUTH: SDK ' + n + ' -> 0');
            } catch(e) {}
        }
    }
}

function readIL2String(obj) {
    if (!safe(obj)) return '';
    try {
        var len = obj.add(0x10).readS32();
        var chars = obj.add(0x14);
        var s = '';
        for (var c = 0; c < len && c < 300; c++)
            s += String.fromCharCode(chars.add(c*2).readU16());
        return s;
    } catch(e) { return ''; }
}

function hookWebRequests() {
    var UWR = findAllCls('UnityEngine.Networking', 'UnityWebRequest');
    if (!UWR) { log('AUTH: no UnityWebRequest'); return; }
    scanMethods(UWR, 'UnityWebRequest');

    var guImpl = getImpl(UWR, 'get_url', 0);
    var guMI = getMI(UWR, 'get_url', 0);
    var getUrlFn = null;
    if (guImpl) getUrlFn = new NativeFunction(guImpl, 'pointer', ['pointer','pointer']);

    // log every URL + spoof errors away
    var swImpl = getImpl(UWR, 'SendWebRequest', 0);
    if (swImpl && getUrlFn) {
        Interceptor.attach(swImpl, { onEnter: function(a) {
            try {
                if (!safe(a[0])) return;
                var urlObj = getUrlFn(a[0], guMI || ptr(0));
                var url = readIL2String(urlObj);
                if (url) log('AUTH-URL: ' + url);
            } catch(e) {}
        }});
        hooks++; log('AUTH: URL logger OK');
    }

    // force isNetworkError -> false
    var neImpl = getImpl(UWR, 'get_isNetworkError', 0);
    if (neImpl) {
        Interceptor.attach(neImpl, { onLeave: function(r) { r.replace(ptr(0)); } });
        hooks++; log('AUTH: isNetworkError -> false');
    }
    // force isHttpError -> false
    var heImpl = getImpl(UWR, 'get_isHttpError', 0);
    if (heImpl) {
        Interceptor.attach(heImpl, { onLeave: function(r) { r.replace(ptr(0)); } });
        hooks++; log('AUTH: isHttpError -> false');
    }
    // force result -> 0 (Success)
    var resImpl = getImpl(UWR, 'get_result', 0);
    if (resImpl) {
        Interceptor.attach(resImpl, { onLeave: function(r) { r.replace(ptr(0)); } });
        hooks++; log('AUTH: get_result -> Success');
    }
    // force responseCode -> 200
    var rcImpl = getImpl(UWR, 'get_responseCode', 0);
    if (rcImpl) {
        Interceptor.attach(rcImpl, { onLeave: function(r) { r.replace(ptr(200)); } });
        hooks++; log('AUTH: responseCode -> 200');
    }
    // force error string to null
    var errImpl = getImpl(UWR, 'get_error', 0);
    if (errImpl) {
        Interceptor.attach(errImpl, { onLeave: function(r) { r.replace(ptr(0)); } });
        hooks++; log('AUTH: get_error -> null');
    }

    // also scan NullPoint namespace for any server/connect/login/error handler classes
    hookNPServerClasses();
}

function hookNPServerClasses() {
    var img;
    try { img = getImg(); } catch(e) { return; }
    if (!img) return;

    // scan every NullPoint class for server/auth/error related methods
    var npClasses = [];
    try {
        var cc = api.il2cpp_image_get_class_count(img);
        for (var i = 0; i < cc; i++) {
            var k = api.il2cpp_image_get_class(img, i);
            if (k.isNull()) continue;
            var cn = rs(api.il2cpp_class_get_name(k));
            var ns = rs(api.il2cpp_class_get_namespace(k));
            if (ns !== 'NullPoint') continue;
            npClasses.push({k:k, cn:cn});
        }
    } catch(e) {}

    log('AUTH: scanning ' + npClasses.length + ' NullPoint classes');

    for (var ci = 0; ci < npClasses.length; ci++) {
        var klass = npClasses[ci].k;
        var cn = npClasses[ci].cn;
        try {
            var iter = Memory.alloc(8); iter.writePointer(ptr(0));
            var m;
            while (!(m = api.il2cpp_class_get_methods(klass, iter)).isNull()) {
                var mn = rs(api.il2cpp_method_get_name(m));
                var pc = api.il2cpp_method_get_param_count(m);

                // log any method with server/auth/lock/error/login/connect/online/discord in name
                var lower = mn.toLowerCase();
                if (lower.indexOf('server') !== -1 || lower.indexOf('auth') !== -1 ||
                    lower.indexOf('lock') !== -1 || lower.indexOf('error') !== -1 ||
                    lower.indexOf('login') !== -1 || lower.indexOf('connect') !== -1 ||
                    lower.indexOf('online') !== -1 || lower.indexOf('discord') !== -1 ||
                    lower.indexOf('fail') !== -1 || lower.indexOf('kick') !== -1 ||
                    lower.indexOf('ban') !== -1 || lower.indexOf('block') !== -1 ||
                    lower.indexOf('reach') !== -1 || lower.indexOf('service') !== -1 ||
                    lower.indexOf('network') !== -1 || lower.indexOf('token') !== -1) {
                    log('  NP-AUTH: ' + cn + '.' + mn + '(' + pc + ')');
                }

                // hook 0-param getters that return lock/error/fail/ban/block -> false
                if (pc === 0 && /^get_.*(?:Lock|Error|Fail|Ban|Block|Kick|Offline|Dead|Need|Require)/.test(mn)) {
                    var p = m.readPointer();
                    if (safe(p)) {
                        try {
                            Interceptor.attach(p, { onLeave: function(r) { r.replace(ptr(0)); } });
                            hooks++; log('  NP-AUTH: ' + cn + '.' + mn + ' -> false');
                        } catch(e) {}
                    }
                }
                // hook 0-param getters that return online/connected/valid/ready -> true
                if (pc === 0 && /^get_.*(?:Online|Connected|Valid|Ready|Auth|Login|Signed|Active|Alive|Verified)/.test(mn)) {
                    var p2 = m.readPointer();
                    if (safe(p2)) {
                        try {
                            Interceptor.attach(p2, { onLeave: function(r) { r.replace(ptr(1)); } });
                            hooks++; log('  NP-AUTH: ' + cn + '.' + mn + ' -> true');
                        } catch(e) {}
                    }
                }

                // hook error/fail callbacks to suppress (return early)
                if (pc <= 1 && /^(?:On|Handle)(?:Error|Fail|Disconnect|Timeout|Kick|Ban|Lock)/.test(mn)) {
                    var p3 = m.readPointer();
                    if (safe(p3)) {
                        try {
                            Interceptor.replace(p3, new NativeCallback(function() {}, 'void', ['pointer','pointer']));
                            hooks++; log('  NP-AUTH: ' + cn + '.' + mn + ' -> BLOCKED');
                        } catch(e) {}
                    }
                }
            }
        } catch(e) {}
    }
}

// ============================================================
// ESP
// ============================================================
var matchRef = null, espFns = {}, espLog1 = false;

function setupEsp(Match, PlayerRig, img) {
    scanMethods(PlayerRig, 'PlayerRig');
    scanMethods(Match, 'Match');

    var fi = getImpl(Match, 'get_foes', 0);
    var fm = getMI(Match, 'get_foes', 0);
    if (fi && fm && !fm.isNull()) {
        espFns.getFoes = new NativeFunction(fi, 'pointer', ['pointer','pointer']);
        espFns.getFoesMI = fm;
        log('ESP: get_foes OK');
    } else { log('ESP: get_foes MISS'); return; }

    var gi = getImpl(PlayerRig, 'get_gameObject', 0);
    var gm = getMI(PlayerRig, 'get_gameObject', 0);
    if (gi && gm && !gm.isNull()) {
        espFns.getGO = new NativeFunction(gi, 'pointer', ['pointer','pointer']);
        espFns.getGOMI = gm;
    }

    var GOCls = findAllCls('UnityEngine', 'GameObject');
    if (GOCls) {
        scanMethods(GOCls, 'GameObject');
        var si = getImpl(GOCls, 'set_layer', 1);
        var sm = getMI(GOCls, 'set_layer', 1);
        if (si && sm && !sm.isNull()) {
            espFns.setLayer = new NativeFunction(si, 'void', ['pointer','int','pointer']);
            espFns.setLayerMI = sm;
            log('ESP: set_layer OK');
        }
    }
    setInterval(espTick, 800);
    log('ESP: timer ON');
}

function readList(obj) {
    if (!safe(obj)) return [];
    var out = [];
    try {
        var inner = obj.add(0x10).readPointer();
        var size = obj.add(0x18).readS32();
        if (safe(inner) && size > 0 && size < 32) {
            for (var i = 0; i < size; i++) {
                var e = inner.add(0x20 + i*8).readPointer();
                if (safe(e)) out.push(e);
            }
            if (out.length > 0) return out;
        }
    } catch(e) {}
    try {
        var len = obj.add(0x18).readU32();
        if (len > 0 && len < 32) {
            for (var j = 0; j < len; j++) {
                var e2 = obj.add(0x20 + j*8).readPointer();
                if (safe(e2)) out.push(e2);
            }
        }
    } catch(e) {}
    return out;
}

function espTick() {
    if (!CFG.esp) return;
    if (!matchRef) {
        if (!espLog1) { log('ESP: waiting matchRef'); espLog1 = true; }
        return;
    }
    if (!espFns.getFoes) return;
    try {
        var foes = espFns.getFoes(matchRef, espFns.getFoesMI);
        var enemies = readList(foes);
        if (enemies.length > 0 && !espFns.lc) {
            log('ESP: ' + enemies.length + ' enemies');
            espFns.lc = true;
        }
        for (var i = 0; i < enemies.length; i++) {
            try {
                if (espFns.getGO && espFns.setLayer) {
                    var go = espFns.getGO(enemies[i], espFns.getGOMI);
                    if (safe(go)) espFns.setLayer(go, 10, espFns.setLayerMI);
                }
            } catch(e) {}
        }
    } catch(e) {
        if (!espFns.le) { log('ESP err: ' + e.message); espFns.le = true; }
    }
}

// ============================================================
// INSTALL HOOKS
// ============================================================
function go() {
    if (installed) return;
    installed = true;
    log('v25 installing...');

    var img;
    try { img = getImg(); } catch(e) { log('err: ' + e.message); return; }
    if (!img) { log('no image'); return; }

    var Weapon = findCls(img, 'NullPoint', 'Weapon');
    var Match = findCls(img, 'NullPoint', 'Match');
    var PlayerRig = findCls(img, 'NullPoint', 'PlayerRig');
    var Hitbox = findCls(img, 'NullPoint', 'Hitbox');
    var Shop = findCls(img, 'NullPoint', 'Shop');
    var Account = findCls(img, 'NullPoint', 'Account');

    // === ANTI-CHEAT (always on) ===
    if (Match) {
        var di = getImpl(Match, 'get_DamageAllowed', 0);
        if (di) {
            try {
                Interceptor.attach(di, {
                    onEnter: function(a) { if (safe(a[0])) matchRef = a[0]; },
                    onLeave: function(r) { r.replace(ptr(1)); }
                });
                hooks++; log('  OK: AntiCheat(DmgOK)');
            } catch(e) {}
        }
        var hi = getImpl(Match, 'Harms', 1);
        if (hi) {
            try {
                Interceptor.attach(hi, { onLeave: function(r) { r.replace(ptr(1)); } });
                hooks++; log('  OK: AntiCheat(Harms)');
            } catch(e) {}
        }
    }

    // === CREDITS (toggle) ===
    if (Account) {
        var pi = getImpl(Account, 'Purse', 0);
        if (pi) {
            try {
                Interceptor.attach(pi, { onLeave: function(r) { if (CFG.credits) r.replace(ptr(9999)); } });
                hooks++; log('  OK: Credits');
            } catch(e) {}
        }
    }
    if (Shop) {
        var si = getImpl(Shop, 'Points', 0);
        if (si) {
            try {
                Interceptor.attach(si, { onLeave: function(r) { if (CFG.credits) r.replace(ptr(9999)); } });
                hooks++; log('  OK: Points');
            } catch(e) {}
        }
    }

    // === NO RELOAD (toggle) ===
    if (Weapon) {
        var ri = getImpl(Weapon, 'get_Reloading', 0);
        if (ri) {
            try {
                Interceptor.attach(ri, { onLeave: function(r) { if (CFG.reload) r.replace(ptr(0)); } });
                hooks++; log('  OK: NoReload');
            } catch(e) {}
        }
    }

    // === TryFire: 150dmg(always) + toggleable mods ===
    if (Weapon) {
        var tf = getImpl(Weapon, 'TryFire', 4);
        if (tf) {
            try {
                Interceptor.attach(tf, {
                    onEnter: function(a) {
                        try {
                            var w = a[0]; if (!safe(w)) return;
                            this.w = w;
                            this.sAmmo = w.add(0x38).readS32();
                            // always: zero recoil on instance
                            w.add(0x3c).writeFloat(0);
                            w.add(0x50).writeFloat(0);
                            w.add(0x54).writeFloat(0);
                            w.add(0x58).writeFloat(0);

                            var d = w.add(0x20).readPointer();
                            if (!safe(d)) return;
                            this.d = d;
                            this.oDmg = d.add(0x28).readFloat();
                            this.oSprd = d.add(0x30).readFloat();
                            this.oHead = d.add(0x3c).readFloat();
                            this.oKick = d.add(0x40).readFloat();
                            this.oRec = d.add(0x44).readFloat();
                            this.oAuto = d.add(0x54).readU8();
                            this.oRpm = d.add(0x2c).readFloat();
                            this.oRng = d.add(0x38).readFloat();
                            this.oSil = d.add(0x91).readU8();

                            // ALWAYS: 150 body, laser aim, headshots x5, rapid 3x
                            d.add(0x28).writeFloat(150.0);
                            d.add(0x30).writeFloat(0.0);
                            d.add(0x3c).writeFloat(5.0);
                            d.add(0x40).writeFloat(0.0);
                            d.add(0x44).writeFloat(0.0);
                            if (this.oRpm > 0) d.add(0x2c).writeFloat(this.oRpm * 3);

                            // TOGGLE: full auto
                            if (CFG.auto) d.add(0x54).writeU8(1);
                            // TOGGLE: max range
                            if (CFG.range) d.add(0x38).writeFloat(9999.0);
                            // TOGGLE: silent
                            if (CFG.silent) d.add(0x91).writeU8(1);
                        } catch(e) {}
                    },
                    onLeave: function() {
                        try {
                            if (CFG.ammo && this.w && safe(this.w))
                                this.w.add(0x38).writeS32(this.sAmmo);
                            if (this.d && safe(this.d)) {
                                if (this.oDmg > 0) this.d.add(0x28).writeFloat(this.oDmg);
                                this.d.add(0x30).writeFloat(this.oSprd);
                                if (this.oHead > 0) this.d.add(0x3c).writeFloat(this.oHead);
                                this.d.add(0x40).writeFloat(this.oKick);
                                this.d.add(0x44).writeFloat(this.oRec);
                                this.d.add(0x54).writeU8(this.oAuto);
                                this.d.add(0x38).writeFloat(this.oRng);
                                this.d.add(0x91).writeU8(this.oSil);
                            }
                        } catch(e) {}
                    }
                });
                hooks++; log('  OK: TryFire(150dmg+laser+toggles)');
            } catch(e) { log('  err: TryFire ' + e.message); }
        }
    }

    // === HITBOX: all zones = head (always) ===
    if (Hitbox) {
        var ha = getImpl(Hitbox, 'Add', 3);
        if (ha) {
            try {
                Interceptor.attach(ha, {
                    onEnter: function(a) {
                        try { this.hb = a[0]; a[2] = ptr(1); a[3] = ptr(0); } catch(e) {}
                    },
                    onLeave: function() {
                        try {
                            if (this.hb && safe(this.hb)) {
                                this.hb.add(0x28).writeU8(1);
                                this.hb.add(0x29).writeU8(0);
                            }
                        } catch(e) {}
                    }
                });
                hooks++; log('  OK: Hitbox(allHead)');
            } catch(e) {}
        }
    }

    // === SPEED + FLY (toggle) ===
    if (PlayerRig) {
        var bi = getImpl(PlayerRig, 'Boosting', 0);
        if (bi) {
            try {
                Interceptor.attach(bi, { onEnter: function(a) {
                    if (CFG.speed && safe(a[0])) a[0].add(0xa4).writeFloat(999.0);
                }});
                hooks++; log('  OK: Speed');
            } catch(e) {}
        }
        var fi2 = getImpl(PlayerRig, 'Fly', 2);
        if (fi2) {
            try {
                Interceptor.attach(fi2, { onEnter: function(a) {
                    if (CFG.speed && safe(a[0])) a[0].add(0xa4).writeFloat(999.0);
                }});
                hooks++; log('  OK: Fly');
            } catch(e) {}
        }
    }

    // === GOD MODE: block incoming damage (toggle, off by default) ===
    if (PlayerRig) {
        var nh = getImpl(PlayerRig, 'NetHurt', 2);
        if (nh) {
            try {
                Interceptor.attach(nh, { onEnter: function(a) {
                    if (CFG.godMode && safe(a[0]) && selfRig && a[0].compare(selfRig) === 0) {
                        a[1] = ptr(0);
                    }
                }});
                hooks++; log('  OK: GodMode(NetHurt)');
            } catch(e) {}
        }
    }

    // === AUTH BYPASS (always on) ===
    try { setupAuth(Account, img); } catch(e) { log('AUTH err: ' + e.message); }

    log('=== ' + hooks + ' hooks ===');

    // menu + esp
    if (PlayerRig) { try { setupMenu(PlayerRig); } catch(e) { log('MENU err: ' + e.message); } }
    if (Match && PlayerRig) { try { setupEsp(Match, PlayerRig, img); } catch(e) { log('ESP err: ' + e.message); } }
}

// ============================================================
// BOOTSTRAP
// ============================================================
log('wait...');
var wt = setInterval(function() {
    var m = Process.findModuleByName('libil2cpp.so');
    if (m) { clearInterval(wt); onReady(m); }
}, 200);

function onReady(mod) {
    log('il2cpp at ' + mod.base);
    initApi();
    var ia = Module.findExportByName('libil2cpp.so', 'il2cpp_init');
    if (ia) {
        try {
            Interceptor.attach(ia, { onLeave: function() {
                log('il2cpp_init done');
                setTimeout(go, 100);
            }});
            log('hooked il2cpp_init');
        } catch(e) {}
    }
    setTimeout(function() { if (!installed) try { go(); } catch(e) {} }, 5000);
    setTimeout(function() { if (!installed) try { go(); } catch(e) {} }, 10000);
}

})();
