#!/usr/bin/env python3
"""Self-contained APK builder for the SmartDarts WebView app.

No Android SDK required: writes classes.dex, binary AndroidManifest.xml,
resources.arsc, an aligned zip and an APK Signature Scheme v2 signature.
Usage: build_apk.py <www_dir> <out.apk> [versionCode] [versionName]
"""
import hashlib, io, os, struct, sys, zlib, zipfile, datetime

PKG = "app.smartdarts"
ACT = "app.smartdarts.MainActivity"
BG = 0xFF0B0D14

def u16(v): return struct.pack('<H', v)
def u32(v): return struct.pack('<I', v & 0xffffffff)
def u64(v): return struct.pack('<Q', v)

# ----------------------------------------------------------------------------- DEX
def uleb(n):
    out = bytearray()
    while True:
        b = n & 0x7f; n >>= 7
        if n: out.append(b | 0x80)
        else: out.append(b); return bytes(out)

def shorty_of(t): return 'L' if t[0] in 'L[' else t

class Dex:
    def __init__(self):
        self.strings, self.types, self.protos, self.fields, self.methods = set(), set(), set(), set(), set()
        self.classes = []
    def S(self, s): self.strings.add(s); return ('s', s)
    def T(self, d): self.types.add(d); self.strings.add(d); return ('t', d)
    def P(self, ret, params):
        self.T(ret); [self.T(p) for p in params]
        sh = shorty_of(ret) + ''.join(shorty_of(p) for p in params)
        self.strings.add(sh)
        key = (ret, tuple(params)); self.protos.add(key); return key
    def F(self, cls, name, typ):
        self.T(cls); self.T(typ); self.S(name)
        k = (cls, name, typ); self.fields.add(k); return ('f', k)
    def M(self, cls, name, ret, params=()):
        self.T(cls); self.S(name); p = self.P(ret, params)
        k = (cls, name, p); self.methods.add(k); return ('m', k)
    def add_class(self, name, access, sup, interfaces=(), fields=(), direct=(), virtual=(), method_annotations=()):
        self.T(name); self.T(sup); [self.T(i) for i in interfaces]
        self.classes.append(dict(name=name, access=access, sup=sup, interfaces=tuple(interfaces), fields=list(fields),
                                 direct=list(direct), virtual=list(virtual), mann=list(method_annotations)))

    def build(self):
        strings = sorted(self.strings, key=lambda s: s.encode('utf-16-be'))
        sidx = {s: i for i, s in enumerate(strings)}
        types = sorted(self.types, key=lambda t: sidx[t]); tidx = {t: i for i, t in enumerate(types)}
        protos = sorted(self.protos, key=lambda p: (tidx[p[0]], [tidx[x] for x in p[1]])); pidx = {p: i for i, p in enumerate(protos)}
        fields = sorted(self.fields, key=lambda f: (tidx[f[0]], sidx[f[1]], tidx[f[2]])); fidx = {f: i for i, f in enumerate(fields)}
        methods = sorted(self.methods, key=lambda m: (tidx[m[0]], sidx[m[1]], pidx[m[2]])); midx = {m: i for i, m in enumerate(methods)}
        def R(ref):
            k, v = ref
            return {'s': sidx, 't': tidx, 'f': fidx, 'm': midx}[k][v]

        n_ids = 0x70 + 4*len(strings) + 4*len(types) + 12*len(protos) + 8*len(fields) + 8*len(methods) + 32*len(self.classes)
        data = bytearray(); data_off = n_ids
        mapitems = []  # (type, count, offset)
        def cur(): return data_off + len(data)
        def align(a):
            while cur() % a: data.append(0)

        # code items
        code_off = {}
        first = None; count = 0
        for c in self.classes:
            for m in c['direct'] + c['virtual']:
                align(4)
                if first is None: first = cur()
                regs, ins, outs, insns = m['code']
                words = []
                for ins_fn in insns: words += ins_fn(R)
                code_off[id(m)] = cur()
                data += u16(regs) + u16(ins) + u16(outs) + u16(0) + u32(0) + u32(len(words))
                data += b''.join(u16(w) for w in words)
                count += 1
        if count: mapitems.append((0x2001, count, first))
        # type lists
        align(4)
        tl_off = {}; tl_list = []
        for p in protos:
            if p[1]: tl_list.append(p[1])
        for c in self.classes:
            if c['interfaces']: tl_list.append(c['interfaces'])
        first = None; count = 0
        for tl in tl_list:
            if tl in tl_off: continue
            align(4)
            if first is None: first = cur()
            tl_off[tl] = cur(); count += 1
            data += u32(len(tl)) + b''.join(u16(tidx[t]) for t in tl)
        if count: mapitems.append((0x1001, count, first))
        # annotations: annotation_item (align 1)
        ann_item_off = {}
        first = None; count = 0
        for c in self.classes:
            for (mref, atype) in c['mann']:
                if atype in ann_item_off: continue
                if first is None: first = cur()
                ann_item_off[atype] = cur(); count += 1
                data += bytes([1]) + uleb(tidx[atype]) + uleb(0)  # VISIBILITY_RUNTIME, no elements
        if count: mapitems.append((0x2004, count, first))
        ann_set_off = {}
        first = None; count = 0
        for atype, off in ann_item_off.items():
            align(4)
            if first is None: first = cur()
            ann_set_off[atype] = cur(); count += 1
            data += u32(1) + u32(off)
        if count: mapitems.append((0x1003, count, first))
        dir_off = {}
        first = None; count = 0
        for c in self.classes:
            if not c['mann']: continue
            align(4)
            if first is None: first = cur()
            dir_off[c['name']] = cur(); count += 1
            ms = sorted(((R(mref), ann_set_off[at]) for mref, at in c['mann']))
            data += u32(0) + u32(0) + u32(len(ms)) + u32(0)
            for mi, so in ms: data += u32(mi) + u32(so)
        if count: mapitems.append((0x2006, count, first))
        # class data
        cd_off = {}
        first = None; count = 0
        for c in self.classes:
            if first is None: first = cur()
            cd_off[c['name']] = cur(); count += 1
            inst = sorted(((R(f), acc) for f, acc in c['fields']))
            dm = sorted(((R(m['ref']), m['access'], code_off[id(m)]) for m in c['direct']))
            vm = sorted(((R(m['ref']), m['access'], code_off[id(m)]) for m in c['virtual']))
            data += uleb(0) + uleb(len(inst)) + uleb(len(dm)) + uleb(len(vm))
            prev = 0
            for fi, acc in inst: data += uleb(fi - prev) + uleb(acc); prev = fi
            for lst in (dm, vm):
                prev = 0
                for mi, acc, co in lst: data += uleb(mi - prev) + uleb(acc) + uleb(co); prev = mi
        mapitems.append((0x2000, count, first))
        # string data
        sd_off = []
        first = cur()
        for s in strings:
            sd_off.append(cur())
            data += uleb(len(s.encode('utf-16-le')) // 2) + s.encode('utf-8') + b'\0'
        mapitems.append((0x2002, len(strings), first))
        # map list
        align(4)
        map_off = cur()
        head = [(0x0000, 1, 0), (0x0001, len(strings), 0x70)]
        o = 0x70 + 4*len(strings)
        def sec(t, n, sz):
            nonlocal o
            if n: head.append((t, n, o))
            o += n*sz
        sec(0x0002, len(types), 4); sec(0x0003, len(protos), 12); sec(0x0004, len(fields), 8)
        sec(0x0005, len(methods), 8); sec(0x0006, len(self.classes), 32)
        allmap = head + mapitems + [(0x1000, 1, map_off)]
        allmap.sort(key=lambda x: x[2])
        data += u32(len(allmap))
        for t, n, off in allmap: data += u16(t) + u16(0) + u32(n) + u32(off)
        align(4)

        ids = bytearray()
        for i in range(len(strings)): ids += u32(sd_off[i])
        for t in types: ids += u32(sidx[t])
        for p in protos:
            sh = shorty_of(p[0]) + ''.join(shorty_of(x) for x in p[1])
            ids += u32(sidx[sh]) + u32(tidx[p[0]]) + u32(tl_off[p[1]] if p[1] else 0)
        for f in fields: ids += u16(tidx[f[0]]) + u16(tidx[f[2]]) + u32(sidx[f[1]])
        for m in methods: ids += u16(tidx[m[0]]) + u16(pidx[m[2]]) + u32(sidx[m[1]])
        for c in self.classes:
            ids += (u32(tidx[c['name']]) + u32(c['access']) + u32(tidx[c['sup']]) +
                    u32(tl_off[c['interfaces']] if c['interfaces'] else 0) + u32(0xffffffff) +
                    u32(dir_off.get(c['name'], 0)) + u32(cd_off[c['name']]) + u32(0))
        assert 0x70 + len(ids) == data_off
        file_size = data_off + len(data)
        o = 0x70
        hdr = bytearray(b'dex\n035\0' + b'\0'*4 + b'\0'*20)
        hdr += u32(file_size) + u32(0x70) + u32(0x12345678) + u32(0) + u32(0) + u32(map_off)
        def cnt(n, sz):
            nonlocal o
            r = u32(n) + u32(o if n else 0); o += n*sz; return r
        hdr += cnt(len(strings), 4) + cnt(len(types), 4) + cnt(len(protos), 12) + cnt(len(fields), 8) + cnt(len(methods), 8) + cnt(len(self.classes), 32)
        hdr += u32(len(data)) + u32(data_off)
        assert len(hdr) == 0x70
        out = bytearray(hdr + ids + data)
        out[12:32] = hashlib.sha1(out[32:]).digest()
        out[8:12] = u32(zlib.adler32(bytes(out[12:])))
        return bytes(out)

# instruction encoders
def i10x(op): return lambda R: [op]
def i11n(op, a, lit): return lambda R: [op | (a << 8) | ((lit & 0xf) << 12)]
def i11x(op, a): return lambda R: [op | (a << 8)]
def i21c(op, a, ref): return lambda R: [op | (a << 8), R(ref)]
def i21s(op, a, lit): return lambda R: [op | (a << 8), lit & 0xffff]
def i31i(op, a, lit): return lambda R: [op | (a << 8), lit & 0xffff, (lit >> 16) & 0xffff]
def i22c(op, a, b, ref): return lambda R: [op | (a << 8) | (b << 12), R(ref)]
def i21t(op, a, off): return lambda R: [op | (a << 8), off & 0xffff]
def i35c(op, regs, ref):
    r = list(regs) + [0]*(5 - len(regs))
    return lambda R: [op | (r[4] << 8) | (len(regs) << 12), R(ref), r[0] | (r[1] << 4) | (r[2] << 8) | (r[3] << 12)]
RETURN_VOID, CONST4, CONST16, CONST, CONST_STRING, NEW_INSTANCE = 0x0e, 0x12, 0x13, 0x14, 0x1a, 0x22
MOVE_RESULT, MOVE_RESULT_OBJ, IF_NEZ, IGET_OBJ, IPUT_OBJ = 0x0a, 0x0c, 0x39, 0x54, 0x5b
INV_VIRTUAL, INV_SUPER, INV_DIRECT, INV_STATIC = 0x6e, 0x6f, 0x70, 0x71

BACK_JS = "(function(){try{return !!(window.SD_onBack&&window.SD_onBack());}catch(e){return false;}})()"

def make_dex():
    d = Dex()
    V, Z, I = 'V', 'Z', 'I'
    OBJ, STR, CS = 'Ljava/lang/Object;', 'Ljava/lang/String;', 'Ljava/lang/CharSequence;'
    ACTV, BUNDLE, WIN, VIEW = 'Landroid/app/Activity;', 'Landroid/os/Bundle;', 'Landroid/view/Window;', 'Landroid/view/View;'
    WV, WS, WVC, VCB = 'Landroid/webkit/WebView;', 'Landroid/webkit/WebSettings;', 'Landroid/webkit/WebViewClient;', 'Landroid/webkit/ValueCallback;'
    JSI, INTENT, CTX = 'Landroid/webkit/JavascriptInterface;', 'Landroid/content/Intent;', 'Landroid/content/Context;'
    MAIN, CB, BR = 'Lapp/smartdarts/MainActivity;', 'Lapp/smartdarts/MainActivity$1;', 'Lapp/smartdarts/MainActivity$Bridge;'
    f_web = d.F(MAIN, 'web', WV)
    f_cb_outer = d.F(CB, 'this$0', MAIN)
    f_br_outer = d.F(BR, 'this$0', MAIN)
    d.T(JSI)

    m_act_init = d.M(ACTV, '<init>', V)
    m_obj_init = d.M(OBJ, '<init>', V)
    main_init = dict(ref=d.M(MAIN, '<init>', V), access=0x10001,
                     code=(1, 1, 1, [i35c(INV_DIRECT, [0], m_act_init), i10x(RETURN_VOID)]))
    # onCreate: v0..v3 locals, v4=this, v5=bundle
    oc = [
        i35c(INV_SUPER, [4, 5], d.M(ACTV, 'onCreate', V, [BUNDLE])),
        i35c(INV_VIRTUAL, [4], d.M(ACTV, 'getWindow', WIN)),
        i11x(MOVE_RESULT_OBJ, 0),
        i31i(CONST, 1, BG),
        i35c(INV_VIRTUAL, [0, 1], d.M(WIN, 'setStatusBarColor', V, [I])),
        i35c(INV_VIRTUAL, [0, 1], d.M(WIN, 'setNavigationBarColor', V, [I])),
        i21s(CONST16, 2, 128),  # FLAG_KEEP_SCREEN_ON
        i35c(INV_VIRTUAL, [0, 2], d.M(WIN, 'addFlags', V, [I])),
        i21c(NEW_INSTANCE, 0, d.T(WV)),
        i35c(INV_DIRECT, [0, 4], d.M(WV, '<init>', V, [CTX])),
        i22c(IPUT_OBJ, 0, 4, f_web),
        i35c(INV_VIRTUAL, [0, 1], d.M(WV, 'setBackgroundColor', V, [I])),
        i11n(CONST4, 2, 2),
        i35c(INV_VIRTUAL, [0, 2], d.M(WV, 'setOverScrollMode', V, [I])),
        i35c(INV_VIRTUAL, [0], d.M(WV, 'getSettings', WS)),
        i11x(MOVE_RESULT_OBJ, 2),
        i11n(CONST4, 3, 1),
        i35c(INV_VIRTUAL, [2, 3], d.M(WS, 'setJavaScriptEnabled', V, [Z])),
        i35c(INV_VIRTUAL, [2, 3], d.M(WS, 'setDomStorageEnabled', V, [Z])),
        i35c(INV_VIRTUAL, [2, 3], d.M(WS, 'setDatabaseEnabled', V, [Z])),
        i35c(INV_VIRTUAL, [2, 3], d.M(WS, 'setAllowFileAccess', V, [Z])),
        i21s(CONST16, 3, 100),
        i35c(INV_VIRTUAL, [2, 3], d.M(WS, 'setTextZoom', V, [I])),
        i21c(NEW_INSTANCE, 2, d.T(WVC)),
        i35c(INV_DIRECT, [2], d.M(WVC, '<init>', V)),
        i35c(INV_VIRTUAL, [0, 2], d.M(WV, 'setWebViewClient', V, [WVC])),
        i21c(NEW_INSTANCE, 2, d.T(BR)),
        i35c(INV_DIRECT, [2, 4], d.M(BR, '<init>', V, [MAIN])),
        i21c(CONST_STRING, 3, d.S('SDNative')),
        i35c(INV_VIRTUAL, [0, 2, 3], d.M(WV, 'addJavascriptInterface', V, [OBJ, STR])),
        i35c(INV_VIRTUAL, [4, 0], d.M(ACTV, 'setContentView', V, [VIEW])),
        i21c(CONST_STRING, 2, d.S('file:///android_asset/www/index.html')),
        i35c(INV_VIRTUAL, [0, 2], d.M(WV, 'loadUrl', V, [STR])),
        i10x(RETURN_VOID),
    ]
    on_create = dict(ref=d.M(MAIN, 'onCreate', V, [BUNDLE]), access=0x4, code=(6, 2, 3, oc))
    ob = [
        i22c(IGET_OBJ, 0, 3, f_web),
        i21c(CONST_STRING, 1, d.S(BACK_JS)),
        i21c(NEW_INSTANCE, 2, d.T(CB)),
        i35c(INV_DIRECT, [2, 3], d.M(CB, '<init>', V, [MAIN])),
        i35c(INV_VIRTUAL, [0, 1, 2], d.M(WV, 'evaluateJavascript', V, [STR, VCB])),
        i10x(RETURN_VOID),
    ]
    on_back = dict(ref=d.M(MAIN, 'onBackPressed', V), access=0x1, code=(4, 1, 3, ob))
    d.add_class(MAIN, 0x1, ACTV, fields=[(f_web, 0x2)], direct=[main_init], virtual=[on_create, on_back])

    def inner_init(cls, fref):
        return dict(ref=d.M(cls, '<init>', V, [MAIN]), access=0x10000,
                    code=(2, 2, 1, [i35c(INV_DIRECT, [0], m_obj_init), i22c(IPUT_OBJ, 1, 0, fref), i10x(RETURN_VOID)]))
    # $1.onReceiveValue(Object): v0 local, v1 this, v2 value
    rv = [
        i21c(CONST_STRING, 0, d.S('true')),                                    # 0 (2)
        i35c(INV_VIRTUAL, [0, 2], d.M(STR, 'equals', Z, [OBJ])),               # 2 (3)
        i11x(MOVE_RESULT, 0),                                                  # 5 (1)
        i21t(IF_NEZ, 0, 7),                                                    # 6 (2) -> 13
        i22c(IGET_OBJ, 0, 1, f_cb_outer),                                      # 8 (2)
        i35c(INV_VIRTUAL, [0], d.M(ACTV, 'finish', V)),                        # 10 (3)
        i10x(RETURN_VOID),                                                     # 13
    ]
    d.add_class(CB, 0x0, OBJ, interfaces=[VCB], fields=[(f_cb_outer, 0x1010)],
                direct=[inner_init(CB, f_cb_outer)],
                virtual=[dict(ref=d.M(CB, 'onReceiveValue', V, [OBJ]), access=0x1, code=(3, 2, 2, rv))])
    # Bridge.shareText(String): v0,v1 locals, v2 this, v3 text
    st = [
        i21c(NEW_INSTANCE, 0, d.T(INTENT)),
        i21c(CONST_STRING, 1, d.S('android.intent.action.SEND')),
        i35c(INV_DIRECT, [0, 1], d.M(INTENT, '<init>', V, [STR])),
        i21c(CONST_STRING, 1, d.S('text/plain')),
        i35c(INV_VIRTUAL, [0, 1], d.M(INTENT, 'setType', INTENT, [STR])),
        i21c(CONST_STRING, 1, d.S('android.intent.extra.TEXT')),
        i35c(INV_VIRTUAL, [0, 1, 3], d.M(INTENT, 'putExtra', INTENT, [STR, STR])),
        i21c(CONST_STRING, 1, d.S('Save SmartDarts backup')),
        i35c(INV_STATIC, [0, 1], d.M(INTENT, 'createChooser', INTENT, [INTENT, CS])),
        i11x(MOVE_RESULT_OBJ, 0),
        i22c(IGET_OBJ, 1, 2, f_br_outer),
        i35c(INV_VIRTUAL, [1, 0], d.M(ACTV, 'startActivity', V, [INTENT])),
        i10x(RETURN_VOID),
    ]
    share = dict(ref=d.M(BR, 'shareText', V, [STR]), access=0x1, code=(4, 2, 3, st))
    # Bridge.openUrl(String): open a link (e.g. the update APK) in the phone's browser
    URI = 'Landroid/net/Uri;'
    ou = [
        i35c(INV_STATIC, [3], d.M(URI, 'parse', URI, [STR])),
        i11x(MOVE_RESULT_OBJ, 1),
        i21c(NEW_INSTANCE, 0, d.T(INTENT)),
        i21c(CONST_STRING, 3, d.S('android.intent.action.VIEW')),
        i35c(INV_DIRECT, [0, 3, 1], d.M(INTENT, '<init>', V, [STR, URI])),
        i22c(IGET_OBJ, 1, 2, f_br_outer),
        i35c(INV_VIRTUAL, [1, 0], d.M(ACTV, 'startActivity', V, [INTENT])),
        i10x(RETURN_VOID),
    ]
    open_url = dict(ref=d.M(BR, 'openUrl', V, [STR]), access=0x1, code=(4, 2, 3, ou))
    d.add_class(BR, 0x1, OBJ, fields=[(f_br_outer, 0x1010)], direct=[inner_init(BR, f_br_outer)],
                virtual=[share, open_url], method_annotations=[(share['ref'], JSI), (open_url['ref'], JSI)])
    return d.build()

# ----------------------------------------------------------------------------- string pool / AXML
def string_pool(strings):
    offs, body = [], bytearray()
    for s in strings:
        offs.append(len(body))
        e = s.encode('utf-16-le'); n = len(e) // 2
        body += (u16(n) if n < 0x8000 else u16(0x8000 | (n >> 16)) + u16(n & 0xffff)) + e + b'\0\0'
    while len(body) % 4: body += b'\0'
    hs = 28; start = hs + 4*len(strings)
    size = start + len(body)
    return u16(1) + u16(hs) + u32(size) + u32(len(strings)) + u32(0) + u32(0) + u32(start) + u32(0) + b''.join(u32(o) for o in offs) + bytes(body)

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ATTR = dict(theme=0x01010000, label=0x01010001, icon=0x01010002, name=0x01010003, exported=0x01010010,
            configChanges=0x0101001f, minSdkVersion=0x0101020c, versionCode=0x0101021b, versionName=0x0101021c,
            windowSoftInputMode=0x0101022b, targetSdkVersion=0x01010270, allowBackup=0x01010280,
            hardwareAccelerated=0x010102d3, drawable=0x01010199, roundIcon=0x0101052c)

def axml(root):
    """root = (tag, [(ns_is_android, name, (kind, value))], [children])"""
    res_names, other = [], []
    def collect(node):
        tag, attrs, kids = node
        for a, name, (k, v) in attrs:
            if a:
                if name not in res_names: res_names.append(name)
            elif name not in other: other.append(name)
            if k == 'str' and v not in other: other.append(v)
        if tag not in other: other.append(tag)
        for c in kids: collect(c)
    collect(root)
    res_names.sort(key=lambda n: ATTR[n])
    strs = res_names + [s for s in other if s not in res_names] + ['android', ANDROID_NS]
    si = {s: i for i, s in enumerate(strs)}
    pool = string_pool(strs)
    rmap = u16(0x0180) + u16(8) + u32(8 + 4*len(res_names)) + b''.join(u32(ATTR[n]) for n in res_names)
    body = bytearray()
    NO = 0xffffffff
    body += u16(0x0100) + u16(16) + u32(24) + u32(1) + u32(NO) + u32(si['android']) + u32(si[ANDROID_NS])
    def emit(node):
        tag, attrs, kids = node
        enc = []
        for a, name, (k, v) in attrs:
            ns = si[ANDROID_NS] if a else NO
            if k == 'str': raw, dt, dv = si[v], 0x03, si[v]
            elif k == 'int': raw, dt, dv = NO, 0x10, v
            elif k == 'hex': raw, dt, dv = NO, 0x11, v
            elif k == 'bool': raw, dt, dv = NO, 0x12, (0xffffffff if v else 0)
            elif k == 'ref': raw, dt, dv = NO, 0x01, v
            enc.append((ATTR.get(name, 0xffffffff) if a else 0xfffffffe, ns, si[name], raw, dt, dv))
        enc.sort(key=lambda e: e[0])
        ab = b''.join(u32(ns) + u32(n) + u32(raw) + u16(8) + bytes([0, dt]) + u32(dv) for _, ns, n, raw, dt, dv in enc)
        body.extend(u16(0x0102) + u16(16) + u32(36 + len(ab)) + u32(1) + u32(NO) + u32(NO) + u32(si[tag]) +
                    u16(20) + u16(20) + u16(len(enc)) + u16(0) + u16(0) + u16(0) + ab)
        for c in kids: emit(c)
        body.extend(u16(0x0103) + u16(16) + u32(24) + u32(1) + u32(NO) + u32(NO) + u32(si[tag]))
    emit(root)
    body += u16(0x0101) + u16(16) + u32(24) + u32(1) + u32(NO) + u32(si['android']) + u32(si[ANDROID_NS])
    total = 8 + len(pool) + len(rmap) + len(body)
    return u16(0x0003) + u16(8) + u32(total) + pool + rmap + bytes(body)

R_LAUNCHER, R_FG = 0x7f010000, 0x7f010001

def manifest(vcode, vname):
    A = True
    act = ('activity', [(A, 'name', ('str', ACT)), (A, 'exported', ('bool', True)),
                        (A, 'configChanges', ('hex', 0x0FB0)), (A, 'windowSoftInputMode', ('int', 0x10)),
                        (A, 'theme', ('ref', 0x0103022e))],
           [('intent-filter', [], [('action', [(A, 'name', ('str', 'android.intent.action.MAIN'))], []),
                                   ('category', [(A, 'name', ('str', 'android.intent.category.LAUNCHER'))], [])])])
    app = ('application', [(A, 'label', ('str', 'SmartDarts')), (A, 'icon', ('ref', R_LAUNCHER)),
                           (A, 'roundIcon', ('ref', R_LAUNCHER)),
                           (A, 'allowBackup', ('bool', True)), (A, 'hardwareAccelerated', ('bool', True)),
                           (A, 'theme', ('ref', 0x0103022e))], [act])
    return axml(('manifest', [(A, 'versionCode', ('int', vcode)), (A, 'versionName', ('str', vname)),
                              (False, 'package', ('str', PKG))],
                 [('uses-sdk', [(A, 'minSdkVersion', ('int', 24)), (A, 'targetSdkVersion', ('int', 34))], []),
                  ('uses-permission', [(A, 'name', ('str', 'android.permission.INTERNET'))], []), app]))

def adaptive_icon_xml():
    return axml(('adaptive-icon', [], [
        ('background', [(True, 'drawable', ('ref', 0x0106000c))], []),
        ('foreground', [(True, 'drawable', ('ref', R_FG))], [])]))

# ----------------------------------------------------------------------------- resources.arsc
DENS = [('mdpi', 160, 1.0), ('hdpi', 240, 1.5), ('xhdpi', 320, 2.0), ('xxhdpi', 480, 3.0), ('xxxhdpi', 640, 4.0)]

def config(density=0, sdk=0):
    c = bytearray(64); c[0:4] = u32(64); c[14:16] = u16(density); c[24:26] = u16(sdk); return bytes(c)

def arsc():
    gstr = []
    configs = []  # (config, [launcher_path|None, fg_path|None])
    for name, dpi, _ in DENS:
        configs.append((config(dpi, 4), [f'res/mipmap-{name}-v4/ic_launcher.png', f'res/mipmap-{name}-v4/ic_launcher_fg.png']))
    configs.append((config(0xfffe, 26), ['res/mipmap-anydpi-v26/ic_launcher.xml', None]))
    for _, paths in configs:
        for p in paths:
            if p: gstr.append(p)
    gi = {s: i for i, s in enumerate(gstr)}
    gpool = string_pool(gstr)
    tpool = string_pool(['mipmap']); kpool = string_pool(['ic_launcher', 'ic_launcher_fg'])
    chunks = bytearray()
    spec = u16(0x0202) + u16(16) + u32(16 + 8) + bytes([1, 0]) + u16(0) + u32(2) + u32(0x0500) + u32(0x0100)
    chunks += spec
    for cfg, paths in configs:
        offs, ent = [], bytearray()
        for k, p in enumerate(paths):
            if p is None: offs.append(0xffffffff); continue
            offs.append(len(ent))
            ent += u16(8) + u16(0) + u32(k) + u16(8) + bytes([0, 0x03]) + u32(gi[p])
        hs = 20 + len(cfg); start = hs + 4*len(offs)
        chunks += u16(0x0201) + u16(hs) + u32(start + len(ent)) + bytes([1, 0]) + u16(0) + u32(len(offs)) + u32(start) + cfg + b''.join(u32(o) for o in offs) + ent
    name = PKG.encode('utf-16-le').ljust(256, b'\0')
    ph = 288
    pkg_body = tpool + kpool + bytes(chunks)
    pkg = u16(0x0200) + u16(ph) + u32(ph + len(pkg_body)) + u32(0x7f) + name + u32(ph) + u32(1) + u32(ph + len(tpool)) + u32(2) + u32(0) + pkg_body
    return u16(0x0002) + u16(12) + u32(12 + len(gpool) + len(pkg)) + u32(1) + gpool + pkg

# ----------------------------------------------------------------------------- icons
def draw_icon(px, adaptive):
    from PIL import Image, ImageDraw
    import math
    S = px * 4
    img = Image.new('RGBA', (S, S), (11, 13, 20, 255))
    d = ImageDraw.Draw(img)
    c = S / 2
    if not adaptive:
        img = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
        d.rounded_rectangle([S*0.04, S*0.04, S*0.96, S*0.96], radius=S*0.22, fill=(11, 13, 20, 255))
        R = S * 0.38
    else:
        R = S * 0.27  # stays inside the 66/108 safe zone
    order = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5]
    def ring(r, cols):
        for i in range(20):
            a0 = -90 - 9 + i*18
            d.pieslice([c-r, c-r, c+r, c+r], a0, a0+18, fill=cols[i % 2])
    ring(R*1.08, [(30, 32, 40), (30, 32, 40)])
    ring(R, [(220, 38, 38), (22, 163, 74)])
    ring(R*0.94, [(17, 17, 17), (240, 230, 200)])
    ring(R*0.62, [(220, 38, 38), (22, 163, 74)])
    ring(R*0.57, [(17, 17, 17), (240, 230, 200)])
    d.ellipse([c-R*0.1, c-R*0.1, c+R*0.1, c+R*0.1], fill=(22, 163, 74))
    d.ellipse([c-R*0.045, c-R*0.045, c+R*0.045, c+R*0.045], fill=(220, 38, 38))
    # dart stuck near T20 heading from upper right
    tip = (c + R*0.03, c - R*0.62)
    ang = math.radians(-40)
    L = R * 0.95
    tail = (tip[0] + L*math.cos(ang), tip[1] + L*math.sin(ang))
    d.line([tip, tail], fill=(229, 231, 235), width=int(S*0.022))
    bx, by = tip[0] + L*0.25*math.cos(ang), tip[1] + L*0.25*math.sin(ang)
    d.line([(bx, by), (bx + L*0.35*math.cos(ang), by + L*0.35*math.sin(ang))], fill=(156, 163, 175), width=int(S*0.05))
    fx, fy = tail
    for off in (-1, 1):
        pa = ang + off*0.5
        d.polygon([(fx, fy), (fx - R*0.32*math.cos(ang) + R*0.22*math.cos(pa+off*1.2), fy - R*0.32*math.sin(ang) + R*0.22*math.sin(pa+off*1.2)),
                   (fx - R*0.36*math.cos(ang), fy - R*0.36*math.sin(ang))], fill=(34, 197, 94))
    img = img.resize((px, px), Image.LANCZOS)
    b = io.BytesIO(); img.save(b, 'PNG', optimize=True); return b.getvalue()

