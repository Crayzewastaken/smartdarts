/* SmartDarts — store.js : persistence (localStorage key smartdarts.v1) + tiny event emitter */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var KEY = 'smartdarts.v1';
  var memoryFallback = null;
  var listeners = {};

  function emptyData() {
    return { version: 1, players: [], games: [], tournaments: [], settings: defaultSettings() };
  }
  function defaultSettings() {
    return { inputMode: 'board', confirmDelay: 1600, sound: false };
  }

  function readRaw() {
    try { return window.localStorage.getItem(KEY); } catch (e) { return memoryFallback; }
  }
  function writeRaw(str) {
    try { window.localStorage.setItem(KEY, str); } catch (e) { memoryFallback = str; }
  }

  function normalize(d) {
    if (!d || typeof d !== 'object') d = emptyData();
    if (!Array.isArray(d.players)) d.players = [];
    if (!Array.isArray(d.games)) d.games = [];
    if (!Array.isArray(d.tournaments)) d.tournaments = [];
    var s = defaultSettings();
    d.settings = Object.assign(s, d.settings && typeof d.settings === 'object' ? d.settings : {});
    d.version = 1;
    return d;
  }

  var data;
  (function load() {
    var raw = readRaw();
    try { data = normalize(raw ? JSON.parse(raw) : null); } catch (e) { data = emptyData(); }
  })();

  function persist(what) {
    writeRaw(JSON.stringify(data));
    emit('change', what || {});
  }

  function emit(evt, payload) {
    (listeners[evt] || []).slice().forEach(function (fn) {
      try { fn(payload); } catch (e) { console.error(e); }
    });
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  function findIdx(arr, id) {
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return i;
    return -1;
  }

  function upsert(arr, obj, kind) {
    if (!obj.id) obj.id = uid();
    var i = findIdx(arr, obj.id);
    var copy = clone(obj);
    if (i >= 0) arr[i] = copy; else arr.push(copy);
    persist({ kind: kind, id: obj.id });
    return obj;
  }

  function remove(arr, id, kind) {
    var i = findIdx(arr, id);
    if (i >= 0) { arr.splice(i, 1); persist({ kind: kind, id: id, deleted: true }); return true; }
    return false;
  }

  SD.store = {
    uid: uid,
    // players
    players: function () {
      return clone(data.players).sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    },
    player: function (id) { var i = findIdx(data.players, id); return i >= 0 ? clone(data.players[i]) : null; },
    savePlayer: function (p) {
      if (!p.createdAt) p.createdAt = Date.now();
      if (p.isBot == null) p.isBot = false;
      return upsert(data.players, p, 'player');
    },
    deletePlayer: function (id) { return remove(data.players, id, 'player'); },
    // games
    games: function (filter) {
      var list = clone(data.games).sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); });
      return typeof filter === 'function' ? list.filter(filter) : list;
    },
    game: function (id) { var i = findIdx(data.games, id); return i >= 0 ? clone(data.games[i]) : null; },
    saveGame: function (g) {
      if (!g.startedAt) g.startedAt = Date.now();
      return upsert(data.games, g, 'game');
    },
    deleteGame: function (id) { return remove(data.games, id, 'game'); },
    // tournaments
    tournaments: function () {
      return clone(data.tournaments).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    },
    tournament: function (id) { var i = findIdx(data.tournaments, id); return i >= 0 ? clone(data.tournaments[i]) : null; },
    saveTournament: function (t) {
      if (!t.createdAt) t.createdAt = Date.now();
      return upsert(data.tournaments, t, 'tournament');
    },
    deleteTournament: function (id) { return remove(data.tournaments, id, 'tournament'); },
    // settings
    settings: function () { return clone(data.settings); },
    saveSettings: function (s) {
      data.settings = Object.assign(defaultSettings(), data.settings, s || {});
      persist({ kind: 'settings' });
      return clone(data.settings);
    },
    // backup
    exportJSON: function () {
      return JSON.stringify({ app: 'smartdarts', exportedAt: new Date().toISOString(), data: data }, null, 1);
    },
    importJSON: function (str) {
      var obj = typeof str === 'string' ? JSON.parse(str) : str;
      if (obj && obj.data && obj.app === 'smartdarts') obj = obj.data;
      if (!obj || typeof obj !== 'object' || !Array.isArray(obj.players)) {
        throw new Error('Not a SmartDarts backup');
      }
      data = normalize(clone(obj));
      persist({ kind: 'import' });
      return true;
    },
    reset: function () {
      data = emptyData();
      persist({ kind: 'reset' });
    },
    // events
    on: function (evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); return fn; },
    off: function (evt, fn) {
      var l = listeners[evt]; if (!l) return;
      var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1);
    },
    emit: emit
  };
})();
