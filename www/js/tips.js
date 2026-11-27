/* SmartDarts — tips.js (Agent B)
 * 'tips' route: positional coaching analysis of where darts land relative to the target.
 * SD.tips.analyse(playerId) → analysis object (also used by the UI).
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

  var MIN_DARTS = 30;
  var ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  var REGION_NAMES = { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' };

  function segIndex(seg) { return ORDER.indexOf(seg); }
  function cwNeighbour(seg) { var i = segIndex(seg); return i < 0 ? null : ORDER[(i + 1) % 20]; }
  function ccwNeighbour(seg) { var i = segIndex(seg); return i < 0 ? null : ORDER[(i + 19) % 20]; }
  function regionOf(seg) {
    var i = segIndex(seg); if (i < 0) return null;
    var a = i * 18; // degrees clockwise from top
    if (a >= 315 || a < 45) return 'top';
    if (a < 135) return 'right';
    if (a < 225) return 'bottom';
    return 'left';
  }
  function label(seg, mult) {
    if (SD.board && SD.board.label) return SD.board.label(seg, mult);
    if (seg === 25) return mult === 2 ? 'BULL' : '25';
    return (mult === 3 ? 'T' : mult === 2 ? 'D' : 'S') + seg;
  }
  /* fallback geometry when board.js is absent (mm, y down) */
  function targetPoint(seg, mult) {
    if (SD.board && SD.board.targetPoint) return SD.board.targetPoint(seg, mult);
    if (seg === 25) return { x: 0, y: 0 };
    var r = mult === 3 ? 103 : mult === 2 ? 166 : 134.5;
    var a = segIndex(seg) * 18 * Math.PI / 180;
    return { x: r * Math.sin(a), y: -r * Math.cos(a) };
  }
  function scoreAt(x, y) { return (SD.board && SD.board.scoreAt) ? SD.board.scoreAt(x, y) : null; }

  function mean(a) { if (!a.length) return 0; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function sd(a, m) {
    if (a.length < 2) return 0;
    if (m == null) m = mean(a);
    var s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m);
    return Math.sqrt(s / (a.length - 1));
  }
  function median(a) {
    if (!a.length) return 0;
    var b = a.slice().sort(function (x, y) { return x - y; }), h = b.length >> 1;
    return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2;
  }
  function r0(v) { return Math.round(v); }

  /* "18 mm low and slightly left" */
  function describe(dx, dy) {
    var mag = Math.sqrt(dx * dx + dy * dy);
    if (mag < 3) return 'centred (within 3 mm)';
    var v = dy > 0 ? 'low' : 'high', h = dx > 0 ? 'right' : 'left';
    var ax = Math.abs(dx), ay = Math.abs(dy);
    var main = ay >= ax ? v : h, other = ay >= ax ? h : v;
    var ratio = Math.min(ax, ay) / Math.max(ax, ay);
    var mm = r0(mag) + ' mm ';
    if (ratio < 0.3) return mm + main;
    if (ratio < 0.7) return mm + main + ' and slightly ' + other;
    return mm + (ay >= ax ? v + '-' + h : v + '-' + h).replace(/^(high|low)-(left|right)$/, '$1 and $2');
  }

  /* ---------- data collection ---------- */
  function collect(pid) {
    // X01 coaching only: Around the World darts are analysed target-aware in the ATW section and must not
    // pollute the T20/T19/doubles breakdowns (e.g. ATW trebles mode at T20, house-mode segment targets).
    // Bob's 27 darts are aimed at doubles (target {seg, mult:2}) and feed the doubles analysis as double attempts.
    var games = U.games(function (g) { return (g.type === 'x01' || g.type === 'bobs27') && (g.playerIds || []).indexOf(pid) >= 0; });
    var all = []; // {d, tp, idx, game, turn, turnNo, legTurn}
    games.forEach(function (g) {
      var legTurn = {};
      (g.turns || []).forEach(function (t) {
        if (t.playerId !== pid) return;
        var lk = t.leg == null ? 1 : t.leg;
        legTurn[lk] = (legTurn[lk] || 0) + 1;
        (t.darts || []).forEach(function (d, i) {
          if (!d || !d.target || d.target.seg == null) return;
          all.push({ d: d, idx: i, game: g, turn: t, legTurn: legTurn[lk] });
        });
      });
    });
    return all;
  }

  function isTreble(tg) { return tg.mult === 3 && tg.seg >= 1 && tg.seg <= 20; }
  function isDouble(tg) { return tg.mult === 2 && tg.seg >= 1 && tg.seg <= 20; }
  function isBull(tg) { return tg.seg === 25; }
  function hit(d) { return d.seg === d.target.seg && d.mult === d.target.mult; }

  /* analyse a set of positional records → spread statistics */
  function groupStats(recs) {
    var n = recs.length;
    var dx = [], dy = [], rr = [], tt = [], dist = [];
    var hits = 0, segHits = 0, cw = 0, ccw = 0;
    recs.forEach(function (o) {
      dx.push(o.dx); dy.push(o.dy); dist.push(Math.sqrt(o.dx * o.dx + o.dy * o.dy));
      if (o.rad != null) { rr.push(o.rad); tt.push(o.tan); }
      if (hit(o.d)) hits++;
      if (o.d.seg === o.d.target.seg) segHits++;
      if (o.d.target.seg !== 25) {
        if (o.d.seg === cwNeighbour(o.d.target.seg)) cw++;
        if (o.d.seg === ccwNeighbour(o.d.target.seg)) ccw++;
      }
    });
    var mx = mean(dx), my = mean(dy);
    var grp = recs.map(function (o) { var a = o.dx - mx, b = o.dy - my; return Math.sqrt(a * a + b * b); });
    var sdx = sd(dx, mx), sdy = sd(dy, my);
    var s = {
      n: n, meanDx: mx, meanDy: my, bias: Math.sqrt(mx * mx + my * my), dir: describe(mx, my),
      sdX: sdx, sdY: sdy,
      meanR: rr.length ? mean(rr) : null, meanT: tt.length ? mean(tt) : null,
      sdR: rr.length > 1 ? sd(rr) : null, sdT: tt.length > 1 ? sd(tt) : null,
      r50: median(grp), r50Target: median(dist), meanDist: mean(dist),
      hitPct: n ? hits / n * 100 : null, segPct: n ? segHits / n * 100 : null,
      cw: cw, ccw: ccw
    };
    // is the bias statistically meaningful? (> 2 standard errors and > 4mm)
    var se = Math.sqrt((sdx * sdx + sdy * sdy) / 2 / Math.max(1, n));
    // ...and practically relevant compared with the player's own grouping
    s.biasSignificant = n >= 10 && s.bias > 4 && s.bias > 2 * se && s.bias >= 0.25 * s.r50;
    return s;
  }

  function analyse(pid) {
    var all = collect(pid);
    var pos = [];
    all.forEach(function (o) {
      var d = o.d;
      if (d.estimated || typeof d.x !== 'number' || typeof d.y !== 'number') return;
      var tp = targetPoint(d.target.seg, d.target.mult);
      if (!tp) return;
      o.tp = tp; o.dx = d.x - tp.x; o.dy = d.y - tp.y;
      var L = Math.sqrt(tp.x * tp.x + tp.y * tp.y);
      if (L > 1) {
        var ux = tp.x / L, uy = tp.y / L; // radial outward
        o.rad = o.dx * ux + o.dy * uy;
        o.tan = o.dx * (-uy) + o.dy * ux; // + = clockwise
      } else { o.rad = null; o.tan = null; }
      pos.push(o);
    });

    var A = { playerId: pid, totalTargeted: all.length, positional: pos.length, enough: pos.length >= MIN_DARTS, min: MIN_DARTS };
    A.estimatedCount = all.filter(function (o) { return o.d.estimated; }).length;
    if (!pos.length) return A;

    A.recs = pos;
    A.overall = groupStats(pos);
    var treb = pos.filter(function (o) { return isTreble(o.d.target); });
    A.trebles = treb.length ? groupStats(treb) : null;

    // per-target breakdowns
    var groups = [
      { key: 'T20', label: 'T20', target: { seg: 20, mult: 3 }, f: function (tg) { return tg.seg === 20 && tg.mult === 3; } },
      { key: 'T19', label: 'T19', target: { seg: 19, mult: 3 }, f: function (tg) { return tg.seg === 19 && tg.mult === 3; } },
      { key: 'T18', label: 'T18', target: { seg: 18, mult: 3 }, f: function (tg) { return tg.seg === 18 && tg.mult === 3; } },
      { key: 'D', label: 'Doubles', target: null, f: isDouble },
      { key: 'BULL', label: 'Bull', target: { seg: 25, mult: 2 }, f: isBull }
    ];
    A.targets = groups.map(function (g) {
      var recs = pos.filter(function (o) { return g.f(o.d.target); });
      if (!recs.length) return null;
      var s = groupStats(recs);
      s.key = g.key; s.label = g.label; s.target = g.target; s.recs = recs;
      if (g.target && g.target.seg !== 25) { s.cwSeg = cwNeighbour(g.target.seg); s.ccwSeg = ccwNeighbour(g.target.seg); }
      return s;
    }).filter(Boolean);
    // other single targets (e.g. ATW numbers) roll up into "Other"
    var other = pos.filter(function (o) { var tg = o.d.target; return !(isDouble(tg) || isBull(tg) || (isTreble(tg) && [20, 19, 18].indexOf(tg.seg) >= 0)); });
    if (other.length >= 5) { var so = groupStats(other); so.key = 'OTHER'; so.label = 'Other targets'; so.target = null; so.recs = other; A.targets.push(so); }

    // doubles by region + per double (rate stats include estimated darts)
    var reg = { top: [0, 0], right: [0, 0], bottom: [0, 0], left: [0, 0] }, perD = {}, bull = [0, 0];
    all.forEach(function (o) {
      var tg = o.d.target;
      if (isDouble(tg)) {
        var r = regionOf(tg.seg); reg[r][1]++; if (hit(o.d)) reg[r][0]++;
        var p = perD[tg.seg] || (perD[tg.seg] = [0, 0]); p[1]++; if (hit(o.d)) p[0]++;
      } else if (tg.seg === 25 && tg.mult === 2) { bull[1]++; if (hit(o.d)) bull[0]++; }
    });
    A.doubleRegions = Object.keys(reg).map(function (k) {
      return { region: k, name: REGION_NAMES[k], hits: reg[k][0], att: reg[k][1], pct: reg[k][1] ? reg[k][0] / reg[k][1] * 100 : null };
    });
    A.perDouble = Object.keys(perD).map(function (k) { return { seg: +k, hits: perD[k][0], att: perD[k][1], pct: perD[k][0] / perD[k][1] * 100 }; })
      .sort(function (a, b) { return b.att - a.att; });
    A.bullFinish = { hits: bull[0], att: bull[1] };
    var dAtt = 0, dHit = 0; A.perDouble.forEach(function (p) { dAtt += p.att; dHit += p.hits; });
    A.doubles = { att: dAtt, hits: dHit, pct: dAtt ? dHit / dAtt * 100 : null };
    A.b27Darts = all.filter(function (o) { return o.game.type === 'bobs27'; }).length;

    // dart 1/2/3 within the turn (positional distance on trebles; hit rate on all targeted darts incl. estimated)
    A.dartOrder = [0, 1, 2].map(function (i) {
      var p = treb.filter(function (o) { return o.idx === i; });
      var r = all.filter(function (o) { return o.idx === i; });
      var h = r.filter(function (o) { return hit(o.d); }).length;
      return {
        i: i + 1, n: p.length, dist: p.length ? mean(p.map(function (o) { return Math.sqrt(o.dx * o.dx + o.dy * o.dy); })) : null,
        hitN: r.length, hitPct: r.length ? h / r.length * 100 : null
      };
    });

    // stamina & busts from x01 stats
    var st = SD.stats ? SD.stats.forPlayer(pid, { type: 'x01' }) : null;
    A.x01 = st;
    if (st) {
      A.first9 = st.first9; A.restAvg = st.restAvg;
      A.busts = st.busts; A.finishZoneTurns = st.finishZoneTurns; A.bustPct = st.bustPct;
      A.checkoutPct = st.checkoutPct; A.checkoutAttempts = st.checkoutAttempts;
    }

    // aiming recommendation: replay the player's real treble offsets around alternative aiming points
    A.aim = aimSimulation(treb.length >= 30 ? treb : pos.filter(function (o) { return !isBull(o.d.target); }));

    A.tips = buildTips(A);
    A.strengths = strengths(A);
    return A;
  }

  function aimSimulation(recs) {
    if (recs.length < 30 || !(SD.board && SD.board.scoreAt)) return null;
    var cands = [
      { key: 'T20', seg: 20, mult: 3 }, { key: 'T19', seg: 19, mult: 3 }, { key: 'T18', seg: 18, mult: 3 },
      { key: 'Big 20', seg: 20, mult: 1, short: 'S20' }, { key: 'T17', seg: 17, mult: 3 }
    ];
    // fit a 2-D gaussian (bias + full covariance, screen frame) to the player's real offsets, then integrate
    // with a fixed pseudo-random sample — far less noisy than replaying the raw darts.
    var n = recs.length, mx = 0, my = 0;
    recs.forEach(function (o) { mx += o.dx; my += o.dy; });
    mx /= n; my /= n;
    var sxx = 0, syy = 0, sxy = 0;
    recs.forEach(function (o) { var a = o.dx - mx, b = o.dy - my; sxx += a * a; syy += b * b; sxy += a * b; });
    sxx /= (n - 1); syy /= (n - 1); sxy /= (n - 1);
    var l11 = Math.sqrt(Math.max(1e-6, sxx)), l21 = sxy / l11, l22 = Math.sqrt(Math.max(1e-6, syy - l21 * l21));
    var seedv = 987654321, SAMPLES = 3000, zs = [];
    function rnd() { seedv = (seedv * 16807) % 2147483647; return seedv / 2147483647; }
    for (var k = 0; k < SAMPLES; k++) {
      var u = rnd() || 1e-9, v = rnd();
      var rr = Math.sqrt(-2 * Math.log(u));
      var z1 = rr * Math.cos(2 * Math.PI * v), z2 = rr * Math.sin(2 * Math.PI * v);
      zs.push([mx + l11 * z1, my + l21 * z1 + l22 * z2]);
    }
    var res = cands.map(function (c) {
      var tp = targetPoint(c.seg, c.mult), sum = 0;
      for (var i = 0; i < zs.length; i++) { var s = scoreAt(tp.x + zs[i][0], tp.y + zs[i][1]); sum += s ? (s.points || 0) : 0; }
      return { key: c.key, seg: c.seg, mult: c.mult, perDart: sum / zs.length, perVisit: sum / zs.length * 3 };
    });
    var best = res.slice().sort(function (a, b) { return b.perVisit - a.perVisit; })[0];
    return { n: recs.length, options: res, best: best, t20: res[0] };
  }

  /* ---------- tips ---------- */
  var DRILLS = {
    freeze: { name: 'Freeze the follow-through', text: '10 visits at T20: hold your throwing arm fully extended, fingers pointing at the target, until the dart lands. Count darts that finish above the treble wire — aim to push that number up each session.' },
    release: { name: 'Late-release ladder', text: 'Throw 3 darts each at S20 (outer), T20, inner single, then back out. Keep the same pull-back; only change where you release. 5 rounds.' },
    column: { name: '20-column drill', text: '30 darts at T20, counting only darts that stay in the 20 column (any ring). Target: 80% in-column. Then repeat for the 19 column.' },
    alignment: { name: 'Line-up check', text: 'Put a strip of tape on the floor straight under the board centre. Set your front toe in the same spot every visit, eye–dart–target in one line, elbow pointing at the board. 3×9 darts at the 20 column.' },
    rhythm: { name: '3-dart rhythm reset', text: 'Throw 10 visits and say a fixed count ("set – aim – throw") for every dart; reset your feet only between visits. Compare your third darts with your first.' },
    warmup: { name: 'First-dart routine', text: 'Before each visit take one practice "air throw" with the same motion. In practice, score your first dart only: 30 visits, first dart at T20, record the hit count.' },
    doublesTop: { name: 'D20 / D16 routine', text: 'Alternate 3 darts at D20 and 3 at D16 until you have hit each 10 times. Record darts needed; this covers the top and the most common finishing double.' },
    doublesRegion: { name: 'Region doubles', text: 'Round the clock on the doubles in your weak region only, 3 darts per double, 3 rounds. Track hit % per double.' },
    bobs27: { name: "Bob's 27", text: 'Start on 27. Throw 3 darts at D1, D2 … D20, bull: add double value for each hit, subtract it if all three miss. Stop if you drop below zero. Good target: finishing above 0, then above 300.' },
    checkout121: { name: '121 checkout ladder', text: 'Start at 61 with 9 darts to finish. Success → +1, failure → −1. Plan the whole 3-dart route before you throw and say it out loud.' },
    endurance: { name: 'Endurance 501', text: 'Play 10 solo legs of 501 without long breaks. Keep the same pre-throw routine on every visit and compare your average in legs 1–3 vs 8–10.' },
    t19: { name: 'T19 scoring session', text: '100 darts at T19 (and T7/T16 neighbours count). Compare your score with 100 darts at T20 — if T19 scores more, use it as your main scoring bed.' },
    hundred: { name: '100 darts at T20', text: 'Throw 100 darts at T20 and total the score. Write it down each session; it is the single best scoring benchmark.' },
    setup: { name: 'Set-up practice', text: 'Practise 2-dart combinations that leave your favourite double: pick a random number 41–80 and try to finish via that double in 3 darts.' }
  };

  function tip(priority, title, text, drill, icon) { return { priority: priority, title: title, text: text, drill: typeof drill === 'string' ? DRILLS[drill] : (drill || null), icon: icon || '🎯' }; }

  function buildTips(A) {
    var T = [];
    if (!A.overall) return T;
    var o = A.overall, tr = A.trebles || o;
    var nb = (A.targets || []).filter(function (t) { return t.key === 'T20'; })[0];

    // 1. vertical bias
    if (o.biasSignificant && Math.abs(o.meanDy) >= 5 && Math.abs(o.meanDy) >= Math.abs(o.meanDx) * 0.8) {
      var low = o.meanDy > 0;
      T.push(tip(60 + Math.abs(o.meanDy) * 1.5,
        low ? 'Your darts drop low — finish the throw' : 'Your darts fly high — release a little later',
        'On average your darts land ' + o.dir + ' of where you aim (' + o.n + ' darts measured, 50% grouping radius ' + r0(o.r50) + ' mm). ' +
        (low ? 'A consistent low miss usually means the release is late or the arm stops early: keep the elbow up, release at the top of the arc and let the hand follow through towards the target.'
          : 'A consistent high miss usually means an early release or pushing with the shoulder: keep the upper arm still, let the forearm swing through and release slightly later.') +
        (o.r50 < o.bias * 1.5 ? ' Your grouping is tighter than your offset — fixing this bias is your fastest gain.' : ''),
        low ? 'freeze' : 'release', low ? '⬇️' : '⬆️'));
    }
    // 2. horizontal bias
    if (o.biasSignificant && Math.abs(o.meanDx) >= 5 && Math.abs(o.meanDx) > Math.abs(o.meanDy) * 0.5) {
      var right = o.meanDx > 0;
      T.push(tip(55 + Math.abs(o.meanDx) * 1.5, 'You miss to the ' + (right ? 'right' : 'left') + ' — check your alignment',
        'Your average impact is ' + r0(Math.abs(o.meanDx)) + ' mm ' + (right ? 'right' : 'left') + ' of the target. A sideways offset is almost always set-up: stance on the oche, the throwing eye not over the dart, or the elbow drifting ' +
        (right ? 'outwards' : 'across the body') + '. Align eye, dart and target before every throw' + (nb && nb.n >= 10 ? ' — at T20 you hit the ' + (right ? '1 ' + nb.cw : '5 ' + nb.ccw) + ' times vs the ' + (right ? '5 ' + nb.ccw : '1 ' + nb.cw) + '.' : '.'),
        'alignment', right ? '➡️' : '⬅️'));
    }
    // 3. spread shape (target-relative axes)
    if (tr.sdT != null && tr.sdR != null && tr.n >= 15) {
      if (tr.sdT > tr.sdR * 1.3 && tr.sdT > 10) {
        T.push(tip(50 + (tr.sdT - tr.sdR), 'Sideways spread is your biggest leak',
          'Across your treble darts you scatter ' + r0(tr.sdT) + ' mm sideways (into the neighbouring numbers) but only ' + r0(tr.sdR) + ' mm up/down. ' +
          'Wide sideways spread points to the elbow moving out of line or the shoulder rotating. Keep the elbow still and pointing at the board, stand with your weight on the front foot and keep the throw in one vertical plane.',
          'column', '↔️'));
      } else if (tr.sdR > tr.sdT * 1.3 && tr.sdR > 10) {
        T.push(tip(48 + (tr.sdR - tr.sdT), 'Up/down spread: make your release repeatable',
          'Your treble darts spread ' + r0(tr.sdR) + ' mm high/low but only ' + r0(tr.sdT) + ' mm sideways — direction is good, distance is not. That comes from varying release point, speed or grip pressure. Use the same pull-back length, the same grip pressure and a smooth, unhurried tempo.',
          'release', '↕️'));
      }
    }
    // 4. aiming spot
    if (A.aim) {
      var best = A.aim.best, t20 = A.aim.t20;
      if (best.key !== 'T20' && best.perVisit - t20.perVisit >= 1.5) {
        T.push(tip(65 + (best.perVisit - t20.perVisit) * 2, 'Score more by aiming at ' + best.key,
          'Modelling your grouping from ' + A.aim.n + ' measured treble darts: aiming ' + best.key + ' is worth about ' + r0(best.perVisit) + ' per visit vs ' + r0(t20.perVisit) + ' at T20. ' +
          (best.key === 'T19' ? 'With your spread the 7 and 16 around the 19 cost less than the 1 and 5 around the 20.' : best.key === 'Big 20' ? 'Your spread is too big for the treble right now: aim at the big single 20 until your grouping tightens.' : 'Your misses land kindly around this bed.') +
          ' Switch while you work on grouping; re-check here every few weeks.', best.key === 'T19' ? 't19' : 'hundred', '📍'));
      } else if (best.key === 'T20' && A.aim.options[1].perVisit > t20.perVisit - 1 && tr.r50 > 20) {
        T.push(tip(30, 'T19 is just as good for you as T20',
          'Simulated with your grouping, T19 (' + r0(A.aim.options[1].perVisit) + ' per visit) is within a point of T20 (' + r0(t20.perVisit) + '). Use T19 whenever your darts block the T20.', 't19', '📍'));
      }
    }
    // 5. neighbour imbalance at T20 (if no horizontal bias tip)
    if (nb && nb.cw + nb.ccw >= 6 && !T.some(function (x) { return x.icon === '⬅️' || x.icon === '➡️'; })) {
      var tot = nb.cw + nb.ccw, five = nb.ccw / tot;
      if (five > 0.68 || five < 0.32) {
        var side = five > 0.5 ? 5 : 1;
        T.push(tip(35, 'At T20 you drift into the ' + side,
          r0((side === 5 ? five : 1 - five) * 100) + '% of your sideways misses at T20 land in the ' + side + ' (' + nb.ccw + '× 5, ' + nb.cw + '× 1). Check that your stance and elbow are square to the 20 column.',
          'column', '🧭'));
      }
    }
    // 6. dart order
    var d1 = A.dartOrder[0], d2 = A.dartOrder[1], d3 = A.dartOrder[2];
    if (d1.n >= 8 && d3.n >= 8 && d1.dist && d3.dist) {
      if (d3.dist > d1.dist * 1.15) {
        T.push(tip(40 + (d3.dist / d1.dist - 1) * 60, 'Your third dart wanders — keep the rhythm',
          'Dart 3 lands ' + r0(d3.dist) + ' mm from the treble on average vs ' + r0(d1.dist) + ' mm for dart 1 (hit rate ' + U.pct(d3.hitPct, 0) + ' vs ' + U.pct(d1.hitPct, 0) + '). Rushing the last dart, or adjusting for darts already in the board, breaks the motion. Keep an identical tempo for all three and do not move your feet mid-visit.',
          'rhythm', '🎵'));
      } else if (d1.dist > ((d2.dist || d1.dist) + d3.dist) / 2 * 1.15) {
        T.push(tip(38, 'Your first dart is your weakest',
          'Dart 1 lands ' + r0(d1.dist) + ' mm from the treble on average vs ' + r0(((d2.dist || d1.dist) + d3.dist) / 2) + ' mm for darts 2–3. You settle in during the visit — build a pre-throw routine so the first dart already feels like the second.',
          'warmup', '1️⃣'));
      }
    }
    // 7. doubles by region
    var regs = A.doubleRegions.filter(function (r) { return r.att >= 6; });
    if (regs.length >= 2) {
      regs.sort(function (a, b) { return a.pct - b.pct; });
      var weak = regs[0], strong = regs[regs.length - 1];
      if (strong.pct - weak.pct >= 12) {
        T.push(tip(45 + (strong.pct - weak.pct) * 0.5, weak.name + ' doubles need work',
          'You hit ' + r0(weak.pct) + '% of doubles at the ' + weak.name.toLowerCase() + ' of the board (' + weak.hits + '/' + weak.att + ') vs ' + r0(strong.pct) + '% at the ' + strong.name.toLowerCase() + '. ' +
          (weak.region === 'top' ? 'Top doubles (D20, D5, D1) need a slightly higher release; practise them in a dedicated routine.' : weak.region === 'bottom' ? 'Bottom doubles (D3, D17, D19) punish a dropping arm — keep the follow-through extended.' : 'Side doubles reward a steady elbow; small sideways errors miss the narrow bed.'),
          weak.region === 'top' ? 'doublesTop' : 'doublesRegion', '🎯'));
      }
    }
    // 8. favourite double → set up
    var fav = A.perDouble.filter(function (p) { return p.att >= 8 && p.seg >= 4; }).sort(function (a, b) { return b.pct - a.pct; })[0];
    if (fav && A.doubles.pct != null && fav.pct >= A.doubles.pct + 10) {
      var leave = fav.seg * 2, s = [20, 19, 18, 17, 16, 15].filter(function (x) { return leave + x <= 60 + 40; })[0];
      T.push(tip(32 + (fav.pct - A.doubles.pct) * 0.3, 'Play for D' + fav.seg + ' — leave ' + leave,
        'D' + fav.seg + ' is your best double: ' + r0(fav.pct) + '% (' + fav.hits + '/' + fav.att + ') against ' + r0(A.doubles.pct) + '% on all doubles. When you have a choice, set up ' + leave + ' (e.g. from ' + (leave + s) + ' hit S' + s + ').',
        'setup', '⭐'));
    }
    // 9. overall doubles weak
    if (A.doubles.att >= 15 && A.doubles.pct < 20 && !T.some(function (x) { return x.drill === DRILLS.doublesTop || x.drill === DRILLS.doublesRegion; })) {
      T.push(tip(52, 'Doubles are costing you legs',
        'Only ' + r0(A.doubles.pct) + '% of darts at a double hit it (' + A.doubles.hits + '/' + A.doubles.att + '). Club players finish around 25–35%. Doubles respond quickly to practice.', 'bobs27', '🎯'));
    } else if (A.checkoutAttempts >= 20 && A.checkoutPct < 22 && !T.some(function (x) { return x.drill === DRILLS.bobs27; })) {
      T.push(tip(44, 'Convert more checkout chances',
        'Your checkout rate is ' + U.pct(A.checkoutPct, 0) + ' over ' + A.checkoutAttempts + ' darts at a finish. Practise finishing under pressure.', 'bobs27', '✅'));
    }
    // 10. stamina
    if (A.first9 != null && A.restAvg != null && A.x01 && A.x01.x01Darts >= 60 && A.first9 - A.restAvg >= 10) {
      T.push(tip(36 + (A.first9 - A.restAvg - 10) * 0.8, 'Your scoring fades after the first 9',
        'First-9 average ' + U.fmt(A.first9) + ' vs ' + U.fmt(A.restAvg) + ' for the rest of the leg. Some drop is normal (set-up shots and doubles score less), but over 10 points suggests concentration or fatigue. Keep the same routine on every visit and breathe out before each throw.',
        'endurance', '🔋'));
    }
    // 11. busts
    if (A.busts >= 3 && A.bustPct != null && A.bustPct >= 15) {
      T.push(tip(42 + A.bustPct * 0.3, 'Too many busts on the finish',
        'You bust in ' + r0(A.bustPct) + '% of visits that start on 100 or less (' + A.busts + ' busts). Plan the route before the visit, avoid leaving odd numbers for your last dart and switch to a safer number when one dart is left.',
        'checkout121', '💥'));
    }
    // 12. grouping overall too wide for trebles
    if (tr.n >= 20 && tr.r50 > 25 && !T.some(function (x) { return x.icon === '📍'; })) {
      T.push(tip(34, 'Tighten the grouping before chasing trebles',
        'Half of your treble darts land within ' + r0(tr.r50) + ' mm of your average point, while the treble bed is only 8 mm deep. Concentrate on a smooth, repeatable throw at a big target first.', 'hundred', '⭕'));
    }

    // fallbacks so we always have at least 4
    var fill = [];
    if (A.trebles) fill.push(tip(12, 'Benchmark your scoring', 'Your treble hit rate is ' + U.pct(A.trebles.hitPct, 0) + ' on ' + A.trebles.n + ' measured darts and ' + U.pct(A.trebles.segPct, 0) + ' land in the right number. Track 100 darts at T20 weekly to see progress.', 'hundred', '📈'));
    fill.push(tip(11, 'Keep doubles sharp', A.doubles.att ? 'You hit ' + U.pct(A.doubles.pct, 0) + ' of doubles (' + A.doubles.hits + '/' + A.doubles.att + '). A short doubles game at the end of each session keeps it that way.' : 'No doubles thrown at yet — practise finishing so you do not waste legs.', 'bobs27', '🎯'));
    fill.push(tip(10, 'Same routine, every dart', 'Your 50% grouping radius is ' + r0(o.r50) + ' mm. Consistency comes from repetition: same stance, same grip, same tempo.', 'rhythm', '🔁'));
    fill.push(tip(9, 'Practise your checkouts', 'Knowing your routes frees your mind for the throw. Learn one standard route for every finish from 2–100.', 'checkout121', '🧮'));
    fill.push(tip(8, 'Mark where every dart lands', 'Use the board input (not the keypad) so the analysis gets more precise: ' + A.positional + ' darts measured so far.', 'hundred', '📌'));
    T.sort(function (a, b) { return b.priority - a.priority; });
    var used = {};
    T.forEach(function (x) { used[x.title] = 1; });
    for (var i = 0; T.length < 4 && i < fill.length; i++) if (!used[fill[i].title]) T.push(fill[i]);
    T = T.slice(0, 8);
    T.forEach(function (x, k) { x.rank = k + 1; x.level = x.priority >= 55 ? 'high' : x.priority >= 35 ? 'med' : 'low'; });
    return T;
  }

  function strengths(A) {
    var S = [];
    if (A.overall && !A.overall.biasSignificant) S.push('No systematic bias: your darts are centred on the target.');
    if (A.trebles && A.trebles.segPct >= 55) S.push(r0(A.trebles.segPct) + '% of treble darts land in the right number.');
    if (A.doubles.pct != null && A.doubles.att >= 10 && A.doubles.pct >= 30) S.push('Strong doubles: ' + r0(A.doubles.pct) + '% hit rate.');
    if (A.first9 != null && A.restAvg != null && A.first9 - A.restAvg < 6 && A.x01 && A.x01.x01Darts >= 60) S.push('Your scoring holds up through the leg.');
    if (A.bustPct != null && A.finishZoneTurns >= 10 && A.bustPct < 8) S.push('Very few busts — good checkout planning.');
    return S;
  }

  /* ---------- rendering ---------- */
  function offsetPlot(recs, s, size) {
    // scatter of all offsets relative to the aiming point (target at centre), mm scale
    var W = size || 220, R = 60, k = (W / 2 - 6) / R, c = W / 2;
    function P(v) { return (c + Math.max(-R, Math.min(R, v)) * k).toFixed(1); }
    var h = '<svg class="b-offset" viewBox="0 0 ' + W + ' ' + W + '" role="img" aria-label="Offset from target">';
    [15, 30, 45, 60].forEach(function (r) { h += '<circle cx="' + c + '" cy="' + c + '" r="' + (r * k).toFixed(1) + '" class="b-oring"/>'; });
    h += '<line x1="' + c + '" x2="' + c + '" y1="4" y2="' + (W - 4) + '" class="b-oaxis"/><line y1="' + c + '" y2="' + c + '" x1="4" x2="' + (W - 4) + '" class="b-oaxis"/>';
    // treble bed depth band (8mm)
    h += '<rect x="4" y="' + (c - 4 * k).toFixed(1) + '" width="' + (W - 8) + '" height="' + (8 * k).toFixed(1) + '" class="b-oband"/>';
    var show = recs.length > 400 ? recs.slice(-400) : recs;
    var outside = 0;
    show.forEach(function (o) {
      if (o.dx * o.dx + o.dy * o.dy > R * R) { outside++; return; }
      h += '<circle cx="' + P(o.dx) + '" cy="' + P(o.dy) + '" r="2" class="b-odot' + (hit(o.d) ? ' hit' : '') + '"/>';
    });
    if (outside) h += '<text x="' + (W - 4) + '" y="' + (W - 4) + '" text-anchor="end" class="b-olbl">+' + outside + ' wider than 60 mm</text>';
    h += '<circle cx="' + P(s.meanDx) + '" cy="' + P(s.meanDy) + '" r="' + Math.min(R, s.r50) * k + '" class="b-or50"/>';
    h += '<circle cx="' + P(s.meanDx) + '" cy="' + P(s.meanDy) + '" r="4.5" class="b-omean"/>';
    h += '<text x="' + (c + 2).toFixed(1) + '" y="' + (c - 15 * k - 3).toFixed(1) + '" class="b-olbl">15</text><text x="' + (c + 2).toFixed(1) + '" y="' + (c - 30 * k - 3).toFixed(1) + '" class="b-olbl">30</text><text x="' + (c + 2).toFixed(1) + '" y="' + (c - 45 * k - 3).toFixed(1) + '" class="b-olbl">45 mm</text>';
    return h + '</svg>';
  }

  function metric(label, val, sub) {
    return '<div class="b-met"><div class="b-met-v">' + val + '</div><div class="b-met-l">' + U.esc(label) + '</div>' + (sub ? '<div class="b-met-s">' + sub + '</div>' : '') + '</div>';
  }

  function renderTips(el, params) {
    params = params || {};
    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'b-page b-tips';
    el.appendChild(root);
    var ps = U.players();
    if (!ps.length) {
      root.innerHTML = U.empty('🧠', 'No players yet', 'Add a player and throw some darts to get coaching tips.', '<button class="b-btn primary" data-act="players">Add players</button>');
      U.on(root, 'click', '[data-act="players"]', function () { U.go('players'); });
      return;
    }
    var pid = params.playerId || U.lastPlayer;
    // default to a person (bots can be picked explicitly to look at their numbers)
    if (!pid || !U.player(pid) || (!params.playerId && U.player(pid).isBot)) pid = (ps.filter(function (p) { return !p.isBot; })[0] || ps[0]).id;
    U.lastPlayer = pid;

    if (params.mode === 'atw' || params.mode === 'x01') atwView.mode = params.mode;
    var autoMode = !atwView.mode;

    function toolbar() {
      return '<div class="b-toolbar">' + playerSelectGrouped(pid, 'b-tips-player') + '</div>' +
        '<div class="b-filters">' + U.chips('tmode', [['x01', 'X01 coaching'], ['atw', 'Around the World']], atwView.mode) +
        (atwView.mode === 'atw' ? U.chips('tperiod', [['all', 'All'], ['30', '30 days'], ['7', '7 days'], ['last', 'Last game']], atwView.period) : '') + '</div>';
    }

    function drawAtw() {
      var A = atwAnalyse(pid, { period: atwView.period });
      root.innerHTML = toolbar() + atwHtml(A);
    }

    function draw() {
      if (autoMode) { var dc = dataCounts(pid); atwView.mode = dc.atw > dc.x01 ? 'atw' : 'x01'; }
      if (atwView.mode === 'atw') { drawAtw(); return; }
      var A = analyse(pid);
      var html = toolbar();
      if (!A.enough) {
        var p = Math.min(100, A.positional / MIN_DARTS * 100);
        html += '<section class="b-card b-teaser"><div class="b-teaser-icon">🧠</div><h3 class="b-h3">Your personal coach is warming up</h3>' +
          '<p>The analysis needs <b>' + MIN_DARTS + ' darts</b> thrown at a target and marked on the board where they landed.</p>' +
          '<div class="b-prog lg"><div style="width:' + p.toFixed(0) + '%"></div></div><div class="b-center b-small">' + A.positional + ' / ' + MIN_DARTS + ' measured darts — ' + Math.max(0, MIN_DARTS - A.positional) + ' to go</div>' +
          (A.estimatedCount ? '<p class="b-muted b-small">' + A.estimatedCount + ' darts were entered with the keypad; they count for hit rates but not for positional analysis. Tap the board where each dart lands instead.</p>' : '') +
          '<ul class="b-teaser-list"><li>🎯 Where you miss: e.g. <i>"12 mm low and slightly left"</i></li><li>↔️ Sideways vs up/down spread and your 50% grouping circle</li><li>📍 Whether T19 would score more than T20 for you</li><li>🧭 Which neighbours you hit, doubles by board area</li><li>🎵 Dart 1/2/3 consistency, stamina and busts</li><li>🏋️ 4–8 prioritised tips with practice drills</li></ul>' +
          '<button class="b-btn primary b-wide" data-act="play">Play a game</button></section>';
        if (A.positional) {
          html += '<section class="b-card"><h3 class="b-h3">Darts so far</h3><div class="b-heat" id="b-tips-heat0"></div></section>';
        }
        root.innerHTML = html;
        var h0 = root.querySelector('#b-tips-heat0');
        if (h0) U.heatmap(h0, collect(pid).filter(function (o) { return !o.d.estimated && typeof o.d.x === 'number'; }).map(function (o) { return o.d; }), {});
        return;
      }
      var o = A.overall, tr = A.trebles || o;
      html += '<section class="b-card b-summary"><h3 class="b-h3">Your throw at a glance <small class="b-muted">' + A.positional + ' measured darts</small></h3>' +
        '<div class="b-sum-grid"><div class="b-sum-plot">' + offsetPlot(A.recs, o) +
        '<div class="b-legend sm"><span><i class="b-lg-mean"></i>mean point</span><span><i class="b-lg-r50"></i>50% circle</span><span><i class="b-lg-band"></i>treble depth</span></div></div>' +
        '<div class="b-mets">' +
        metric('Average miss', U.esc(o.dir), o.biasSignificant ? 'consistent' : 'not significant') +
        metric('50% grouping', r0(o.r50) + ' mm', 'radius around your mean') +
        metric('Spread sideways', tr.sdT != null ? r0(tr.sdT) + ' mm' : '–', 'σ into neighbours') +
        metric('Spread up/down', tr.sdR != null ? r0(tr.sdR) + ' mm' : '–', 'σ high/low') +
        '</div></div></section>';

      // tips
      html += '<h3 class="b-section">Coaching tips</h3><div class="b-tiplist">' + A.tips.map(function (t) {
        return '<article class="b-tip ' + t.level + '"><div class="b-tip-head"><span class="b-tip-icon">' + t.icon + '</span><span class="b-tip-title">' + U.esc(t.title) + '</span><span class="b-tip-pri">' +
          (t.level === 'high' ? 'High' : t.level === 'med' ? 'Medium' : 'Low') + '</span></div><p class="b-tip-text">' + U.esc(t.text) + '</p>' +
          (t.drill ? '<div class="b-drill"><b>🏋️ Drill: ' + U.esc(t.drill.name) + '</b><span>' + U.esc(t.drill.text) + '</span></div>' : '') + '</article>';
      }).join('') + '</div>';
      if (A.strengths.length) html += '<section class="b-card b-strengths"><h3 class="b-h3">Strengths</h3><ul>' + A.strengths.map(function (s) { return '<li>✅ ' + U.esc(s) + '</li>'; }).join('') + '</ul></section>';

      // aim simulation
      if (A.aim) {
        var mx = Math.max.apply(null, A.aim.options.map(function (x) { return x.perVisit; })) || 1;
        html += '<section class="b-card"><h3 class="b-h3">Best aiming spot for you</h3><p class="b-muted b-small">Your grouping (from ' + A.aim.n + ' treble darts) applied to each aiming spot — expected points per visit.</p><div class="b-bars">' +
          A.aim.options.slice().sort(function (a, b) { return b.perVisit - a.perVisit; }).map(function (x) {
            return '<div class="b-bar-row"><div class="b-bar-lbl">' + U.esc(x.key) + '</div><div class="b-bar-track"><div class="b-bar-fill' + (x === A.aim.best ? ' best' : '') + '" style="width:' + (x.perVisit / mx * 100).toFixed(1) + '%"></div></div><div class="b-bar-val">' + U.fmt(x.perVisit) + '</div></div>';
          }).join('') + '</div></section>';
      }

      // per target
      html += '<h3 class="b-section">By target</h3>';
      A.targets.forEach(function (t, i) {
        html += '<section class="b-card b-target"><h3 class="b-h3">' + U.esc(t.label) + ' <small class="b-muted">' + t.n + ' darts</small></h3>' +
          '<div class="b-target-grid"><div class="b-heat sm" id="b-th-' + i + '"></div><div class="b-tstats">' +
          '<div><span>Hit ' + (t.key === 'D' ? 'double' : t.key === 'BULL' ? 'bull' : 'bed') + '</span><b>' + U.pct(t.hitPct, 0) + '</b></div>' +
          (t.key !== 'BULL' ? '<div><span>Right number</span><b>' + U.pct(t.segPct, 0) + '</b></div>' : '') +
          '<div><span>Average miss</span><b>' + U.esc(t.dir) + '</b></div>' +
          (t.sdT != null ? '<div><span>σ sideways / up-down</span><b>' + r0(t.sdT) + ' / ' + r0(t.sdR) + ' mm</b></div>' : '<div><span>σ horiz. / vert.</span><b>' + r0(t.sdX) + ' / ' + r0(t.sdY) + ' mm</b></div>') +
          '<div><span>50% circle</span><b>' + r0(t.r50) + ' mm</b></div>' +
          (t.cwSeg ? '<div><span>Neighbours</span><b>' + t.ccwSeg + ': ' + t.ccw + ' · ' + t.cwSeg + ': ' + t.cw + '</b></div>' : '') +
          '</div></div></section>';
      });

      // doubles by region
      html += '<section class="b-card"><h3 class="b-h3">Doubles by board area' + (A.b27Darts ? ' <small class="b-muted">incl. ' + A.b27Darts + ' Bob\'s 27 darts</small>' : '') + '</h3>' + (A.doubles.att ? '<div class="b-regions">' + A.doubleRegions.map(function (r) {
        return '<div class="b-region ' + r.region + '"><b>' + (r.pct != null ? r0(r.pct) + '%' : '–') + '</b><span>' + r.name + '</span><small>' + r.hits + '/' + r.att + '</small></div>';
      }).join('') + '<div class="b-region-c">' + U.pct(A.doubles.pct, 0) + '<small>all</small></div></div>' +
        '<div class="b-chiplist">' + A.perDouble.slice(0, 8).map(function (p) { return '<span class="b-pill">D' + p.seg + ' <b>' + r0(p.pct) + '%</b> <small>' + p.hits + '/' + p.att + '</small></span>'; }).join('') + '</div>'
        : '<div class="b-muted b-center b-pad">No darts at doubles yet.</div>') + '</section>';

      // dart order + stamina + busts
      html += '<section class="b-card"><h3 class="b-h3">Rhythm &amp; stamina</h3><div class="b-table-wrap"><table class="b-table"><thead><tr><th class="l">Dart in visit</th><th>Miss dist.</th><th>Hit %</th></tr></thead><tbody>' +
        A.dartOrder.map(function (d) { return '<tr><td class="l">Dart ' + d.i + '</td><td>' + (d.dist != null ? r0(d.dist) + ' mm' : '–') + '</td><td>' + U.pct(d.hitPct, 0) + '</td></tr>'; }).join('') +
        '</tbody></table></div><div class="b-mets row">' +
        metric('First 9 avg', U.fmt(A.first9)) + metric('Rest of leg', U.fmt(A.restAvg)) +
        metric('Bust rate', A.bustPct != null ? r0(A.bustPct) + '%' : '–', A.busts != null ? A.busts + ' busts ≤100' : '') + '</div>' +
        '<p class="b-muted b-small">Miss distance measured on treble targets. Hit % includes keypad darts.</p></section>';

      root.innerHTML = html;
      A.targets.forEach(function (t, i) {
        var c = root.querySelector('#b-th-' + i);
        if (!c) return;
        U.heatmap(c, t.recs.map(function (x) { return x.d; }), t.target ? { target: t.target, dotRadius: 2.5 } : {});
        // zoom the static board onto the target so the grouping is readable
        var svg = c.querySelector('svg');
        if (svg && t.target) {
          var tp = targetPoint(t.target.seg, t.target.mult), half = t.target.seg === 25 ? 55 : 75;
          svg.setAttribute('viewBox', (tp.x - half).toFixed(1) + ' ' + (tp.y - half).toFixed(1) + ' ' + (2 * half) + ' ' + (2 * half));
          c.classList.add('zoom');
        }
      });
    }

    U.on(root, 'change', '#b-tips-player', function (e, t) { pid = t.value; U.lastPlayer = pid; atwView.open = {}; draw(); });
    U.on(root, 'click', '[data-chip]', function (e, t) {
      var grp = t.getAttribute('data-chip'), v = t.getAttribute('data-val');
      if (grp === 'tmode') { atwView.mode = v; autoMode = false; }
      else if (grp === 'tperiod') atwView.period = v;
      draw();
      if (grp === 'tmode') { var m = root.closest ? root.closest('main') : null; if (m) m.scrollTop = 0; }
    });
    U.on(root, 'click', '[data-act="atw-row"]', function (e, t) {
      var k = t.getAttribute('data-key'); k = /^\d+$/.test(k) ? +k : k;
      atwView.open[k] = !atwView.open[k];
      var saved = [], n = root.parentNode;
      for (; n && n.nodeType === 1; n = n.parentNode) saved.push([n, n.scrollTop]);
      drawAtw();
      saved.forEach(function (p) { p[0].scrollTop = p[1]; });
    });
    U.on(root, 'click', '[data-act="play"]', function () { U.go('home'); });
    draw();
  }

  /* =====================================================================================
   * Around the World — target-aware analysis
   * Every ATW dart carries target = the number the player was on. Segment targets (mult 1 in
   * house/any mode) mean "anywhere in that number"; doubles/trebles modes need the exact bed;
   * green {25,1} = outer or inner bull, bullseye {25,2} = inner bull only.
   * Positional drift is measured in the target's own polar frame (angle from the segment centre
   * line, + = clockwise; radius vs the aimed bed). Keypad / Hit / Miss darts (estimated) count for
   * hit rates and darts-to-hit only, never for positions.
   * ===================================================================================== */
  var ATW_KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 'G', 'BE'];
  var ATW_REGIONS = {
    top: { name: 'Top', nums: [12, 5, 20, 1, 18], centre: 0 },
    right: { name: 'Right side', nums: [4, 13, 6, 10, 15], centre: 90 },
    bottom: { name: 'Bottom', nums: [2, 17, 3, 19, 7], centre: 180 },
    left: { name: 'Left side', nums: [16, 8, 11, 14, 9], centre: 270 }
  };
  var ATW_REGION_ORDER = ['top', 'right', 'bottom', 'left'];
  var SEG_DEG = 18, R_BULL_OUT = 15.9, R_TIN = 99, R_TOUT = 107, R_DIN = 162, R_DOUT = 170;
  var atwView = { mode: null, period: 'all', open: {} };

  function atwKey(tg) { return tg.seg === 25 ? (tg.mult === 2 ? 'BE' : 'G') : tg.seg; }
  function atwKeyLabel(k) { return k === 'G' ? 'Green' : k === 'BE' ? 'Bullseye' : String(k); }
  function atwKeyShort(k) { return k === 'G' ? 'G' : k === 'BE' ? 'BE' : String(k); }
  /* hit relative to the dart's own ATW target */
  function atwHit(d, tg) {
    tg = tg || (d && d.target);
    if (!d || !tg || !d.seg) return false;
    if (tg.seg === 25) return d.seg === 25 && (tg.mult !== 2 || d.mult === 2);
    if (d.seg !== tg.seg) return false;
    return (tg.mult || 1) === 1 ? d.mult >= 1 : d.mult === tg.mult;
  }
  function atwRegionOf(seg) {
    for (var k in ATW_REGIONS) if (ATW_REGIONS[k].nums.indexOf(seg) >= 0) return k;
    return null;
  }
  function angOf(x, y) { var a = Math.atan2(x, -y) * 180 / Math.PI; return a < 0 ? a + 360 : a; }
  function wrap180(a) { return ((a + 180) % 360 + 360) % 360 - 180; }
  function segCentre(seg) { return segIndex(seg) * SEG_DEG; }
  /* unit screen vector of the clockwise tangent at board angle a (deg, clockwise from top; y down) */
  function cwVec(a) { var t = a * Math.PI / 180; return { x: Math.cos(t), y: Math.sin(t) }; }
  function screenWord(vx, vy) {
    var ax = Math.abs(vx), ay = Math.abs(vy);
    if (ax < 1e-9 && ay < 1e-9) return '';
    var h = vx > 0 ? 'right' : 'left', v = vy > 0 ? 'down' : 'up';
    if (ax < 0.42 * ay) return v;
    if (ay < 0.42 * ax) return h;
    return v + '-' + h;
  }
  function arrowGlyph(vx, vy) {
    var a = Math.atan2(vy, vx) * 180 / Math.PI; // 0 = right, 90 = down
    var i = Math.round(((a % 360) + 360) % 360 / 45) % 8;
    return ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][i];
  }
  function ringOf(d) {
    if (!d.seg) return 'out';
    if (d.seg === 25) return 'bull';
    if (d.mult === 3) return 'T';
    if (d.mult === 2) return 'D';
    var r = Math.sqrt(d.x * d.x + d.y * d.y);
    return r < R_TIN ? 'SI' : 'SO';
  }
  /* red (≤20%) → yellow → green (≥90%): stretches the range where most ATW numbers sit */
  function hitHue(p) { return Math.max(0, Math.min(120, (p - 20) / 70 * 120)); }
  function hitColor(p) {
    if (p == null) return '#1c2131';
    var hue = hitHue(p);
    return 'hsl(' + hue.toFixed(0) + ',72%,' + (36 + Math.abs(60 - hue) * 0.02).toFixed(0) + '%)';
  }
  function periodSince(period) {
    var DAY = 86400000;
    return period === '7' ? Date.now() - 7 * DAY : period === '30' ? Date.now() - 30 * DAY : 0;
  }
  function gameTime(g) { return U.toTime(g.finishedAt) || U.toTime(g.startedAt) || 0; }

  /* ---------- collection ---------- */
  function atwRecords(pid, opts) {
    opts = opts || {};
    var games;
    if (opts.game) games = [opts.game];
    else {
      games = U.games(function (g) { return g.type === 'atw' && (g.playerIds || []).indexOf(pid) >= 0; });
      var hasDarts = function (g) { return (g.turns || []).some(function (t) { return t.playerId === pid && (t.darts || []).length; }); };
      games = games.filter(hasDarts).sort(function (a, b) { return gameTime(b) - gameTime(a); });
      if (opts.period === 'last') games = games.slice(0, 1);
      else {
        var since = periodSince(opts.period);
        if (since) games = games.filter(function (g) { return (U.toTime(g.startedAt) || gameTime(g)) >= since; });
      }
    }
    var recs = [], toHit = {}, modes = {};
    games.slice().reverse().forEach(function (g) {
      modes[(g.settings && g.settings.mode) || 'any'] = 1;
      var curKey = null, cnt = 0;
      (g.turns || []).forEach(function (t, ti) {
        if (t.playerId !== pid) return;
        (t.darts || []).forEach(function (d, di) {
          if (!d || !d.target || d.target.seg == null) return;
          var tg = d.target, key = atwKey(tg);
          var o = { d: d, tg: tg, key: key, hit: atwHit(d, tg), est: !!d.estimated, game: g, ti: ti, di: di };
          // darts needed to clear each number, from the turn sequence
          if (key !== curKey) { curKey = key; cnt = 0; }
          cnt++;
          if (o.hit) { (toHit[key] = toHit[key] || []).push(cnt); curKey = null; cnt = 0; }
          o.pos = !o.est && typeof d.x === 'number' && typeof d.y === 'number' && isFinite(d.x) && isFinite(d.y);
          if (o.pos) {
            var r = Math.sqrt(d.x * d.x + d.y * d.y);
            o.r = r;
            if (tg.seg >= 1 && tg.seg <= 20) {
              var c = segCentre(tg.seg), tp = targetPoint(tg.seg, tg.mult || 1);
              o.refR = Math.sqrt(tp.x * tp.x + tp.y * tp.y);
              o.dRad = r - o.refR;                         // + = further out than the aimed bed
              o.dx = d.x - tp.x; o.dy = d.y - tp.y;        // screen offset vs the bed centre
              if (r >= 2 * R_BULL_OUT) {                   // angle is meaningless right next to the bull
                var dA = wrap180(angOf(d.x, d.y) - c);
                o.dAngRaw = dA;
                o.dAng = Math.max(-90, Math.min(90, dA)); // clamp wild darts to ±5 segments
                o.tanMM = o.dAng * Math.PI / 180 * r;     // + = clockwise, in mm along the arc
              }
              o.nb = d.seg === cwNeighbour(tg.seg) ? 'cw' : d.seg === ccwNeighbour(tg.seg) ? 'ccw' : null;
              o.ring = ringOf(d);
            } else {
              o.dx = d.x; o.dy = d.y;                        // bulls: plain x/y offset from the centre
            }
          }
          recs.push(o);
        });
      });
    });
    return { games: games, recs: recs, toHit: toHit, modes: Object.keys(modes) };
  }

  function angStats(list) {
    var a = list.filter(function (o) { return o.dAng != null; }).map(function (o) { return o.dAng; });
    var n = a.length, m = mean(a), s = sd(a, m), se = n > 1 ? s / Math.sqrt(n) : Infinity;
    return { angN: n, meanAng: n ? m : null, sdAng: n > 1 ? s : null, meanSeg: n ? m / SEG_DEG : null, sdSeg: n > 1 ? s / SEG_DEG : null,
      sig: n >= 8 && Math.abs(m) >= 2 * se && Math.abs(m / SEG_DEG) >= 0.12, weakSig: n >= 4 && Math.abs(m) >= 2 * se && Math.abs(m / SEG_DEG) >= 0.12 };
  }

  function numStats(key, list, toHitArr) {
    var s = { key: key, label: atwKeyLabel(key), n: list.length, hits: 0 };
    list.forEach(function (o) { if (o.hit) s.hits++; });
    s.hitPct = s.n ? s.hits / s.n * 100 : null;
    s.toHit = toHitArr && toHitArr.length ? mean(toHitArr) : null;
    s.cleared = toHitArr ? toHitArr.length : 0;
    var pos = list.filter(function (o) { return o.pos; });
    s.pos = pos.length;
    s.est = s.n - s.pos;
    if (key === 'G' || key === 'BE') {
      s.bull = true;
      if (pos.length) {
        s.meanDx = mean(pos.map(function (o) { return o.dx; })); s.meanDy = mean(pos.map(function (o) { return o.dy; }));
        s.bias = Math.sqrt(s.meanDx * s.meanDx + s.meanDy * s.meanDy);
        s.dir = describe(s.meanDx, s.meanDy);
        s.r50 = median(pos.map(function (o) { return Math.sqrt(o.dx * o.dx + o.dy * o.dy); }));
        var sx = sd(pos.map(function (o) { return o.dx; })), sy = sd(pos.map(function (o) { return o.dy; }));
        var se = Math.sqrt((sx * sx + sy * sy) / 2 / Math.max(1, pos.length));
        s.sig = pos.length >= 5 && s.bias >= 4 && s.bias > 2 * se;
      }
      return s;
    }
    var seg = key;
    s.seg = seg; s.region = atwRegionOf(seg);
    s.cwSeg = cwNeighbour(seg); s.ccwSeg = ccwNeighbour(seg);
    var A = angStats(pos);
    for (var k in A) s[k] = A[k];
    var rings = { SI: 0, T: 0, SO: 0, D: 0, out: 0, bull: 0 }, cw = 0, ccw = 0;
    pos.forEach(function (o) { rings[o.ring]++; if (o.nb === 'cw') cw++; if (o.nb === 'ccw') ccw++; });
    s.cwPct = pos.length ? cw / pos.length * 100 : null; s.ccwPct = pos.length ? ccw / pos.length * 100 : null;
    s.cw = cw; s.ccw = ccw;
    s.rings = {};
    Object.keys(rings).forEach(function (k) { s.rings[k] = pos.length ? rings[k] / pos.length * 100 : null; });
    // treble/double share in this number (fallback to all darts when nothing was marked on the board)
    var base = pos.length ? pos : list, tN = 0, dN = 0;
    base.forEach(function (o) { if (o.d.seg === seg && o.d.mult === 3) tN++; if (o.d.seg === seg && o.d.mult === 2) dN++; });
    s.treblePct = base.length ? tN / base.length * 100 : null; s.doublePct = base.length ? dN / base.length * 100 : null;
    var rr = pos.filter(function (o) { return o.dRad != null && o.r >= 2 * R_BULL_OUT; });
    s.meanRad = rr.length ? mean(rr.map(function (o) { return o.dRad; })) : null;
    s.refR = pos.length ? pos[0].refR : null;
    // screen-frame description of the angular drift
    if (s.meanSeg != null) {
      var v = cwVec(segCentre(seg)), sg = s.meanSeg >= 0 ? 1 : -1;
      s.driftVec = { x: v.x * sg, y: v.y * sg };
      s.driftWord = screenWord(s.driftVec.x, s.driftVec.y);
      s.driftArrow = arrowGlyph(s.driftVec.x, s.driftVec.y);
      s.driftInto = sg > 0 ? s.cwSeg : s.ccwSeg;
      s.driftIntoPct = sg > 0 ? s.cwPct : s.ccwPct;
    }
    return s;
  }

  function driftText(s) {
    if (s.bull) {
      if (!s.pos) return 'no board-marked darts';
      return s.bias < 3 ? 'centred' : s.dir;
    }
    if (s.meanSeg == null || s.n === 0 || !s.pos) return 'no board-marked darts';
    if (Math.abs(s.meanSeg) < 0.08) return 'on line (' + U.fmt(Math.abs(s.meanSeg), 2) + ' seg)';
    return 'drifts ' + s.driftWord + ' (' + (s.meanSeg > 0 ? 'clockwise' : 'anticlockwise') + ') ' + U.fmt(Math.abs(s.meanSeg), 1) +
      ' seg, into ' + s.driftInto + ' ' + r0(s.driftIntoPct || 0) + '% of the time';
  }
  function radialText(s) {
    if (s.bull || s.meanRad == null || !s.rings) return '';
    var si = s.rings.SI || 0, so = s.rings.SO || 0, t = s.rings.T || 0, dd = s.rings.D || 0;
    var where = Math.abs(s.meanRad) < 6 ? 'centred on the ' + (s.refR > 150 ? 'double' : s.refR < 110 ? 'treble' : 'big single') :
      r0(Math.abs(s.meanRad)) + ' mm ' + (s.meanRad < 0 ? 'inside (towards the bull)' : 'outside (towards the double)');
    return where + ' · inner single ' + r0(si) + '%, treble ' + r0(t) + '%, outer single ' + r0(so) + '%, double ' + r0(dd) + '%';
  }

  function regionStats(key, recs) {
    var R = ATW_REGIONS[key];
    var list = recs.filter(function (o) { return o.tg.seg >= 1 && o.tg.seg <= 20 && R.nums.indexOf(o.tg.seg) >= 0; });
    var pos = list.filter(function (o) { return o.pos; });
    var s = { key: key, name: R.name, nums: R.nums, centre: R.centre, n: list.length, pos: pos.length };
    s.hitPct = list.length ? list.filter(function (o) { return o.hit; }).length / list.length * 100 : null;
    var A = angStats(pos);
    for (var k in A) s[k] = A[k];
    var rr = pos.filter(function (o) { return o.dRad != null && o.r >= 2 * R_BULL_OUT; }).map(function (o) { return o.dRad; });
    s.meanRad = rr.length ? mean(rr) : null; s.sdRad = rr.length > 1 ? sd(rr) : null; s.radN = rr.length;
    var nbN = 0, cw = 0, ccw = 0, si = 0, so = 0;
    pos.forEach(function (o) { if (o.nb) nbN++; if (o.nb === 'cw') cw++; if (o.nb === 'ccw') ccw++; if (o.ring === 'SI') si++; if (o.ring === 'SO') so++; });
    s.cwPct = pos.length ? cw / pos.length * 100 : null; s.ccwPct = pos.length ? ccw / pos.length * 100 : null;
    s.siPct = pos.length ? si / pos.length * 100 : null; s.soPct = pos.length ? so / pos.length * 100 : null;
    // % of darts landing clearly above / below the aimed bed on the screen (>12 mm)
    var hi = 0, lo = 0;
    pos.forEach(function (o) { if (o.dy < -12) hi++; else if (o.dy > 12) lo++; });
    s.highPct = pos.length ? hi / pos.length * 100 : null; s.lowPct = pos.length ? lo / pos.length * 100 : null;
    if (s.meanSeg != null) {
      var v = cwVec(R.centre), sg = s.meanSeg >= 0 ? 1 : -1;
      s.driftWord = screenWord(v.x * sg, v.y * sg); s.driftArrow = arrowGlyph(v.x * sg, v.y * sg);
    }
    return s;
  }

  function atwAnalyse(pid, opts) {
    opts = opts || {};
    var C = atwRecords(pid, opts);
    var recs = C.recs, pos = recs.filter(function (o) { return o.pos; });
    var A = { playerId: pid, period: opts.period || 'all', games: C.games.length, gameList: C.games, modes: C.modes, total: recs.length, positional: pos.length,
      estimated: recs.length - pos.length, recs: recs };
    A.hits = recs.filter(function (o) { return o.hit; }).length;
    A.hitPct = recs.length ? A.hits / recs.length * 100 : null;
    var allToHit = [];
    Object.keys(C.toHit).forEach(function (k) { allToHit = allToHit.concat(C.toHit[k]); });
    A.toHit = allToHit.length ? mean(allToHit) : null;
    A.finished = C.games.filter(function (g) { return g.atw && g.atw[pid] && g.atw[pid].finishedAtDart; }).map(function (g) { return g.atw[pid].finishedAtDart; });
    A.bestFinish = A.finished.length ? Math.min.apply(null, A.finished) : null;

    var byKey = {};
    recs.forEach(function (o) { (byKey[o.key] = byKey[o.key] || []).push(o); });
    A.numbers = ATW_KEYS.map(function (k) { return numStats(k, byKey[k] || [], C.toHit[k]); });
    A.byKey = {}; A.numbers.forEach(function (s) { A.byKey[s.key] = s; });

    // best / worst (need at least 3 darts)
    var ranked = A.numbers.filter(function (s) { return s.n >= 3; }).sort(function (a, b) {
      return (a.hitPct - b.hitPct) || ((b.toHit || 99) - (a.toHit || 99));
    });
    A.worst = ranked.slice(0, Math.min(3, Math.floor(ranked.length / 2)));
    A.best = ranked.slice().reverse().slice(0, Math.min(3, Math.floor(ranked.length / 2)));
    A.worstKeys = A.worst.map(function (s) { return s.key; }); A.bestKeys = A.best.map(function (s) { return s.key; });

    // rotated overlay (segment targets only): rotate each dart so its target segment points up
    var segPos = pos.filter(function (o) { return o.tg.seg >= 1 && o.tg.seg <= 20; });
    A.overlay = segPos.map(function (o) {
      var a = (o.dAngRaw != null ? o.dAngRaw : wrap180(angOf(o.d.x, o.d.y) - segCentre(o.tg.seg))) * Math.PI / 180;
      return { x: o.r * Math.sin(a), y: -o.r * Math.cos(a), hit: o.hit, ring: o.ring, nb: o.nb, mult: o.tg.mult || 1 };
    });
    if (A.overlay.length) {
      var mx = mean(A.overlay.map(function (p) { return p.x; })), my = mean(A.overlay.map(function (p) { return p.y; }));
      A.overlayMean = { x: mx, y: my, r50: median(A.overlay.map(function (p) { var a = p.x - mx, b = p.y - my; return Math.sqrt(a * a + b * b); })) };
    }
    A.overall = angStats(segPos);
    var rrAll = segPos.filter(function (o) { return o.dRad != null && o.r >= 2 * R_BULL_OUT; }).map(function (o) { return o.dRad; });
    A.overall.meanRad = rrAll.length ? mean(rrAll) : null;
    var nbAll = segPos.filter(function (o) { return o.nb; }).length;
    A.overall.leavePct = segPos.length ? (segPos.filter(function (o) { return o.d.seg !== o.tg.seg; }).length / segPos.length * 100) : null;
    A.overall.nbPct = segPos.length ? nbAll / segPos.length * 100 : null;

    // regions + patterns
    A.regions = {};
    ATW_REGION_ORDER.forEach(function (k) { A.regions[k] = regionStats(k, recs); });
    A.radBase = radBaseline(ATW_REGION_ORDER.map(function (k) { return A.regions[k].meanRad; }).filter(function (v) { return v != null; }));
    ATW_REGION_ORDER.forEach(function (k) {
      var r = A.regions[k];
      r.radC = r.meanRad != null ? r.meanRad - A.radBase : null;
      var se = r.sdRad != null && r.radN > 1 ? r.sdRad / Math.sqrt(r.radN) : Infinity;
      r.radSig = r.radN >= 8 && r.radC != null && Math.abs(r.radC) >= 8 && Math.abs(r.radC) >= 2 * se;
      // vertical / horizontal screen tendency (mm, + = high / right) derived in the target frame
      var tan = r.meanAng != null ? r.meanAng * Math.PI / 180 * 130 : 0;
      if (k === 'top') { r.up = r.radC || 0; r.right = tan; }
      else if (k === 'bottom') { r.up = -(r.radC || 0); r.right = -tan; }
      else if (k === 'left') { r.up = tan; r.right = -(r.radC || 0); }
      else { r.up = -tan; r.right = r.radC || 0; }
    });
    A.patterns = atwPatterns(A);
    A.bulls = { G: A.byKey.G, BE: A.byKey.BE };
    A.enough = pos.length >= 20;
    A.tips = atwTips(A);
    return A;
  }

  /* Radial baseline: where on the number the player really aims (bed centre = 0, or e.g. the treble when
   * every area sits ~31 mm inside). Pick the candidate that leaves the fewest areas off by ≥ 8 mm
   * (parsimony); ties prefer the bed centre (0), then the smallest total deviation. */
  function radBaseline(vals) {
    if (!vals.length) return 0;
    var cands = [0].concat(vals), best = null;
    cands.forEach(function (c, i) {
      var flagged = 0, dev = 0;
      vals.forEach(function (v) { if (Math.abs(v - c) >= 8) flagged++; dev += Math.abs(v - c); });
      var sc = [flagged, i === 0 ? 0 : 1, dev];
      if (!best || sc[0] < best.sc[0] || (sc[0] === best.sc[0] && (sc[1] < best.sc[1] || (sc[1] === best.sc[1] && sc[2] < best.sc[2])))) best = { c: c, sc: sc };
    });
    return best.c;
  }

  function atwPatterns(A) {
    var R = A.regions, P = [];
    var L = R.left, Rt = R.right, T = R.top, B = R.bottom;
    function sg(r) { return r.sig || r.weakSig ? (r.meanSeg > 0 ? 1 : -1) : 0; }
    // sides: angular drift is vertical there (clockwise = up on the left, down on the right)
    if (sg(L) && sg(Rt)) {
      if (sg(L) > 0 && sg(Rt) < 0) P.push({ key: 'sidesHigh', text: 'On both side numbers you drift upwards (' + U.fmt(Math.abs(L.meanSeg), 2) + ' seg clockwise on the left, ' + U.fmt(Math.abs(Rt.meanSeg), 2) + ' seg anticlockwise on the right) — you release early / high when you aim to the side.' });
      else if (sg(L) < 0 && sg(Rt) > 0) P.push({ key: 'sidesLow', text: 'On both side numbers you drift downwards (' + U.fmt(Math.abs(L.meanSeg), 2) + ' seg anticlockwise on the left, ' + U.fmt(Math.abs(Rt.meanSeg), 2) + ' seg clockwise on the right) — the dart drops when you aim to the side.' });
      else P.push({ key: 'rotate', text: 'On both sides you drift ' + (sg(L) > 0 ? 'clockwise' : 'anticlockwise') + ' around the board (' + U.fmt(Math.abs(L.meanSeg), 2) + ' / ' + U.fmt(Math.abs(Rt.meanSeg), 2) + ' seg) — a turning wrist or a tilted throwing plane rather than a release-height problem.' });
    }
    // top/bottom: angular drift is horizontal (clockwise = right at the top, left at the bottom)
    if (sg(T) && sg(B)) {
      if (sg(T) === -sg(B)) P.push({ key: 'horiz', text: 'On top and bottom numbers you both miss to the ' + (sg(T) > 0 ? 'right' : 'left') + ' (' + U.fmt(Math.abs(T.meanSeg), 2) + ' / ' + U.fmt(Math.abs(B.meanSeg), 2) + ' seg) — a sideways alignment offset (stance / eye line), not aim.' });
      else P.push({ key: 'rotateTB', text: 'On top and bottom numbers you drift ' + (sg(T) > 0 ? 'clockwise' : 'anticlockwise') + ' — the throw rotates with where you aim.' });
    }
    // pulling to / pushing away from the centre line (horizontal = radial on the side numbers)
    if (L.radSig && Rt.radSig) {
      if (L.radC < 0 && Rt.radC < 0) P.push({ key: 'pullMiddle', text: 'On the side numbers your darts are pulled towards the middle of the board (' + r0(-L.radC) + ' mm on the left, ' + r0(-Rt.radC) + ' mm on the right) — the arm comes back towards the centre line of your body.' });
      else if (L.radC > 0 && Rt.radC > 0) P.push({ key: 'pushOut', text: 'On the side numbers your darts fly outwards, away from the middle — you push the arm out when you aim wide.' });
    }
    // vertical on top/bottom (radial)
    if (T.radSig && B.radSig && T.radC < 0 && B.radC > 0) P.push({ key: 'allLow', text: 'Top numbers land short and bottom numbers land long: your darts drop low all over the board.' });
    if (T.radSig && B.radSig && T.radC > 0 && B.radC < 0) P.push({ key: 'allHigh', text: 'Top numbers land long and bottom numbers short: your darts fly high all over the board.' });
    return P;
  }

  var ATW_DRILLS = {
    ladder: function (nums) {
      return { name: 'Weak-number ladder', text: 'Play a short round the clock on only ' + nums.join(', ') + ': you must hit each number twice (any bed) before moving on, 3 darts per visit. Write down the darts needed and beat it next session.' };
    },
    sideRelease: { name: 'Side-number release drill', text: '10 rounds: 3 darts at 11, then 3 at 6. A dart in the number above or below counts as a miss. Keep the same pull-back and release point — only your aim moves, not your arm path.' },
    topBottom: { name: 'Top–bottom ladder', text: 'Alternate 3 darts at 20 and 3 at 3 for 10 rounds. Count inner vs outer singles on each number — aim for an even split on both. Adjust the release, not your stance.' },
    column: { name: 'Number-column drill', text: '3 darts at every number 1–20, counting only darts that stay in that number (any ring). Target 70%+. Keep the elbow pointing at the number you aim at.' },
    align: { name: 'Line-up check', text: 'Tape a line on the floor under the bull. Set the front toe at the same spot every visit and keep eye, dart and target in one line. 3 rounds of round the clock, checking which neighbour you miss into.' },
    wrist: { name: 'Straight-wrist rounds', text: 'Throw 5 rounds of 3 darts at 11, 20, 6 and 3 with the wrist kept straight (no twist on release). Freeze the follow-through until the dart lands and check the fingers point at the number.' },
    middle: { name: 'Side-number follow-through', text: 'Alternate 11 and 6, 3 darts each, 10 rounds. Hold the follow-through towards the number you aimed at — do not let the hand drift back to the centre of the board.' },
    bull: { name: '25-and-out', text: '30 darts at the bull counting greens and bullseyes, then 10 rounds of "20, bull, 3" to practise switching between the edge and the centre.' },
    treble: { name: 'Treble round the clock', text: 'Once a week, play Around the World in Trebles mode. In house rules every treble skips two numbers, so a 10% treble rate saves several darts per game.' },
    rhythm: { name: '3-dart rhythm', text: 'Use the same count ("set – aim – throw") on every dart of a round the clock and do not move your feet mid-visit.' }
  };

  function regionNums(r) { return r.nums.join(', '); }

  function atwTips(A) {
    var T = [], R = A.regions;
    function has(k) { return A.patterns.some(function (p) { return p.key === k; }); }
    // 1. weakest numbers
    if (A.worst.length >= 2 && A.best.length) {
      var w = A.worst, b = A.best;
      var gap = b[0].hitPct - w[0].hitPct;
      if (gap >= 10) {
        T.push(tip(48 + gap * 0.35, 'Your hardest numbers: ' + w.map(function (s) { return s.label; }).join(', '),
          w.map(function (s) { return s.label + ' ' + r0(s.hitPct) + '%' + (s.toHit != null ? ' (' + U.fmt(s.toHit) + ' darts to hit)' : ''); }).join(', ') +
          ' against ' + b.map(function (s) { return s.label + ' ' + r0(s.hitPct) + '%'; }).join(', ') + ' on your best numbers. ' +
          (w[0].meanSeg != null && Math.abs(w[0].meanSeg) >= 0.15 ? 'On ' + w[0].label + ' you ' + driftText(w[0]) + '. ' : '') +
          'Spend extra practice time on these instead of the whole board.', ATW_DRILLS.ladder(w.map(function (s) { return s.label; })), '🎯'));
      }
    }
    // 2. angular drift per region
    ATW_REGION_ORDER.forEach(function (k) {
      var r = R[k];
      if (!r.sig) return;
      if ((k === 'left' || k === 'right') && (has('sidesHigh') || has('sidesLow') || has('rotate'))) return;
      if ((k === 'top' || k === 'bottom') && (has('horiz') || has('rotateTB'))) return;
      var cw = r.meanSeg > 0, side = k === 'left' || k === 'right';
      var into = cw ? r.cwPct : r.ccwPct, other = cw ? r.ccwPct : r.cwPct;
      var sw = r.driftWord.replace('up', 'upwards').replace('down', 'downwards');
      T.push(tip(52 + Math.abs(r.meanSeg) * 40,
        'On ' + (k === 'top' ? 'top' : k === 'bottom' ? 'bottom' : k === 'left' ? 'left-side' : 'right-side') + ' numbers you drift ' + (cw ? 'clockwise' : 'anticlockwise'),
        'At ' + regionNums(r) + ' your darts land ' + U.fmt(Math.abs(r.meanSeg), 2) + ' segments ' + (cw ? 'clockwise' : 'anticlockwise') + ' of the centre line on average (' + r.n + ' darts, ' + r.pos + ' marked) — that is ' + sw + ' on this part of the board. ' +
        r0(into) + '% of the darts fall into the ' + (cw ? 'clockwise' : 'anticlockwise') + ' neighbour vs ' + r0(other) + '% into the other one. ' +
        (side ? 'On side numbers a sideways-on-the-board error is really a vertical one: your release height changes when you aim to the side. Keep the same release point and let the aim, not the arm, move.'
          : 'On top and bottom numbers this is a sideways error: check that your elbow stays in line with the number and your eye is over the dart.'),
        side ? ATW_DRILLS.sideRelease : ATW_DRILLS.align, cw ? '↻' : '↺'));
    });
    // 3. radial (high/low) on top & bottom, inner/outer on sides
    ['top', 'bottom', 'left', 'right'].forEach(function (k) {
      var r = R[k];
      if (!r.radSig) return;
      if ((k === 'left' || k === 'right') && (has('pullMiddle') || has('pushOut'))) return;
      if ((k === 'top' || k === 'bottom') && (has('allLow') || has('allHigh'))) return;
      var inward = r.radC < 0;
      var screen = k === 'top' ? (inward ? 'low' : 'high') : k === 'bottom' ? (inward ? 'high' : 'low') : (inward ? 'towards the middle' : 'outwards');
      var pctTxt = k === 'top' || k === 'bottom'
        ? ' You land ' + screen + ' of the bed ' + r0(screen === 'low' ? r.lowPct : r.highPct) + '% of the time (more than 12 mm), inner single ' + r0(r.siPct) + '% vs outer single ' + r0(r.soPct) + '%.'
        : ' Inner single ' + r0(r.siPct) + '% vs outer single ' + r0(r.soPct) + '%.';
      T.push(tip(50 + Math.abs(r.radC) * 1.1,
        'On ' + (k === 'top' ? 'top' : k === 'bottom' ? 'bottom' : k + '-side') + ' numbers (' + regionNums(r) + ') you land ' + screen,
        'Compared with the rest of the board your darts at ' + regionNums(r) + ' sit ' + r0(Math.abs(r.radC)) + ' mm ' + (inward ? 'closer to the bull' : 'further out') + '.' + pctTxt + ' ' +
        (k === 'top' ? (inward ? 'You are not lifting the release for the top of the board — the dart needs a slightly higher, later release when you aim up there.' : 'You over-adjust for the top numbers; keep the same release and aim slightly lower.')
          : k === 'bottom' ? (inward ? 'You are not dropping the release for the bottom numbers — the arm stops early. Aim lower and keep the follow-through extended.' : 'The dart drops when you aim low — keep the elbow up and finish the follow-through.')
            : 'Keep the arm path pointed at the number and the follow-through long.'),
        k === 'top' || k === 'bottom' ? ATW_DRILLS.topBottom : ATW_DRILLS.middle, k === 'top' || k === 'bottom' ? (screen === 'low' ? '⬇️' : '⬆️') : '↔️'));
    });
    // 4. combined patterns
    A.patterns.forEach(function (p) {
      var dr = p.key === 'pullMiddle' || p.key === 'pushOut' ? ATW_DRILLS.middle : p.key === 'rotate' || p.key === 'rotateTB' ? ATW_DRILLS.wrist : p.key === 'horiz' ? ATW_DRILLS.align : ATW_DRILLS.topBottom;
      T.push(tip(p.key === 'pullMiddle' ? 62 : 56, ({ sidesHigh: 'Pattern: high on both sides', sidesLow: 'Pattern: low on both sides', rotate: 'Pattern: the throw rotates', horiz: 'Pattern: sideways alignment', rotateTB: 'Pattern: the throw rotates', pullMiddle: 'Pattern: pulling to the middle', pushOut: 'Pattern: pushing away from the middle', allLow: 'Pattern: darts drop all over the board', allHigh: 'Pattern: darts fly high all over the board' })[p.key] || 'Pattern', p.text, dr, '🧭'));
    });
    // 5. overall rotation when no region tip covers it
    var o = A.overall;
    if (o.sig && !T.some(function (t) { return t.icon === '↻' || t.icon === '↺'; })) {
      T.push(tip(45 + Math.abs(o.meanSeg) * 40, 'Overall you drift ' + (o.meanSeg > 0 ? 'clockwise' : 'anticlockwise'),
        'Rotating every dart so its number points up, your average lands ' + U.fmt(Math.abs(o.meanSeg), 2) + ' segments ' + (o.meanSeg > 0 ? 'clockwise' : 'anticlockwise') + ' of the centre line. A constant rotation all round the board usually comes from the wrist turning on release.', ATW_DRILLS.wrist, o.meanSeg > 0 ? '↻' : '↺'));
    }
    // 6. angular spread
    if (o.sdSeg != null && o.angN >= 20 && o.sdSeg > 0.5) {
      T.push(tip(40 + (o.sdSeg - 0.5) * 40, 'Too many darts leave the number',
        r0(o.leavePct) + '% of your board-marked darts land outside the number you were on (' + r0(o.nbPct) + '% in a neighbour). Your sideways spread is ±' + U.fmt(o.sdSeg, 2) + ' segments — a number is only ±0.5 wide. A steadier elbow and the same tempo on every dart narrow it.', ATW_DRILLS.column, '↔️'));
    }
    // 7. bulls
    var bothBull = A.byKey.G.sig && A.byKey.BE.sig && A.byKey.G.n >= 5 && A.byKey.BE.n >= 5;
    if (bothBull) {
      var gb = A.byKey.G, bb = A.byKey.BE, bp = gb.pos + bb.pos;
      var bx = (gb.meanDx * gb.pos + bb.meanDx * bb.pos) / bp, by = (gb.meanDy * gb.pos + bb.meanDy * bb.pos) / bp;
      T.push(tip(38 + Math.sqrt(bx * bx + by * by), 'Bulls: your darts sit ' + describe(bx, by).replace(/^\d+ mm /, ''),
        'On both green and bullseye your average dart is ' + describe(bx, by) + ' of the centre (' + bp + ' marked darts; green hit ' + r0(gb.hitPct) + '%, bullseye ' + r0(bb.hitPct) + '%). Correct the aim for the bull separately from the numbers.', ATW_DRILLS.bull, '🔴'));
    }
    ['G', 'BE'].forEach(function (k) {
      var s = A.byKey[k];
      if (!s || s.n < 5 || (bothBull && s.sig)) return;
      if (s.sig) T.push(tip(38 + s.bias, (k === 'G' ? 'Green' : 'Bullseye') + ': your darts sit ' + describe(s.meanDx, s.meanDy).replace(/^\d+ mm /, ''),
        'At the ' + (k === 'G' ? 'green' : 'bullseye') + ' your average dart is ' + s.dir + ' of the centre (' + s.pos + ' marked darts, hit ' + r0(s.hitPct) + '%' + (s.toHit != null ? ', ' + U.fmt(s.toHit) + ' darts to hit' : '') + '). Correct the aim for the bull separately from the numbers.', ATW_DRILLS.bull, '🔴'));
      else if (s.toHit != null && s.toHit > 6) T.push(tip(36, 'The ' + (k === 'G' ? 'green' : 'bullseye') + ' costs you darts',
        'You need ' + U.fmt(s.toHit) + ' darts on average to hit the ' + (k === 'G' ? 'green' : 'bullseye') + ' (' + r0(s.hitPct) + '% per dart).', ATW_DRILLS.bull, '🔴'));
    });
    // 8. treble usage in house rules
    if (A.modes.indexOf('house') >= 0 && A.positional >= 30) {
      var segRecs = A.recs.filter(function (x) { return x.pos && x.tg.seg >= 1 && x.tg.seg <= 20; });
      var tr = segRecs.filter(function (x) { return x.d.seg === x.tg.seg && x.d.mult === 3; }).length / Math.max(1, segRecs.length) * 100;
      if (tr < 8) T.push(tip(30, 'Use the trebles to skip numbers',
        'Only ' + r0(tr) + '% of your darts land in the treble of your number. In house rules a treble moves you on three numbers — aiming at the treble on numbers you hit well (' + A.best.filter(function (s) { return !s.bull; }).map(function (s) { return s.label; }).join(', ') + ') can save several darts a game.', ATW_DRILLS.treble, '3️⃣'));
    }
    // fallbacks
    var fill = [
      tip(14, 'Mark every dart on the board', A.estimated ? A.estimated + ' of your ' + A.total + ' Around the World darts were entered with Hit / Miss / keypad, so they count for hit rates only. Tap where the dart landed to unlock drift analysis.' : 'Keep marking darts on the board: the more darts, the clearer your drift pattern.', ATW_DRILLS.rhythm, '📌'),
      tip(12, 'Same routine on every number', 'Hit rate ' + U.pct(A.hitPct, 0) + ', ' + U.fmt(A.toHit) + ' darts per number on average. Keep stance, grip and tempo identical while the target moves round the board.', ATW_DRILLS.rhythm, '🔁'),
      tip(10, 'Benchmark your round the clock', (A.bestFinish ? 'Your best finish is ' + A.bestFinish + ' darts. ' : '') + 'Play one Around the World game at the start of each session and track darts needed.', ATW_DRILLS.column, '📈')
    ];
    T.sort(function (a, b) { return b.priority - a.priority; });
    var seen = {};
    T = T.filter(function (t) { if (seen[t.title]) return false; seen[t.title] = 1; return true; });
    for (var i = 0; T.length < 3 && i < fill.length; i++) T.push(fill[i]);
    T = T.slice(0, 6);
    T.forEach(function (x, k) { x.rank = k + 1; x.level = x.priority >= 55 ? 'high' : x.priority >= 35 ? 'med' : 'low'; });
    return T;
  }

  /* ---------- ATW rendering ---------- */
  function polar(r, deg) { var a = deg * Math.PI / 180; return { x: r * Math.sin(a), y: -r * Math.cos(a) }; }
  function wedge(r1, r2, a1, a2) {
    var p1 = polar(r2, a1), p2 = polar(r2, a2), p3 = polar(r1, a2), p4 = polar(r1, a1);
    return 'M' + p1.x.toFixed(2) + ' ' + p1.y.toFixed(2) + ' A' + r2 + ' ' + r2 + ' 0 0 1 ' + p2.x.toFixed(2) + ' ' + p2.y.toFixed(2) +
      ' L' + p3.x.toFixed(2) + ' ' + p3.y.toFixed(2) + ' A' + r1 + ' ' + r1 + ' 0 0 0 ' + p4.x.toFixed(2) + ' ' + p4.y.toFixed(2) + ' Z';
  }

  /* board coloured by hit rate per number, tangential arrows = angular drift */
  function atwBoardSvg(A) {
    var h = '<svg class="b-atw-board" viewBox="-205 -205 410 410" role="img" aria-label="Hit rate and drift per number">' +
      '<circle r="203" fill="#0f121b"/>';
    ORDER.forEach(function (seg, i) {
      var s = A.byKey[seg], c = i * 18, cls = A.worstKeys.indexOf(seg) >= 0 ? ' worst' : A.bestKeys.indexOf(seg) >= 0 ? ' best' : '';
      h += '<path d="' + wedge(R_BULL_OUT + 1, R_DOUT, c - 9, c + 9) + '" fill="' + hitColor(s.n ? s.hitPct : null) + '" class="b-atw-w' + cls + '"/>';
      var lp = polar(188, c);
      h += '<text x="' + lp.x.toFixed(1) + '" y="' + (lp.y + 6).toFixed(1) + '" class="b-atw-num' + cls + '" text-anchor="middle">' + seg + '</text>';
      if (s.n) {
        var pp = polar(84, c);
        h += '<text x="' + pp.x.toFixed(1) + '" y="' + (pp.y + 4).toFixed(1) + '" class="b-atw-pct" text-anchor="middle">' + r0(s.hitPct) + '</text>';
      }
      if (s.meanSeg != null && Math.abs(s.meanSeg) >= 0.1 && s.n >= 3 && (s.sig || s.weakSig)) {
        // tangential arc from the centre line towards the drift side; arrowhead drawn as a polygon
        var R0 = 140, dir = s.meanAng > 0 ? 1 : -1, sweep = Math.max(7, Math.min(27, Math.abs(s.meanAng) * 1.5));
        var tipA = c + dir * sweep, baseA = tipA - dir * 5.5;
        var p0 = polar(R0, c), pb = polar(R0, baseA), pt = polar(R0, tipA);
        var tv = cwVec(baseA), nx = -tv.y, ny = tv.x; // outward normal to the tangent
        var w = 6.5;
        h += '<path d="M' + p0.x.toFixed(1) + ' ' + p0.y.toFixed(1) + ' A' + R0 + ' ' + R0 + ' 0 0 ' + (dir > 0 ? 1 : 0) + ' ' + pb.x.toFixed(1) + ' ' + pb.y.toFixed(1) + '" class="b-atw-arrow"/>' +
          '<path d="M' + pt.x.toFixed(1) + ' ' + pt.y.toFixed(1) + ' L' + (pb.x + nx * w).toFixed(1) + ' ' + (pb.y + ny * w).toFixed(1) + ' L' + (pb.x - nx * w).toFixed(1) + ' ' + (pb.y - ny * w).toFixed(1) + ' Z" class="b-atw-ahead"/>' +
          '<circle cx="' + p0.x.toFixed(1) + '" cy="' + p0.y.toFixed(1) + '" r="3" class="b-atw-adot"/>';
      }
    });
    // ring guides
    [R_TIN, R_TOUT, R_DIN].forEach(function (r) { h += '<circle r="' + r + '" class="b-atw-guide"/>'; });
    var G = A.byKey.G, BE = A.byKey.BE;
    h += '<circle r="' + R_BULL_OUT + '" fill="' + hitColor(G.n ? G.hitPct : null) + '" class="b-atw-bull"/>' +
      '<circle r="6.35" fill="' + hitColor(BE.n ? BE.hitPct : null) + '" class="b-atw-bull"/>';
    return h + '</svg>';
  }

  /* every positional dart rotated so its target number points straight up */
  function overlaySvg(A) {
    var X0 = -110, Y0 = -205, W = 220, H = 225;
    var h = '<svg class="b-atw-ov" viewBox="' + X0 + ' ' + Y0 + ' ' + W + ' ' + H + '" role="img" aria-label="All darts rotated so the target points up">';
    h += '<rect x="' + X0 + '" y="' + Y0 + '" width="' + W + '" height="' + H + '" fill="#0f121b"/>';
    for (var j = -3; j <= 3; j++) {
      var c = j * 18, dark = (j % 2 === 0);
      h += '<path d="' + wedge(R_BULL_OUT, R_TIN, c - 9, c + 9) + '" fill="' + (dark ? '#1a1f2c' : '#232a3a') + '"/>' +
        '<path d="' + wedge(R_TOUT, R_DIN, c - 9, c + 9) + '" fill="' + (dark ? '#1a1f2c' : '#232a3a') + '"/>' +
        '<path d="' + wedge(R_TIN, R_TOUT, c - 9, c + 9) + '" fill="' + (dark ? '#4a1d22' : '#173c2a') + '"/>' +
        '<path d="' + wedge(R_DIN, R_DOUT, c - 9, c + 9) + '" fill="' + (dark ? '#4a1d22' : '#173c2a') + '"/>';
    }
    h += '<path d="' + wedge(R_BULL_OUT, R_DOUT, -9, 9) + '" fill="none" stroke="#facc15" stroke-width="1.6"/>';
    h += '<circle r="' + R_BULL_OUT + '" fill="#173c2a"/><circle r="6.35" fill="#4a1d22"/>';
    var lt = polar(186, 0), ll = polar(186, -18), lr = polar(186, 18);
    h += '<text x="' + lt.x + '" y="' + (lt.y + 4) + '" class="b-ov-lbl tgt" text-anchor="middle">target</text>' +
      '<text x="' + ll.x.toFixed(1) + '" y="' + (ll.y + 4).toFixed(1) + '" class="b-ov-lbl" text-anchor="middle">↺ acw</text>' +
      '<text x="' + lr.x.toFixed(1) + '" y="' + (lr.y + 4).toFixed(1) + '" class="b-ov-lbl" text-anchor="middle">cw ↻</text>';
    var pts = A.overlay.length > 600 ? A.overlay.slice(-600) : A.overlay, out = 0;
    pts.forEach(function (p) {
      if (p.x < X0 || p.x > X0 + W || p.y < Y0 || p.y > Y0 + H) { out++; return; }
      h += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="2.6" class="b-ov-dot' + (p.hit ? ' hit' : '') + '"/>';
    });
    if (A.overlayMean) {
      var m = A.overlayMean;
      h += '<line x1="0" y1="0" x2="0" y2="-170" stroke="#facc15" stroke-width="0.8" stroke-dasharray="3 3"/>';
      h += '<circle cx="' + m.x.toFixed(1) + '" cy="' + m.y.toFixed(1) + '" r="' + m.r50.toFixed(1) + '" class="b-or50"/>' +
        '<circle cx="' + m.x.toFixed(1) + '" cy="' + m.y.toFixed(1) + '" r="4.5" class="b-omean"/>';
    }
    if (out) h += '<text x="' + (X0 + W - 4) + '" y="' + (Y0 + H - 5) + '" text-anchor="end" class="b-ov-lbl">+' + out + ' off view</text>';
    return h + '</svg>';
  }

  function regionCard(A) {
    var R = A.regions;
    function cell(k) {
      var r = R[k];
      var drift = r.meanSeg == null ? '–' : Math.abs(r.meanSeg) < 0.08 ? 'on line' :
        '<b class="b-arw">' + r.driftArrow + '</b> ' + U.fmt(Math.abs(r.meanSeg), 2) + ' seg ' + (r.meanSeg > 0 ? 'cw' : 'acw');
      var rad = r.radC == null ? '' : (Math.abs(r.radC) < 5 ? 'depth ok' : r0(Math.abs(r.radC)) + ' mm ' + (r.radC < 0 ? 'in' : 'out'));
      return '<div class="b-region ' + k + (r.sig || r.radSig ? ' flag' : '') + '"><b>' + (r.hitPct != null ? r0(r.hitPct) + '%' : '–') + '</b><span>' + U.esc(r.name) + '</span>' +
        '<small>' + drift + '</small>' + (rad ? '<small>' + rad + '</small>' : '') + '</div>';
    }
    return '<section class="b-card"><h3 class="b-h3">By board area</h3><div class="b-regions b-atw-regions">' + ATW_REGION_ORDER.map(cell).join('') +
      '<div class="b-region-c">' + U.pct(A.hitPct, 0) + '<small>all</small></div></div>' +
      '<p class="b-muted b-small">Top ' + regionNums(R.top) + ' · Right ' + regionNums(R.right) + ' · Bottom ' + regionNums(R.bottom) + ' · Left ' + regionNums(R.left) +
      '. Drift: average angle from each number’s centre line (cw = clockwise); depth vs your other numbers (in = towards the bull).</p>' +
      (A.patterns.length ? '<ul class="b-atw-pat">' + A.patterns.map(function (p) { return '<li>🧭 ' + U.esc(p.text) + '</li>'; }).join('') + '</ul>' : '') + '</section>';
  }

  function numberTable(A) {
    var rows = '';
    A.numbers.forEach(function (s) {
      var cls = A.worstKeys.indexOf(s.key) >= 0 ? 'worst' : A.bestKeys.indexOf(s.key) >= 0 ? 'best' : '';
      var drift;
      if (!s.n) drift = '<span class="b-muted">–</span>';
      else if (s.bull) drift = s.pos ? (s.bias < 3 ? 'centred' : '<b class="b-arw">' + arrowGlyph(s.meanDx, s.meanDy) + '</b> ' + r0(s.bias) + ' mm') : '<span class="b-muted">keypad</span>';
      else if (s.meanSeg == null) drift = '<span class="b-muted">' + (s.pos ? '–' : 'keypad') + '</span>';
      else if (Math.abs(s.meanSeg) < 0.08) drift = 'on line';
      else drift = '<span class="' + (s.weakSig || s.sig ? '' : 'b-muted') + '"><b class="b-arw">' + s.driftArrow + '</b> ' + U.fmt(Math.abs(s.meanSeg), 1) + (s.meanSeg > 0 ? ' cw' : ' acw') +
        '<small> →' + s.driftInto + ' ' + r0(s.driftIntoPct || 0) + '%</small></span>';
      var td = s.bull || !s.n ? '–' : r0(s.treblePct) + '/' + r0(s.doublePct);
      var open = atwView.open[s.key];
      rows += '<tr class="b-atw-row ' + cls + (s.n ? '' : ' none') + (open ? ' open' : '') + '" data-act="atw-row" data-key="' + s.key + '">' +
        '<td class="l"><span class="b-atw-sw" style="background:' + hitColor(s.n ? s.hitPct : null) + '"></span>' + U.esc(atwKeyShort(s.key)) + '</td>' +
        '<td>' + s.n + '</td><td>' + (s.n ? r0(s.hitPct) + '%' : '–') + '</td><td>' + (s.toHit != null ? U.fmt(s.toHit) : '–') + '</td>' +
        '<td class="l b-atw-drift">' + drift + '</td><td>' + td + '</td></tr>';
      if (open && s.n) {
        rows += '<tr class="b-atw-det"><td colspan="6"><b>' + U.esc(s.label) + '</b>: ' + s.hits + '/' + s.n + ' hit, ' + s.pos + ' marked on the board' + (s.est ? ', ' + s.est + ' keypad' : '') + '.<br>' +
          U.esc(driftText(s)) + (s.bull || s.sdSeg == null ? '' : ' · spread ±' + U.fmt(s.sdSeg, 2) + ' seg') + '.' +
          (s.bull ? '' : '<br>Neighbours: ' + s.ccwSeg + ' ' + r0(s.ccwPct || 0) + '% ↺ · ' + s.cwSeg + ' ' + r0(s.cwPct || 0) + '% ↻' + (radialText(s) ? '<br>' + U.esc(radialText(s)) : '')) +
          (s.bull && s.r50 != null ? '<br>50% of darts within ' + r0(s.r50) + ' mm of the centre.' : '') + '</td></tr>';
      }
    });
    return '<section class="b-card"><h3 class="b-h3">By number <small class="b-muted">tap a row for details</small></h3><div class="b-table-wrap"><table class="b-table b-atw-table"><thead><tr>' +
      '<th class="l">No.</th><th>Darts</th><th>Hit</th><th>To hit</th><th class="l">Drift</th><th>T/D %</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="b-muted b-small">To hit = average darts needed to clear the number. Drift = mean angle from the number’s centre line in segments (1 seg = 18°), cw = clockwise, with the neighbour it falls into. Arrows show the direction on the board. Hit % includes keypad darts; drift and T/D use board-marked darts only.</p></section>';
  }

  function tipsHtml(list) {
    return '<div class="b-tiplist">' + list.map(function (t) {
      return '<article class="b-tip ' + t.level + '"><div class="b-tip-head"><span class="b-tip-icon">' + t.icon + '</span><span class="b-tip-title">' + U.esc(t.title) + '</span><span class="b-tip-pri">' +
        (t.level === 'high' ? 'High' : t.level === 'med' ? 'Medium' : 'Low') + '</span></div><p class="b-tip-text">' + U.esc(t.text) + '</p>' +
        (t.drill ? '<div class="b-drill"><b>🏋️ Drill: ' + U.esc(t.drill.name) + '</b><span>' + U.esc(t.drill.text) + '</span></div>' : '') + '</article>';
    }).join('') + '</div>';
  }

  function atwHtml(A) {
    var html = '';
    if (!A.total) {
      return html + U.empty('🌍', 'No Around the World darts' + (A.period !== 'all' ? ' in this period' : ''),
        A.period !== 'all' ? 'Pick a longer period, or play a game.' : 'Play Around the World and tap the board where each dart lands to see your drift per number.',
        '<button class="b-btn primary" data-act="play">Play a game</button>');
    }
    var o = A.overall;
    var driftTxt = o.meanSeg == null ? '–' : Math.abs(o.meanSeg) < 0.08 ? 'on line' : U.fmt(Math.abs(o.meanSeg), 2) + ' seg ' + (o.meanSeg > 0 ? '↻ cw' : '↺ acw');
    html += '<section class="b-card"><h3 class="b-h3">Around the World <small class="b-muted">' + A.games + ' game' + (A.games === 1 ? '' : 's') + ' · ' + A.total + ' darts</small></h3>' +
      '<div class="b-mets">' +
      metric('Hit rate', U.pct(A.hitPct, 0), A.hits + ' of ' + A.total + ' darts') +
      metric('Darts per number', U.fmt(A.toHit), A.bestFinish ? 'best game ' + A.bestFinish + ' darts' : 'average to hit') +
      metric('Overall drift', driftTxt, o.angN ? (o.sig ? 'consistent' : 'not significant') + ' · ' + o.angN + ' darts' : 'needs board darts') +
      metric('Board-marked', String(A.positional), A.estimated ? A.estimated + ' keypad / Hit / Miss' : 'all darts marked') +
      '</div></section>';
    if (!A.enough) {
      html += '<div class="b-hint">Drift needs at least 20 darts marked on the board (you have ' + A.positional + '). Hit rates below already use all ' + A.total + ' darts.</div>';
    }
    // board graphic
    html += '<section class="b-card"><h3 class="b-h3">Hit rate &amp; drift per number</h3><div class="b-atw-boardwrap">' + atwBoardSvg(A) + '</div>' +
      '<div class="b-atw-legend"><span class="b-atw-grad"></span><span>≤20%</span><span>hit rate</span><span>≥90%</span></div>' +
      '<p class="b-muted b-small">Numbers inside = hit % · white arrows = consistent drift round the board (length ≈ 1.5× the drift). Outlined numbers: <span class="b-bad">worst 3</span> / <span class="b-ok">best 3</span>.</p>' +
      '<div class="b-atw-bw">' +
      (A.worst.length ? '<div><span class="b-muted b-small">Worst</span><span class="b-atw-pills">' + A.worst.map(function (s) { return '<span class="b-pill bad">' + U.esc(s.label) + ' <b>' + r0(s.hitPct) + '%</b>' + (s.toHit != null ? ' <small>' + U.fmt(s.toHit) + ' darts</small>' : '') + '</span>'; }).join('') + '</span></div>' : '') +
      (A.best.length ? '<div><span class="b-muted b-small">Best</span><span class="b-atw-pills">' + A.best.map(function (s) { return '<span class="b-pill good">' + U.esc(s.label) + ' <b>' + r0(s.hitPct) + '%</b>' + (s.toHit != null ? ' <small>' + U.fmt(s.toHit) + ' darts</small>' : '') + '</span>'; }).join('') + '</span></div>' : '') +
      '</div></section>';
    html += '<h3 class="b-section">Around the World coaching</h3>' + tipsHtml(A.tips);
    // rotated overlay
    if (A.overlay.length) {
      var m = A.overlayMean, mAng = m ? Math.atan2(m.x, -m.y) * 180 / Math.PI : 0, mR = m ? Math.sqrt(m.x * m.x + m.y * m.y) : 0;
      html += '<section class="b-card"><h3 class="b-h3">All numbers, target pointing up <small class="b-muted">' + A.overlay.length + ' darts</small></h3>' +
        '<div class="b-atw-ovwrap">' + overlaySvg(A) + '</div>' +
        '<div class="b-legend sm"><span><i class="b-lg-mean"></i>mean point</span><span><i class="b-lg-r50"></i>50% circle</span><span><i class="b-lg-hit"></i>hit</span><span><i class="b-lg-miss"></i>miss</span></div>' +
        '<p class="b-small b-atw-ovtxt">Every board-marked dart is rotated so the number you were on is at the top. Mean angle <b>' + (Math.abs(o.meanSeg || 0) < 0.08 ? 'on line' : U.fmt(Math.abs(o.meanSeg), 2) + ' seg ' + (o.meanSeg > 0 ? 'clockwise' : 'anticlockwise')) + '</b>' +
        (o.sdSeg != null ? ', spread ±' + U.fmt(o.sdSeg, 2) + ' seg' : '') + '; mean point ' + r0(mR) + ' mm from the bull' + (Math.abs(mAng) >= 1 ? ' at ' + U.fmt(Math.abs(mAng / 18), 2) + ' seg ' + (mAng > 0 ? 'cw' : 'acw') : '') +
        '; ' + r0(o.leavePct || 0) + '% leave the number.</p></section>';
    }
    html += regionCard(A);
    html += numberTable(A);
    return html;
  }

  /* compact per-number strip for one game (post-game detail). Returns an element or null. */
  function atwGameSummary(game, playerId) {
    if (!game || game.type !== 'atw') return null;
    var A = atwAnalyse(playerId, { game: game });
    if (!A.total) return null;
    var keys = A.numbers.filter(function (s) { return s.n; });
    var cells = keys.map(function (s) {
      var arrow = '';
      if (s.bull) { if (s.pos && s.bias >= 6) arrow = arrowGlyph(s.meanDx, s.meanDy); }
      else if (s.meanSeg != null && s.n >= 2 && Math.abs(s.meanSeg) >= 0.15) arrow = s.driftArrow;
      var cls = A.worstKeys.indexOf(s.key) >= 0 ? ' worst' : '';
      var hue = hitHue(s.hitPct).toFixed(0);
      return '<div class="b-gs-cell' + cls + '" style="background:hsla(' + hue + ',72%,37%,.32);border-color:hsla(' + hue + ',72%,45%,.85)" title="' + U.esc(s.label + ': ' + s.hits + '/' + s.n + ' · ' + driftText(s)) + '">' +
        '<b>' + U.esc(atwKeyShort(s.key)) + '</b><span>' + r0(s.hitPct) + '%</span><i>' + (arrow || '·') + '</i><small>' + s.n + 'd</small></div>';
    }).join('');
    var o = A.overall, line = [];
    if (A.worst.length) line.push('Toughest: ' + A.worst.map(function (s) { return s.label + ' (' + s.n + ' darts)'; }).join(', '));
    if (o.angN >= 6 && o.meanSeg != null) line.push(Math.abs(o.meanSeg) < 0.08 ? 'No overall drift' : 'Overall drift ' + U.fmt(Math.abs(o.meanSeg), 2) + ' seg ' + (o.meanSeg > 0 ? 'clockwise' : 'anticlockwise'));
    var flagged = ATW_REGION_ORDER.map(function (k) { return A.regions[k]; }).filter(function (r) { return r.weakSig && r.pos >= 6; });
    flagged.forEach(function (r) { line.push(r.name + ': ' + U.fmt(Math.abs(r.meanSeg), 2) + ' seg ' + (r.meanSeg > 0 ? 'cw' : 'acw') + ' (' + r.driftWord + ')'); });
    if (A.estimated) line.push(A.estimated + ' keypad darts: hit rate only');
    var wrap = document.createElement('div');
    wrap.className = 'card b-atw-gsum';
    wrap.innerHTML = '<div class="b-gs-head"><span class="b-dot" style="background:' + U.esc(U.pcolor(playerId)) + '"></span><b>' + U.esc(U.pname(playerId)) + '</b>' +
      '<span class="b-muted b-small">' + A.hits + '/' + A.total + ' hit · ' + U.pct(A.hitPct, 0) + '</span></div>' +
      '<div class="b-gs-strip">' + cells + '</div>' +
      '<p class="b-muted b-small b-gs-line">' + line.map(U.esc).join(' · ') + '</p>' +
      '<button type="button" class="b-link b-gs-more">Around the World analysis →</button>';
    var btn = wrap.querySelector('.b-gs-more');
    btn.addEventListener('click', function () { atwView.mode = 'atw'; U.go('tips', { playerId: playerId, mode: 'atw' }); });
    wrap.analysis = A;
    return wrap;
  }

  function playerSelectGrouped(selected, id) {
    var ps = U.players(), hs = ps.filter(function (p) { return !p.isBot; }), bs = ps.filter(function (p) { return p.isBot; }).sort(function (a, b) { return (a.botLevel || 0) - (b.botLevel || 0); });
    function opt(p) { return '<option value="' + U.esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + U.esc(p.name) + '</option>'; }
    return '<select class="b-select" id="' + (id || 'b-player') + '">' + hs.map(opt).join('') + (bs.length ? '<optgroup label="Bots">' + bs.map(opt).join('') + '</optgroup>' : '') + '</select>';
  }

  function dataCounts(pid) {
    var x = 0, a = 0;
    U.games(function (g) { return (g.playerIds || []).indexOf(pid) >= 0; }).forEach(function (g) {
      (g.turns || []).forEach(function (t) {
        if (t.playerId !== pid) return;
        (t.darts || []).forEach(function (d) { if (d && d.target) { if (g.type === 'atw') a++; else x++; } });
      });
    });
    return { x01: x, atw: a };
  }

  SD.tips = { analyse: analyse, describe: describe, regionOf: regionOf, minDarts: MIN_DARTS,
    atwAnalyse: atwAnalyse, atwGameSummary: atwGameSummary, atwHit: atwHit, atwRegions: ATW_REGIONS };

  if (SD.ui && SD.ui.register) {
    SD.ui.register('tips', { title: 'Coaching tips', tab: 'stats', render: renderTips });
  }
})();