# ----------------------------------------------------------------------------- zip + sign
def build_zip(files):
    """files: list of (name, bytes, store_aligned)"""
    buf = io.BytesIO()
    zf = zipfile.ZipFile(buf, 'w')
    for name, data, store in files:
        zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        zi.external_attr = 0o644 << 16
        if store:
            zi.compress_type = zipfile.ZIP_STORED
            off = buf.tell() + 30 + len(name.encode())
            pad = (4 - (off + 6) % 4) % 4
            zi.extra = struct.pack('<HHH', 0xD935, 2 + pad, 4) + b'\0'*pad
        else:
            zi.compress_type = zipfile.ZIP_DEFLATED
        zf.writestr(zi, data)
        if store:
            assert (zi.header_offset + 30 + len(name.encode()) + len(zi.extra)) % 4 == 0
    zf.close()
    return buf.getvalue()

def load_key(path):
    from cryptography import x509
    from cryptography.x509.oid import NameOID
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    env_pem = os.environ.get('SIGNING_KEY_PEM')
    if env_pem or os.path.exists(path):
        pem = env_pem.encode() if env_pem else open(path, 'rb').read()
        key = serialization.load_pem_private_key(pem, None)
        cert = x509.load_pem_x509_certificate(pem)
    else:
        if os.environ.get('CI'):
            sys.exit('SIGNING_KEY_PEM secret is missing: refusing to sign with a new key (updates would not install).')
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'SmartDarts'), x509.NameAttribute(NameOID.ORGANIZATION_NAME, 'SmartDarts')])
        now = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now)
                .not_valid_after(now + datetime.timedelta(days=365*40)).sign(key, hashes.SHA256()))
        with open(path, 'wb') as f:
            f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
            f.write(cert.public_bytes(serialization.Encoding.PEM))
    return key, cert

