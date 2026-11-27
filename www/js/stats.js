/* SmartDarts — stats.js (Agent B)
 * SD.stats.forPlayer / forGame / trend + the 'stats' route.
 * Plain ES2020, global namespace, no modules. Tolerates other files being absent.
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

  /* ---------- core computation ---------- */
  var DAY = 86400000;

  function turnScore(t) {
    if (!t || t.bust) return 0;
    if (typeof t.score === 'number') return t.score;
    return (t.darts || []).reduce(function (s, d) { return s + (d.points || 0); }, 0);
  }
  function isFinished(g) { return !!(g && g.finishedAt); }
  function gameTime(g) { return U.toTime(g.finishedAt) || U.toTime(g.startedAt) || 0; }

  /* Is a one-dart finish on with `rem` left? (doubleOut true → even ≤40 or 50; else ≤20, 25, 50, or treble-able ≤60) */
  function oneDartFinish(rem, doubleOut) {
    if (rem <= 0) return false;
    if (doubleOut !== false) return rem === 50 || (rem <= 40 && rem % 2 === 0);
    if (rem <= 20 || rem === 25 || rem === 50) return true;
    return rem <= 60 && (rem % 2 === 0 && rem <= 40 || rem % 3 === 0);
  }

  function hitTarget(d) {
    return !!(d && d.target && d.seg === d.target.seg && d.mult === d.target.mult);
  }
  function isDoubleTarget(tg) { return !!tg && ((tg.mult === 2 && tg.seg >= 1 && tg.seg <= 20) || (tg.seg === 25 && tg.mult === 2)); }
  function isTrebleTarget(tg) { return !!tg && tg.mult === 3 && tg.seg >= 1 && tg.seg <= 20; }

  /* Return legs of an x01 game: [{leg, turns:[Turn] (all players, order)}] */
  function legsOf(g) {
    var map = {}, order = [];
    (g.turns || []).forEach(function (t) {
      var k = t.leg == null ? 1 : t.leg;
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(t);
    });
    return order.map(function (k) { return { leg: k, turns: map[k] }; });
  }

  function newAcc() {
    return {
      games: 0, wins: 0, multiGames: 0, legsWon: 0,
      x01Score: 0, x01Darts: 0, f9Score: 0, f9Darts: 0, restScore: 0, restDarts: 0,
      coAttempts: 0, coHits: 0, highestFinish: 0, highestScore: 0,
      c180: 0, c140: 0, c100: 0, bestLeg: null, bestLegAny: null, atwBest: null, atwGames: 0,
      dblAtt: 0, dblHit: 0, trbAtt: 0, trbHit: 0, darts: [], buckets: [0, 0, 0, 0, 0],
      turns: 0, busts: 0, finishZoneTurns: 0, legsPlayed: 0, perGame: [], best180Game: 0, bestGameAvg: null,
      x01Games: 0, b27Games: 0, b27Scores: [], b27Dbl: {}
    };
  }

  /* Accumulate a single game's data for player pid into acc. Returns per-game summary. */
  function accumulate(acc, g, pid) {
    if (!g || (g.playerIds || []).indexOf(pid) < 0) return null;
    var fin = isFinished(g);
    var multi = (g.playerIds || []).length >= 2;
    var gs = { gameId: g.id, date: gameTime(g), type: g.type, score: 0, darts: 0, c180: 0, won: fin && g.winnerId === pid, legsWon: 0 };
    if (fin) {
      acc.games++;
      if (multi) { acc.multiGames++; if (g.winnerId === pid) acc.wins++; }
    }
    var lw = g.legWinners || [];
    lw.forEach(function (w) { if (w === pid) { acc.legsWon++; gs.legsWon++; } });

    if (g.type === 'x01') {
      acc.x01Games++;
      var st = g.settings || {};
      var dout = st.doubleOut !== false;
      legsOf(g).forEach(function (L) {
        var mine = L.turns.filter(function (t) { return t.playerId === pid; });
        if (!mine.length) return;
        acc.legsPlayed++;
        var legDarts = 0, won = false;
        mine.forEach(function (t, ti) {
          var ds = t.darts || [];
          var sc = turnScore(t);
          acc.turns++;
          if (t.bust) acc.busts++;
          if ((t.remainingBefore || 0) <= 100) acc.finishZoneTurns++;
          acc.x01Score += sc; acc.x01Darts += ds.length;
          gs.score += sc; gs.darts += ds.length;
          if (ti < 3) { acc.f9Score += sc; acc.f9Darts += ds.length; }
          else { acc.restScore += sc; acc.restDarts += ds.length; }
          legDarts += ds.length;
          if (!t.bust) {
            if (sc > acc.highestScore) acc.highestScore = sc;
            if (sc === 180) { acc.c180++; gs.c180++; }
            else if (sc >= 140) acc.c140++;
            else if (sc >= 100) acc.c100++;
          }
          if (ds.length === 3 || t.bust || t.checkout) {
            var b = sc >= 180 ? 4 : sc >= 140 ? 3 : sc >= 100 ? 2 : sc >= 60 ? 1 : 0;
            if (ds.length === 3 || sc > 0) acc.buckets[b]++;
          }
          // checkout attempts per dart
          var rem = typeof t.remainingBefore === 'number' ? t.remainingBefore : null;
          ds.forEach(function (d, di) {
            if (rem != null && oneDartFinish(rem, dout)) {
              acc.coAttempts++;
              var last = di === ds.length - 1;
              if (t.checkout && last && !t.bust) acc.coHits++;
            }
            if (rem != null) rem -= (d.points || 0);
          });
          if (t.checkout && !t.bust) {
            won = true;
            var fin2 = typeof t.remainingBefore === 'number' ? t.remainingBefore : sc;
            if (fin2 > acc.highestFinish) acc.highestFinish = fin2;
          }
        });
        if (won) {
          if (acc.bestLegAny == null || legDarts < acc.bestLegAny) acc.bestLegAny = legDarts;
          if ((st.startScore || 501) === 501 && (acc.bestLeg == null || legDarts < acc.bestLeg)) acc.bestLeg = legDarts;
        }
      });
      if (gs.darts >= 3) {
        var ga = gs.score / gs.darts * 3;
        gs.avg3 = ga;
        if (gs.darts >= 9 && (acc.bestGameAvg == null || ga > acc.bestGameAvg)) acc.bestGameAvg = ga;
      }
      if (gs.c180 > acc.best180Game) acc.best180Game = gs.c180;
    } else if (g.type === 'atw') {
      acc.atwGames++;
      var a = g.atw && g.atw[pid];
      if (a && a.finishedAtDart) {
        if (acc.atwBest == null || a.finishedAtDart < acc.atwBest) acc.atwBest = a.finishedAtDart;
        gs.atwDarts = a.finishedAtDart;
      }
      (g.turns || []).forEach(function (t) { if (t.playerId === pid) gs.darts += (t.darts || []).length; });
    } else if (g.type === 'bobs27') {
      var b = b27Result(g, pid);
      (g.turns || []).forEach(function (t) { if (t.playerId === pid) gs.darts += (t.darts || []).length; });
      gs.b27 = b.score; gs.b27Valid = b.valid;
      if (fin && b.valid) { acc.b27Games++; acc.b27Scores.push(b.score); }
      (g.turns || []).forEach(function (t) {
        if (t.playerId !== pid) return;
        (t.darts || []).forEach(function (d) {
          var tg = d.target; if (!tg) return;
          var o = acc.b27Dbl[tg.seg] || (acc.b27Dbl[tg.seg] = [0, 0]);
          o[1]++; if (hitTarget(d)) o[0]++;
        });
      });
    }

    // dart-level (all types)
    (g.turns || []).forEach(function (t) {
      if (t.playerId !== pid) return;
      (t.darts || []).forEach(function (d) {
        acc.darts.push(d);
        // ATW bullseye stages are not double attempts; ATW doubles/trebles modes are genuine bed attempts
        if (isDoubleTarget(d.target) && !(g.type === 'atw' && d.target.seg === 25)) { acc.dblAtt++; if (hitTarget(d)) acc.dblHit++; }
        if (isTrebleTarget(d.target)) { acc.trbAtt++; if (hitTarget(d)) acc.trbHit++; }
      });
    });
    acc.perGame.push(gs);
    return gs;
  }

  /* Bob's 27 final score for pid; valid = completed or went out (not abandoned half-way) */
  function b27Result(g, pid) {
    var b = g.bobs27 && g.bobs27[pid], score = null, out = false, rounds = 0;
    if (SD.bobs27 && SD.bobs27.state) {
      var st = SD.bobs27.state(g).players[pid];
      if (st) { score = st.score; out = st.out; rounds = st.roundsPlayed; }
    } else if (b) { score = b.score; out = b.out; }
    if (score == null) {
      score = 27; (g.turns || []).forEach(function (t) { if (t.playerId === pid) { score += t.score || 0; rounds++; } });
    }
    var total = g.settings && g.settings.includeBull === false ? 20 : 21;
    return { score: score, valid: !!g.finishedAt && (out || rounds >= total || !g.endedEarly) };
  }

  function finalize(acc) {
    var r = {
      games: acc.games,
      wins: acc.wins,
      winPct: acc.multiGames ? acc.wins / acc.multiGames * 100 : null,
      legsWon: acc.legsWon,
      avg3: acc.x01Darts ? acc.x01Score / acc.x01Darts * 3 : null,
      first9: acc.f9Darts ? acc.f9Score / acc.f9Darts * 3 : null,
      checkoutPct: acc.coAttempts ? acc.coHits / acc.coAttempts * 100 : null,
      checkoutAttempts: acc.coAttempts,
      checkoutHits: acc.coHits,
      highestFinish: acc.highestFinish || null,
      highestScore: acc.highestScore || null,
      count180: acc.c180,
      count140: acc.c140,
      count100: acc.c100,
      bestLegDarts: acc.bestLeg != null ? acc.bestLeg : acc.bestLegAny,
      atwBestDarts: acc.atwBest,
      atwGames: acc.atwGames,
      doublesPct: acc.dblAtt ? acc.dblHit / acc.dblAtt * 100 : null,
      trebleRate: acc.trbAtt ? acc.trbHit / acc.trbAtt * 100 : null,
      darts: acc.darts,
      // extras (superset of contract)
      multiGames: acc.multiGames,
      x01Games: acc.x01Games,
      x01Darts: acc.x01Darts,
      restAvg: acc.restDarts ? acc.restScore / acc.restDarts * 3 : null,
      doubleAttempts: acc.dblAtt, doubleHits: acc.dblHit,
      trebleAttempts: acc.trbAtt, trebleHits: acc.trbHit,
      scoreBuckets: acc.buckets.slice(),
      turns: acc.turns, busts: acc.busts, finishZoneTurns: acc.finishZoneTurns,
      bustPct: acc.finishZoneTurns ? acc.busts / acc.finishZoneTurns * 100 : null,
      legsPlayed: acc.legsPlayed,
      bestGameAvg: acc.bestGameAvg,
      most180sInGame: acc.best180Game,
      perGame: acc.perGame,
      b27Games: acc.b27Games,
      b27Best: acc.b27Scores.length ? Math.max.apply(null, acc.b27Scores) : null,
      b27Avg: acc.b27Scores.length ? acc.b27Scores.reduce(function (a, b) { return a + b; }, 0) / acc.b27Scores.length : null,
      b27Scores: acc.b27Scores.slice(),
      b27PerDouble: Object.keys(acc.b27Dbl).map(function (k) { var v = acc.b27Dbl[k]; return { seg: +k, hits: v[0], att: v[1], pct: v[1] ? v[0] / v[1] * 100 : null }; })
        .sort(function (a, b) { return (a.seg === 25 ? 99 : a.seg) - (b.seg === 25 ? 99 : b.seg); })
    };
    r.bestLeg501 = acc.bestLeg;
    return r;
  }

  function matchesFilter(g, opts) {
    if (!g) return false;
    var type = opts && opts.type;
    if (type && type !== 'all' && g.type !== type) return false;
    var since = opts && opts.since ? U.toTime(opts.since) : 0;
    if (since && (U.toTime(g.startedAt) || gameTime(g)) < since) return false;
    if (opts && opts.until && gameTime(g) > U.toTime(opts.until)) return false;
    return true;
  }

  function forPlayer(playerId, opts) {
    opts = opts || {};
    var acc = newAcc();
    var list = opts.games || U.games();
    list = list.slice().sort(function (a, b) { return gameTime(a) - gameTime(b); });
    list.forEach(function (g) {
      if (matchesFilter(g, opts)) accumulate(acc, g, playerId);
    });
    return finalize(acc);
  }

  function forGame(game) {
    if (!game) return [];
    return (game.playerIds || []).map(function (pid) {
      var acc = newAcc();
      accumulate(acc, game, pid);
      var r = finalize(acc);
      var p = U.player(pid);
      var a = game.atw && game.atw[pid];
      return {
        playerId: pid, name: p ? p.name : 'Unknown', color: p ? p.color : '#64748b',
        won: !!game.finishedAt && game.winnerId === pid,
        avg3: r.avg3, first9: r.first9, darts: r.darts.length, count180: r.count180, count140: r.count140, count100: r.count100,
        highestScore: r.highestScore, highestFinish: r.highestFinish, checkoutPct: r.checkoutPct,
        checkoutHits: r.checkoutHits, checkoutAttempts: r.checkoutAttempts, legsWon: r.legsWon,
        bestLegDarts: r.bestLegDarts, doublesPct: r.doublesPct, trebleRate: r.trebleRate, busts: r.busts,
        atwProgress: a ? a.progress : null, atwFinishedAtDart: a ? a.finishedAtDart : null
      };
    });
  }

  function trend(playerId, opts) {
    opts = opts || {};
    var out = [];
    U.games().slice().sort(function (a, b) { return gameTime(a) - gameTime(b); }).forEach(function (g) {
      if (g.type !== 'x01' || (g.playerIds || []).indexOf(playerId) < 0) return;
      if (!matchesFilter(g, { since: opts.since })) return;
      var acc = newAcc();
      var gs = accumulate(acc, g, playerId);
      if (gs && gs.darts >= 3) out.push({ date: gs.date, avg3: gs.avg3, gameId: g.id, darts: gs.darts, won: gs.won });
    });
    return out;
  }

  SD.stats = {
    forPlayer: forPlayer,
    forGame: forGame,
    trend: trend,
    // helpers reused by leaderboard/tips
    _turnScore: turnScore,
    _legsOf: legsOf,
    _oneDartFinish: oneDartFinish,
    _hitTarget: hitTarget,
    _gameTime: gameTime,
    _isDoubleTarget: isDoubleTarget,
    _b27Result: b27Result
  };

  /* ATW hit relative to the dart's own target: mult 1 on 1–20 = any bed of that number, green = either bull */
  function atwHit(d) {
    var tg = d && d.target;
    if (!tg || !d.seg) return false;
    if (tg.seg === 25) return d.seg === 25 && (tg.mult !== 2 || d.mult === 2);
    if (d.seg !== tg.seg) return false;
    return (tg.mult || 1) === 1 ? d.mult >= 1 : d.mult === tg.mult;
  }
  function atwHeatmap(container, darts) {
    if (!U.heatmap(container, [], {})) return;
    var svg = container.querySelector('svg');
    if (!svg) return;
    var NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'g'), miss = '', hit = '';
    darts.forEach(function (d) {
      var c = '<circle cx="' + d.x.toFixed(1) + '" cy="' + d.y.toFixed(1) + '" r="4" class="b-hm-' + (atwHit(d) ? 'hit' : 'miss') + '"/>';
      if (atwHit(d)) hit += c; else miss += c;
    });
    g.setAttribute('class', 'b-hm-atw');
    g.innerHTML = miss + hit; // hits on top
    svg.appendChild(g);
  }

  /* player <select>: people first, bots in their own group */
  function playerSelectGrouped(selected, id) {
    var ps = U.players(), hs = ps.filter(function (p) { return !p.isBot; }), bs = ps.filter(function (p) { return p.isBot; }).sort(function (a, b) { return (a.botLevel || 0) - (b.botLevel || 0); });
    function opt(p) { return '<option value="' + U.esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + U.esc(p.name) + '</option>'; }
    return '<select class="b-select" id="' + (id || 'b-player') + '">' + hs.map(opt).join('') + (bs.length ? '<optgroup label="Bots">' + bs.map(opt).join('') + '</optgroup>' : '') + '</select>';
  }
  function firstHuman() { var ps = U.players(); return (ps.filter(function (p) { return !p.isBot; })[0] || ps[0] || {}).id; }
  function b27Grid(list) {
    if (!list.length) return '<div class="b-muted b-center b-pad">No Bob\'s 27 darts yet.</div>';
    return '<div class="b27-grid b-b27-pct">' + list.map(function (x) {
      var p = x.pct || 0, cls = !x.att ? 'na' : p >= 40 ? 'h3' : p >= 25 ? 'h2' : p >= 10 ? 'h1' : 'h0';
      return '<span class="b27-gc ' + cls + '" title="' + x.hits + '/' + x.att + '"><i>' + (x.seg === 25 ? 'Bull' : 'D' + x.seg) + '</i>' + Math.round(p) + '%</span>';
    }).join('') + '</div>';
  }

  /* ---------- 'stats' route ---------- */
  var view = { type: 'all', period: 'all' };

  function trendSvg(points) {
    if (points.length < 2) {
      return '<div class="b-muted b-center b-pad">' + (points.length ? 'Play one more X01 game to see a trend.' : 'No X01 games in this period.') + '</div>';
    }
    var W = 340, H = 150, pl = 30, pr = 8, pt = 10, pb = 22;
    var vals = points.map(function (p) { return p.avg3; });
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    var span = Math.max(20, (mx - mn) + 6), step = [5, 10, 20, 25, 50].filter(function (x) { return x * 3 >= span; })[0] || 50;
    var lo = Math.max(0, Math.floor((mn - 3) / step) * step), hi = lo + step * 4;
    var n = points.length;
    function X(i) { return pl + (W - pl - pr) * (n === 1 ? 0.5 : i / (n - 1)); }
    function Y(v) { return pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo)); }
    var grid = '';
    for (var k = 0; k <= 4; k++) {
      var v = lo + step * k, y = Y(v);
      grid += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" class="b-grid"/>' +
        '<text x="' + (pl - 4) + '" y="' + (y + 3).toFixed(1) + '" class="b-axis" text-anchor="end">' + Math.round(v) + '</text>';
    }
    var path = points.map(function (p, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.avg3).toFixed(1); }).join(' ');
    var area = path + ' L' + X(n - 1).toFixed(1) + ' ' + (H - pb) + ' L' + X(0).toFixed(1) + ' ' + (H - pb) + ' Z';
    // moving average (window 5)
    var ma = '';
    if (n >= 5) {
      ma = points.map(function (p, i) {
        var s = 0, c = 0;
        for (var j = Math.max(0, i - 4); j <= i; j++) { s += points[j].avg3; c++; }
        return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(s / c).toFixed(1);
      }).join(' ');
    }
    var dots = points.map(function (p, i) {
      return '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.avg3).toFixed(1) + '" r="' + (n > 40 ? 1.6 : 2.6) + '" class="b-tdot' + (p.won ? ' won' : '') + '"/>';
    }).join('');
    var labels = '<text x="' + pl + '" y="' + (H - 6) + '" class="b-axis">' + U.esc(U.date(points[0].date)) + '</text>' +
      '<text x="' + (W - pr) + '" y="' + (H - 6) + '" class="b-axis" text-anchor="end">' + U.esc(U.date(points[n - 1].date)) + '</text>';
    return '<svg class="b-trend" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="3-dart average per game">' +
      '<defs><linearGradient id="b-tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22c55e" stop-opacity=".35"/><stop offset="1" stop-color="#22c55e" stop-opacity="0"/></linearGradient></defs>' +
      grid + '<path d="' + area + '" fill="url(#b-tg)"/>' + '<path d="' + path + '" class="b-tline"/>' +
      (ma ? '<path d="' + ma + '" class="b-tma"/>' : '') + dots + labels + '</svg>' +
      '<div class="b-legend"><span><i class="b-lg-line"></i>Avg per game</span>' + (ma ? '<span><i class="b-lg-ma"></i>5-game average</span>' : '') + '<span><i class="b-lg-won"></i>Won</span></div>';
  }

  function distBars(b) {
    var labels = ['0–59', '60–99', '100–139', '140–179', '180'];
    var tot = b.reduce(function (s, x) { return s + x; }, 0);
    if (!tot) return '<div class="b-muted b-center b-pad">No X01 visits yet.</div>';
    var mx = Math.max.apply(null, b) || 1;
    return '<div class="b-bars">' + b.map(function (v, i) {
      var p = v / tot * 100;
      return '<div class="b-bar-row"><div class="b-bar-lbl">' + labels[i] + '</div><div class="b-bar-track"><div class="b-bar-fill b-bar-' + i + '" style="width:' + (v / mx * 100).toFixed(1) + '%"></div></div>' +
        '<div class="b-bar-val">' + v + ' <small>' + p.toFixed(0) + '%</small></div></div>';
    }).join('') + '</div>';
  }

  function tile(label, value, sub, cls) {
    return '<div class="b-tile' + (cls ? ' ' + cls : '') + '"><div class="b-tile-val">' + value + '</div><div class="b-tile-lbl">' + U.esc(label) + '</div>' +
      (sub ? '<div class="b-tile-sub">' + sub + '</div>' : '') + '</div>';
  }

  function renderStats(el, params) {
    params = params || {};
    var ps = U.players();
    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'b-page b-stats';
    el.appendChild(root);
    if (!ps.length) {
      root.innerHTML = U.empty('📊', 'No players yet', 'Add players and play a few games to see statistics.',
        '<button class="b-btn primary" data-act="players">Add players</button>');
      U.on(root, 'click', '[data-act="players"]', function () { U.go('players'); });
      return;
    }
    var pid = params.playerId || view.playerId || U.lastPlayer;
    if (!pid || !U.player(pid)) pid = firstHuman();
    view.playerId = pid; U.lastPlayer = pid;

    function draw() {
      var since = view.period === '7' ? Date.now() - 7 * DAY : view.period === '30' ? Date.now() - 30 * DAY : 0;
      var opts = { type: view.type === 'all' ? undefined : view.type, since: since || undefined };
      var s = forPlayer(view.playerId, opts);
      var tr = view.type === 'atw' || view.type === 'bobs27' ? [] : trend(view.playerId, { since: since || undefined });
      var html = '';
      html += '<div class="b-toolbar">' + playerSelectGrouped(view.playerId, 'b-stats-player') + '</div>';
      html += '<div class="b-filters">' + U.chips('type', [['all', 'All'], ['x01', 'X01'], ['atw', 'ATW'], ['bobs27', "Bob's 27"]], view.type) +
        U.chips('period', [['all', 'All time'], ['30', '30 days'], ['7', '7 days']], view.period) + '</div>';

      if (!s.darts.length && !s.games) {
        html += U.empty('🎯', 'No games in this selection', 'Play an X01 or Around the World game, or widen the filters.',
          '<button class="b-btn primary" data-act="play">Play a game</button>');
        root.innerHTML = html;
        return;
      }

      if (view.type === 'bobs27') {
        var dAll = s.b27PerDouble.reduce(function (a, x) { a[0] += x.hits; a[1] += x.att; return a; }, [0, 0]);
        html += '<div class="b-tiles">' +
          tile('Best score', s.b27Best != null ? String(s.b27Best) : '–', s.b27Games ? s.b27Games + ' game' + (s.b27Games === 1 ? '' : 's') : '', 'accent') +
          tile('Average', s.b27Avg != null ? U.fmt(s.b27Avg, 0) : '–', s.b27Scores.length ? 'last ' + s.b27Scores[s.b27Scores.length - 1] : '') +
          tile('Doubles hit', dAll[1] ? U.pct(dAll[0] / dAll[1] * 100) : '–', dAll[1] ? dAll[0] + '/' + dAll[1] : '') +
          '</div>';
        if (s.b27Scores.length) {
          var last = s.b27Scores.slice(-12), mx = Math.max.apply(null, last.map(function (x) { return Math.abs(x); })) || 1;
          html += '<section class="b-card"><h3 class="b-h3">Recent scores</h3><div class="b-b27-bars">' + last.map(function (x) {
            return '<div class="b-b27-bar' + (x <= 0 ? ' neg' : '') + '"><i style="height:' + Math.max(4, Math.abs(x) / mx * 100).toFixed(0) + '%"></i><span>' + x + '</span></div>';
          }).join('') + '</div></section>';
        }
        html += '<section class="b-card"><h3 class="b-h3">Hit rate per double <small class="b-muted">Bob\'s 27 darts</small></h3>' + b27Grid(s.b27PerDouble) + '</section>';
        html += '<button class="b-btn primary b-wide" data-act="tips">🎯 Doubles coaching for ' + U.esc(U.pname(view.playerId)) + '</button>';
        root.innerHTML = html;
        return;
      }
      html += '<div class="b-tiles">' +
        tile('3-dart avg', U.fmt(s.avg3), s.x01Darts ? s.x01Darts + ' darts' : '', 'accent') +
        tile('First 9 avg', U.fmt(s.first9), s.restAvg != null ? 'rest ' + U.fmt(s.restAvg) : '') +
        tile('Checkout', U.pct(s.checkoutPct), s.checkoutAttempts ? s.checkoutHits + '/' + s.checkoutAttempts : '') +
        tile('180s', String(s.count180), s.count140 + '×140 · ' + s.count100 + '×100') +
        tile('High finish', s.highestFinish ? String(s.highestFinish) : '–', s.highestScore ? 'high score ' + s.highestScore : '') +
        tile('Win %', U.pct(s.winPct, 0), s.multiGames ? s.wins + ' of ' + s.multiGames + ' games' : 'no head-to-head games') +
        '</div>';

      if (view.type !== 'atw') {
        html += '<section class="b-card"><h3 class="b-h3">Average per game</h3>' + trendSvg(tr) + '</section>';
        html += '<section class="b-card"><h3 class="b-h3">Visit score distribution</h3>' + distBars(s.scoreBuckets) + '</section>';
      }

      var atwHeat = view.type === 'atw';
      var heatDarts = atwHeat ? s.darts.filter(function (d) { return !d.estimated && typeof d.x === 'number' && typeof d.y === 'number' && d.target; }) : null;
      html += '<section class="b-card"><h3 class="b-h3">Where your darts land <small class="b-muted">' + (atwHeat ? heatDarts.length : s.darts.length) + ' darts</small></h3>' +
        '<div class="b-heat" id="b-stats-heat"></div>' +
        (atwHeat ? '<div class="b-legend sm"><span><i class="b-lg-hit"></i>hit its number</span><span><i class="b-lg-miss"></i>missed its number</span></div>' +
          '<p class="b-muted b-small">Each dart is judged against the number you were on when you threw it.' + (s.darts.length > heatDarts.length ? ' ' + (s.darts.length - heatDarts.length) + ' keypad / Hit / Miss darts have no real position and are not shown.' : '') +
          ' <button type="button" class="b-link" data-act="atw-tips">Drift per number →</button></p>' : '') + '</section>';

      // records
      var rec = [
        ['Best game average', s.bestGameAvg != null ? U.fmt(s.bestGameAvg) : null],
        ['Highest visit', s.highestScore],
        ['Highest finish', s.highestFinish],
        ['Best 501 leg', s.bestLeg501 != null ? s.bestLeg501 + ' darts' : (s.bestLegDarts != null ? s.bestLegDarts + ' darts' : null)],
        ['Most 180s in a game', s.most180sInGame || null],
        ['Doubles hit rate', s.doubleAttempts ? U.pct(s.doublesPct) + ' (' + s.doubleHits + '/' + s.doubleAttempts + ')' : null],
        ['Trebles hit rate', s.trebleAttempts ? U.pct(s.trebleRate) + ' (' + s.trebleHits + '/' + s.trebleAttempts + ')' : null],
        ['Around the World best', s.atwBestDarts != null ? s.atwBestDarts + ' darts' : null],
        ["Bob's 27 best", s.b27Best != null ? s.b27Best + (s.b27Avg != null ? ' (avg ' + U.fmt(s.b27Avg, 0) + ')' : '') : null],
        ['Legs won', s.legsWon],
        ['Games played', s.games + (s.atwGames || s.b27Games ? ' (' + [s.atwGames ? s.atwGames + ' ATW' : '', s.b27Games ? s.b27Games + " Bob's 27" : ''].filter(Boolean).join(', ') + ')' : '')]
      ];
      html += '<section class="b-card"><h3 class="b-h3">Records</h3><div class="b-records">' + rec.map(function (r) {
        return '<div class="b-rec"><span>' + U.esc(r[0]) + '</span><b>' + (r[1] == null || r[1] === '' ? '–' : U.esc(r[1])) + '</b></div>';
      }).join('') + '</div></section>';

      html += '<button class="b-btn primary b-wide" data-act="tips">🎯 Coaching tips for ' + U.esc(U.pname(view.playerId)) + '</button>';
      root.innerHTML = html;
      var hm = root.querySelector('#b-stats-heat');
      if (hm && atwHeat) atwHeatmap(hm, heatDarts);
      else if (hm) U.heatmap(hm, s.darts.filter(function (d) { return typeof d.x === 'number' && typeof d.y === 'number'; }), {});
    }

    U.on(root, 'change', '#b-stats-player', function (e, t) { view.playerId = t.value; U.lastPlayer = t.value; draw(); });
    U.on(root, 'click', '[data-chip]', function (e, t) { view[t.getAttribute('data-chip')] = t.getAttribute('data-val'); draw(); });
    U.on(root, 'click', '[data-act="tips"]', function () { U.go('tips', { playerId: view.playerId, mode: view.type === 'atw' ? 'atw' : view.type === 'bobs27' ? 'x01' : undefined }); });
    U.on(root, 'click', '[data-act="atw-tips"]', function () { U.go('tips', { playerId: view.playerId, mode: 'atw' }); });
    U.on(root, 'click', '[data-act="play"]', function () { U.go('home'); });
    draw();
  }

  if (SD.ui && SD.ui.register) {
    SD.ui.register('stats', { title: 'Statistics', tab: 'stats', render: renderStats });
  }
})();
