/* SmartDarts — tournament.js (Agent B)
 * Routes: 'tournaments' (list + create) and 'tournament' (detail, params {id}).
 * Formats: knockout, roundrobin, groups_ko. Data stored in the Tournament record:
 *   t.matches: [{ id, stage:'ko'|'rr'|'group', round, index, group, p1, p2, gameId, winnerId, legs1, legs2, bye, manual, playedAt }]
 *   t.groups:  [{ name:'A', playerIds:[...] }]   (groups_ko)
 *   t.koRounds: number of knockout rounds (knockout / groups_ko once the KO stage exists)
 */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};

  /* ---------- shared feature helpers (identical copy in each Agent B file) ---------- */
  var U = SD._bfx || (SD._bfx = (function () {
    function esc(s) {
      if (SD.ui && SD.ui.esc) return SD.ui.esc(s == null ? '' : String(s));
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    function toTime(v) {
      if (v == null || v === '') return 0;
      if (typeof v === 'number') return v;
      var t = Date.parse(v); return isNaN(t) ? 0 : t;
    }
    function fmt(n, d) {
      if (n == null || !isFinite(n)) return '–';
      return Number(n).toFixed(d == null ? 1 : d);
    }
    function pct(n, d) { return (n == null || !isFinite(n)) ? '–' : fmt(n, d == null ? 1 : d) + '%'; }
    function players() { return (SD.store && SD.store.players) ? (SD.store.players() || []) : []; }
    function player(id) { return (SD.store && SD.store.player) ? SD.store.player(id) : null; }
    function pname(id) { var p = player(id); return p ? p.name : (id ? 'Unknown' : 'TBD'); }
    function pcolor(id) { var p = player(id); return (p && p.color) || '#64748b'; }
    function dot(id) { return '<span class="b-dot" style="background:' + esc(pcolor(id)) + '"></span>'; }
    function games(filter) { return (SD.store && SD.store.games) ? (SD.store.games(filter) || []) : []; }
    function go(name, params) { if (SD.ui && SD.ui.go) SD.ui.go(name, params || {}); }
    function toast(m) { if (SD.ui && SD.ui.toast) SD.ui.toast(m); }
    function date(t) {
      t = toTime(t); if (!t) return '';
      var d = new Date(t);
      return d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
    }
    /* event delegation: on(root, 'click', '[data-act]', fn(e, matchedEl)) */
    function on(root, type, sel, fn) {
      root.addEventListener(type, function (e) {
        var t = e.target && e.target.closest ? e.target.closest(sel) : null;
        if (t && root.contains(t)) fn(e, t);
      });
    }
    function empty(icon, title, text, btnHtml) {
      return '<div class="b-empty"><div class="b-empty-icon">' + icon + '</div><div class="b-empty-title">' + esc(title) +
        '</div><div class="b-empty-text">' + esc(text) + '</div>' + (btnHtml || '') + '</div>';
    }
    function playerSelect(selected, id) {
      var ps = players();
      return '<select class="b-select" id="' + (id || 'b-player') + '">' + ps.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name) + '</option>';
      }).join('') + '</select>';
    }
    function chips(name, options, value) {
      return '<div class="b-chips" data-chipgroup="' + name + '">' + options.map(function (o) {
        return '<button type="button" class="b-chip' + (String(o[0]) === String(value) ? ' on' : '') + '" data-chip="' + name + '" data-val="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
      }).join('') + '</div>';
    }
    function heatmap(container, darts, opts) {
      if (SD.board && SD.board.heatmap) {
        try { SD.board.heatmap(container, darts, opts || {}); return true; } catch (e) { if (window.console) console.warn('heatmap failed', e); }
      }
      container.innerHTML = '<div class="b-muted b-center">Board not available</div>';
      return false;
    }
    return { esc: esc, toTime: toTime, fmt: fmt, pct: pct, players: players, player: player, pname: pname, pcolor: pcolor,
      dot: dot, games: games, go: go, toast: toast, date: date, on: on, empty: empty, playerSelect: playerSelect, chips: chips,
      heatmap: heatmap, lastPlayer: null };
  })());

  var FORMATS = { knockout: 'Knockout', roundrobin: 'Round robin', groups_ko: 'Groups + knockout' };
  var MIN_P = 3, MAX_P = 32;

  function humans() { return U.players().filter(function (p) { return !p.isBot; }); }
  /* players offered in the tournament picker: humans, then non-career bots */
  function pickable(selected) {
    var ps = U.players();
    return ps.filter(function (p) { return !p.isBot; }).concat(ps.filter(function (p) {
      return p.isBot && (!p.careerKey || (selected || []).indexOf(p.id) >= 0);
    }).sort(function (a, b) { return (a.botLevel || 0) - (b.botLevel || 0); }));
  }
  function uid() { return (SD.store && SD.store.uid) ? SD.store.uid() : 'm' + Math.random().toString(36).slice(2, 10); }
  function getT(id) { return (SD.store && SD.store.tournament) ? SD.store.tournament(id) : null; }
  function saveT(t) { if (SD.store && SD.store.saveTournament) return SD.store.saveTournament(t) || t; return t; }
  function allT() { return (SD.store && SD.store.tournaments) ? (SD.store.tournaments() || []) : []; }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }
  function nextPow2(n) { var p = 1; while (p < n) p *= 2; return p; }
  function legsToWin(st) { return Math.ceil(((st && st.legs) || 1) / 2); }

  /* ---------- per-stage match length ----------
   * t.settings.legs / t.settings.legsMode = default (fallback for old tournaments without roundLegs)
   * t.roundLegs = { group: n, ko: { [round]: n }, mode: { group: 'bo'|'ft', ko: { [round]: 'bo'|'ft' } } }
   *   n is always "best of n" (odd); "first to k" is stored as 2k-1 and only the display mode differs.
   *   'group' covers both group-stage (groups_ko) and league (roundrobin) matches. */
  var LEGS_MAX = 21;
  function normLegs(n) {
    if (SD.gameUI && SD.gameUI.normLegs) return SD.gameUI.normLegs(n);
    n = Math.round(+n || 1); if (n < 1) n = 1; if (n % 2 === 0) n += 1; return Math.min(LEGS_MAX, n);
  }
  function validLegs(n) { return typeof n === 'number' && n >= 1 && n % 2 === 1; }
  function defLegs(t) { return normLegs((t && t.settings && t.settings.legs) || 1); }
  function defMode(t) { return (t && t.settings && t.settings.legsMode) === 'ft' ? 'ft' : 'bo'; }
  function stageKey(m) { return m && m.stage === 'ko' ? m.round : 'group'; } // 'group' or KO round number
  function legsForKey(t, key) {
    var rl = t && t.roundLegs, v = null;
    if (rl) v = key === 'group' ? rl.group : (rl.ko ? rl.ko[key] : null);
    return validLegs(v) ? v : defLegs(t);
  }
  function modeForKey(t, key) {
    var rl = t && t.roundLegs, md = rl && rl.mode, v = null;
    if (md) v = key === 'group' ? md.group : (md.ko ? md.ko[key] : null);
    if (v === 'ft' || v === 'bo') return v;
    // no explicit mode for this stage: only inherit the default's mode if the stage also uses the default length
    var explicit = rl && (key === 'group' ? validLegs(rl.group) : (rl.ko && validLegs(rl.ko[key])));
    return explicit ? 'bo' : defMode(t);
  }
  /** best-of legs for a tournament match (old tournaments → t.settings.legs) */
  function legsFor(t, m) { return legsForKey(t, stageKey(m)); }
  function modeFor(t, m) { return modeForKey(t, stageKey(m)); }
  function legsText(legs, mode, short) {
    if (SD.gameUI && SD.gameUI.legsText) return SD.gameUI.legsText(legs, mode, short);
    legs = normLegs(legs); var k = (legs + 1) / 2;
    if (legs === 1) return '1 leg';
    return mode === 'ft' ? (short ? 'FT' + k : 'First to ' + k) : (short ? 'Bo' + legs : 'Best of ' + legs);
  }
  function matchLenText(t, m, short) { return legsText(legsFor(t, m), modeFor(t, m), short); }
  /* number of KO rounds a tournament has (or will have, for groups_ko before the draw) */
  function koRoundCount(t) {
    if (t.koRounds) return t.koRounds;
    if (t.format === 'groups_ko') return expectedKO('groups_ko', 0, t.groups ? t.groups.length : 1);
    return 0;
  }
  function expectedKO(format, n, groupCount) {
    if (format === 'roundrobin') return 0;
    var size = format === 'groups_ko' ? 2 * (groupCount || chooseGroups(Math.max(n, MIN_P))) : Math.max(2, n);
    return Math.round(Math.log(nextPow2(size)) / Math.LN2);
  }
  function koShortName(r, R) {
    var fromEnd = R - r;
    return fromEnd === 0 ? 'F' : fromEnd === 1 ? 'SF' : fromEnd === 2 ? 'QF' : 'L' + Math.pow(2, fromEnd + 1);
  }
  /* list of match-length stages for a tournament: [{key, label, short}] */
  function stagesOf(format, R) {
    var out = [];
    if (format === 'roundrobin') out.push({ key: 'group', label: 'League matches', short: 'League' });
    if (format === 'groups_ko') out.push({ key: 'group', label: 'Group stage', short: 'Groups' });
    for (var r = 1; r <= R; r++) out.push({ key: r, label: koRoundName(r, R), short: koShortName(r, R) });
    return out;
  }
  /* a stage has started once any of its matches has a result (not a bye) or a game (finished or live) */
  function stageStarted(t, key) {
    var ms = t.matches.filter(function (m) { return !m.bye && stageKey(m) === key; });
    if (!ms.length) return false;
    var ids = {};
    ms.forEach(function (m) { ids[m.id] = 1; });
    if (ms.some(function (m) { return m.winnerId || m.gameId; })) return true;
    return U.games(function (g) { return g.tournamentId === t.id && ids[g.matchId]; }).length > 0;
  }
  /* human summary, e.g. "Best of 5" or "Groups Bo3 · QF Bo3 · SF Bo5 · F FT4" */
  function lengthsSummary(t) {
    var st = stagesOf(t.format, koRoundCount(t));
    if (!st.length) return legsText(defLegs(t), defMode(t), false);
    var vals = st.map(function (s) { return { s: s, legs: legsForKey(t, s.key), mode: modeForKey(t, s.key) }; });
    var same = vals.every(function (v) { return v.legs === vals[0].legs && v.mode === vals[0].mode; });
    if (same) return legsText(vals[0].legs, vals[0].mode, false);
    // merge consecutive equal stages: "QF–SF Bo5"
    var parts = [], i = 0;
    while (i < vals.length) {
      var j = i;
      while (j + 1 < vals.length && vals[j + 1].legs === vals[i].legs && vals[j + 1].mode === vals[i].mode && vals[j + 1].s.key !== 'group' && vals[i].s.key !== 'group') j++;
      parts.push(((j > i ? vals[i].s.short + '–' + vals[j].s.short : vals[i].s.short) + ' ' + legsText(vals[i].legs, vals[i].mode, true)).replace(/ /g, '\u00a0'));
      i = j + 1;
    }
    return parts.join(' · ');
  }

  /* ---------- seeding ---------- */
  function seedPlayers(ids) {
    var R = (SD.leaderboard && SD.leaderboard.ratings) ? SD.leaderboard.ratings() : {};
    var avg = {};
    ids.forEach(function (id) { var s = SD.stats ? SD.stats.forPlayer(id, { type: 'x01' }) : null; avg[id] = s && s.avg3 != null ? s.avg3 : 0; });
    return ids.slice().sort(function (a, b) {
      var ra = R[a] && R[a].games ? R[a].rating : 1000, rb = R[b] && R[b].games ? R[b].rating : 1000;
      return (rb - ra) || (avg[b] - avg[a]) || U.pname(a).localeCompare(U.pname(b));
    });
  }
  /* standard bracket positions: N=8 → [1,8,4,5,2,7,3,6] */
  function seedOrder(N) {
    var o = [1];
    while (o.length < N) {
      var m = o.length * 2, n = [];
      o.forEach(function (s) { n.push(s, m + 1 - s); });
      o = n;
    }
    return o;
  }

  /* ---------- generation ---------- */
  function buildKO(t, seeded) {
    // seeded: array of player ids in seed order (index 0 = seed 1)
    var n = seeded.length, N = nextPow2(Math.max(2, n)), R = Math.round(Math.log(N) / Math.LN2);
    var ord = seedOrder(N);
    t.koRounds = R;
    t.matches = (t.matches || []).filter(function (m) { return m.stage !== 'ko'; });
    for (var i = 0; i < N / 2; i++) {
      var a = seeded[ord[2 * i] - 1] || null, b = seeded[ord[2 * i + 1] - 1] || null;
      var m = { id: uid(), stage: 'ko', round: 1, index: i, p1: a, p2: b, gameId: null, winnerId: null, legs1: null, legs2: null };
      if (!a || !b) { m.bye = true; m.winnerId = a || b || null; }
      t.matches.push(m);
    }
    for (var r = 2; r <= R; r++) {
      for (var k = 0; k < N / Math.pow(2, r); k++) {
        t.matches.push({ id: uid(), stage: 'ko', round: r, index: k, p1: null, p2: null, gameId: null, winnerId: null, legs1: null, legs2: null });
      }
    }
  }

  /* circle-method round robin; returns [{round, p1, p2}] */
  function rrSchedule(ids) {
    var a = ids.slice();
    if (a.length % 2) a.push(null);
    var n = a.length, out = [];
    for (var r = 0; r < n - 1; r++) {
      for (var i = 0; i < n / 2; i++) {
        var x = a[i], y = a[n - 1 - i];
        if (x && y) out.push({ round: r + 1, p1: r % 2 ? y : x, p2: r % 2 ? x : y });
      }
      a.splice(1, 0, a.pop()); // rotate all but first
    }
    return out;
  }

  function chooseGroups(n) {
    if (n <= 5) return 1;
    var lo = Math.ceil(n / 5), hi = Math.floor(n / 3), best = lo, bestScore = 1e9;
    for (var g = lo; g <= hi; g++) {
      var pow = (2 * g & (2 * g - 1)) === 0;
      var score = (pow ? 0 : 10) + Math.abs(n / g - 4);
      if (score < bestScore) { bestScore = score; best = g; }
    }
    return best;
  }

  function createTournament(o) {
    var t = {
      id: uid(), name: o.name, format: o.format, playerIds: o.playerIds.slice(), settings: o.settings,
      createdAt: Date.now(), status: 'active', winnerId: null, draw: o.draw, matches: [], groups: null, koRounds: 0
    };
    if (o.roundLegs) t.roundLegs = JSON.parse(JSON.stringify(o.roundLegs));
    var order = o.draw === 'seeded' ? seedPlayers(o.playerIds) : shuffle(o.playerIds);
    t.seeds = order.slice();
    if (o.format === 'knockout') {
      buildKO(t, order);
    } else if (o.format === 'roundrobin') {
      rrSchedule(order).forEach(function (f) {
        t.matches.push({ id: uid(), stage: 'rr', round: f.round, p1: f.p1, p2: f.p2, gameId: null, winnerId: null, legs1: null, legs2: null });
      });
    } else {
      var g = chooseGroups(order.length);
      var groups = [];
      for (var i = 0; i < g; i++) groups.push({ name: String.fromCharCode(65 + i), playerIds: [] });
      order.forEach(function (pid, k) {
        var row = Math.floor(k / g), col = k % g;
        var gi = (o.draw === 'seeded' && row % 2) ? g - 1 - col : col; // snake for seeded pots
        groups[gi].playerIds.push(pid);
      });
      t.groups = groups;
      groups.forEach(function (gr, gi) {
        rrSchedule(gr.playerIds).forEach(function (f) {
          t.matches.push({ id: uid(), stage: 'group', group: gi, round: f.round, p1: f.p1, p2: f.p2, gameId: null, winnerId: null, legs1: null, legs2: null });
        });
      });
    }
    resolve(t);
    return saveT(t);
  }

  /* ---------- standings ---------- */
  function table(pids, matches) {
    var rows = {};
    pids.forEach(function (p) { rows[p] = { pid: p, P: 0, W: 0, L: 0, LF: 0, LA: 0, diff: 0, pts: 0 }; });
    matches.forEach(function (m) {
      if (!m.winnerId || m.bye || !rows[m.p1] || !rows[m.p2]) return;
      var a = rows[m.p1], b = rows[m.p2];
      var l1 = m.legs1 || 0, l2 = m.legs2 || 0;
      a.P++; b.P++;
      a.LF += l1; a.LA += l2; b.LF += l2; b.LA += l1;
      if (m.winnerId === m.p1) { a.W++; b.L++; a.pts += 2; } else { b.W++; a.L++; b.pts += 2; }
    });
    var list = Object.keys(rows).map(function (k) { var r = rows[k]; r.diff = r.LF - r.LA; return r; });
    function h2h(sub) {
      var ids = sub.map(function (r) { return r.pid; });
      var pts = {};
      ids.forEach(function (i) { pts[i] = 0; });
      matches.forEach(function (m) {
        if (m.winnerId && ids.indexOf(m.p1) >= 0 && ids.indexOf(m.p2) >= 0) pts[m.winnerId] += 2;
      });
      return pts;
    }
    list.sort(function (a, b) { return (b.pts - a.pts) || (b.diff - a.diff); });
    // resolve ties on (pts, diff) with head-to-head mini-league, then legs for, then name
    var out = [], i = 0;
    while (i < list.length) {
      var j = i;
      while (j + 1 < list.length && list[j + 1].pts === list[i].pts && list[j + 1].diff === list[i].diff) j++;
      var sub = list.slice(i, j + 1);
      if (sub.length > 1) {
        var hp = h2h(sub);
        sub.sort(function (a, b) { return (hp[b.pid] - hp[a.pid]) || (b.LF - a.LF) || U.pname(a.pid).localeCompare(U.pname(b.pid)); });
        sub.forEach(function (r) { r.h2h = hp[r.pid]; });
      }
      out = out.concat(sub);
      i = j + 1;
    }
    out.forEach(function (r, k) { r.pos = k + 1; });
    return out;
  }

  /* ---------- state resolution ---------- */
  function koMatch(t, r, i) {
    for (var k = 0; k < t.matches.length; k++) { var m = t.matches[k]; if (m.stage === 'ko' && m.round === r && m.index === i) return m; }
    return null;
  }
  function stageDone(t, stage) {
    var ms = t.matches.filter(function (m) { return m.stage === stage; });
    return ms.length > 0 && ms.every(function (m) { return !!m.winnerId; });
  }
  function clearResult(m) { m.winnerId = null; m.gameId = null; m.legs1 = null; m.legs2 = null; m.manual = false; m.playedAt = null; }

  function resolve(t) {
    // groups → KO
    if (t.format === 'groups_ko' && t.groups) {
      var hasKO = t.matches.some(function (m) { return m.stage === 'ko'; });
      if (stageDone(t, 'group')) {
        if (!hasKO) {
          var winners = [], runners = [];
          t.groups.forEach(function (gr, gi) {
            var tb = table(gr.playerIds, t.matches.filter(function (m) { return m.stage === 'group' && m.group === gi; }));
            if (tb[0]) winners.push(tb[0].pid);
            if (tb[1]) runners.push(tb[1].pid);
          });
          var g = winners.length;
          // runners-up placed so that seed s (winner of group s) meets the runner-up of group g-1-s (never own group)
          var rr = runners.slice().reverse();
          if (g % 2 === 1 && g > 1) { var mid = (g - 1) / 2; var tmp = rr[mid]; rr[mid] = rr[0]; rr[0] = tmp; }
          // seed list: winners 1..g, then runners such that seed (2g+1-s) is rr[s-1]
          var seeds = winners.slice();
          for (var s = g; s >= 1; s--) seeds.push(rr[s - 1]);
          buildKO(t, seeds.filter(Boolean));
        }
      } else if (hasKO) {
        // group results were edited after KO started → rebuild KO only if no KO results played yet
        var played = t.matches.some(function (m) { return m.stage === 'ko' && m.winnerId && !m.bye; });
        if (!played) { t.matches = t.matches.filter(function (m) { return m.stage !== 'ko'; }); t.koRounds = 0; }
      }
    }
    // KO propagation
    if (t.koRounds) {
      for (var r = 2; r <= t.koRounds; r++) {
        var cnt = Math.pow(2, t.koRounds - r);
        for (var i = 0; i < cnt; i++) {
          var m = koMatch(t, r, i);
          var f1 = koMatch(t, r - 1, 2 * i), f2 = koMatch(t, r - 1, 2 * i + 1);
          var p1 = f1 && f1.winnerId || null, p2 = f2 && f2.winnerId || null;
          if (m.p1 !== p1 || m.p2 !== p2) {
            m.p1 = p1; m.p2 = p2;
            if (m.winnerId && m.winnerId !== p1 && m.winnerId !== p2) clearResult(m);
            if (m.winnerId && (!p1 || !p2)) clearResult(m);
          }
        }
      }
    }
    // champion
    var champ = null;
    if (t.format === 'roundrobin') {
      if (stageDone(t, 'rr')) champ = table(t.playerIds, t.matches)[0].pid;
    } else if (t.koRounds) {
      var fin = koMatch(t, t.koRounds, 0);
      if (fin && fin.winnerId) champ = fin.winnerId;
    }
    t.winnerId = champ;
    t.status = champ ? 'complete' : 'active';
    if (champ && !t.completedAt) t.completedAt = Date.now();
    if (!champ) t.completedAt = null;
    return t;
  }

  function findMatch(t, mid) { for (var i = 0; i < t.matches.length; i++) if (t.matches[i].id === mid) return t.matches[i]; return null; }

  function setResult(t, m, winnerId, legsW, legsL, gameId, manual) {
    m.winnerId = winnerId;
    m.legs1 = winnerId === m.p1 ? legsW : legsL;
    m.legs2 = winnerId === m.p1 ? legsL : legsW;
    m.gameId = gameId || null;
    m.manual = !!manual;
    m.playedAt = Date.now();
  }

  function applyGame(t, m, game) {
    if (!game || !game.finishedAt || !game.winnerId) return false;
    if (game.winnerId !== m.p1 && game.winnerId !== m.p2) return false;
    var lw = game.legWinners || [];
    var cnt = function (p) { return lw.filter(function (x) { return x === p; }).length; };
    var w = game.winnerId, l = w === m.p1 ? m.p2 : m.p1;
    var lW = cnt(w), lL = cnt(l);
    if (!lW) lW = legsToWin(game.settings && game.settings.legs ? game.settings : { legs: legsFor(t, m) });
    setResult(t, m, w, lW, lL, game.id, false);
    return true;
  }

  /* record a finished game into the tournament (called by onFinish and by reconcile) */
  function recordGame(tid, mid, game) {
    var t = getT(tid); if (!t) return null;
    var m = findMatch(t, mid); if (!m || m.winnerId) return t;
    if (applyGame(t, m, game)) {
      var before = t.status;
      resolve(t); t = saveT(t);
      if (before !== 'complete' && t.status === 'complete') U.toast('🏆 ' + U.pname(t.winnerId) + ' wins ' + t.name + '!');
    }
    return t;
  }

  /* pick up finished tournament games whose onFinish callback was lost (e.g. app restarted mid-game) */
  function reconcile(t) {
    var changed = false;
    var gs = U.games(function (g) { return g.tournamentId === t.id; });
    t.matches.forEach(function (m) {
      if (m.winnerId || !m.p1 || !m.p2) return;
      var g = gs.filter(function (x) { return x.matchId === m.id && x.finishedAt && x.winnerId; })[0];
      if (g && applyGame(t, m, g)) changed = true;
    });
    if (changed) { resolve(t); t = saveT(t); }
    return t;
  }

  function isReady(m) { return !!(m.p1 && m.p2 && !m.winnerId && !m.bye); }

  function liveGame(t, m) {
    return U.games(function (g) { return g.tournamentId === t.id && g.matchId === m.id && !g.finishedAt; })
      .filter(function (g) { return (g.playerIds || []).indexOf(m.p1) >= 0 && (g.playerIds || []).indexOf(m.p2) >= 0; })[0] || null;
  }
  /* X01 settings for one match: tournament rules + that stage's match length */
  function matchSettings(t, m) {
    var st = JSON.parse(JSON.stringify(t.settings || {}));
    st.legs = legsFor(t, m);
    st.legsMode = modeFor(t, m);
    return st;
  }
  function play(t, m) {
    if (!SD.games || !SD.games.startX01) { U.toast('X01 game module not available'); return; }
    var tid = t.id, mid = m.id;
    var onFinish = function (game) { recordGame(tid, mid, game); };
    var live = liveGame(t, m);
    if (live && SD.games.resume) {
      // resume the game already in progress instead of starting a second one
      if (SD.games._finishCallbacks) SD.games._finishCallbacks[live.id] = onFinish;
      SD.games.resume(live.id);
      return;
    }
    SD.games.startX01({ playerIds: [m.p1, m.p2], settings: matchSettings(t, m), tournamentId: tid, matchId: mid, onFinish: onFinish });
  }

  /* ---------- bots: simulate bot-vs-bot matches ---------- */
  function isBotId(id) { var p = id && U.player(id); return !!(p && p.isBot); }
  function botMatch(m) { return isReady(m) && isBotId(m.p1) && isBotId(m.p2); }
  function canSimulate() { return !!(SD.bots && typeof SD.bots.simulateX01 === 'function'); }
  /* simulated games are stored without board positions to keep localStorage small */
  function compactGame(g) {
    (g.turns || []).forEach(function (t) {
      t.darts = (t.darts || []).map(function (d) { var o = { seg: d.seg, mult: d.mult, points: d.points }; if (d.target) o.target = { seg: d.target.seg, mult: d.target.mult }; return o; });
    });
    g.simulated = true;
    return g;
  }
  /* simulate one ready bot-vs-bot match inside t (mutates t, saves the game; caller resolves + saves t) */
  function simulateInto(t, m) {
    if (!canSimulate() || !botMatch(m)) return false;
    var live = liveGame(t, m);
    if (live && SD.store.deleteGame) SD.store.deleteGame(live.id);   // an abandoned "watch" game
    var g = SD.bots.simulateX01({ playerIds: [m.p1, m.p2], settings: matchSettings(t, m), tournamentId: t.id, matchId: m.id });
    if (!g || !g.winnerId) return false;
    if (!g.finishedAt) g.finishedAt = Date.now();
    g = SD.store.saveGame(compactGame(g)) || g;
    return applyGame(t, m, g);
  }
  /* simulate every ready bot-vs-bot match accepted by filter (repeats as new matches become ready). Returns count. */
  function simulateAll(t, filter) {
    var n = 0, guard = 0;
    while (guard++ < 64) {
      var ms = t.matches.filter(function (m) { return botMatch(m) && (!filter || filter(m)); });
      if (!ms.length) break;
      var any = false;
      ms.forEach(function (m) { if (simulateInto(t, m)) { n++; any = true; } });
      resolve(t);
      if (!any) break;
    }
    return n;
  }

  /* ---------- naming ---------- */
  function koRoundName(r, R) {
    var fromEnd = R - r;
    if (fromEnd === 0) return 'Final';
    if (fromEnd === 1) return 'Semi-final';
    if (fromEnd === 2) return 'Quarter-final';
    return 'Round of ' + Math.pow(2, fromEnd + 1);
  }
  function matchLabel(t, m) {
    if (m.stage === 'ko') return koRoundName(m.round, t.koRounds);
    if (m.stage === 'group') return 'Group ' + t.groups[m.group].name + ' · R' + m.round;
    return 'Round ' + m.round;
  }
  function rulesText(st) {
    st = st || {};
    return (st.startScore || 501) + (st.doubleOut === false ? ' · straight out' : ' · double out') + (st.doubleIn ? ' · double in' : '');
  }
  function tSettingsText(t) { return rulesText(t.settings) + ' · ' + lengthsSummary(t); }
  function progress(t) {
    var ms = t.matches.filter(function (m) { return !m.bye; });
    var done = ms.filter(function (m) { return m.winnerId; }).length;
    var total = ms.length;
    if (t.format === 'groups_ko' && !t.koRounds) {
      // estimate KO matches still to come: 2 per group qualifiers → 2g-1 matches
      total += Math.max(1, 2 * (t.groups ? t.groups.length : 1) - 1);
    }
    return { done: done, total: total };
  }

  /* ---------- match-length editor rows (DOM) ----------
   * rows: [{ key, label, legs, mode, tag (html), locked }]; onChange(key, legs, mode) */
  function legsCtl(o) {
    if (SD.gameUI && SD.gameUI.legsControl) return SD.gameUI.legsControl(o);
    // fallback when x01.js is absent: a plain select of best-of values
    var sel = document.createElement('select');
    sel.className = 'b-select';
    for (var n = 1; n <= LEGS_MAX; n += 2) sel.innerHTML += '<option value="' + n + '"' + (n === o.legs ? ' selected' : '') + '>' + legsText(n, 'bo', false) + '</option>';
    sel.disabled = !!o.disabled;
    sel.addEventListener('change', function () { if (o.onChange) o.onChange(+sel.value, 'bo'); });
    return { el: sel, set: function (l) { sel.value = String(l); }, get: function () { return { legs: +sel.value, mode: 'bo' }; } };
  }
  function lengthEditor(rows, onChange) {
    var wrap = document.createElement('div');
    wrap.className = 'b-lens';
    var api = { el: wrap, rows: {} };
    rows.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'b-lenrow' + (r.locked ? ' locked' : '') + (r.cls ? ' ' + r.cls : '');
      row.setAttribute('data-len', String(r.key));
      var head = document.createElement('div');
      head.className = 'b-lenrow-h';
      head.innerHTML = '<span class="b-lenrow-lbl">' + U.esc(r.label) + '</span><span class="b-lenrow-tag">' + (r.tag || '') + '</span>';
      var ctl = legsCtl({ legs: r.legs, mode: r.mode, disabled: r.locked, onChange: function (l, md) { onChange(r.key, l, md); } });
      row.appendChild(head); row.appendChild(ctl.el);
      wrap.appendChild(row);
      api.rows[r.key] = { el: row, ctl: ctl, tag: head.querySelector('.b-lenrow-tag') };
    });
    return api;
  }

  /* ---------- presets (create form). len = { def:{legs,mode}, group:{legs,mode}|null, ko:{ [fromEnd]: {legs,mode}|null } } */
  var PRESETS = [
    ['same', 'Same every round'],
    ['build', 'Build up'],
    ['pro', 'Pro (Bo5 · SF Bo7 · F Bo9)']
  ];
  function presetValues(id, def, R, hasGroup) {
    // → { group: legs|null, ko: { fromEnd: legs } } (null / missing = follow default)
    var out = { group: null, ko: {} };
    if (id === 'same') return out;
    if (id === 'build') {
      for (var f = 0; f < R; f++) out.ko[f] = Math.min(LEGS_MAX, def + 2 * (R - 1 - f));
      return out;
    }
    if (id === 'pro') {
      if (hasGroup) out.group = 5;
      for (var g = 0; g < R; g++) out.ko[g] = g === 0 ? 9 : g === 1 ? 7 : 5;
    }
    return out;
  }
  function buildLabel(def, R) {
    if (R < 2) return 'Build up';
    var top = Math.min(LEGS_MAX, def + 2 * (R - 1));
    return 'Build up (' + legsText(def, 'bo', true) + ' → F ' + legsText(top, 'bo', true) + ')';
  }

  /* ---------- edit match lengths of an existing tournament ---------- */
  function editLengths(t, redraw) {
    if (!SD.ui || !SD.ui.modal) return;
    var stages = stagesOf(t.format, koRoundCount(t));
    var local = {};
    var rows = stages.map(function (st) {
      var locked = stageStarted(t, st.key);
      local[st.key] = { legs: legsForKey(t, st.key), mode: modeForKey(t, st.key) };
      return { key: st.key, label: st.label, legs: local[st.key].legs, mode: local[st.key].mode, locked: locked,
        tag: locked ? '<span class="b-badge done">Started</span>' : '' };
    });
    var box = document.createElement('div');
    box.className = 'b-manual b-lenedit';
    box.innerHTML = '<p class="b-muted b-small">Rounds that have already started keep their length. Changes apply to every match of a round.</p>';
    var ed = lengthEditor(rows, function (key, l, md) { local[key] = { legs: l, mode: md }; });
    box.appendChild(ed.el);
    SD.ui.modal({
      title: 'Match lengths', body: box,
      actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: function () {
        var tt = getT(t.id); if (!tt) return true;
        var rl = tt.roundLegs ? JSON.parse(JSON.stringify(tt.roundLegs)) : {};
        rl.ko = rl.ko || {}; rl.mode = rl.mode || {}; rl.mode.ko = rl.mode.ko || {};
        var blocked = false;
        stagesOf(tt.format, koRoundCount(tt)).forEach(function (st) {
          var cur = { legs: legsForKey(tt, st.key), mode: modeForKey(tt, st.key) }, v = local[st.key] || cur;
          if (stageStarted(tt, st.key)) { if (v.legs !== cur.legs || v.mode !== cur.mode) blocked = true; v = cur; }
          if (st.key === 'group') { rl.group = v.legs; rl.mode.group = v.mode; }
          else { rl.ko[st.key] = v.legs; rl.mode.ko[st.key] = v.mode; }
        });
        tt.roundLegs = rl;
        saveT(tt);
        U.toast(blocked ? 'Saved — rounds already under way were not changed' : 'Match lengths saved');
        if (redraw) redraw();
        return true;
      } }]
    });
  }

  /* ---------- rendering: list + create ---------- */
  var createState = null;
  function newCreateState() {
    return { name: 'Cup #' + (allT().filter(function (t) { return !t.career; }).length + 1), format: 'knockout', draw: 'random', playerIds: humans().map(function (p) { return p.id; }).slice(0, MAX_P),
      settings: { startScore: 501, doubleOut: true, doubleIn: false, legs: 3, legsMode: 'bo' },
      len: { def: { legs: 3, mode: 'bo' }, group: null, ko: {} } };
  }
  /* stages + resolved lengths for the current create form */
  function createStages(c) {
    var R = expectedKO(c.format, c.playerIds.length);
    return stagesOf(c.format, R).map(function (st) {
      var fromEnd = st.key === 'group' ? null : R - st.key;
      var ov = st.key === 'group' ? c.len.group : c.len.ko[fromEnd];
      return { key: st.key === 'group' ? 'group' : 'f' + fromEnd, round: st.key, fromEnd: fromEnd, label: st.label, short: st.short,
        follows: !ov, legs: ov ? ov.legs : c.len.def.legs, mode: ov ? ov.mode : c.len.def.mode, R: R };
    });
  }

  function renderList(el, params) {
    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'b-page b-tours';
    el.appendChild(root);

    function draw() {
      var ts = allT().filter(function (t) { return !t.career; }).sort(function (a, b) {
        if ((a.status === 'complete') !== (b.status === 'complete')) return a.status === 'complete' ? 1 : -1;
        return U.toTime(b.createdAt) - U.toTime(a.createdAt);
      });
      var html = '';
      if (createState) { html += createForm(); root.innerHTML = html; mountLengths(createState); return; }
      html += careerCardHtml();
      html += '<button class="b-btn primary b-wide" data-act="new">＋ New tournament</button>';
      if (!ts.length) {
        html += U.empty('🏆', 'No tournaments yet', 'Create a knockout cup, a round-robin league or a group stage with knockout finals.');
      } else {
        html += '<div class="b-tlist">' + ts.map(function (t) {
          var p = progress(t);
          var pc = p.total ? Math.round(p.done / p.total * 100) : 0;
          return '<button type="button" class="b-tcard' + (t.status === 'complete' ? ' done' : '') + '" data-open="' + U.esc(t.id) + '">' +
            '<div class="b-tcard-top"><span class="b-tcard-name">' + U.esc(t.name) + '</span><span class="b-badge ' + (t.status === 'complete' ? 'done' : 'live') + '">' + (t.status === 'complete' ? 'Complete' : 'Active') + '</span></div>' +
            '<div class="b-tcard-meta">' + U.esc(FORMATS[t.format] || t.format) + ' · ' + t.playerIds.length + ' players · ' + U.esc(tSettingsText(t)) + '</div>' +
            (t.winnerId ? '<div class="b-tcard-champ">🏆 ' + U.dot(t.winnerId) + U.esc(U.pname(t.winnerId)) + '</div>' :
              '<div class="b-prog"><div style="width:' + pc + '%"></div></div><div class="b-tcard-meta">' + p.done + ' / ' + p.total + ' matches played</div>') +
            '</button>';
        }).join('') + '</div>';
      }
      root.innerHTML = html;
    }

    function createForm() {
      var c = createState, ps = pickable(c.playerIds);
      var st = c.settings;
      var html = '<section class="b-card b-form"><h3 class="b-h3">New tournament</h3>' +
        '<label class="b-field"><span>Name</span><input class="b-input" id="b-t-name" maxlength="40" value="' + U.esc(c.name) + '"></label>' +
        '<div class="b-field"><span>Format</span>' + U.chips('format', [['knockout', 'Knockout'], ['roundrobin', 'Round robin'], ['groups_ko', 'Groups + KO']], c.format) + '</div>' +
        '<div class="b-hint">' + formatHint(c.format, c.playerIds.length) + '</div>' +
        (c.format !== 'roundrobin' ? '<div class="b-field"><span>Draw</span>' + U.chips('draw', [['random', 'Random'], ['seeded', 'Seeded (by rating)']], c.draw) + '</div>' : '') +
        '<div class="b-field"><span>Start score</span>' + U.chips('startScore', [[301, '301'], [501, '501'], [701, '701']], st.startScore) + '</div>' +
        lengthFieldHtml(c) +
        '<div class="b-field"><span>Rules</span><div class="b-chips">' +
        '<button type="button" class="b-chip' + (st.doubleOut ? ' on' : '') + '" data-toggle="doubleOut">Double out</button>' +
        '<button type="button" class="b-chip' + (st.doubleIn ? ' on' : '') + '" data-toggle="doubleIn">Double in</button></div></div>' +
        '<div class="b-field"><span>Players <b class="' + (c.playerIds.length >= MIN_P && c.playerIds.length <= MAX_P ? 'b-ok' : 'b-bad') + '">' + c.playerIds.length + ' selected</b> <small class="b-muted">(' + MIN_P + '–' + MAX_P + ')</small></span>';
      if (ps.length < MIN_P && !SD.bots) {
        html += '<div class="b-hint">You need at least ' + MIN_P + ' players. <button type="button" class="b-link" data-act="players">Add players</button></div>';
      } else {
        if (ps.length < MIN_P) html += '<div class="b-hint">You need at least ' + MIN_P + ' players — add players or fill the field with bots.</div>';
        html += '<div class="b-pick">' + ps.map(function (p) {
          var on = c.playerIds.indexOf(p.id) >= 0;
          return '<button type="button" class="b-pick-item' + (on ? ' on' : '') + (p.isBot ? ' bot' : '') + '" data-pick="' + U.esc(p.id) + '">' + U.dot(p.id) + '<span>' + (p.isBot ? '🤖 ' : '') + U.esc(p.name) + '</span><i>' + (on ? '✓' : '') + '</i></button>';
        }).join('') + '</div><div class="b-row"><button type="button" class="b-link" data-act="all">Select all</button><button type="button" class="b-link" data-act="none">Clear</button>' +
          (SD.bots && SD.bots.player ? '<button type="button" class="b-btn sm" data-act="addbot">＋ Add bot</button>' : '') + '</div>';
      }
      html += '</div><div class="b-actions"><button type="button" class="b-btn" data-act="cancel">Cancel</button>' +
        '<button type="button" class="b-btn primary" data-act="create"' + (c.playerIds.length >= MIN_P && c.playerIds.length <= MAX_P ? '' : ' disabled') + '>Create</button></div></section>';
      return html;
    }

    function lengthFieldHtml(c) {
      var stg = createStages(c), R = stg.length ? stg[0].R : 0, hasGroup = c.format !== 'knockout';
      var html = '<div class="b-field b-lenfield"><span>Match length</span>';
      if (R > 0) {
        html += '<div class="b-chips b-presets">' + PRESETS.map(function (p) {
          var pv = presetValues(p[0], c.len.def.legs, R, hasGroup);
          var on = stg.every(function (s) {
            var want = s.key === 'group' ? pv.group : pv.ko[s.fromEnd];
            return want == null ? (s.follows || (s.legs === c.len.def.legs && s.mode === c.len.def.mode)) : (s.legs === want && s.mode === 'bo');
          });
          return '<button type="button" class="b-chip' + (on ? ' on' : '') + '" data-preset="' + p[0] + '">' + U.esc(p[0] === 'build' ? buildLabel(c.len.def.legs, R) : p[1]) + '</button>';
        }).join('') + '</div>';
      }
      return html + '<div id="b-len-slot"></div></div>';
    }
    function mountLengths(c) {
      var slot = root.querySelector('#b-len-slot');
      if (!slot) return;
      var stg = createStages(c);
      var rows = [{ key: 'def', label: stg.length > 1 ? 'Default (all rounds)' : (stg.length ? stg[0].label : 'Every match'), legs: c.len.def.legs, mode: c.len.def.mode, cls: 'def' }];
      if (stg.length > 1) stg.forEach(function (s) {
        rows.push({ key: s.key, label: s.label, legs: s.legs, mode: s.mode,
          tag: s.follows ? '<span class="b-muted b-small">default</span>' : '<button type="button" class="b-link b-reset" data-reset="' + s.key + '">Use default</button>' });
      });
      var ed = lengthEditor(rows, function (key, l, md) {
        if (key === 'def') { c.len.def = { legs: l, mode: md }; c.settings.legs = l; c.settings.legsMode = md; }
        else if (key === 'group') c.len.group = { legs: l, mode: md };
        else c.len.ko[+key.slice(1)] = { legs: l, mode: md };
        draw();
      });
      slot.appendChild(ed.el);
    }

    function formatHint(f, n) {
      if (f === 'knockout') {
        if (n < 2) return 'Single elimination. Byes are given when the field is not a power of 2.';
        var N = nextPow2(n);
        return 'Single elimination: ' + (n - 1) + ' matches' + (N > n ? ', ' + (N - n) + ' bye' + (N - n > 1 ? 's' : '') + ' in round 1' : '') + '.';
      }
      if (f === 'roundrobin') return 'Everyone plays everyone' + (n > 1 ? ': ' + (n * (n - 1) / 2) + ' matches' : '') + '. 2 points per win; ties broken by leg difference, then head-to-head.';
      if (n < MIN_P) return 'Groups of 3–5 play round robin; the top 2 of each group go into a knockout.';
      var g = chooseGroups(n);
      return g + ' group' + (g > 1 ? 's' : '') + ' of ' + Math.floor(n / g) + (n % g ? '–' + Math.ceil(n / g) : '') + ', top 2 advance to a ' + (2 * g) + '-player knockout.';
    }

    U.on(root, 'click', '[data-act],[data-open],[data-chip],[data-toggle],[data-pick],[data-preset],[data-reset]', function (e, t) {
      var act = t.getAttribute('data-act');
      if (t.hasAttribute('data-open')) { U.go('tournament', { id: t.getAttribute('data-open') }); return; }
      if (act === 'new') { createState = newCreateState(); draw(); return; }
      if (act === 'players') { U.go('players'); return; }
      if (act === 'career') { U.go('career'); return; }
      if (!createState) return;
      var nm = root.querySelector('#b-t-name'); if (nm) createState.name = nm.value;
      if (act === 'cancel') { createState = null; draw(); return; }
      if (t.hasAttribute('data-preset')) {
        var cs = createState, stg = createStages(cs), R = stg.length ? stg[0].R : 0;
        var pv = presetValues(t.getAttribute('data-preset'), cs.len.def.legs, R, cs.format !== 'knockout');
        cs.len.group = pv.group != null ? { legs: pv.group, mode: 'bo' } : null;
        cs.len.ko = {};
        Object.keys(pv.ko).forEach(function (f) { if (pv.ko[f] !== cs.len.def.legs || cs.len.def.mode !== 'bo') cs.len.ko[f] = { legs: pv.ko[f], mode: 'bo' }; });
        if (cs.len.group && cs.len.group.legs === cs.len.def.legs && cs.len.def.mode === 'bo') cs.len.group = null;
        draw(); return;
      }
      if (t.hasAttribute('data-reset')) {
        var rk = t.getAttribute('data-reset');
        if (rk === 'group') createState.len.group = null; else delete createState.len.ko[+rk.slice(1)];
        draw(); return;
      }
      if (act === 'all') { createState.playerIds = pickable(createState.playerIds).map(function (p) { return p.id; }).slice(0, MAX_P); draw(); return; }
      if (act === 'addbot') {
        if (createState.playerIds.length >= MAX_P) { U.toast('Maximum ' + MAX_P + ' players'); return; }
        var pick = SD.bots.pickLevel ? SD.bots.pickLevel({ mode: 'x01', allowAll: true, title: 'Add a bot to the field' }) : (SD.bobs27 ? SD.bobs27.pickBotLevel('x01', { allowAll: true }) : Promise.resolve(null));
        pick.then(function (lvl) {
          if (!lvl || !createState) return;
          var bp = SD.bots.player(lvl);
          if (bp && createState.playerIds.indexOf(bp.id) < 0) createState.playerIds.push(bp.id);
          else if (bp) U.toast(bp.name + ' is already in');
          draw();
        });
        return;
      }
      if (act === 'none') { createState.playerIds = []; draw(); return; }
      if (t.hasAttribute('data-pick')) {
        var id = t.getAttribute('data-pick'), ix = createState.playerIds.indexOf(id);
        if (ix >= 0) createState.playerIds.splice(ix, 1);
        else if (createState.playerIds.length < MAX_P) createState.playerIds.push(id);
        else U.toast('Maximum ' + MAX_P + ' players');
        draw(); return;
      }
      if (t.hasAttribute('data-toggle')) { var k = t.getAttribute('data-toggle'); createState.settings[k] = !createState.settings[k]; draw(); return; }
      if (t.hasAttribute('data-chip')) {
        var key = t.getAttribute('data-chip'), val = t.getAttribute('data-val');
        if (key === 'startScore') createState.settings[key] = +val; else createState[key] = val;
        draw(); return;
      }
      if (act === 'create') {
        var c = createState;
        if (c.playerIds.length < MIN_P || c.playerIds.length > MAX_P) { U.toast('Pick ' + MIN_P + '–' + MAX_P + ' players'); return; }
        var name = (c.name || '').trim() || 'Tournament';
        var rl = { ko: {}, mode: { ko: {} } };
        createStages(c).forEach(function (s) {
          if (s.key === 'group') { rl.group = s.legs; rl.mode.group = s.mode; }
          else { rl.ko[s.round] = s.legs; rl.mode.ko[s.round] = s.mode; }
        });
        c.settings.legs = c.len.def.legs; c.settings.legsMode = c.len.def.mode;
        var tt = createTournament({ name: name, format: c.format, draw: c.format === 'roundrobin' ? 'random' : c.draw, playerIds: c.playerIds,
          settings: JSON.parse(JSON.stringify(c.settings)), roundLegs: rl });
        createState = null;
        U.go('tournament', { id: tt.id });
      }
    });
    U.on(root, 'input', '#b-t-name', function (e, t) { if (createState) createState.name = t.value; });
    if (params && params.create && !createState) createState = newCreateState();
    draw();
  }

  /* ---------- rendering: detail ---------- */
  function pLine(t, m, pid, legs, isWinner) {
    var bp = pid && U.player(pid);
    var lvl = bp && bp.isBot ? '<small class="b-lvl">L' + bp.botLevel + '</small>' : '';
    var nm = bp && bp.isBot ? U.esc(String(bp.name).replace(/\s*\(L\d+\)$/, '')) : pid ? U.esc(U.pname(pid)) : (m.bye && m.round === 1 ? '<i class="b-muted">bye</i>' : '<i class="b-muted">TBD</i>');
    return '<div class="b-mp' + (isWinner ? ' win' : '') + (m.winnerId && pid && !isWinner ? ' lose' : '') + '">' + (pid ? U.dot(pid) : '<span class="b-dot b-dot-empty"></span>') +
      '<span class="b-mp-name">' + nm + '</span>' + lvl + '<span class="b-mp-legs">' + (legs != null && !m.bye ? legs : '') + '</span></div>';
  }

  function matchCard(t, m, opts) {
    opts = opts || {};
    var ready = isReady(m) && t.status !== 'complete';
    var inprog = ready && !!liveGame(t, m);
    var len = m.bye ? '' : '<span class="b-len" title="' + U.esc(matchLenText(t, m, false)) + '">' + U.esc(matchLenText(t, m, true)) + '</span>';
    var mine = t.career && (m.p1 === t.career.userId || m.p2 === t.career.userId);
    var html = '<div class="b-match' + (ready ? ' ready' : '') + (m.winnerId ? ' done' : '') + (m.bye ? ' bye' : '') + (mine ? ' mine' : '') + '" data-mid="' + U.esc(m.id) + '">';
    if (opts.label) html += '<div class="b-match-lbl"><span>' + U.esc(opts.label) + '</span>' + len + '</div>';
    else if (len) html += '<div class="b-match-lbl b-match-lbl-len">' + len + '</div>';
    html += pLine(t, m, m.p1, m.legs1, m.winnerId && m.winnerId === m.p1) + pLine(t, m, m.p2, m.legs2, m.winnerId && m.winnerId === m.p2);
    var bb = ready && isBotId(m.p1) && isBotId(m.p2);
    if (ready && bb && canSimulate()) {
      html += '<div class="b-match-act"><button type="button" class="b-btn sm primary" data-sim="' + U.esc(m.id) + '">⚡ Simulate</button>' +
        (t.career ? '' : '<button type="button" class="b-link" data-play="' + U.esc(m.id) + '">' + (inprog ? 'Resume' : 'Watch') + '</button>') + '</div>';
    } else if (ready && t.career) {
      html += '<div class="b-match-act">' + (inprog ? '<span class="b-badge live">Live</span>' : '') +
        '<button type="button" class="b-btn sm primary" data-play="' + U.esc(m.id) + '">' + (inprog ? '▶ Resume' : '▶ Play') + '</button></div>';
    } else if (ready) {
      html += '<div class="b-match-act">' + (inprog ? '<span class="b-badge live">' + (opts.compact ? 'Live' : 'In progress') + '</span>' : '') +
        '<button type="button" class="b-btn sm primary" data-play="' + U.esc(m.id) + '">' + (inprog ? '▶ Resume' : '▶ Play') + '</button>' +
        (opts.compact ? '<button type="button" class="b-link" data-manual="' + U.esc(m.id) + '">Result</button></div>'
          : '<button type="button" class="b-btn sm" data-manual="' + U.esc(m.id) + '">Enter result</button></div>');
    } else if (m.winnerId && !m.bye) {
      html += '<div class="b-match-act">' + (m.manual ? '<span class="b-muted b-small">entered manually</span>' : '') +
        (m.gameId ? '<button type="button" class="b-link" data-game="' + U.esc(m.gameId) + '">Details</button>' : '') +
        (t.career ? '' : '<button type="button" class="b-link" data-manual="' + U.esc(m.id) + '">Edit</button>') + '</div>';
    }
    return html + '</div>';
  }

  function tableHtml(t, rows, qualify) {
    return '<div class="b-table-wrap"><table class="b-table"><thead><tr><th>#</th><th class="l">Player</th><th>P</th><th>W</th><th>L</th><th>Legs</th><th>+/-</th><th>Pts</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr class="' + (qualify && r.pos <= qualify ? 'q' : '') + (t.winnerId === r.pid ? ' champ' : '') + '"><td>' + r.pos + '</td><td class="l">' + U.dot(r.pid) + U.esc(U.pname(r.pid)) + '</td><td>' + r.P + '</td><td>' + r.W + '</td><td>' + r.L +
          '</td><td>' + r.LF + '–' + r.LA + '</td><td>' + (r.diff > 0 ? '+' : '') + r.diff + '</td><td><b>' + r.pts + '</b></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function bracketHtml(t) {
    var R = t.koRounds;
    if (!R) return '';
    var html = '<div class="b-bracket-scroll"><div class="b-bracket" style="--rounds:' + R + '">';
    for (var r = 1; r <= R; r++) {
      var cnt = Math.pow(2, R - r);
      html += '<div class="b-bcol"><div class="b-bcol-h">' + U.esc(koRoundName(r, R)) + '</div><div class="b-bcol-body">';
      if (r === R) {
        html += '<div class="b-bslot final">' + matchCard(t, koMatch(t, r, 0), { compact: true }) + '</div>';
      } else {
        for (var i = 0; i < cnt; i += 2) {
          html += '<div class="b-bpair">' +
            '<div class="b-bslot">' + matchCard(t, koMatch(t, r, i), { compact: true }) + '</div>' +
            '<div class="b-bslot">' + matchCard(t, koMatch(t, r, i + 1), { compact: true }) + '</div></div>';
        }
      }
      html += '</div></div>';
    }
    return html + '</div></div>';
  }

  function renderDetail(el, params) {
    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'b-page b-tour';
    el.appendChild(root);
    var tid = params && params.id;
    var view = { tab: null };

    function draw() {
      var t = getT(tid);
      if (!t) {
        root.innerHTML = U.empty('🤷', 'Tournament not found', 'It may have been deleted.', '<button class="b-btn primary" data-act="list">All tournaments</button>');
        return;
      }
      t = reconcile(t);
      var credit = null;
      if (t.career) { var ck = careerTick(t); t = ck.t; credit = ck.credit; }
      var editable = !t.career && t.status !== 'complete' && stagesOf(t.format, koRoundCount(t)).some(function (s) { return !stageStarted(t, s.key); });
      var html = '<div class="b-thead"><div><h2 class="b-h2">' + (t.career ? '<span class="b-tier-badge">Career ' + (t.career.tier + 1) + '/' + TIERS.length + '</span>' : '') + U.esc(t.name) + '</h2><div class="b-muted b-small">' + U.esc(FORMATS[t.format] || t.format) + ' · ' + t.playerIds.length + ' players · ' + U.esc(rulesText(t.settings)) + (t.career ? ' · bots L' + TIERS[t.career.tier].lo + '–L' + TIERS[t.career.tier].hi : '') + '</div></div>' +
        '<div class="b-lenbar"><div class="b-lenbar-txt"><span class="b-muted">Match length</span><b>' + U.esc(lengthsSummary(t)) + '</b></div>' +
        (editable ? '<button type="button" class="b-btn sm" data-act="lengths">Edit match lengths</button>' : '') + '</div></div>';
      if (t.career) html += careerStatusHtml(t);
      if (t.winnerId && !(t.career && t.winnerId !== t.career.userId)) {
        html += '<div class="b-champ"><div class="b-champ-trophy">🏆</div><div class="b-champ-lbl">Champion</div><div class="b-champ-name" style="color:' + U.esc(U.pcolor(t.winnerId)) + '">' + U.esc(U.pname(t.winnerId)) + '</div>' +
          '<div class="b-champ-sub">' + U.esc(t.name) + (t.completedAt ? ' · ' + U.esc(U.date(t.completedAt)) : '') + '</div><div class="b-confetti" aria-hidden="true">' + confetti() + '</div></div>';
      } else {
        var readyAll = t.matches.filter(isReady).sort(function (a, b) { return order(a) - order(b); });
        var next = t.career ? readyAll.filter(function (m) { return m.p1 === t.career.userId || m.p2 === t.career.userId; })[0]
          : (readyAll.filter(function (m) { return !(isBotId(m.p1) && isBotId(m.p2)); })[0] || readyAll[0]);
        var p = progress(t);
        if (!(t.career && t.winnerId)) html += '<div class="b-prog lg"><div style="width:' + (p.total ? p.done / p.total * 100 : 0) + '%"></div></div><div class="b-muted b-small b-center">' + p.done + ' of ' + p.total + ' matches played</div>';
        if (next && !t.winnerId) html += '<section class="b-card b-next"><h3 class="b-h3">' + (t.career ? 'Your match' : 'Next match') + ' · ' + U.esc(matchLabel(t, next)) + ' <small class="b-muted">' + U.esc(matchLenText(t, next, false)) + '</small></h3>' + matchCard(t, next) + '</section>';
        var sims = t.matches.filter(botMatch);
        if (sims.length && canSimulate() && !t.winnerId) {
          html += '<button type="button" class="b-btn b-wide b-simall" data-act="simall">⚡ Simulate ' + (t.career ? 'other matches' : 'bot matches') + ' (' + sims.length + ')</button>';
        }
      }

      // tabs for groups_ko
      var tabs = [];
      if (t.format === 'groups_ko') { tabs = [['groups', 'Groups'], ['ko', 'Knockout']]; if (!view.tab) view.tab = t.koRounds ? 'ko' : 'groups'; }
      if (t.format === 'roundrobin') { tabs = [['table', 'Table'], ['fixtures', 'Fixtures']]; if (!view.tab) view.tab = 'table'; }
      if (tabs.length) html += U.chips('ttab', tabs, view.tab);

      if (t.format === 'knockout' || (t.format === 'groups_ko' && view.tab === 'ko')) {
        if (t.koRounds) html += '<section class="b-card b-bcard"><h3 class="b-h3">Bracket' + (t.koRounds > 2 ? ' <small class="b-muted">scroll →</small>' : '') + '</h3>' + bracketHtml(t) + '</section>';
        else html += '<section class="b-card"><div class="b-muted b-center b-pad">The knockout draw is made when all group matches are played. Top 2 of each group qualify.</div></section>';
      }
      if (t.format === 'groups_ko' && view.tab === 'groups') {
        t.groups.forEach(function (gr, gi) {
          var gm = t.matches.filter(function (m) { return m.stage === 'group' && m.group === gi; });
          html += '<section class="b-card"><h3 class="b-h3">Group ' + U.esc(gr.name) + '</h3>' + tableHtml(t, table(gr.playerIds, gm), 2) +
            '<div class="b-fixtures">' + gm.sort(function (a, b) { return a.round - b.round; }).map(function (m) { return matchCard(t, m, { label: 'Round ' + m.round }); }).join('') + '</div></section>';
        });
      }
      if (t.format === 'roundrobin') {
        if (view.tab === 'table') {
          html += '<section class="b-card"><h3 class="b-h3">Standings</h3>' + tableHtml(t, table(t.playerIds, t.matches), 0) +
            '<div class="b-muted b-small">2 points per win · tie-break: leg difference, then head-to-head</div></section>';
        } else {
          var rounds = {};
          t.matches.forEach(function (m) { (rounds[m.round] = rounds[m.round] || []).push(m); });
          Object.keys(rounds).sort(function (a, b) { return a - b; }).forEach(function (r) {
            html += '<section class="b-card"><h3 class="b-h3">Round ' + r + '</h3><div class="b-fixtures">' + rounds[r].map(function (m) { return matchCard(t, m); }).join('') + '</div></section>';
          });
        }
      }
      if (t.career) html += '<button type="button" class="b-btn b-wide" data-act="career">Career overview</button>';
      html += '<button type="button" class="b-btn danger b-wide" data-act="delete">' + (t.career ? (t.status === 'complete' || t.career.result ? 'Delete this run' : 'Abandon run') : 'Delete tournament') + '</button>';
      root.innerHTML = html;
      // keep the bracket scrolled to the current round
      var sc = root.querySelector('.b-bracket-scroll');
      if (sc && !t.winnerId) {
        var firstReady = sc.querySelector('.b-match.ready');
        if (firstReady) {
          var col = firstReady.closest('.b-bcol');
          if (col) sc.scrollLeft = Math.max(0, sc.scrollLeft + col.getBoundingClientRect().left - sc.getBoundingClientRect().left - 14);
        }
      }
      if (credit) setTimeout(function () { trophyScreen(t, credit); }, 250);
    }

    function order(m) { return (m.stage === 'ko' ? 1000 : 0) + m.round * 50 + (m.index || 0) + (m.group || 0) * 0.1; }

    function manual(t, m) {
      var bo = legsFor(t, m), need = legsToWin({ legs: bo });
      var box = document.createElement('div');
      box.className = 'b-manual';
      box.innerHTML = '<p class="b-muted b-small">' + U.esc(matchLenText(t, m, false)) + (bo > 1 ? ' · first to ' + need + ' legs' : '') + '. Enter legs won by each player.</p>' +
        [m.p1, m.p2].map(function (pid, i) {
          var v = m.winnerId ? (i ? m.legs2 : m.legs1) : '';
          return '<label class="b-mrow">' + U.dot(pid) + '<span>' + U.esc(U.pname(pid)) + '</span><input type="number" inputmode="numeric" min="0" max="' + need + '" class="b-input b-legs" data-i="' + i + '" value="' + (v == null ? '' : v) + '"></label>';
        }).join('') + (m.winnerId ? '<button type="button" class="b-link danger" data-clear="1">Clear result</button>' : '');
      var clearBtn = box.querySelector('[data-clear]');
      function submit() {
        var ins = box.querySelectorAll('.b-legs');
        var a = parseInt(ins[0].value, 10), b = parseInt(ins[1].value, 10);
        if (isNaN(a)) a = 0; if (isNaN(b)) b = 0;
        if (a === b) { U.toast('A match cannot end level'); return false; }
        if (a < 0 || b < 0) { U.toast('Legs cannot be negative'); return false; }
        if (Math.max(a, b) !== need) { U.toast('Winner must have exactly ' + need + ' leg' + (need > 1 ? 's' : '')); return false; }
        var tt = getT(t.id), mm = findMatch(tt, m.id);
        var w = a > b ? mm.p1 : mm.p2;
        setResult(tt, mm, w, Math.max(a, b), Math.min(a, b), null, true);
        resolve(tt); saveT(tt);
        U.toast('Result saved');
        draw();
        return true;
      }
      if (SD.ui && SD.ui.modal) {
        var handle = SD.ui.modal({ title: matchLabel(t, m) + ' result', body: box, actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: submit }] });
        if (clearBtn) clearBtn.addEventListener('click', function () {
          var tt = getT(t.id), mm = findMatch(tt, m.id);
          clearResult(mm); resolve(tt); saveT(tt); U.toast('Result cleared');
          if (handle && handle.close) handle.close(); else closeModals();
          draw();
        });
      } else {
        var s = window.prompt(U.pname(m.p1) + ' vs ' + U.pname(m.p2) + ' — legs, e.g. 2-1');
        if (!s) return;
        var mt = /(\d+)\D+(\d+)/.exec(s); if (!mt) return;
        box.querySelectorAll('.b-legs')[0].value = mt[1]; box.querySelectorAll('.b-legs')[1].value = mt[2];
        submit();
      }
    }
    function closeModals() {
      // best-effort fallback when the modal API returns no handle
      var b = document.querySelector('.modal-backdrop, .modal, [data-modal]');
      if (b && b.parentNode) b.parentNode.removeChild(b);
    }

    U.on(root, 'click', '[data-play],[data-manual],[data-game],[data-act],[data-chip],[data-sim]', function (e, el2) {
      var t = getT(tid);
      if (el2.hasAttribute('data-chip')) { view.tab = el2.getAttribute('data-val'); draw(); return; }
      var act = el2.getAttribute('data-act');
      if (act === 'list') { U.go('tournaments'); return; }
      if (act === 'career') { U.go('career'); return; }
      if (!t) return;
      if (act === 'retry' && t.career) { startCareer(t.career.userId, t.career.tier); return; }
      if (act === 'nexttier' && t.career) { startCareer(t.career.userId, Math.min(TIERS.length - 1, t.career.tier + 1)); return; }
      if (el2.hasAttribute('data-sim')) {
        var sm = findMatch(t, el2.getAttribute('data-sim'));
        if (sm && simulateInto(t, sm)) { resolve(t); saveT(t); U.toast(U.pname(sm.winnerId) + ' wins ' + sm.legs1 + '–' + sm.legs2); }
        draw(); return;
      }
      if (act === 'simall') {
        var n = simulateAll(t, t.career ? careerSimFilter(t) : null);
        saveT(t); U.toast(n + ' match' + (n === 1 ? '' : 'es') + ' simulated');
        draw(); return;
      }
      if (act === 'delete') {
        var msg = t.career ? (t.career.result || t.status === 'complete' ? 'Delete this ' + t.name + ' run? Your own games stay in your history.' : 'Abandon this ' + t.name + ' run? It counts as not finished.')
          : 'Delete "' + t.name + '"? Played games stay in your history.';
        var ask = (SD.ui && SD.ui.confirm) ? SD.ui.confirm(msg) : Promise.resolve(window.confirm('Delete tournament?'));
        ask.then(function (ok) {
          if (!ok) return;
          deleteTournament(t);
          U.toast(t.career ? 'Run removed' : 'Tournament deleted');
          U.go(t.career ? 'career' : 'tournaments');
        });
        return;
      }
      if (act === 'lengths') { editLengths(t, draw); return; }
      if (el2.hasAttribute('data-game')) { U.go('game-detail', { id: el2.getAttribute('data-game') }); return; }
      var m = findMatch(t, el2.getAttribute('data-play') || el2.getAttribute('data-manual'));
      if (!m) return;
      if (el2.hasAttribute('data-play')) { if (isReady(m)) play(t, m); return; }
      if (el2.hasAttribute('data-manual')) manual(t, m);
    });
    draw();
  }

  function confetti() {
    var c = ['#22c55e', '#facc15', '#ef4444', '#3b82f6', '#a855f7', '#f97316'], s = '';
    for (var i = 0; i < 24; i++) {
      s += '<i style="left:' + (i * 4.2 + (i % 3)) + '%;background:' + c[i % c.length] + ';animation-delay:' + (i % 8 * 0.35).toFixed(2) + 's;animation-duration:' + (2.6 + (i % 5) * 0.4).toFixed(1) + 's"></i>';
    }
    return s;
  }

  /* =====================================================================
   * Career mode: 6 knockout tiers vs bots, unlocked in order. Progress in settings.career:
   *   { playerId, byPlayer: { [pid]: { unlocked: tierIndex, titles:[{tier, at, tid}], runs:[{tier, tid, at, result, round}], active: tid|null } } }
   * Career tournaments are normal Tournament records with t.career = { tier, userId, result:null|'won'|'out', outRound, lostTo, credited }.
   * ===================================================================== */
  var TIERS = [
    { key: 'pub', name: 'Pub Night', size: 8, start: 301, lo: 2, hi: 6, legs: [3, 3, 5], icon: '🍺', blurb: 'Friday night at the local. Short 301 matches.' },
    { key: 'club', name: 'Club Championship', size: 8, start: 501, lo: 5, hi: 9, legs: [3, 5, 7], icon: '🎯', blurb: 'The club\'s best, over 501.' },
    { key: 'county', name: 'County Open', size: 16, start: 501, lo: 8, hi: 12, legs: [3, 5, 5, 7], icon: '🏅', blurb: 'A 16-player open draw.' },
    { key: 'national', name: 'National Open', size: 16, start: 501, lo: 11, hi: 15, legs: [5, 5, 7, 9], icon: '🥈', blurb: 'The best amateurs in the country.' },
    { key: 'protour', name: 'Pro Tour Event', size: 32, start: 501, lo: 14, hi: 18, legs: [5, 5, 7, 7, 9], icon: '⭐', blurb: 'A 32-player floor event against tour pros.' },
    { key: 'worlds', name: 'World Championship', size: 32, start: 501, lo: 16, hi: 20, legs: [7, 7, 9, 9, 11], icon: '🏆', blurb: 'The big one. Long matches, the world\'s best.' }
  ];
  var CAREER_KEEP = 2; // career runs whose simulated bot games are kept (older ones keep their results only)
  /* career bot names: first × last name grid; (level, k) → a unique combination (injective for k < 37) */
  var BOT_FIRST = ['Dave', 'Gary', 'Steve', 'Mick', 'Tony', 'Paul', 'Kev', 'Lee', 'Andy', 'Rob', 'Wayne', 'Dean', 'Phil', 'Jim', 'Nick',
    'Jo', 'Kim', 'Sue', 'Anna', 'Lisa', 'Emma', 'Kate', 'Nina', 'Tina', 'Zoe', 'Lars', 'Jan', 'Luca', 'Sam', 'Kai'];
  var BOT_LAST = ['Morris', 'Price', 'Walsh', 'Doyle', 'Barnes', 'Hughes', 'Turner', 'Parker', 'Cole', 'Fletcher', 'Carter', 'Mills', 'Rowe', 'Kelly', 'Shaw',
    'Gray', 'Webb', 'Nolan', 'Byrne', 'Hale', 'Moss', 'Fraser', 'Dunn', 'Booth', 'Lowe', 'Quinn', 'de Vries', 'Becker', 'Romano', 'Okoro'];
  function botName(level, k) {
    var i = level * 37 + (k * 11) % 37;
    return BOT_FIRST[i % 30] + ' ' + BOT_LAST[(Math.floor(i / 30) + 7 * (i % 30)) % 30];   // still one-to-one for i < 900
  }

  function careerData() {
    var c = (SD.store && SD.store.settings && SD.store.settings().career) || {};
    if (!c.byPlayer || typeof c.byPlayer !== 'object') c.byPlayer = {};
    return c;
  }
  function saveCareer(c) { if (SD.store && SD.store.saveSettings) SD.store.saveSettings({ career: c }); }
  function careerOf(c, pid) {
    var r = c.byPlayer[pid] || (c.byPlayer[pid] = {});
    if (typeof r.unlocked !== 'number') r.unlocked = 0;
    if (!Array.isArray(r.titles)) r.titles = [];
    if (!Array.isArray(r.runs)) r.runs = [];
    if (r.active === undefined) r.active = null;
    return r;
  }
  function careerPlayerId() {
    var c = careerData(), hs = humans();
    if (c.playerId && hs.some(function (p) { return p.id === c.playerId; })) return c.playerId;
    return hs.length === 1 ? hs[0].id : null;
  }
  function careerBot(level, k) {
    var key = 'L' + level + '-' + k;
    var ex = U.players().filter(function (p) { return p.isBot && p.careerKey === key; })[0];
    if (ex) return ex;
    // make sure the ladder bot of this level exists first, so SD.bots.player(level) keeps finding it (not a career bot)
    if (SD.bots && SD.bots.player) SD.bots.player(level);
    var L = SD.bots && SD.bots.LEVELS ? SD.bots.LEVELS[level] : null;
    var name = botName(level, k) + ' (L' + level + ')';
    return SD.store.savePlayer({ name: name, color: (L && L.color) || '#64748b', isBot: true, botLevel: level, careerKey: key, careerBot: true });
  }
  /** bot level for a bracket slot that would meet the user in round r of R: rises from the bottom to the top of the tier range */
  function slotLevel(T, r, R) {
    if (r === 1) return Math.random() < 0.75 ? T.lo : T.lo + 1;
    var base = T.lo + (T.hi - T.lo) * (r - 1) / Math.max(1, R - 1);
    return Math.max(T.lo, Math.min(T.hi, Math.round(base + (Math.random() * 1.4 - 0.7))));
  }
  function startCareer(pid, tier) {
    var T = TIERS[tier];
    if (!T || !pid) return null;
    if (!SD.bots || !SD.bots.LEVELS || !canSimulate()) { U.toast('Bots are not available in this build'); return null; }
    var c = careerData(), me = careerOf(c, pid);
    if (tier > me.unlocked) { U.toast('Win ' + TIERS[tier - 1].name + ' first'); return null; }
    var old = me.active && getT(me.active);
    if (old && !old.career.result && old.status !== 'complete') deleteTournament(old, true);
    c = careerData(); me = careerOf(c, pid);
    var N = T.size, R = Math.round(Math.log(N) / Math.LN2), u = Math.floor(Math.random() * N);
    var slots = [], used = {};
    for (var j = 0; j < N; j++) {
      if (j === u) { slots.push(pid); continue; }
      var r = Math.floor(Math.log(j ^ u) / Math.LN2) + 1, lv = slotLevel(T, r, R);
      used[lv] = (used[lv] || 0);
      slots.push(careerBot(lv, used[lv]++).id);
    }
    var ord = seedOrder(N), seeded = [];
    for (var k = 0; k < N; k++) seeded[ord[k] - 1] = slots[k];
    var rl = { ko: {}, mode: { ko: {} } };
    T.legs.forEach(function (l, i) { rl.ko[i + 1] = l; rl.mode.ko[i + 1] = 'bo'; });
    var runNo = me.runs.filter(function (x) { return x.tier === tier; }).length + 1;
    var t = { id: uid(), name: T.name, format: 'knockout', playerIds: slots.slice(), settings: { startScore: T.start, doubleOut: true, doubleIn: false, legs: T.legs[0], legsMode: 'bo' },
      createdAt: Date.now(), status: 'active', winnerId: null, draw: 'career', matches: [], groups: null, koRounds: 0, roundLegs: rl,
      career: { tier: tier, userId: pid, run: runNo, result: null, credited: false } };
    t.seeds = seeded.slice();
    buildKO(t, seeded);
    resolve(t);
    t = saveT(t);
    me.active = t.id;
    c.playerId = pid;
    saveCareer(c);
    pruneCareer();
    U.go('tournament', { id: t.id });
    return t;
  }
  function userMatches(t) { var id = t.career.userId; return t.matches.filter(function (m) { return m.stage === 'ko' && (m.p1 === id || m.p2 === id); }); }
  /* bot matches simulated automatically: everything before the round of the user's next match (or everything once the user is out) */
  function careerSimFilter(t) {
    var id = t.career.userId, um = userMatches(t);
    var lost = um.some(function (m) { return m.winnerId && m.winnerId !== id; });
    if (lost) return null;
    var pend = um.filter(function (m) { return !m.winnerId; }).sort(function (a, b) { return a.round - b.round; })[0];
    var r = pend ? pend.round : 99;
    return function (m) { return m.round <= r; };
  }
  function careerTick(t) {
    var cr = t.career, id = cr.userId, credit = null, changed = false;
    var um = userMatches(t);
    var lostM = um.filter(function (m) { return m.winnerId && m.winnerId !== id; })[0];
    var pend = um.filter(function (m) { return !m.winnerId; }).sort(function (a, b) { return a.round - b.round; })[0];
    var autoRound = lostM ? 99 : pend ? pend.round - 1 : 99;
    if (t.matches.some(function (m) { return botMatch(m) && m.round <= autoRound; })) {
      if (simulateAll(t, function (m) { return m.round <= autoRound; })) changed = true;
    }
    var c = careerData(), me = careerOf(c, id), csave = false;
    if (t.winnerId === id && !cr.credited) {
      cr.credited = true; cr.result = 'won'; changed = true;
      var newly = t.career.tier + 1 < TIERS.length && me.unlocked < t.career.tier + 1;
      me.unlocked = Math.max(me.unlocked, Math.min(TIERS.length - 1, cr.tier + 1));
      me.titles.push({ tier: cr.tier, at: Date.now(), tid: t.id });
      me.runs.push({ tier: cr.tier, tid: t.id, at: Date.now(), result: 'won' });
      if (me.active === t.id) me.active = null;
      csave = true;
      credit = { tier: cr.tier, unlocked: newly ? cr.tier + 1 : null, titles: me.titles.filter(function (x) { return x.tier === cr.tier; }).length };
    } else if (lostM && !cr.result) {
      cr.result = 'out'; cr.outRound = lostM.round; cr.lostTo = lostM.winnerId; changed = true;
      me.runs.push({ tier: cr.tier, tid: t.id, at: Date.now(), result: 'out', round: lostM.round });
      if (me.active === t.id) me.active = null;
      csave = true;
    }
    if (changed) t = saveT(t);
    if (csave) saveCareer(c);
    return { t: t, credit: credit };
  }
  function careerStatusHtml(t) {
    var cr = t.career, T = TIERS[cr.tier], html = '';
    if (cr.result === 'out') {
      var lm = userMatches(t).filter(function (m) { return m.winnerId && m.winnerId !== cr.userId; })[0];
      var sc = lm ? (lm.p1 === cr.userId ? lm.legs1 + '–' + lm.legs2 : lm.legs2 + '–' + lm.legs1) : '';
      html += '<section class="b-card b-career-out"><div class="b-co-icon">💔</div><h3 class="b-h3">Knocked out in the ' + U.esc(koRoundName(cr.outRound, t.koRounds)) + '</h3>' +
        '<p class="b-muted">Lost ' + U.esc(sc) + ' to ' + U.dot(cr.lostTo) + '<b>' + U.esc(U.pname(cr.lostTo)) + '</b>.' + (t.winnerId ? ' ' + U.esc(U.pname(t.winnerId)) + ' went on to win ' + U.esc(T.name) + '.' : '') + '</p>' +
        '<div class="b-actions"><button type="button" class="b-btn" data-act="career">Career</button><button type="button" class="b-btn primary" data-act="retry">↻ Try again</button></div></section>';
    } else if (cr.result === 'won') {
      var nt = TIERS[cr.tier + 1];
      html += '<section class="b-card b-career-won"><h3 class="b-h3">🏆 ' + U.esc(T.name) + ' champion!</h3>' +
        (nt ? '<p class="b-muted">' + U.esc(nt.name) + ' is unlocked: ' + nt.size + ' players, bots L' + nt.lo + '–L' + nt.hi + '.</p><div class="b-actions"><button type="button" class="b-btn" data-act="career">Career</button><button type="button" class="b-btn primary" data-act="nexttier">Next tier ›</button></div>'
          : '<p class="b-muted">You are the World Champion — the top of the career ladder.</p><div class="b-actions"><button type="button" class="b-btn primary" data-act="career">Career</button></div>') + '</section>';
    }
    return html;
  }
  function trophyScreen(t, credit) {
    if (!SD.ui || !SD.ui.modal) return;
    var T = TIERS[credit.tier], nt = credit.unlocked != null ? TIERS[credit.unlocked] : null;
    var body = '<div class="b-trophy"><div class="b-trophy-cup">' + T.icon + '</div><div class="b-trophy-title">' + U.esc(T.name) + ' Champion</div>' +
      '<div class="b-trophy-sub">' + U.esc(U.pname(t.career.userId)) + (credit.titles > 1 ? ' · title #' + credit.titles : '') + '</div>' +
      (nt ? '<div class="b-trophy-unlock">🔓 Unlocked: <b>' + U.esc(nt.name) + '</b></div>' : credit.tier === TIERS.length - 1 ? '<div class="b-trophy-unlock">👑 World Champion — career complete!</div>' : '') +
      '<div class="b-confetti" aria-hidden="true">' + confetti() + '</div></div>';
    var acts = [{ label: 'Bracket' }];
    if (nt) acts.push({ label: 'Play next ›', primary: true, onClick: function () { setTimeout(function () { startCareer(t.career.userId, credit.unlocked); }, 0); } });
    else acts.push({ label: 'Career', primary: true, onClick: function () { U.go('career'); } });
    SD.ui.modal({ title: 'Trophy!', body: body, className: 'b-trophy-modal', actions: acts });
  }
  /* delete a tournament; for career runs also drop its simulated bot games and the active pointer */
  function deleteTournament(t, quiet) {
    if (t.career) {
      U.games(function (g) { return g.tournamentId === t.id && g.simulated; }).forEach(function (g) { SD.store.deleteGame(g.id); });
      var c = careerData(), me = careerOf(c, t.career.userId);
      if (me.active === t.id) { me.active = null; saveCareer(c); }
    }
    if (SD.store && SD.store.deleteTournament) SD.store.deleteTournament(t.id);
  }
  /* keep storage bounded: simulated games of older career runs are deleted (match results stay in the bracket) */
  function pruneCareer() {
    var runs = allT().filter(function (t) { return t.career; }).sort(function (a, b) { return U.toTime(b.createdAt) - U.toTime(a.createdAt); });
    runs.slice(CAREER_KEEP).forEach(function (t) {
      var gs = U.games(function (g) { return g.tournamentId === t.id && g.simulated; });
      if (!gs.length) return;
      gs.forEach(function (g) { SD.store.deleteGame(g.id); });
      var ids = {}; gs.forEach(function (g) { ids[g.id] = 1; });
      t.matches.forEach(function (m) { if (m.gameId && ids[m.gameId]) m.gameId = null; });
      saveT(t);
    });
  }
  function tierMeta(T) {
    return T.size + ' players · ' + T.start + ' · ' + T.legs.map(function (l, i) { return i === T.legs.length - 1 ? 'F Bo' + l : 'Bo' + l; }).filter(function (x, i, a) { return i === 0 || i === a.length - 1; }).join(' → ') + ' · bots L' + T.lo + '–L' + T.hi;
  }

  /* ---------- 'career' route ---------- */
  function renderCareer(el) {
    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'b-page b-career';
    el.appendChild(root);
    function draw() {
      var pid = careerPlayerId(), hs = humans(), html = '';
      if (!SD.bots || !canSimulate()) {
        root.innerHTML = U.empty('🤖', 'Bots unavailable', 'Career mode needs computer opponents, which are not available in this build.');
        return;
      }
      html += '<section class="b-card b-career-hero"><div class="b-ch-top"><div><div class="b-muted b-small">Career mode</div><h2 class="b-h2">From the pub to the Worlds</h2></div><div class="b-ch-cup">🏆</div></div>' +
        '<p class="b-muted b-small">Six knockout tournaments against computer players. Win one to unlock the next — lose a match and the run is over.</p>';
      if (!pid) {
        html += '<button type="button" class="b-btn primary b-wide" data-act="who">' + (hs.length ? 'Choose who is playing' : 'Add yourself to start') + '</button></section>';
        root.innerHTML = html; return;
      }
      var c = careerData(), me = careerOf(c, pid);
      html += '<div class="b-ch-who">' + U.dot(pid) + '<b>' + U.esc(U.pname(pid)) + '</b>' + (hs.length > 1 ? '<button type="button" class="b-link" data-act="who">Change</button>' : '') +
        '<span class="b-ch-titles">' + me.titles.length + ' title' + (me.titles.length === 1 ? '' : 's') + '</span></div></section>';
      var act = me.active && getT(me.active);
      if (act && !act.career.result && act.status !== 'complete') {
        var um = userMatches(act).filter(function (m) { return !m.winnerId; }).sort(function (a, b) { return a.round - b.round; })[0];
        html += '<button type="button" class="b-career-cont" data-open="' + U.esc(act.id) + '"><span class="b-cc-ic">' + TIERS[act.career.tier].icon + '</span><span class="b-cc-main"><b>Continue ' + U.esc(act.name) + '</b><small>' +
          (um ? 'Next: ' + U.esc(koRoundName(um.round, act.koRounds)) + (um.p1 && um.p2 ? ' vs ' + U.esc(U.pname(um.p1 === pid ? um.p2 : um.p1)) : '') : 'In progress') + '</small></span><span class="b-cc-go">›</span></button>';
      }
      html += '<div class="b-tiers">' + TIERS.map(function (T, i) {
        var won = me.titles.filter(function (x) { return x.tier === i; }).length, locked = i > me.unlocked;
        var st = locked ? '<span class="b-tier-lock">🔒</span>' : won ? '<span class="b-tier-won">🏆' + (won > 1 ? '×' + won : '') + '</span>' : '<span class="b-tier-play">Play ›</span>';
        return '<button type="button" class="b-tier' + (locked ? ' locked' : '') + (won ? ' won' : '') + (i === me.unlocked && !won ? ' next' : '') + '" data-tier="' + i + '">' +
          '<span class="b-tier-n">' + (i + 1) + '</span><span class="b-tier-ic">' + T.icon + '</span><span class="b-tier-main"><b>' + U.esc(T.name) + '</b><small>' + U.esc(tierMeta(T)) + '</small></span>' + st + '</button>';
      }).join('') + '</div>';
      var runs = me.runs.slice(-6).reverse();
      if (runs.length) {
        html += '<section class="b-card"><h3 class="b-h3">Recent runs</h3><div class="b-runs">' + runs.map(function (r) {
          var t = getT(r.tid);
          return '<button type="button" class="b-run"' + (t ? ' data-open="' + U.esc(r.tid) + '"' : ' disabled') + '><span>' + TIERS[r.tier].icon + ' ' + U.esc(TIERS[r.tier].name) + '</span><span class="' + (r.result === 'won' ? 'b-ok' : 'b-muted') + '">' +
            (r.result === 'won' ? 'Champion' : 'Out in ' + (t ? koShortName(r.round, t.koRounds) : 'R' + r.round)) + '</span><small class="b-muted">' + U.esc(U.date(r.at)) + '</small></button>';
        }).join('') + '</div></section>';
      }
      root.innerHTML = html;
    }
    function choose() {
      if (!SD.ui || !SD.ui.pickPlayers) return;
      SD.ui.pickPlayers({ min: 1, max: 1, bots: false, title: 'Who is playing the career?', selected: careerPlayerId() ? [careerPlayerId()] : [] }).then(function (ids) {
        if (!ids || !ids[0]) return;
        var c = careerData(); c.playerId = ids[0]; saveCareer(c); draw();
      });
    }
    U.on(root, 'click', '[data-act],[data-tier],[data-open]', function (e, t) {
      if (t.getAttribute('data-act') === 'who') { choose(); return; }
      if (t.hasAttribute('data-open')) { U.go('tournament', { id: t.getAttribute('data-open') }); return; }
      var i = +t.getAttribute('data-tier'), pid = careerPlayerId();
      if (!pid) { choose(); return; }
      var c = careerData(), me = careerOf(c, pid), T = TIERS[i];
      if (i > me.unlocked) { U.toast('Win ' + TIERS[i - 1].name + ' to unlock'); return; }
      var act = me.active && getT(me.active);
      if (act && act.career.tier === i && !act.career.result && act.status !== 'complete') { U.go('tournament', { id: act.id }); return; }
      var msg = T.blurb + ' ' + tierMeta(T) + '.' + (act && !act.career.result ? ' Your ' + act.name + ' run will be abandoned.' : '');
      var ask = SD.ui && SD.ui.confirm ? SD.ui.confirm(msg, { title: T.icon + ' ' + T.name, ok: 'Start' }) : Promise.resolve(true);
      ask.then(function (ok) { if (ok) startCareer(pid, i); });
    });
    draw();
  }
  function careerCardHtml() {
    if (!SD.bots || !canSimulate()) return '';
    var pid = careerPlayerId(), me = pid ? careerOf(careerData(), pid) : null;
    var T = TIERS[me ? me.unlocked : 0], act = me && me.active && getT(me.active);
    var sub = act && !act.career.result ? 'Continue ' + act.name : me && me.titles.length ? 'Next: ' + T.name + ' · ' + me.titles.length + ' title' + (me.titles.length === 1 ? '' : 's') : 'Start at ' + T.name;
    return '<button type="button" class="b-career-card" data-act="career"><span class="b-cc-ic">' + T.icon + '</span><span class="b-cc-main"><b>Career</b><small>' + U.esc(sub) + '</small></span>' +
      '<span class="b-cc-steps">' + TIERS.map(function (x, i) { return '<i class="' + (me && me.titles.some(function (y) { return y.tier === i; }) ? 'won' : me && i <= me.unlocked ? 'open' : '') + '"></i>'; }).join('') + '</span><span class="b-cc-go">›</span></button>';
  }

  SD.career = { TIERS: TIERS, start: startCareer, data: careerData, playerId: careerPlayerId, tick: function (tid) { var t = getT(tid); return t && t.career ? careerTick(t).t : t; } };

  SD.tournament = {
    create: createTournament, resolve: resolve, simulateAll: simulateAll, deleteTournament: deleteTournament, table: table, recordGame: recordGame, reconcile: reconcile,
    roundName: koRoundName, seedOrder: seedOrder, legsFor: legsFor, modeFor: modeFor, matchSettings: matchSettings,
    lengthsSummary: lengthsSummary, stageStarted: stageStarted, chooseGroups: chooseGroups, rrSchedule: rrSchedule, isReady: isReady,
    setManualResult: function (tid, mid, legs1, legs2) {
      var t = getT(tid); if (!t) return null;
      var m = findMatch(t, mid); if (!m || !m.p1 || !m.p2 || legs1 === legs2) return null;
      var w = legs1 > legs2 ? m.p1 : m.p2;
      setResult(t, m, w, Math.max(legs1, legs2), Math.min(legs1, legs2), null, true);
      resolve(t); return saveT(t);
    }
  };

  if (SD.ui && SD.ui.register) {
    SD.ui.register('tournaments', { title: 'Tournaments', tab: 'cups', render: renderList });
    SD.ui.register('tournament', { title: 'Tournament', tab: 'cups', render: renderDetail });
    SD.ui.register('career', { title: 'Career', tab: 'cups', render: renderCareer });
  }
})();