def v2_sign(apk, keypath):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    key, cert = load_key(keypath)
    eocd = apk.rfind(b'PK\x05\x06')
    assert eocd == len(apk) - 22
    cd_size, cd_off = struct.unpack('<II', apk[eocd+12:eocd+20])
    secs = [apk[:cd_off], apk[cd_off:eocd], apk[eocd:]]
    chunks = []
    for s in secs:
        for i in range(0, len(s), 1 << 20):
            c = s[i:i + (1 << 20)]
            chunks.append(hashlib.sha256(b'\xa5' + u32(len(c)) + c).digest())
    top = hashlib.sha256(b'\x5a' + u32(len(chunks)) + b''.join(chunks)).digest()
    lp = lambda b: u32(len(b)) + b
    ALG = 0x0103
    der = cert.public_bytes(serialization.Encoding.DER)
    signed = lp(lp(u32(ALG) + lp(top))) + lp(lp(der)) + lp(b'')
    sig = key.sign(signed, padding.PKCS1v15(), hashes.SHA256())
    spki = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    signer = lp(signed) + lp(lp(u32(ALG) + lp(sig))) + lp(spki)
    val = lp(lp(signer))
    pairs = u64(4 + len(val)) + u32(0x7109871a) + val
    bsize = len(pairs) + 8 + 16
    block = u64(bsize) + pairs + u64(bsize) + b'APK Sig Block 42'
    new_eocd = bytearray(secs[2]); new_eocd[16:20] = u32(cd_off + len(block))
    return secs[0] + block + secs[1] + bytes(new_eocd)

