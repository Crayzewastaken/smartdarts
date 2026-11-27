/* SmartDarts — updater.js : checks GitHub Releases for a newer APK and offers to download it */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var V = window.SD_VERSION || { code: 0, name: 'dev', repo: '' };
  var KEY = 'smartdarts.lastUpdateCheck';
  var U = SD.updater = { version: V };

  // Release tags are "v1.N"; the matching Android versionCode is N + 1 (see .github/workflows/release.yml).
  function codeFromTag(tag) {
    var m = /^v?(\d+)\.(\d+)$/.exec(tag || '');
    return m ? (parseInt(m[1], 10) - 1) * 1000 + parseInt(m[2], 10) + 1 : 0;
  }
  U.codeFromTag = codeFromTag;

  function openUrl(url) {
    if (window.SDNative && SDNative.openUrl) SDNative.openUrl(url);
    else window.open(url, '_blank');
  }

  U.check = function (manual) {
    if (!V.repo) { if (manual) SD.ui.toast('Update checks only work in the installed app'); return Promise.resolve(null); }
    try { localStorage.setItem(KEY, String(Date.now())); } catch (_) {}
    return fetch('https://api.github.com/repos/' + V.repo + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rel) {
        var code = codeFromTag(rel.tag_name);
        var apk = (rel.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); })[0];
        if (!apk || code <= V.code) { if (manual) SD.ui.toast('You\'re on the latest version (' + V.name + ')'); return null; }
        var notes = (rel.body || '').split('\n').filter(function (l) { return l.trim() && !/^versionCode/i.test(l); }).slice(0, 8).join('\n');
        SD.ui.modal({
          title: 'Update available: ' + rel.tag_name,
          body: SD.ui.h('div', null,
            SD.ui.h('p', null, 'You have ' + V.name + '. Download the new version, then open it to install. Your games and stats are kept.'),
            notes ? SD.ui.h('pre', { class: 'muted small', style: { whiteSpace: 'pre-wrap', fontFamily: 'inherit' } }, notes) : ''),
          actions: [{ label: 'Later' }, { label: 'Download update', primary: true, onClick: function () { openUrl(apk.browser_download_url); } }]
        });
        return rel;
      })
      .catch(function (e) { if (manual) SD.ui.toast('Couldn\'t check for updates — are you online?'); return null; });
  };

  // automatic check on launch, at most every 6 hours
  U.autoCheck = function () {
    var last = 0; try { last = parseInt(localStorage.getItem(KEY) || '0', 10); } catch (_) {}
    if (Date.now() - last > 6 * 3600 * 1000) setTimeout(function () { U.check(false); }, 2500);
  };

  U.settingsCard = function () {
    var h = SD.ui.h;
    return h('div', { class: 'card' },
      h('div', { class: 'leg-head' }, h('b', null, 'App version')),
      h('p', { class: 'muted small' }, 'SmartDarts ' + V.name + (V.repo ? ' · updates from github.com/' + V.repo : '')),
      h('button', { class: 'btn btn-ghost btn-block', onclick: function () { U.check(true); } }, 'Check for updates'));
  };
})();
