/* SmartDarts — updater.js : in-app over-the-air updates.
 * Checks the GitHub repo's latest release, downloads ONLY the app files that changed (verified against their git
 * blob hashes), stores them on the device (IndexedDB) and restarts into the new version. index.html's loader does
 * the rest. A full APK is only needed when android/NATIVE_VERSION goes up (the Android shell itself changed). */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var V = window.SD_VERSION || { code: 0, name: 'dev', repo: '', files: {} };
  var LS = window.localStorage;
  var CHECK_KEY = 'smartdarts.lastUpdateCheck';
  var U = SD.updater = { version: V, busy: false };

  // Release tags are "v1.N"; the matching versionCode is N + 1 (see .github/workflows/release.yml).
  function codeFromTag(tag) {
    var m = /^v?(\d+)\.(\d+)$/.exec(tag || '');
    return m ? (parseInt(m[1], 10) - 1) * 1000 + parseInt(m[2], 10) + 1 : 0;
  }
  U.codeFromTag = codeFromTag;

  function getJSON(url) {
    return fetch(url, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(url + ' HTTP ' + r.status); return r.json(); });
  }
  function getText(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(url + ' HTTP ' + r.status); return r.arrayBuffer(); });
  }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  // git blob sha1 = sha1("blob <len>\0" + bytes)
  function blobSha(bytes) {
    if (!(window.crypto && crypto.subtle)) return Promise.resolve(null);
    var head = new TextEncoder().encode('blob ' + bytes.byteLength + '\0');
    var all = new Uint8Array(head.length + bytes.byteLength);
    all.set(head, 0); all.set(new Uint8Array(bytes), head.length);
    return crypto.subtle.digest('SHA-1', all).then(hex);
  }

  function idb(mode, fn) {
    return new Promise(function (res, rej) {
      var rq = indexedDB.open('smartdarts-ota', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('blobs'); };
      rq.onerror = function () { rej(rq.error); };
      rq.onsuccess = function () {
        var db = rq.result, tx = db.transaction('blobs', mode), out = fn(tx.objectStore('blobs'));
        tx.oncomplete = function () { db.close(); res(out); };
        tx.onerror = tx.onabort = function () { db.close(); rej(tx.error); };
      };
    });
  }

  function inGame() {
    var c = SD.ui && SD.ui.current && SD.ui.current();
    return !!(c && /^(x01|atw|bobs27)$/.test(c.name));
  }
  function openUrl(url) { if (window.SDNative && SDNative.openUrl) SDNative.openUrl(url); else window.open(url, '_blank'); }

  // Returns a promise of: 'none' | 'updated' | 'native' | 'error'
  var manual = false;
  U.check = function (isManual) {
    manual = !!isManual;
    if (!V.repo) { if (manual) SD.ui.toast('Updates only work in the installed app'); return Promise.resolve('none'); }
    if (U.busy) return Promise.resolve('none');
    U.busy = true;
    try { LS.setItem(CHECK_KEY, String(Date.now())); } catch (_) {}
    var repo = V.repo, rel, code, raw;
    return getJSON('https://api.github.com/repos/' + repo + '/releases/latest').then(function (r) {
      rel = r; code = codeFromTag(rel.tag_name);
      if (code <= V.code || String(code) === LS.getItem('sd.ota.bad')) return 'none';
      raw = 'https://raw.githubusercontent.com/' + repo + '/' + encodeURIComponent(rel.tag_name) + '/';
      return getText(raw + 'android/NATIVE_VERSION').then(function (b) { return parseInt(new TextDecoder().decode(b), 10) || 0; }, function () { return 0; })
        .then(function (native) {
          if (native > (V.native || 0)) { nativeUpdate(rel); return 'native'; }
          return otaUpdate(rel, code, raw);
        });
    }).then(function (result) {
      U.busy = false;
      if (result === 'none' && manual) SD.ui.toast('You\'re up to date (' + V.name + ')');
      return result;
    }, function (e) {
      U.busy = false;
      if (manual) SD.ui.toast('Couldn\'t update — are you online?');
      if (window.console) console.warn('update failed', e);
      return 'error';
    });
  };

  function otaUpdate(rel, code, raw) {
    if (manual) SD.ui.toast('Downloading update ' + rel.tag_name + '…');
    return getJSON('https://api.github.com/repos/' + V.repo + '/git/trees/' + encodeURIComponent(rel.tag_name) + '?recursive=1').then(function (tree) {
      var remote = {};
      (tree.tree || []).forEach(function (e) {
        if (e.type === 'blob' && e.path.indexOf('www/') === 0) remote[e.path.slice(4)] = e.sha;
      });
      if (!remote['index.html']) throw new Error('bad tree');
      var have = V.files || {};
      var changed = Object.keys(remote).filter(function (p) { return p !== 'js/version.js' && remote[p] !== have[p]; });
      // index.html is needed for the new load order whenever it changed
      var texts = {};
      return Promise.all(changed.map(function (p) {
        return getText(raw + 'www/' + p).then(function (buf) {
          return blobSha(buf).then(function (sha) {
            if (sha && sha !== remote[p]) throw new Error('checksum mismatch ' + p);
            texts[p] = new TextDecoder().decode(buf);
          });
        });
      })).then(function () {
        var order = null;
        if (texts['index.html']) {
          var m = /var SD_FILES = (\[[^\]]*\]);/.exec(texts['index.html']);
          if (m) order = JSON.parse(m[1]);
        }
        if (!order) order = (window.SD_OTA_ORDER || window.SD_FILES || []).slice();
        var bundled = (window.SD_BUNDLED && SD_BUNDLED.files) || {};
        var files = {};
        order.forEach(function (p) { if (remote[p]) files[p] = remote[p]; });
        // store every file in the new version that differs from the APK's copy
        return idb('readwrite', function (st) {
          Object.keys(texts).forEach(function (p) { if (p !== 'index.html') st.put(texts[p], remote[p]); });
        }).then(function () {
          // carry over blobs from a previous OTA that are still needed, and drop the rest
          return idb('readwrite', function (st) {
            var keep = {}; Object.keys(files).forEach(function (p) { if (files[p] !== bundled[p]) keep[files[p]] = 1; });
            // also keep the running version's files so a bad update can roll back to it
            var running = V.ota ? (V.files || {}) : {};
            Object.keys(running).forEach(function (p) { if (running[p] !== bundled[p]) keep[running[p]] = 1; });
            var cur = st.openCursor();
            cur.onsuccess = function () { var c = cur.result; if (!c) return; if (!keep[c.key]) c.delete(); c.continue(); };
          });
        }).then(function () {
          // make sure every needed blob is present before switching over
          var needed = Object.keys(files).filter(function (p) { return files[p] !== bundled[p]; });
          return idb('readonly', function (st) {
            var out = {}; needed.forEach(function (p) { var g = st.getKey(files[p]); g.onsuccess = function () { out[p] = g.result != null; }; }); return out;
          }).then(function (present) {
            var missing = needed.filter(function (p) { return !present[p]; });
            if (missing.length) throw new Error('missing after download: ' + missing.join(', '));
            var notes = (rel.body || '').split('\n').filter(function (l) { return l.trim() && !/^versionCode/i.test(l.trim()) && !/^Co-Authored-By|^Claude-Session/i.test(l.trim()); }).slice(0, 10).join('\n');
            var cur = LS.getItem('sd.ota.meta');
            if (V.ota && cur) LS.setItem('sd.ota.prev', cur); else LS.removeItem('sd.ota.prev');
            LS.setItem('sd.ota.meta', JSON.stringify({ code: code, name: rel.tag_name.replace(/^v/, ''), tag: rel.tag_name, native: V.native || 0,
              files: files, order: order, notes: notes, at: Date.now(), size: changed.length }));
            LS.removeItem('sd.ota.boot');
            applyNow(rel.tag_name);
            return 'updated';
          });
        });
      });
    });
  }

  function applyNow(tag) {
    if (inGame()) { SD.ui.toast('Update ' + tag + ' downloaded — it will be used next time you open the app'); return; }
    SD.ui.toast('Updating to ' + tag + '…');
    setTimeout(function () { location.reload(); }, 1200);
  }

  function nativeUpdate(rel) {
    var apk = (rel.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); })[0];
    if (!apk) return;
    SD.ui.modal({
      title: 'One-time reinstall needed',
      body: SD.ui.h('p', null, rel.tag_name + ' changes the Android part of the app, so it can\'t be patched in place. Download it once and tap Install — your games and stats are kept.'),
      actions: [{ label: 'Later' }, { label: 'Download', primary: true, onClick: function () { openUrl(apk.browser_download_url); } }]
    });
  }

  // After an update was applied, show what's new once.
  function whatsNew() {
    var meta = null; try { meta = JSON.parse(LS.getItem('sd.ota.meta') || 'null'); } catch (_) {}
    if (!meta || !V.ota || meta.code !== V.code || LS.getItem('sd.ota.shown') === String(meta.code)) return;
    try { LS.setItem('sd.ota.shown', String(meta.code)); } catch (_) {}
    SD.ui.modal({
      title: 'Updated to ' + meta.name,
      body: SD.ui.h('div', null,
        meta.notes ? SD.ui.h('pre', { class: 'muted small', style: { whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 } }, meta.notes) : SD.ui.h('p', null, 'You\'re on the latest version.'),
        SD.ui.h('p', { class: 'muted small' }, meta.size + ' file' + (meta.size === 1 ? '' : 's') + ' updated in-app.')),
      actions: [{ label: 'Nice', primary: true }]
    });
  }

  // automatic check on launch (at most every 3 hours) and when the app comes back to the foreground
  U.autoCheck = function () {
    setTimeout(whatsNew, 600);
    function maybe() {
      var last = 0; try { last = parseInt(LS.getItem(CHECK_KEY) || '0', 10); } catch (_) {}
      if (Date.now() - last > 3 * 3600 * 1000) U.check(false);
    }
    setTimeout(maybe, 2500);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') maybe(); });
  };

  U.settingsCard = function () {
    var h = SD.ui.h;
    return h('div', { class: 'card' },
      h('div', { class: 'leg-head' }, h('b', null, 'App version')),
      h('p', { class: 'muted small' }, 'SmartDarts ' + V.name + (V.ota ? ' (updated in-app)' : '') + '. Updates download automatically — only the changed files.'),
      h('button', { class: 'btn btn-ghost btn-block', onclick: function () { U.check(true); } }, 'Check for updates now'));
  };
})();