def main():
    www, out = sys.argv[1], sys.argv[2]
    vcode = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    vname = sys.argv[4] if len(sys.argv) > 4 else '1.0'
    here = os.path.dirname(os.path.abspath(__file__))
    files = [('AndroidManifest.xml', manifest(vcode, vname), False), ('classes.dex', make_dex(), False),
             ('resources.arsc', arsc(), True)]
    for name, _, scale in DENS:
        files.append((f'res/mipmap-{name}-v4/ic_launcher.png', draw_icon(int(48*scale), False), True))
        files.append((f'res/mipmap-{name}-v4/ic_launcher_fg.png', draw_icon(int(108*scale), True), True))
    files.append(('res/mipmap-anydpi-v26/ic_launcher.xml', adaptive_icon_xml(), False))
    for root, _, fs in sorted(os.walk(www)):
        for f in sorted(fs):
            p = os.path.join(root, f)
            rel = os.path.relpath(p, www).replace(os.sep, '/')
            data = open(p, 'rb').read()
            files.append(('assets/www/' + rel, data, False))
    # version.js: version, repo, native shell version and git blob hashes of every bundled file (for OTA diffs)
    import json
    shas = {}
    for name, data, _ in files:
        if name.startswith('assets/www/'):
            shas[name[len('assets/www/'):]] = hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()
    native = int(open(os.path.join(here, 'NATIVE_VERSION')).read().strip())
    ver = {'code': vcode, 'name': vname, 'repo': os.environ.get('GITHUB_REPOSITORY', ''), 'native': native, 'files': shas}
    vjs = ('window.SD_VERSION = ' + json.dumps(ver, sort_keys=True) + ';\n').encode()
    files = [f for f in files if f[0] != 'assets/www/js/version.js'] + [('assets/www/js/version.js', vjs, False)]
    apk = v2_sign(build_zip(files), os.environ.get('SIGNING_KEY_FILE', os.path.join(here, 'signing-key.pem')))
    open(out, 'wb').write(apk)
    print(f'wrote {out} ({len(apk)} bytes, {len(files)} entries)')

if __name__ == '__main__':
    main()
