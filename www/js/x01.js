/* SmartDarts — x01.js : X01 engine + game screen; shared game-screen widgets (keypad, confirm bar) */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var ui = SD.ui, h = ui.h, esc = ui.esc, B = SD.board;

  SD.games = SD.games || {};
  var finishCallbacks = {}; // gameId -> fn (not persisted)
  SD.games._finishCallbacks = finishCallbacks;

  /* =====================================================================
   * Shared widgets (also used by atw.js)
   * ===================================================================== */
  var W = SD.gameUI = {};

  /** Keypad: S/D/T toggle + 1..20 + 25/Bull (+ optional Miss). onDart(seg, mult) */
  W.keypad = function (container, onDart, opts) {
    opts = opts || {};
    var mult = 1;
    var wrap = h('div', { class: 'keypad' + (opts.compact ? ' compact' : '') });
    var mrow = h('div', { class: 'kp-mults' });
    var mbtns = [1, 2, 3].map(function (m) {
      var b = h('button', { class: 'kp-mult m' + m }, m === 1 ? 'Single' : m === 2 ? 'Double' : 'Treble');
      b.addEventListener('click', function () { setMult(mult === m ? 1 : m); });
      mrow.appendChild(b);
      return b;
    });
    var grid = h('div', { class: 'kp-grid' });
    for (var n = 1; n <= 20; n++) (function (n) {
      var b = h('button', { class: 'kp-num' }, String(n));
      b.addEventListener('click', function () { fire(n); });
      grid.appendChild(b);
    })(n);
    var bull = h('button', { class: 'kp-num kp-bull' }, '25 / Bull');
    bull.addEventListener('click', function () { fire(25); });
    var last = h('div', { class: 'kp-last' }, bull);
    if (opts.miss !== false) {
      var miss = h('button', { class: 'kp-num kp-miss' }, 'Miss');
      miss.addEventListener('click', function () { onDart(0, 0); setMult(1); });
      last.appendChild(miss);
    }
    wrap.appendChild(mrow); wrap.appendChild(grid); wrap.appendChild(last);
    container.appendChild(wrap);
    function setMult(m) {
      mult = m;
      mbtns.forEach(function (b, i) { b.classList.toggle('on', i + 1 === m && m !== 1 || (m === 1 && i === 0)); });
      wrap.setAttribute('data-mult', m);
      bull.textContent = m === 2 ? 'Bull (50)' : m === 3 ? '—' : '25 / Bull';
      bull.disabled = m === 3;
    }
    function fire(n) {
      if (n === 25 && mult === 3) return;
      onDart(n, n === 25 ? (mult === 2 ? 2 : 1) : mult);
      if (!opts.stickyMult) setMult(1);
    }
    setMult(1);
    return { el: wrap, setMult: setMult, destroy: function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); } };
  };

  /** Turn confirmation bar with auto-commit countdown. */
  W.confirmBar = function (host) {
    var bar = h('div', { class: 'confirm-bar' });
    var txt = h('div', { class: 'cb-text' });
    var undo = h('button', { class: 'btn btn-ghost cb-undo' }, 'Undo');
    var ok = h('button', { class: 'btn btn-primary cb-ok' }, 'Next ›');
    var prog = h('div', { class: 'cb-progress' });
    bar.appendChild(prog); bar.appendChild(txt); bar.appendChild(undo); bar.appendChild(ok);
    host.appendChild(bar);
    var timer = null, handlers = null;
    function hide() { clearTimeout(timer); timer = null; bar.classList.remove('show'); handlers = null; }
    undo.addEventListener('click', function () { var hd = handlers; hide(); if (hd && hd.onUndo) hd.onUndo(); });
    ok.addEventListener('click', function () { var hd = handlers; hide(); if (hd && hd.onCommit) hd.onCommit(); });
    return {
      show: function (html, kind, ms, hd) {
        handlers = hd;
        txt.innerHTML = html;
        undo.style.display = hd && hd.noUndo ? 'none' : '';
        bar.className = 'confirm-bar show ' + (kind || '');
        prog.style.transition = 'none'; prog.style.transform = 'scaleX(1)';
        void prog.offsetWidth;
        prog.style.transition = 'transform ' + ms + 'ms linear'; prog.style.transform = 'scaleX(0)';
        clearTimeout(timer);
        timer = setTimeout(function () { var x = handlers; hide(); if (x && x.onCommit) x.onCommit(); }, ms);
      },
      hide: hide,
      isShown: function () { return !!handlers; },
      flush: function () { if (handlers) { var x = handlers; hide(); if (x.onCommit) x.onCommit(); } }
    };
  };

  /** Size a board to fit min(width,height) of its area. Returns disconnect fn. */
  W.fitBoard = function (area, boardEl) {
    function fit() {
      if (boardEl.classList.contains('zoomed')) return; // zoomed boards size themselves
      var w = area.clientWidth, hh = area.clientHeight;
      var s = Math.max(120, Math.floor(Math.min(w, hh)));
      boardEl.style.width = s + 'px'; boardEl.style.height = s + 'px';
    }
    fit();
    var ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(fit); ro.observe(area); }
    else window.addEventListener('resize', fit);
    return function () { if (ro) ro.disconnect(); else window.removeEventListener('resize', fit); };
  };

  W.aimPicker = function (title, onPick) {
    var m;
    var body = h('div', { class: 'aim-picker' });
    W.keypad(body, function (seg, mult) { onPick(seg ? { seg: seg, mult: mult } : null); m.close(); }, { stickyMult: false, miss: false, compact: true });
    m = ui.modal({ title: title || 'What are you aiming at?', body: body, actions: [{ label: 'Cancel' }] });
  };

  W.dartSlots = function (darts, n) {
    var wrap = h('div', { class: 'dart-slots' });
    for (var i = 0; i < (n || 3); i++) {
      var d = darts[i];
      wrap.appendChild(h('div', { class: 'dart-slot' + (d ? ' filled' : '') + (d && d.mult === 3 ? ' t' : d && d.mult === 2 ? ' d' : '') + (d && !d.seg ? ' miss' : '') },
        d ? B.label(d.seg, d.mult).replace(/^S/, '') : '–'));
    }
    return wrap;
  };

  /* =====================================================================
   * X01 engine (pure)
   * ===================================================================== */
  var X = SD.x01 = {};

  function isDoubleDart(d) { return d.mult === 2; } // D1..D20 and BULL (seg 25, mult 2)

  /** Evaluate a (partial) turn. */
  X.evalTurn = function (remBefore, isIn, darts, settings) {
    var rem = remBefore, inNow = isIn, score = 0, bust = false, checkout = false, i;
    for (i = 0; i < darts.length; i++) {
      var d = darts[i], pts = d.points || 0;
      if (!inNow) {
        if (!settings.doubleIn || isDoubleDart(d)) inNow = true; else pts = 0;
      }
      var next = rem - pts;
      if (next < 0 || (settings.doubleOut && next === 1) || (next === 0 && settings.doubleOut && !isDoubleDart(d))) {
        bust = true; break;
      }
      rem = next; score += pts;
      if (rem === 0) { checkout = true; break; }
    }
    return {
      score: bust ? 0 : score, rawScore: score, bust: bust, checkout: checkout,
      remaining: bust ? remBefore : rem, isIn: bust ? isIn : inNow,
      ended: bust || checkout || darts.length >= 3, dartsUsed: Math.min(darts.length, bust || checkout ? i + 1 : darts.length)
    };
  };

  X.legsToWin = function (settings) { return Math.ceil((settings.legs || 1) / 2); };

  /** Full derived state of a game. */
  X.state = function (g) {
    var s = g.settings, n = g.playerIds.length;
    var leg = (g.legWinners || []).length + (g.finishedAt && (g.legWinners || []).length ? 0 : 1);
    var players = {};
    g.playerIds.forEach(function (id) {
      players[id] = { remaining: s.startScore, isIn: !s.doubleIn, legDarts: 0, darts: 0, points: 0, legsWon: 0 };
    });
    (g.legWinners || []).forEach(function (w) { if (players[w]) players[w].legsWon++; });
    var legTurns = 0;
    g.turns.forEach(function (t) {
      var p = players[t.playerId]; if (!p) return;
      p.darts += t.darts.length; p.points += t.bust ? 0 : t.score;
      if (t.leg === leg) {
        legTurns++;
        p.legDarts += t.darts.length;
        if (!t.bust) { p.remaining -= t.score; if (t.score > 0 || !s.doubleIn) p.isIn = true; }
        if (!t.bust && s.doubleIn && t.darts.some(isDoubleDart)) p.isIn = true;
      }
    });
    var starter = (leg - 1) % n;
    var idx = (starter + legTurns) % n;
    return { leg: leg, starterIdx: starter, currentIdx: idx, currentId: g.playerIds[idx], players: players, legsToWin: X.legsToWin(s) };
  };

  /** Apply a completed visit to the game (pure rules; shared by the game screen and SD.bots simulation).
   *  Returns {turn, ev, legWon, gameWon}. st = X.state(g) if already computed. */
  X.commitTurn = function (g, darts, st) {
    var S = g.settings;
    st = st || X.state(g);
    var pid = st.currentId, ps = st.players[pid];
    var ev = X.evalTurn(ps.remaining, ps.isIn, darts, S);
    var turn = {
      playerId: pid, leg: st.leg, set: 1, darts: darts.slice(0, ev.dartsUsed || darts.length),
      score: ev.score, bust: ev.bust, remainingBefore: ps.remaining, checkout: ev.checkout
    };
    g.turns.push(turn);
    g.pending = null;
    var gameWon = false;
    if (ev.checkout) {
      g.legWinners.push(pid);
      var won = g.legWinners.filter(function (w) { return w === pid; }).length;
      if (won >= X.legsToWin(S)) { g.finishedAt = Date.now(); g.winnerId = pid; gameWon = true; }
    }
    return { turn: turn, ev: ev, legWon: !!ev.checkout, gameWon: gameWon };
  };

  function oneDartFinish(rem) { return rem === 50 || (rem >= 2 && rem <= 40 && rem % 2 === 0); }

  /** Per-player summary for one game. */
  X.playerStats = function (g, pid) {
    var s = g.settings;
    var r = { darts: 0, points: 0, avg3: 0, first9: 0, attempts: 0, hits: 0, checkoutPct: 0, c180: 0, c140: 0, c100: 0, highestFinish: 0, highestScore: 0, legsWon: 0 };
    var f9pts = 0, f9darts = 0, legTurnIdx = {};
    g.turns.forEach(function (t) {
      if (t.playerId !== pid) return;
      var sc = t.bust ? 0 : t.score;
      r.darts += t.darts.length; r.points += sc;
      var k = t.leg; legTurnIdx[k] = (legTurnIdx[k] || 0) + 1;
      if (legTurnIdx[k] <= 3) { f9pts += sc; f9darts += t.darts.length; }
      if (sc === 180) r.c180++; else if (sc >= 140) r.c140++; else if (sc >= 100) r.c100++;
      if (sc > r.highestScore) r.highestScore = sc;
      if (t.checkout && sc > r.highestFinish) r.highestFinish = sc;
      // checkout attempts: darts thrown at a one-dart finish
      var rem = t.remainingBefore;
      for (var i = 0; i < t.darts.length; i++) {
        if (s.doubleOut ? oneDartFinish(rem) : rem <= 60) {
          r.attempts++;
          if (t.checkout && i === t.darts.length - 1) r.hits++;
        }
        rem -= t.darts[i].points || 0;
        if (rem <= 1) break;
      }
    });
    (g.legWinners || []).forEach(function (w) { if (w === pid) r.legsWon++; });
    r.avg3 = r.darts ? r.points / r.darts * 3 : 0;
    r.first9 = f9darts ? f9pts / f9darts * 3 : 0;
    r.checkoutPct = r.attempts ? r.hits / r.attempts * 100 : 0;
    return r;
  };

  function setupAim(rem) {
    var prefs = [32, 40, 16, 24, 36, 20, 8, 12, 28, 4, 10, 18, 2, 6, 14, 22, 26, 30, 34, 38];
    for (var i = 0; i < prefs.length; i++) {
      var s = rem - prefs[i];
      if (s >= 1 && s <= 20) return { seg: s, mult: 1 };
    }
    return null;
  }

  X.defaultAim = function (rem, dartsLeft, settings, isIn, scoringAim) {
    if (settings.doubleIn && !isIn) return { seg: 20, mult: 2 };
    var co = B.checkout(rem, dartsLeft, settings.doubleOut);
    if (co && rem <= 170) return B.parse(co[0]);
    if (rem <= 60) { var sa = setupAim(rem); if (sa) return sa; }
    return scoringAim || { seg: 20, mult: 3 };
  };

  /* =====================================================================
   * Public game API
   * ===================================================================== */
  SD.games.startX01 = function (o) {
    o = o || {};
    var st = Object.assign({ startScore: 501, doubleOut: true, doubleIn: false, legs: 1 }, o.settings || {});
    var g = {
      type: 'x01', startedAt: Date.now(), finishedAt: null, playerIds: (o.playerIds || []).slice(0, 4),
      winnerId: null, settings: st, turns: [], legWinners: [], pending: null
    };
    if (o.tournamentId) g.tournamentId = o.tournamentId;
    if (o.matchId) g.matchId = o.matchId;
    g = SD.store.saveGame(g);
    if (typeof o.onFinish === 'function') finishCallbacks[g.id] = o.onFinish;
    var cur = ui.current();
    ui.go('x01', { id: g.id }, { replace: !!(cur && /-setup$/.test(cur.name)) });
    return g;
  };

  SD.games.resume = function (id) {
    var g = SD.store.game(id);
    if (!g) return;
    ui.go(g.type === 'atw' ? 'atw' : 'x01', { id: id });
  };

  SD.games.finish = function (g) {
    // called after the end-of-game summary is dismissed
    var cb = finishCallbacks[g.id];
    delete finishCallbacks[g.id];
    if (cb) { try { cb(g); } catch (e) { console.error(e); } }
    if (g.tournamentId) ui.go('tournament', { id: g.tournamentId }, { replace: true });
    else ui.go('game-detail', { id: g.id }, { replace: true });
  };

  /* =====================================================================
   * X01 setup screen
   * ===================================================================== */
  function seg(label, options, value, onChange) {
    var wrap = h('div', { class: 'field' }, h('div', { class: 'field-label' }, label));
    var row = h('div', { class: 'segmented' });
    options.forEach(function (o) {
      var b = h('button', { class: 'seg' + (o.value === value ? ' on' : '') }, o.label);
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(row.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on'); onChange(o.value);
      });
      row.appendChild(b);
    });
    wrap.appendChild(row);
    return wrap;
  }
  function toggle(label, sub, value, onChange) {
    var sw = h('button', { class: 'switch' + (value ? ' on' : ''), role: 'switch' }, h('span', { class: 'knob' }));
    sw.addEventListener('click', function () { value = !value; sw.classList.toggle('on', value); onChange(value); });
    return h('div', { class: 'field field-row' }, h('div', null, h('div', { class: 'field-label' }, label), sub ? h('div', { class: 'muted small' }, sub) : null), sw);
  }
  W.seg = seg; W.toggle = toggle;

  /* ---------- match length: "Best of N" (odd 1–21) or "First to K" (1–11); stored as legs = best-of N ---------- */
  var LEGS_MAX = 21;
  function normLegs(n) {
    n = Math.round(+n || 1);
    if (n < 1) n = 1;
    if (n % 2 === 0) n += 1;
    return Math.min(LEGS_MAX, n);
  }
  W.normLegs = normLegs;
  /** Text for a match length. short: 'Bo7' / 'FT4' / '1 leg'; long: 'Best of 7' / 'First to 4' / '1 leg'. */
  W.legsText = function (legs, mode, short) {
    legs = normLegs(legs);
    var k = (legs + 1) / 2;
    if (legs === 1) return '1 leg';
    if (mode === 'ft') return short ? 'FT' + k : 'First to ' + k;
    return short ? 'Bo' + legs : 'Best of ' + legs;
  };
  /** Mode toggle + −/+ stepper. opts {legs, mode:'bo'|'ft', disabled, onChange(legs, mode)} → {el, set(legs, mode), get()} */
  W.legsControl = function (opts) {
    opts = opts || {};
    var legs = normLegs(opts.legs), mode = opts.mode === 'ft' ? 'ft' : 'bo';
    var el = h('div', { class: 'legs-ctl' + (opts.disabled ? ' disabled' : '') });
    var modeRow = h('div', { class: 'segmented lc-mode', role: 'radiogroup' });
    var bBo = h('button', { type: 'button', class: 'seg', role: 'radio' }, 'Best of');
    var bFt = h('button', { type: 'button', class: 'seg', role: 'radio' }, 'First to');
    modeRow.appendChild(bBo); modeRow.appendChild(bFt);
    var minus = h('button', { type: 'button', class: 'lc-btn', 'aria-label': 'Fewer legs' }, '−');
    var plus = h('button', { type: 'button', class: 'lc-btn', 'aria-label': 'More legs' }, '+');
    var num = h('b', { class: 'lc-num' }), sub = h('small', { class: 'lc-sub' });
    var step = h('div', { class: 'lc-step' }, minus, h('div', { class: 'lc-val', 'aria-live': 'polite' }, num, sub), plus);
    el.appendChild(modeRow); el.appendChild(step);
    function paint() {
      var k = (legs + 1) / 2;
      bBo.classList.toggle('on', mode === 'bo'); bFt.classList.toggle('on', mode === 'ft');
      bBo.setAttribute('aria-checked', String(mode === 'bo')); bFt.setAttribute('aria-checked', String(mode === 'ft'));
      num.textContent = String(mode === 'ft' ? k : legs);
      sub.textContent = mode === 'ft' ? (k === 1 ? '1 leg' : 'best of ' + legs) : (legs === 1 ? '1 leg' : 'first to ' + k);
      minus.disabled = !!opts.disabled || legs <= 1;
      plus.disabled = !!opts.disabled || legs >= LEGS_MAX;
      bBo.disabled = bFt.disabled = !!opts.disabled;
    }
    function change() { paint(); if (opts.onChange) opts.onChange(legs, mode); }
    bBo.addEventListener('click', function () { if (mode !== 'bo') { mode = 'bo'; change(); } });
    bFt.addEventListener('click', function () { if (mode !== 'ft') { mode = 'ft'; change(); } });
    minus.addEventListener('click', function () { if (legs > 1) { legs -= 2; change(); } });
    plus.addEventListener('click', function () { if (legs < LEGS_MAX) { legs += 2; change(); } });
    paint();
    return {
      el: el,
      set: function (l, m) { legs = normLegs(l); mode = m === 'ft' ? 'ft' : 'bo'; paint(); },
      get: function () { return { legs: legs, mode: mode }; }
    };
  };

  W.playerSelector = function (selected, max, onChange, opts) {
    opts = opts || {};
    var wrap = h('div', { class: 'field' });
    function draw() {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { class: 'field-label' }, 'Players', h('span', { class: 'muted small' }, '  ' + selected.length + '/' + max)));
      var chips = h('div', { class: 'player-chips' });
      selected.forEach(function (id, i) {
        var p = SD.store.player(id); if (!p) return;
        var c = h('div', { class: 'pchip' + (p.isBot ? ' bot' : '') }, h('span', { class: 'pchip-n' }, String(i + 1)), ui.avatar(p, 'sm'), h('span', null, p.name));
        var x = h('button', { class: 'pchip-x', 'aria-label': 'Remove' }, '×');
        x.addEventListener('click', function () { selected.splice(i, 1); onChange(selected); draw(); });
        c.appendChild(x);
        chips.appendChild(c);
      });
      var add = h('button', { class: 'btn btn-ghost btn-sm' }, selected.length ? 'Change' : '+ Add players');
      add.addEventListener('click', function () {
        ui.pickPlayers({ min: 1, max: max, selected: selected, botMode: opts.botMode || 'x01' }).then(function (ids) {
          if (!ids) return;
          selected.length = 0; ids.forEach(function (i) { selected.push(i); });
          onChange(selected); draw();
        });
      });
      chips.appendChild(add);
      wrap.appendChild(chips);
    }
    draw();
    return wrap;
  };

  ui.register('x01-setup', {
    title: 'X01 setup', tab: 'play',
    render: function (el) {
      var stg = SD.store.settings();
      var cfg = Object.assign({ startScore: 501, doubleOut: true, doubleIn: false, legs: 1 }, stg.lastX01 || {});
      var selected = (stg.lastPlayers || []).filter(function (id) { return SD.store.player(id); }).slice(0, 4);
      var card = h('div', { class: 'card' });
      card.appendChild(W.playerSelector(selected, 4, function () {}));
      card.appendChild(seg('Start score', [{ label: '301', value: 301 }, { label: '501', value: 501 }, { label: '701', value: 701 }], cfg.startScore, function (v) { cfg.startScore = v; }));
      cfg.legs = normLegs(cfg.legs); if (cfg.legsMode !== 'ft') cfg.legsMode = 'bo';
      card.appendChild(h('div', { class: 'field' }, h('div', { class: 'field-label' }, 'Match length'),
        W.legsControl({ legs: cfg.legs, mode: cfg.legsMode, onChange: function (l, m) { cfg.legs = l; cfg.legsMode = m; } }).el));
      card.appendChild(toggle('Double out', 'Finish on a double or bull', cfg.doubleOut, function (v) { cfg.doubleOut = v; }));
      card.appendChild(toggle('Double in', 'Scoring starts with a double', cfg.doubleIn, function (v) { cfg.doubleIn = v; }));
      el.appendChild(card);
      var start = h('button', { class: 'btn btn-primary btn-lg btn-block' }, 'Start game');
      start.addEventListener('click', function () {
        if (!selected.length) { ui.toast('Add at least one player'); return; }
        SD.store.saveSettings({ lastX01: cfg, lastPlayers: selected.slice() });
        SD.games.startX01({ playerIds: selected.slice(), settings: Object.assign({}, cfg) });
      });
      el.appendChild(h('div', { class: 'sticky-cta' }, start));
    }
  });

  /* =====================================================================
   * X01 game screen
   * ===================================================================== */
  ui.register('x01', {
    title: 'X01', tab: 'play', hideTabs: true,
    render: function (el, params) {
      var g = SD.store.game(params.id);
      if (!g) { el.appendChild(h('div', { class: 'empty' }, h('h3', null, 'Game not found'))); return; }
      if (g.finishedAt) { ui.go('game-detail', { id: g.id }, { replace: true }); return; }
      return x01Screen(el, g);
    },
    onLeave: function () { ui.toast('Game saved — resume it from Home'); }
  });

  function x01Screen(el, g) {
    var S = g.settings;
    var players = g.playerIds.map(function (id) { return SD.store.player(id) || { id: id, name: '?', color: '#64748b' }; });
    var pmap = {}; players.forEach(function (p) { pmap[p.id] = p; });
    var cur = g.pending && g.pending.darts ? g.pending : null; // {playerId, darts}
    var locked = false, aimOverride = null, scoringAim = {};
    var mode = SD.store.settings().inputMode === 'keypad' ? 'keypad' : 'board';
    var confirmDelay = SD.store.settings().confirmDelay || 1600;
    var finished = false;
    var hasBots = !!SD.bots && players.some(function (p) { return p.isBot; });
    var allBots = hasBots && players.every(function (p) { return p.isBot; });
    var botTimer = null, builtMode = null;
    function isBotId(id) { return !!(hasBots && pmap[id] && pmap[id].isBot); }
    function botTurn() { return !finished && isBotId(curPlayerId()); }
    function effMode() { return hasBots && (allBots || botTurn()) ? 'board' : mode; }

    ui.setTitle(S.startScore + (S.doubleOut ? ' · Double out' : ' · Single out') + (S.legs > 1 ? ' · ' + W.legsText(S.legs, S.legsMode, true) : ''));
    el.classList.add('game-page');

    var scoreboard = h('div', { class: 'scoreboard n' + players.length });
    var turnRow = h('div', { class: 'turn-row' });
    var infoRow = h('div', { class: 'info-row' });
    var inputArea = h('div', { class: 'input-area' });
    var actions = h('div', { class: 'game-actions' });
    el.appendChild(scoreboard); el.appendChild(turnRow); el.appendChild(infoRow); el.appendChild(inputArea); el.appendChild(actions);

    var missBtn = h('button', { class: 'btn btn-ghost act' }, 'Miss');
    var undoBtn = h('button', { class: 'btn btn-ghost act', html: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Undo</span>' });
    var modeBtn = h('button', { class: 'btn btn-ghost act input-mode-btn' });
    actions.appendChild(missBtn); actions.appendChild(undoBtn); actions.appendChild(modeBtn);
    var skipBtn = null;
    if (allBots) {
      skipBtn = h('button', { class: 'btn btn-primary act skip-btn' }, 'Skip to end');
      actions.innerHTML = ''; actions.appendChild(skipBtn);
      skipBtn.addEventListener('click', skipToEnd);
    }
    if (hasBots) ui.setActions(SD.bots.speedButton());
    var cbar = W.confirmBar(el);

    var board = null, keypad = null, unfit = null;
    function buildInput() {
      if (board) { board.destroy(); board = null; }
      if (keypad) { keypad.destroy(); keypad = null; }
      if (unfit) { unfit(); unfit = null; }
      inputArea.innerHTML = '';
      builtMode = effMode();
      inputArea.className = 'input-area mode-' + builtMode;
      if (builtMode === 'board') {
        board = B.render(inputArea, { onDart: function (d) { addDart(d); }, showMarks: true });
        unfit = W.fitBoard(inputArea, board.el);
        missBtn.style.display = '';
      } else {
        keypad = W.keypad(inputArea, function (seg, mult) { addKeyDart(seg, mult); });
        missBtn.style.display = 'none';
      }
      modeBtn.innerHTML = mode === 'board'
        ? '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="3" y="3" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><rect x="14" y="3" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><rect x="3" y="14" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><rect x="14" y="14" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/></svg><span>Keypad</span>'
        : '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/></svg><span>Board</span>';
      redrawMarks();
      update();
    }
    modeBtn.addEventListener('click', function () {
      mode = mode === 'board' ? 'keypad' : 'board';
      SD.store.saveSettings({ inputMode: mode });
      buildInput();
    });
    missBtn.addEventListener('click', function () {
      var aim = currentAim();
      var p = B.estimatedPoint(0, 0, aim);
      addDart({ x: p.x, y: p.y, seg: 0, mult: 0, points: 0, estimated: true });
    });
    undoBtn.addEventListener('click', undo);

    function addKeyDart(seg, mult) {
      var aim = currentAim();
      var p = B.estimatedPoint(seg, mult, aim);
      var pts = seg === 25 ? (mult === 2 ? 50 : 25) : seg * mult;
      addDart({ x: p.x, y: p.y, seg: seg, mult: seg ? mult : 0, points: pts, estimated: true });
    }

    function state() { return X.state(g); }
    function curPlayerId() { return state().currentId; }
    function curDarts() { var st = state(); return cur && cur.playerId === st.currentId ? cur.darts : []; }

    function currentAim() {
      var st = state(), pid = st.currentId, ps = st.players[pid];
      var darts = curDarts();
      var ev = X.evalTurn(ps.remaining, ps.isIn, darts, S);
      if (isBotId(pid)) return SD.bots.x01Aim(ev.remaining, 3 - darts.length, S, ev.isIn);
      if (aimOverride) return aimOverride;
      return X.defaultAim(ev.remaining, 3 - darts.length, S, ev.isIn, scoringAim[pid]);
    }

    function addDart(d, fromBot) {
      if (locked || finished) return;
      if (!fromBot && botTurn()) return;   // no human input while a bot throws
      var st = state(), pid = st.currentId;
      if (!cur || cur.playerId !== pid) cur = { playerId: pid, darts: [] };
      if (cur.darts.length >= 3) return;
      var aim = currentAim();
      d.target = aim ? { seg: aim.seg, mult: aim.mult } : null;
      cur.darts.push(d);
      aimOverride = null;
      if (board) board.addMark(d.x, d.y, cur.darts.length);
      g.pending = { playerId: cur.playerId, darts: cur.darts };
      var ps = st.players[pid];
      var ev = X.evalTurn(ps.remaining, ps.isIn, cur.darts, S);
      if (ev.ended) {
        locked = true;
        SD.store.saveGame(g);
        update();
        showEnded(pid, ps, ev);
      } else {
        SD.store.saveGame(g);
        update();
      }
    }
    function showEnded(pid, ps, ev) {
      var name = esc(pmap[pid].name), bot = isBotId(pid);
      var ms = bot ? SD.bots.commitDelay() : confirmDelay;
      var hd = bot ? { onCommit: commit, noUndo: true } : { onCommit: commit, onUndo: undo };
      if (ev.bust) cbar.show('<b class="bust">BUST</b> <span class="muted">' + name + ' · ' + ps.remaining + '</span>', 'bust', ms, hd);
      else if (ev.checkout) cbar.show('<b class="win">Checkout ' + ev.score + '</b> <span class="muted">' + name + '</span>', 'checkout', ms, hd);
      else cbar.show('<b>' + ev.score + '</b> <span class="muted">' + name + ' · ' + ev.remaining + ' left</span>', '', ms, hd);
    }

    /* ---- bots: throw one dart at a time with SD.bots.speed() between darts ---- */
    function scheduleBot() {
      if (botTimer || !botTurn() || locked) return;
      botTimer = setTimeout(botStep, SD.bots.speed());
    }
    function botStep() {
      botTimer = null;
      if (!botTurn() || locked) return;
      var st = state(), pid = st.currentId, ps = st.players[pid];
      var darts = curDarts();
      var ev = X.evalTurn(ps.remaining, ps.isIn, darts, S);
      if (ev.ended) return;
      var aim = SD.bots.x01Aim(ev.remaining, 3 - darts.length, S, ev.isIn);
      addDart(SD.bots.throwAt(pmap[pid].botLevel, aim), true);
    }
    function stopBot() { clearTimeout(botTimer); botTimer = null; }
    function skipToEnd() {
      if (finished) return;
      stopBot(); cbar.hide(); locked = true;
      g.pending = cur && cur.darts.length ? { playerId: cur.playerId, darts: cur.darts } : null;
      cur = null;
      SD.bots.playOutX01(g);
      finishGame(g.winnerId);
    }
    function finishGame(pid) {
      finished = true; locked = false; cur = null; g.pending = null;
      SD.store.saveGame(g);
      SD.store.emit('gameFinished', g);
      var p = pmap[pid] || { name: '?' };
      var lad = SD.bots ? SD.bots.afterGame(g, 'x01') : [];
      var won = g.legWinners.filter(function (w) { return w === pid; }).length;
      ui.flash('GAME SHOT', p.name + ' wins' + (S.legs > 1 ? ' ' + won + '–' + maxOther(pid) : ''), 'gameshot');
      if (board) board.clearMarks();
      update();
      setTimeout(function () { showSummary(g, players, lad); }, 1700);
    }

    function commit() {
      if (!cur || finished) { locked = false; return; }
      var st = state(), pid = cur.playerId;
      var res = X.commitTurn(g, cur.darts, st), ev = res.ev, turn = res.turn;
      cur = null; g.pending = null; locked = false; aimOverride = null;
      if (board) board.clearMarks();
      var p = pmap[pid];
      if (ev.checkout) {
        if (res.gameWon) { finishGame(pid); return; }
        SD.store.saveGame(g);
        var ns = state();
        ui.flash('GAME SHOT', 'Leg to ' + p.name + ' · ' + (pmap[ns.currentId] || {}).name + ' throws first', 'gameshot');
      } else {
        SD.store.saveGame(g);
        if (turn.score === 180) ui.flash('180', p.name, 'max');
        else if (turn.score >= 100) ui.flash(String(turn.score), 'TON' + (turn.score >= 140 ? ' FORTY+' : '') + ' · ' + p.name, 'ton');
      }
      update();
    }
    function maxOther(pid) {
      var m = 0;
      g.playerIds.forEach(function (id) { if (id !== pid) m = Math.max(m, g.legWinners.filter(function (w) { return w === id; }).length); });
      return m;
    }

    function lastHumanTurnIdx() {
      for (var k = g.turns.length - 1; k >= 0; k--) if (!isBotId(g.turns[k].playerId)) return k;
      return -1;
    }
    function undo() {
      if (finished) return;
      if (botTurn()) { ui.toast('Wait for the bot to finish its visit'); return; }
      if (hasBots && !(cur && cur.darts.length) && lastHumanTurnIdx() < 0) { ui.toast('Nothing to undo'); return; }
      stopBot();
      cbar.hide();
      locked = false;
      aimOverride = null;
      if (cur && cur.darts.length) {
        cur.darts.pop();
        if (!cur.darts.length) cur = null;
      } else if (g.turns.length) {
        // roll back any bot visits since the last human dart
        var hk = hasBots ? lastHumanTurnIdx() : g.turns.length - 1;
        while (g.turns.length - 1 > hk) { var bt = g.turns.pop(); if (bt.checkout && g.legWinners.length) g.legWinners.pop(); }
        var t = g.turns.pop();
        if (t.checkout && g.legWinners.length) g.legWinners.pop();
        var ds = t.darts.slice(0, -1);
        cur = ds.length ? { playerId: t.playerId, darts: ds } : null;
      } else { ui.toast('Nothing to undo'); return; }
      g.pending = cur ? { playerId: cur.playerId, darts: cur.darts } : null;
      SD.store.saveGame(g);
      redrawMarks();
      update();
    }

    function redrawMarks() {
      if (!board) return;
      board.clearMarks();
      curDarts().forEach(function (d, i) { board.addMark(d.x, d.y, i + 1); });
    }

    function update() {
      if (effMode() !== builtMode) { buildInput(); return; }
      var st = state(), pid = st.currentId, ps = st.players[pid];
      var darts = curDarts();
      var bt = botTurn();
      el.classList.toggle('bot-turn', bt);
      var ev = X.evalTurn(ps.remaining, ps.isIn, darts, S);
      // scoreboard
      scoreboard.innerHTML = '';
      players.forEach(function (p) {
        var s = st.players[p.id];
        var active = p.id === pid && !finished;
        var rem = active ? ev.remaining : s.remaining;
        var dartsThrown = s.darts + (active ? darts.length : 0);
        var pts = s.points + (active ? ev.score : 0);
        var avg = dartsThrown ? (pts / dartsThrown * 3) : 0;
        var legs = '';
        if (S.legs > 1 && st.legsToWin > (players.length > 2 ? 3 : 5)) {
          // long matches: a compact counter instead of a row of dots
          legs = '<div class="legs legs-num" title="Legs won (first to ' + st.legsToWin + ')"><b>' + s.legsWon + '</b>/' + st.legsToWin + '</div>';
        } else if (S.legs > 1) {
          legs = '<div class="legs">';
          for (var i = 0; i < st.legsToWin; i++) legs += '<i class="' + (i < s.legsWon ? 'on' : '') + '"></i>';
          legs += '</div>';
        }
        var starter = g.playerIds[st.starterIdx] === p.id;
        var card = h('div', { class: 'pcard' + (active ? ' active' : '') + (p.isBot ? ' is-bot' : ''), style: { '--pc': p.color || '#22c55e' },
          html: '<div class="pc-top"><span class="pc-name">' + esc(p.isBot && SD.bots ? SD.bots.shortName(p) : p.name) + '</span>' + (p.isBot ? '<span class="pc-bot" title="Bot level ' + p.botLevel + '">L' + p.botLevel + '</span>' : '') + (starter ? '<span class="pc-start" title="Threw first this leg">1st</span>' : '') + legs + '</div>' +
            '<div class="pc-rem">' + rem + '</div>' +
            '<div class="pc-meta"><span>Avg <b>' + avg.toFixed(1) + '</b></span><span>Darts <b>' + (s.legDarts + (active ? darts.length : 0)) + '</b></span>' +
            (S.doubleIn && !(active ? ev.isIn : s.isIn) ? '<span class="pc-in">not in</span>' : '') + '</div>' });
        scoreboard.appendChild(card);
      });
      // turn row
      turnRow.innerHTML = '';
      turnRow.appendChild(W.dartSlots(darts, 3));
      var tt = h('div', { class: 'turn-total' + (ev.bust ? ' bust' : '') }, ev.bust ? 'BUST' : String(ev.score));
      turnRow.appendChild(tt);
      // info row: aim chip + checkout suggestion
      infoRow.innerHTML = '';
      var aim = currentAim();
      var dartsLeft = 3 - darts.length;
      var chip = h('button', { class: 'aim-chip' + (aimOverride && !bt ? ' custom' : '') + (bt ? ' bot' : ''), disabled: bt }, h('span', { class: 'muted' }, bt ? pmap[pid].name.replace(/ \(L\d+\)$/, '') + ' aims ' : 'Aiming '), h('b', null, aim ? B.label(aim.seg, aim.mult) : '—'), h('span', { class: 'chev' }, '▾'));
      chip.addEventListener('click', function () {
        if (locked || botTurn()) return;
        W.aimPicker('What are you aiming at?', function (a) {
          if (!a) return;
          var co = B.checkout(ev.remaining, dartsLeft, S.doubleOut);
          if (!co || ev.remaining > 170) scoringAim[pid] = a;
          aimOverride = a;
          update();
        });
      });
      infoRow.appendChild(chip);
      var co = !ev.bust && ev.remaining > 0 && dartsLeft > 0 && ev.isIn ? B.checkout(ev.remaining, dartsLeft, S.doubleOut) : null;
      if (co) infoRow.appendChild(h('div', { class: 'checkout' }, co.map(function (c) { return h('span', { class: 'co-dart' }, c); })));
      else if (ev.isIn && ev.remaining <= 170 && ev.remaining > 1 && S.doubleOut && !ev.ended) infoRow.appendChild(h('div', { class: 'checkout none muted small' }, 'No ' + dartsLeft + '-dart finish'));
      if (board) board.setTarget(aim ? aim.seg : null, aim ? aim.mult : null);
      if (board) board.setEnabled(!locked && !finished && !bt);
      undoBtn.disabled = finished || bt || (!g.turns.length && !darts.length) || (hasBots && !darts.length && lastHumanTurnIdx() < 0);
      missBtn.disabled = locked || finished || bt;
      modeBtn.disabled = hasBots && (bt || allBots);
      if (skipBtn) skipBtn.disabled = finished;
      if (hasBots && !finished) scheduleBot();
    }

    buildInput();
    // resumed with a complete visit that was never committed (app closed during the confirm bar)
    (function () {
      if (!cur || !cur.darts.length || finished) return;
      var st = state(), ps = st.players[st.currentId];
      if (cur.playerId !== st.currentId) return;
      var ev = X.evalTurn(ps.remaining, ps.isIn, cur.darts, S);
      if (ev.ended) { locked = true; update(); showEnded(cur.playerId, ps, ev); }
    })();

    // keep game saved if the page is hidden
    function onHide() { if (document.visibilityState === 'hidden' && !finished) { cbar.flush(); SD.store.saveGame(g); } }
    document.addEventListener('visibilitychange', onHide);
    return function () {
      stopBot();
      document.removeEventListener('visibilitychange', onHide);
      if (cbar.isShown()) cbar.flush();
      stopBot();
      if (board) board.destroy();
      if (unfit) unfit();
    };
  }

  /* =====================================================================
   * End-of-game summary
   * ===================================================================== */
  function showSummary(g, players, ladder) {
    if (ui.hideFlash) ui.hideFlash();
    var winner = players.filter(function (p) { return p.id === g.winnerId; })[0];
    var rows = [
      ['Legs', function (s) { return s.legsWon; }],
      ['3-dart avg', function (s) { return s.avg3.toFixed(1); }],
      ['First 9 avg', function (s) { return s.first9.toFixed(1); }],
      ['Checkout %', function (s) { return s.attempts ? s.checkoutPct.toFixed(0) + '% (' + s.hits + '/' + s.attempts + ')' : '–'; }],
      ['180s', function (s) { return s.c180; }],
      ['140+', function (s) { return s.c140; }],
      ['100+', function (s) { return s.c100; }],
      ['Highest finish', function (s) { return s.highestFinish || '–'; }],
      ['Highest score', function (s) { return s.highestScore; }],
      ['Darts', function (s) { return s.darts; }]
    ];
    var stats = players.map(function (p) { return X.playerStats(g, p.id); });
    var html = '<div class="summary-win"><div class="trophy"><svg viewBox="0 0 24 24" width="34" height="34"><path d="M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div><div class="muted small">Winner</div><div class="summary-name">' + esc(winner ? winner.name : '?') + '</div></div></div>';
    html += '<div class="table-wrap"><table class="stat-table"><thead><tr><th></th>' + players.map(function (p) { return '<th><span class="dot" style="background:' + esc(p.color) + '"></span>' + esc(p.name) + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr><td>' + r[0] + '</td>' + stats.map(function (s) { return '<td>' + r[1](s) + '</td>'; }).join('') + '</tr>';
    });
    html += '</tbody></table></div>';
    var done = false;
    function fin() { if (done) return; done = true; SD.games.finish(g); }
    var body = h('div', { html: html });
    var banner = SD.bots && SD.bots.ladderBanner(ladder);
    if (banner) body.insertBefore(banner, body.firstChild);
    var acts = [{ label: g.tournamentId ? 'Back to tournament' : 'Continue', primary: true, onClick: fin }];
    var next = SD.bots && SD.bots.nextLevelAction(ladder, g, 'x01', fin);
    if (next) acts.unshift(next);
    ui.modal({
      title: 'Game over', body: body, className: 'summary-modal',
      actions: acts,
      onClose: fin, dismissible: false
    });
  }
  SD.games.showSummary = showSummary;
})();
