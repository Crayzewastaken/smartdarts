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
    var games = U.games(function (g) { return (g.playerIds || []).indexOf(pid) >= 0; });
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

  function tip(priority, title, text, drill, icon) { return { priority: priority, title: title, text: text, drill: DRILLS[drill], icon: icon || '🎯' }; }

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
    if (!pid || !U.player(pid)) pid = ps[0].id;
    U.lastPlayer = pid;

    function draw() {
      var A = analyse(pid);
      var html = '<div class="b-toolbar">' + U.playerSelect(pid, 'b-tips-player') + '</div>';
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
      html += '<section class="b-card"><h3 class="b-h3">Doubles by board area</h3>' + (A.doubles.att ? '<div class="b-regions">' + A.doubleRegions.map(function (r) {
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

    U.on(root, 'change', '#b-tips-player', function (e, t) { pid = t.value; U.lastPlayer = pid; draw(); });
    U.on(root, 'click', '[data-act="play"]', function () { U.go('home'); });
    draw();
  }

  SD.tips = { analyse: analyse, describe: describe, regionOf: regionOf, minDarts: MIN_DARTS };

  if (SD.ui && SD.ui.register) {
    SD.ui.register('tips', { title: 'Coaching tips', tab: 'stats', render: renderTips });
  }
})();
