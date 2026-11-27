/* SmartDarts — bobs27.js (Agent B): Bob's 27 doubles practice game — engine, setup, game screen, summary, detail.
 * Rules: start on 27. Rounds D1..D20 (+ Bull if includeBull). 3 darts per round at that double; each hit adds the
 * double's value (D5 = 10, Bull = 50). No hit in a round subtracts the double's value. Score ≤ 0 → out
 * (unless allowNegative). Highest final score wins; survivors rank above players who went out.
 * Game: { type:'bobs27', settings:{includeBull, allowNegative}, turns:[{playerId, round, darts, score(delta), remainingBefore}],
 *         bobs27: { [pid]: { score, out, outRound, hits, darts } } }   Darts carry target {seg:n, mult:2} (bull {seg:25, mult:2}).
 */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  if (!SD.ui || !SD.store || !SD.board) return;
  var ui = SD.ui, h = ui.h, esc = ui.esc, B = SD.board;
  SD.games = SD.games || {};
  var START = 27;

  var K = SD.bobs27 = {};
  K.START = START;
  K.defaults = function (s) { return Object.assign({ includeBull: true, allowNegative: false }, s || {}); };
  /** sequence of round targets: 1..20 then 25 (bull) */
  K.rounds = function (settings) {
    var r = [];
    for (var i = 1; i <= 20; i++) r.push(i);
    if (!settings || settings.includeBull !== false) r.push(25);
    return r;
  };
  K.value = function (seg) { return seg === 25 ? 50 : seg * 2; };
  K.target = function (seg) { return { seg: seg, mult: 2 }; };
  K.label = function (seg) { return seg === 25 ? 'Bull' : 'D' + seg; };
  K.short = function (seg) { return seg === 25 ? 'B' : String(seg); };
  K.isHit = function (d, seg) { return !!d && d.seg === seg && d.mult === 2; };
  /** evaluate a (partial) round */
  K.evalTurn = function (seg, darts, before) {
    var hits = 0;
    (darts || []).forEach(function (d) { if (K.isHit(d, seg)) hits++; });
    var done = (darts || []).length >= 3;
    var delta = hits ? hits * K.value(seg) : (done ? -K.value(seg) : 0);
    return { hits: hits, delta: delta, ended: done, after: (before == null ? 0 : before) + delta };
  };

  function isBotId(id) { var p = SD.store.player(id); return !!(p && p.isBot); }

  /** Replay the game. → { rounds, players:{pid:{score,out,outRound,hits,darts,lastDelta,perRound:[]}}, current:{playerId, roundIdx, seg}|null, allDone } */
  K.state = function (g) {
    var S = K.defaults(g.settings), seq = K.rounds(S), ps = {};
    g.playerIds.forEach(function (id) { ps[id] = { score: START, out: false, outRound: null, hits: 0, darts: 0, lastDelta: null, perRound: [], roundsPlayed: 0 }; });
    var ti = 0, turns = g.turns || [], current = null;
    outer:
    for (var r = 0; r < seq.length; r++) {
      for (var k = 0; k < g.playerIds.length; k++) {
        var id = g.playerIds[k], p = ps[id];
        if (p.out) continue;
        var t = turns[ti];
        if (!t) { current = { playerId: id, roundIdx: r, seg: seq[r] }; break outer; }
        ti++;
        var ev = K.evalTurn(seq[r], t.darts, p.score);
        p.score = ev.after; p.hits += ev.hits; p.darts += (t.darts || []).length; p.lastDelta = ev.delta; p.roundsPlayed++;
        p.perRound[r] = ev.hits;
        if (!S.allowNegative && p.score <= 0) { p.out = true; p.outRound = r; }
      }
    }
    return { seq: seq, players: ps, current: current, allDone: !current };
  };

  /** ranking best first: survivors by score, then players who went out (later = better), then score */
  K.ranking = function (g, st) {
    st = st || K.state(g);
    return g.playerIds.slice().sort(function (a, b) {
      var pa = st.players[a], pb = st.players[b];
      if (pa.out !== pb.out) return pa.out ? 1 : -1;
      if (pa.out && pb.out && pa.outRound !== pb.outRound) return pb.outRound - pa.outRound;
      return (pb.score - pa.score) || (pb.hits - pa.hits);
    });
  };
  function winnerOf(g, st) {
    var rk = K.ranking(g, st);
    if (rk.length < 2) return rk[0] || null;
    var a = st.players[rk[0]], b = st.players[rk[1]];
    if (a.out === b.out && a.score === b.score && a.hits === b.hits && (!a.out || a.outRound === b.outRound)) return null; // draw
    return rk[0];
  }
  function sync(g) {
    var st = K.state(g);
    g.bobs27 = {};
    g.playerIds.forEach(function (id) {
      var p = st.players[id];
      g.bobs27[id] = { score: p.score, out: p.out, outRound: p.out ? st.seq[p.outRound] : null, hits: p.hits, darts: p.darts };
    });
    return st;
  }
  K.sync = sync;
  /** per-double hits/attempts for a player in one game: { seg: [hits, darts] } */
  K.perDouble = function (g, pid) {
    var out = {};
    (g.turns || []).forEach(function (t) {
      if (t.playerId !== pid) return;
      (t.darts || []).forEach(function (d) {
        var tg = d.target; if (!tg) return;
        var o = out[tg.seg] || (out[tg.seg] = [0, 0]);
        o[1]++; if (K.isHit(d, tg.seg)) o[0]++;
      });
    });
    return out;
  };

  /* ---------- bot ladder level picker (falls back to our own if ui.js has none) ---------- */
  K.pickBotLevel = function (mode, opts) {
    opts = opts || {};
    if (!SD.bots || !SD.bots.LEVELS) { ui.toast('Bots are not available in this build'); return Promise.resolve(null); }
    if (typeof SD.bots.pickLevel === 'function') return SD.bots.pickLevel({ mode: mode, title: opts.title, allowAll: opts.allowAll });
    return new Promise(function (resolve) {
      var lad = SD.bots.ladder ? SD.bots.ladder(mode) : { unlocked: 20, beaten: [] };
      var practice = !!opts.practice, done = false, m;
      var grid = h('div', { class: 'b27-levels' });
      function draw() {
        grid.innerHTML = '';
        for (var l = 1; l <= 20; l++) (function (l) {
          var L = SD.bots.LEVELS[l] || { name: 'Level ' + l, avg3: 0 };
          var locked = !practice && l > (lad.unlocked || 1);
          var beaten = (lad.beaten || []).indexOf(l) >= 0;
          var b = h('button', { class: 'b27-lvl' + (locked ? ' locked' : '') + (beaten ? ' beaten' : ''), disabled: locked },
            h('span', { class: 'b27-lvl-n' }, locked ? '🔒' : 'L' + l),
            h('span', { class: 'b27-lvl-name' }, String(L.name || '').replace(/\s*\(L\d+\)$/, '')),
            h('span', { class: 'b27-lvl-avg' }, L.avg3 ? '~' + L.avg3 + ' avg' : '', beaten ? ' ✓' : ''));
          b.addEventListener('click', function () { if (locked) return; done = true; resolve(l); m.close(); });
          grid.appendChild(b);
        })(l);
      }
      var sw = h('button', { class: 'switch' + (practice ? ' on' : ''), role: 'switch', 'aria-label': 'Practice' }, h('span', { class: 'knob' }));
      sw.addEventListener('click', function () { practice = !practice; sw.classList.toggle('on', practice); draw(); });
      var top = h('div', { class: 'field field-row' }, h('div', null, h('div', { class: 'field-label' }, 'Practice'), h('div', { class: 'muted small' }, 'Any level (locked levels unlock by beating the one below)')), sw);
      draw();
      m = ui.modal({ title: opts.title || 'Add a bot', body: [top, grid], actions: [{ label: 'Cancel' }], onClose: function () { if (!done) resolve(null); } });
    });
  };

  /* ---------- player selector with bots ---------- */
  function playerSelector(selected, max, mode) {
    var wrap = h('div', { class: 'field' });
    function draw() {
      wrap.innerHTML = '';
      wrap.appendChild(h('div', { class: 'field-label' }, 'Players', h('span', { class: 'muted small' }, '  ' + selected.length + '/' + max)));
      var chips = h('div', { class: 'player-chips' });
      selected.forEach(function (id, i) {
        var p = SD.store.player(id); if (!p) return;
        var c = h('div', { class: 'pchip' + (p.isBot ? ' bot' : '') }, h('span', { class: 'pchip-n' }, String(i + 1)), ui.avatar(p, 'sm'), h('span', null, p.name));
        var x = h('button', { class: 'pchip-x', 'aria-label': 'Remove' }, '×');
        x.addEventListener('click', function () { selected.splice(i, 1); draw(); });
        c.appendChild(x);
        chips.appendChild(c);
      });
      var add = h('button', { class: 'btn btn-ghost btn-sm' }, selected.length ? 'Change' : '+ Add players');
      add.addEventListener('click', function () {
        ui.pickPlayers({ min: 1, max: max, selected: selected, bots: true, botMode: mode, mode: mode }).then(function (ids) {
          if (!ids) return;
          selected.length = 0; ids.forEach(function (i) { selected.push(i); });
          draw();
        });
      });
      chips.appendChild(add);
      wrap.appendChild(chips);
    }
    draw();
    return wrap;
  }
  K.playerSelector = playerSelector;

  /* ---------- start / resume ---------- */
  SD.games.startBobs27 = function (o) {
    o = o || {};
    var g = { type: 'bobs27', startedAt: Date.now(), finishedAt: null, playerIds: (o.playerIds || []).slice(0, 4), winnerId: null,
      settings: K.defaults(o.settings), turns: [], legWinners: [], pending: null, bobs27: {} };
    if (o.tournamentId) g.tournamentId = o.tournamentId;
    if (o.matchId) g.matchId = o.matchId;
    sync(g);
    g = SD.store.saveGame(g);
    if (typeof o.onFinish === 'function' && SD.games._finishCallbacks) SD.games._finishCallbacks[g.id] = o.onFinish;
    var cur = ui.current();
    ui.go('bobs27', { id: g.id }, { replace: !!(cur && /-setup$/.test(cur.name)) });
    return g;
  };
  // x01.js's resume only knows x01/atw: route Bob's 27 games here
  var prevResume = SD.games.resume;
  SD.games.resume = function (id) {
    var g = SD.store.game(id);
    if (g && g.type === 'bobs27') { ui.go('bobs27', { id: id }); return; }
    if (prevResume) return prevResume.apply(this, arguments);
  };

  /* ---------- setup ---------- */
  ui.register('bobs27-setup', {
    title: "Bob's 27", tab: 'play',
    render: function (el) {
      var stg = SD.store.settings();
      var cfg = K.defaults(stg.lastBobs27);
      var last = stg.lastBobsPlayers || stg.lastPlayers || [];
      var selected = last.filter(function (id) { return SD.store.player(id); }).slice(0, 4);
      var card = h('div', { class: 'card' });
      card.appendChild(playerSelector(selected, 4, 'bobs27'));
      var W = SD.gameUI;
      function tog(label, sub, key) {
        if (W && W.toggle) return W.toggle(label, sub, cfg[key], function (v) { cfg[key] = v; });
        var cb = h('input', { type: 'checkbox', checked: cfg[key] });
        cb.addEventListener('change', function () { cfg[key] = cb.checked; });
        return h('label', { class: 'field field-row' }, h('span', null, label), cb);
      }
      card.appendChild(tog('Bull round', 'Finish with a round at the bull (worth 50)', 'includeBull'));
      card.appendChild(tog('Keep playing below zero', 'Off: you are out when your score drops to 0 or below', 'allowNegative'));
      card.appendChild(h('p', { class: 'muted small', html: '<b>How it works:</b> start on <b>27</b>. Throw 3 darts at D1, then D2 … D20' +
        ' (then the bull). Every hit adds the double\'s value (D5 = +10, Bull = +50). Miss all three and you <b style="color:#ef4444">lose</b> the double\'s value. A great doubles drill — your darts feed the doubles tips.' }));
      el.appendChild(card);
      var start = h('button', { class: 'btn btn-primary btn-lg btn-block' }, 'Start game');
      start.addEventListener('click', function () {
        if (!selected.length) { ui.toast('Add at least one player'); return; }
        SD.store.saveSettings({ lastBobs27: cfg, lastBobsPlayers: selected.slice() });
        SD.games.startBobs27({ playerIds: selected.slice(), settings: Object.assign({}, cfg) });
      });
      el.appendChild(h('div', { class: 'sticky-cta' }, start));
    }
  });

  /* ---------- game screen ---------- */
  ui.register('bobs27', {
    title: "Bob's 27", tab: 'play', hideTabs: true,
    render: function (el, params) {
      var g = SD.store.game(params.id);
      if (!g) { el.appendChild(h('div', { class: 'empty' }, h('h3', null, 'Game not found'))); return; }
      if (g.finishedAt) { ui.go('game-detail', { id: g.id }, { replace: true }); return; }
      return screen(el, g);
    },
    onLeave: function () { ui.toast('Game saved — resume it from Home'); }
  });

  function botSpeed() {
    if (SD.bots && typeof SD.bots.speed === 'function') { var v = +SD.bots.speed(); return isFinite(v) && v >= 0 ? v : 550; }
    return 550;
  }

  function screen(el, g) {
    var W = SD.gameUI || {};
    var S = g.settings = K.defaults(g.settings);
    var players = g.playerIds.map(function (id) { return SD.store.player(id) || { id: id, name: '?', color: '#64748b' }; });
    var pmap = {}; players.forEach(function (p) { pmap[p.id] = p; });
    var allBots = players.every(function (p) { return p.isBot; });
    var cur = g.pending && g.pending.darts ? { playerId: g.pending.playerId, darts: g.pending.darts.slice() } : null;
    var locked = false, finished = false, botTimer = null, dead = false;
    var mode = SD.store.settings().inputMode === 'keypad' ? 'keypad' : 'board';
    var confirmDelay = SD.store.settings().confirmDelay || 1600;
    el.classList.add('game-page', 'b27-page');

    var board_ = h('div', { class: 'scoreboard n' + Math.min(4, players.length) + ' b27-board' });
    var roundBar = h('div', { class: 'b27-roundbar' });
    var turnRow = h('div', { class: 'turn-row atw-turn' });
    var inputArea = h('div', { class: 'input-area' });
    var actions = h('div', { class: 'game-actions' });
    el.appendChild(board_); el.appendChild(roundBar); el.appendChild(turnRow); el.appendChild(inputArea); el.appendChild(actions);
    var hitBtn = h('button', { class: 'btn btn-primary act' }, 'Hit');
    var missBtn = h('button', { class: 'btn btn-ghost act' }, 'Miss');
    var undoBtn = h('button', { class: 'btn btn-ghost act' }, 'Undo');
    var modeBtn = h('button', { class: 'btn btn-ghost act' });
    var skipBtn = h('button', { class: 'btn btn-primary act b27-skip' }, 'Skip to end');
    var endBtn = h('button', { class: 'hdr-btn hdr-text' }, 'End');
    var anyBot = players.some(function (p) { return p.isBot; });
    ui.setActions(anyBot && SD.bots && SD.bots.speedButton ? [SD.bots.speedButton(), endBtn] : endBtn);
    if (allBots) { actions.appendChild(skipBtn); actions.appendChild(modeBtn); }
    else { actions.appendChild(hitBtn); actions.appendChild(missBtn); actions.appendChild(undoBtn); actions.appendChild(modeBtn); }
    var cbar = W.confirmBar ? W.confirmBar(el) : { show: function (a, b, c, hd) { setTimeout(function () { if (hd && hd.onCommit) hd.onCommit(); }, 0); }, hide: function () {}, isShown: function () { return false; }, flush: function () {} };
    var board = null, keypad = null, unfit = null;
    var zoomOn = SD.store.settings().bobsZoom !== false, zoomBtn = null, lastZoom = null;

    function applyZoom(seg) {
      if (!board || !board.setView) return;
      if (!zoomOn || seg == null) { board.setView(null); lastZoom = null; return; }
      if (seg === lastZoom) return;
      lastZoom = seg;
      if (seg === 25) { board.setView({ x: 0, y: 0, size: 120 }); return; }
      var a = B.ORDER.indexOf(seg) * 18 * Math.PI / 180, c = 150;
      board.setView({ x: Math.sin(a) * c, y: -Math.cos(a) * c, size: 210 });
    }

    function state() { return K.state(g); }
    function curDarts() { var st = state(); return cur && st.current && cur.playerId === st.current.playerId ? cur.darts : []; }
    function curIsBot() { var st = state(); return !!(st.current && pmap[st.current.playerId] && pmap[st.current.playerId].isBot); }

    function buildInput() {
      if (board) { board.destroy(); board = null; }
      if (keypad) { keypad.destroy(); keypad = null; }
      if (unfit) { unfit(); unfit = null; }
      inputArea.innerHTML = '';
      inputArea.className = 'input-area mode-' + mode;
      if (mode === 'board') {
        board = B.render(inputArea, { onDart: function (d) { addDart(d, false); } });
        var unfitSq = W.fitBoard ? W.fitBoard(inputArea, board.el) : function () {};
        var onRs = function () { lastZoom = null; setTimeout(update, 0); };
        window.addEventListener('resize', onRs);
        unfit = function () { unfitSq(); window.removeEventListener('resize', onRs); };
        lastZoom = null;
        zoomBtn = h('button', { class: 'atw-zoom-btn' + (zoomOn ? ' on' : '') }, zoomOn ? 'Full board' : 'Zoom in');
        zoomBtn.addEventListener('click', function () {
          zoomOn = !zoomOn; SD.store.saveSettings({ bobsZoom: zoomOn });
          zoomBtn.textContent = zoomOn ? 'Full board' : 'Zoom in'; zoomBtn.classList.toggle('on', zoomOn);
          lastZoom = null; update();
        });
        inputArea.appendChild(zoomBtn);
        curDarts().forEach(function (d, i) { board.addMark(d.x, d.y, i + 1); });
      } else if (W.keypad) {
        keypad = W.keypad(inputArea, function (seg, mult) {
          var st = state(); if (!st.current) return;
          var p = B.estimatedPoint(seg, mult, K.target(st.current.seg));
          addDart({ x: p.x, y: p.y, seg: seg, mult: seg ? mult : 0, points: seg === 25 ? (mult === 2 ? 50 : 25) : seg * mult, estimated: true }, false);
        });
        keypad.setMult && keypad.setMult(2);
      }
      modeBtn.textContent = mode === 'board' ? 'Keypad' : 'Board';
      update();
    }
    modeBtn.addEventListener('click', function () { mode = mode === 'board' ? 'keypad' : 'board'; SD.store.saveSettings({ inputMode: mode }); buildInput(); });
    hitBtn.addEventListener('click', function () {
      var st = state(); if (!st.current) return;
      var seg = st.current.seg, p = seg === 25 ? B.estimatedPoint(25, 2) : B.targetPoint(seg, 2);
      addDart({ x: p.x, y: p.y, seg: seg, mult: 2, points: K.value(seg), estimated: true }, false);
    });
    missBtn.addEventListener('click', function () {
      var st = state(); if (!st.current) return;
      var p = B.estimatedPoint(0, 0, K.target(st.current.seg === 25 ? 20 : st.current.seg));
      addDart({ x: p.x, y: p.y, seg: 0, mult: 0, points: 0, estimated: true }, false);
    });
    undoBtn.addEventListener('click', undo);
    skipBtn.addEventListener('click', skipToEnd);
    endBtn.addEventListener('click', function () {
      ui.confirm('End the game now? Players are ranked by their current score.', { ok: 'End game' }).then(function (ok) {
        if (!ok || finished) return;
        stopBot(); cbar.hide(); cur = null; g.pending = null; g.endedEarly = true; endGame();
      });
    });

    function addDart(d, fromBot) {
      if (finished || dead) return;
      if (locked && !fromBot) return;
      var st = state(), c = st.current; if (!c) return;
      if (!fromBot && pmap[c.playerId] && pmap[c.playerId].isBot) return;
      if (!cur || cur.playerId !== c.playerId) cur = { playerId: c.playerId, darts: [] };
      if (cur.darts.length >= 3) return;
      d.target = K.target(c.seg);
      cur.darts.push(d);
      if (board) board.addMark(d.x, d.y, cur.darts.length);
      g.pending = { playerId: c.playerId, darts: cur.darts.slice() };
      SD.store.saveGame(g);
      if (!fromBot && K.isHit(d, c.seg) && navigator.vibrate) { try { navigator.vibrate([10, 40, 10]); } catch (_) {} }
      var before = st.players[c.playerId].score;
      var ev = K.evalTurn(c.seg, cur.darts, before);
      if (ev.ended) {
        locked = true; update();
        var name = esc(pmap[c.playerId].name);
        var out = !S.allowNegative && ev.after <= 0;
        var txt = out ? '<b class="bust">OUT</b> <span class="muted">' + name + ' · ' + ev.after + '</span>'
          : '<b class="' + (ev.delta > 0 ? 'win' : 'bust') + '">' + (ev.delta > 0 ? '+' : '−') + Math.abs(ev.delta) + '</b> <span class="muted">' + name + ' · ' + ev.after + '</span>';
        var delay = fromBot ? (SD.bots && SD.bots.commitDelay ? SD.bots.commitDelay() : botSpeed() === 0 ? 150 : Math.max(500, Math.round(botSpeed() * 1.6))) : confirmDelay;
        cbar.show(txt, out || ev.delta < 0 ? 'bust' : ev.hits ? 'checkout' : '', delay, { onCommit: commit, onUndo: fromBot ? null : undo });
      } else update();
    }

    function commit() {
      if (!cur || finished || dead) { locked = false; return; }
      var st = state(), c = st.current;
      if (!c || c.playerId !== cur.playerId) { cur = null; g.pending = null; locked = false; update(); return; }
      var before = st.players[c.playerId].score, ev = K.evalTurn(c.seg, cur.darts, before);
      g.turns.push({ playerId: c.playerId, leg: 1, set: 1, round: c.roundIdx + 1, darts: cur.darts.slice(0, 3), score: ev.delta, bust: false, remainingBefore: before, checkout: false });
      cur = null; g.pending = null; locked = false;
      if (board) board.clearMarks();
      var ns = sync(g);
      var p = ns.players[c.playerId];
      if (p.out && ui.flash) ui.flash('OUT', pmap[c.playerId].name + ' · ' + K.label(c.seg), 'bust');
      else if (ev.hits === 3 && ui.flash) ui.flash('3 IN A BED', pmap[c.playerId].name + ' · +' + ev.delta, 'ton');
      if (ns.allDone) { endGame(); return; }
      SD.store.saveGame(g);
      update();
    }

    function stopBot() { if (botTimer) { clearTimeout(botTimer); botTimer = null; } }
    function maybeBot() {
      if (finished || dead || locked || botTimer) return;
      var st = state(); if (!st.current) return;
      var p = pmap[st.current.playerId];
      if (!p || !p.isBot) return;
      if (!SD.bots || !SD.bots.throwAt) { ui.toast('Bots are not available — ending game'); g.endedEarly = true; endGame(); return; }
      botTimer = setTimeout(function () {
        botTimer = null;
        if (finished || dead || locked) return;
        var s2 = state(); if (!s2.current || s2.current.playerId !== p.id) return;
        addDart(botDart(p, s2.current.seg), true);
        maybeBot();
      }, botSpeed());
    }
    function botDart(p, seg) {
      var aim = SD.bots.bobsAim ? SD.bots.bobsAim(seg) : K.target(seg);
      var d = SD.bots.throwAt(p.botLevel || 1, aim || K.target(seg));
      return { x: d.x, y: d.y, seg: d.seg, mult: d.mult, points: d.points, bot: true };
    }
    /** play out all remaining bot turns instantly (bot-only games) */
    function skipToEnd() {
      if (finished) return;
      stopBot(); cbar.hide(); locked = false;
      for (var guard = 0; guard < 400; guard++) {
        var st = state(); if (!st.current) break;
        var p = pmap[st.current.playerId];
        if (!p || !p.isBot) break;
        if (!cur || cur.playerId !== p.id) cur = { playerId: p.id, darts: [] };
        while (cur.darts.length < 3) { var d = botDart(p, st.current.seg); d.target = K.target(st.current.seg); cur.darts.push(d); }
        var before = st.players[p.id].score, ev = K.evalTurn(st.current.seg, cur.darts, before);
        g.turns.push({ playerId: p.id, leg: 1, set: 1, round: st.current.roundIdx + 1, darts: cur.darts.slice(), score: ev.delta, bust: false, remainingBefore: before, checkout: false });
        cur = null; g.pending = null;
      }
      var ns = sync(g);
      if (board) board.clearMarks();
      if (ns.allDone) endGame(); else { SD.store.saveGame(g); update(); }
    }

    function endGame() {
      if (finished) return;
      finished = true; stopBot();
      var st = sync(g);
      g.winnerId = winnerOf(g, st);
      g.finishedAt = Date.now(); g.pending = null;
      SD.store.saveGame(g);
      SD.store.emit('gameFinished', g);
      var lad = recordLadder(g);
      update();
      setTimeout(function () { showSummary(g, lad); }, allBots ? 300 : 1300);
    }

    function undo() {
      if (finished) return;
      if (curIsBot() && (botTimer || locked)) { ui.toast('Wait for the bot to finish'); return; }
      cbar.hide(); locked = false; stopBot();
      if (cur && cur.darts.length && !pmap[cur.playerId].isBot) { cur.darts.pop(); if (!cur.darts.length) cur = null; }
      else {
        cur = null;
        // drop bot turns back to the last human dart
        while (g.turns.length && pmap[g.turns[g.turns.length - 1].playerId] && pmap[g.turns[g.turns.length - 1].playerId].isBot) g.turns.pop();
        if (!g.turns.length) { ui.toast('Nothing to undo'); g.pending = null; sync(g); SD.store.saveGame(g); update(); return; }
        var t = g.turns.pop();
        var ds = t.darts.slice(0, -1);
        cur = ds.length ? { playerId: t.playerId, darts: ds } : null;
      }
      g.pending = cur ? { playerId: cur.playerId, darts: cur.darts.slice() } : null;
      sync(g);
      SD.store.saveGame(g);
      if (board) { board.clearMarks(); curDarts().forEach(function (d, i) { board.addMark(d.x, d.y, i + 1); }); }
      update();
    }

    function update() {
      if (dead) return;
      var st = state(), c = st.current, darts = curDarts();
      var rank = K.ranking(g, st);
      board_.innerHTML = '';
      players.forEach(function (p) {
        var s = st.players[p.id], active = c && c.playerId === p.id && !finished;
        var live = active ? K.evalTurn(c.seg, darts, s.score) : null;
        var shown = s.score + (live && live.hits ? live.delta : 0);
        var meta = s.out ? h('span', { class: 'b27-out' }, 'OUT at ' + K.label(st.seq[s.outRound]))
          : h('span', null, 'Hits ', h('b', null, String(s.hits + (live ? live.hits : 0))), s.lastDelta != null ? h('span', { class: 'b27-delta ' + (s.lastDelta > 0 ? 'up' : 'down') }, (s.lastDelta > 0 ? '+' : '−') + Math.abs(s.lastDelta)) : null);
        var card = h('div', { class: 'pcard' + (active ? ' active' : '') + (s.out ? ' b27-isout' : ''), style: { '--pc': p.color || '#22c55e' } },
          h('div', { class: 'pc-top' }, h('span', { class: 'pc-name' }, (p.isBot ? '🤖 ' : '') + p.name),
            finished || st.allDone ? h('span', { class: 'pc-start' }, '#' + (rank.indexOf(p.id) + 1)) : null),
          h('div', { class: 'pc-rem' + (shown <= 0 ? ' b27-neg' : '') }, String(shown)),
          h('div', { class: 'pc-meta' }, meta));
        board_.appendChild(card);
      });
      // round indicator
      roundBar.innerHTML = '';
      var ri = c ? c.roundIdx : st.seq.length;
      var info = h('div', { class: 'b27-rinfo' }, h('span', null, 'Round ', h('b', null, String(Math.min(ri + 1, st.seq.length))), ' / ' + st.seq.length),
        c ? h('span', { class: 'muted' }, K.label(c.seg) + ' · worth ' + K.value(c.seg)) : h('span', { class: 'muted' }, 'Finished'));
      var cells = h('div', { class: 'atw-cells b27-cells' });
      st.seq.forEach(function (seg, i) { cells.appendChild(h('span', { class: 'atw-cell' + (i < ri ? ' hit' : '') + (i === ri ? ' cur' : '') + (seg === 25 ? ' red' : '') }, K.short(seg))); });
      roundBar.appendChild(info); roundBar.appendChild(cells);
      // turn row
      turnRow.innerHTML = '';
      var botNow = c && pmap[c.playerId] && pmap[c.playerId].isBot;
      if (c) {
        var slots = W.dartSlots ? W.dartSlots(darts, 3) : h('div');
        darts.forEach(function (d, i) { if (K.isHit(d, c.seg) && slots.children[i]) slots.children[i].classList.add('hit'); });
        turnRow.appendChild(h('div', { class: 'atw-target' }, h('span', { class: 'muted small' }, (botNow ? '🤖 ' : '') + pmap[c.playerId].name), h('b', null, K.label(c.seg))));
        turnRow.appendChild(slots);
        if (board) { board.setTarget(c.seg, 2); applyZoom(c.seg); }
        hitBtn.textContent = 'Hit ' + K.label(c.seg);
      } else if (board) board.setTarget(null);
      if (board && board.setEnabled) board.setEnabled(!locked && !finished && !botNow);
      if (keypad) keypad.el.classList.toggle('b27-disabled', !!(locked || finished || botNow));
      hitBtn.disabled = missBtn.disabled = !!(locked || finished || botNow);
      undoBtn.disabled = finished || !!botNow || (!g.turns.some(function (t) { return !pmap[t.playerId] || !pmap[t.playerId].isBot; }) && !(cur && cur.darts.length && !pmap[cur.playerId].isBot));
      skipBtn.disabled = finished;
      maybeBot();
    }

    buildInput();
    function onHide() { if (document.visibilityState === 'hidden' && !finished) { if (!curIsBot()) cbar.flush(); SD.store.saveGame(g); } }
    document.addEventListener('visibilitychange', onHide);
    return function () {
      dead = true; stopBot();
      document.removeEventListener('visibilitychange', onHide);
      if (cbar.isShown()) {
        // commit a finished human turn on the way out; a bot's turn is simply replayed on resume
        if (!finished && cur && !pmap[cur.playerId].isBot) { dead = false; cbar.flush(); dead = true; } else cbar.hide();
      }
      if (board) board.destroy();
      if (unfit) unfit();
    };
  }

  function recordLadder(g) {
    if (!SD.bots || g.endedEarly) return null;
    if (typeof SD.bots.afterGame === 'function') { try { return SD.bots.afterGame(g, 'bobs27'); } catch (e) { console.error(e); return null; } }
    if (typeof SD.bots.recordResult !== 'function' || g.tournamentId) return null;
    var ps = g.playerIds.map(function (id) { return SD.store.player(id); }).filter(Boolean);
    var humans = ps.filter(function (p) { return !p.isBot; });
    if (!humans.length) return;
    var w = g.winnerId ? SD.store.player(g.winnerId) : null;
    var userWon = !!(w && !w.isBot);
    ps.forEach(function (p) {
      if (p.isBot && p.botLevel) { try { SD.bots.recordResult('bobs27', p.botLevel, userWon); } catch (e) { console.error(e); } }
    });
    return null;
  }

  /* ---------- summary ---------- */
  function rankTable(g) {
    var st = K.state(g), rank = K.ranking(g, st);
    var html = '<div class="table-wrap"><table class="stat-table b27-rank"><thead><tr><th>#</th><th class="l">Player</th><th>Score</th><th>Hits</th></tr></thead><tbody>';
    rank.forEach(function (id, i) {
      var s = st.players[id], p = SD.store.player(id) || { name: '?', color: '#64748b' };
      var res = s.out ? '<span class="b27-out">Out at ' + K.label(st.seq[s.outRound]) + '</span>' : g.endedEarly && s.roundsPlayed < st.seq.length ? 'Ended after ' + K.label(st.seq[s.roundsPlayed - 1] || 1) : 'Completed';
      html += '<tr><td>' + (i + 1) + '</td><td class="l"><span class="dot" style="background:' + esc(p.color) + '"></span>' + esc(p.name) + '<div class="muted small">' + res + '</div></td><td><b class="b27-sc">' + s.score + '</b></td><td>' + s.hits + '/' + s.darts +
        '<div class="muted small">' + (s.darts ? Math.round(s.hits / s.darts * 100) : 0) + '%</div></td></tr>';
    });
    return html + '</tbody></table></div>';
  }
  function personalBest(pid, g) {
    var best = null;
    SD.store.games(function (x) { return x.type === 'bobs27' && x.finishedAt && x.id !== g.id && !x.endedEarly && x.playerIds.indexOf(pid) >= 0; }).forEach(function (x) {
      var s = x.bobs27 && x.bobs27[pid] ? x.bobs27[pid].score : K.state(x).players[pid].score;
      if (best == null || s > best) best = s;
    });
    return best;
  }
  function showSummary(g, ladder) {
    if (ui.hideFlash) ui.hideFlash();
    var st = K.state(g), w = g.winnerId ? SD.store.player(g.winnerId) : null;
    var html = '';
    if (g.playerIds.length > 1) html += '<div class="summary-win"><div class="trophy"><svg viewBox="0 0 24 24" width="34" height="34"><path d="M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div><div class="muted small">' + (w ? 'Winner' : 'Result') + '</div><div class="summary-name">' + esc(w ? w.name : 'Draw') + '</div></div></div>';
    html += rankTable(g);
    var notes = [];
    g.playerIds.forEach(function (id) {
      var p = SD.store.player(id); if (!p || p.isBot || g.endedEarly) return;
      var pb = personalBest(id, g), s = st.players[id].score;
      if (pb == null) notes.push(esc(p.name) + ': first Bob\'s 27 score — <b>' + s + '</b>');
      else if (s > pb) notes.push('🎉 ' + esc(p.name) + ': new personal best <b>' + s + '</b> (was ' + pb + ')');
      else notes.push(esc(p.name) + ': best so far ' + pb);
    });
    if (notes.length) html += '<p class="small b27-notes">' + notes.join('<br>') + '</p>';
    var body = html;
    var banner = ladder && SD.bots && SD.bots.ladderBanner ? SD.bots.ladderBanner(ladder) : null;
    if (banner) { body = [banner, h('div', { html: html })]; }
    var done = false;
    function fin() { if (done) return; done = true; if (SD.games.finish) SD.games.finish(g); else ui.go('game-detail', { id: g.id }, { replace: true }); }
    ui.modal({ title: "Bob's 27 — results", body: body, className: 'summary-modal', actions: [{ label: 'Continue', primary: true, onClick: fin }], onClose: fin, dismissible: false });
  }
  K.showSummary = showSummary;

  /* ---------- game detail (called from app.js game-detail) ---------- */
  K.detail = function (el, g) {
    var st = K.state(g);
    el.appendChild(h('div', { class: 'card table-wrap', html: '<div class="leg-head"><b>Bob\'s 27' + (g.settings && g.settings.includeBull === false ? '' : ' · with bull') + (g.settings && g.settings.allowNegative ? ' · below zero allowed' : '') + '</b></div>' + rankTable(g) }));
    // per-double grid per player
    var grid = '<div class="leg-head"><b>Hits per double</b><span class="muted small">darts in the bed, 0–3</span></div>';
    g.playerIds.forEach(function (id) {
      var p = SD.store.player(id) || { name: '?', color: '#64748b' }, s = st.players[id];
      grid += '<div class="b27-gn"><span class="dot" style="background:' + esc(p.color) + '"></span>' + esc(p.name) + '</div><div class="b27-grid">' + st.seq.map(function (seg, i) {
        var v = s.perRound[i];
        return '<span class="b27-gc ' + (v == null ? 'na' : 'h' + v) + '"><i>' + K.short(seg) + '</i>' + (v == null ? '·' : v) + '</span>';
      }).join('') + '</div>';
    });
    el.appendChild(h('div', { class: 'card', html: grid }));
    // rounds table
    var turns = '<table class="turn-table"><thead><tr><th>Round</th>' + g.playerIds.map(function (id) { return '<th>' + esc((SD.store.player(id) || { name: '?' }).name) + '</th>'; }).join('') + '</tr></thead><tbody>';
    var byP = {}; g.playerIds.forEach(function (id) { byP[id] = []; });
    // replay to map turns to rounds
    var seq = st.seq, ti = 0, alive = {}; g.playerIds.forEach(function (id) { alive[id] = START; });
    var out = {};
    for (var r = 0; r < seq.length && ti < g.turns.length; r++) {
      var row = '<tr><td class="muted">' + K.label(seq[r]) + '</td>', any = false;
      g.playerIds.forEach(function (id) {
        if (out[id] || ti >= g.turns.length) { row += '<td></td>'; return; }
        var t = g.turns[ti++]; any = true;
        var ev = K.evalTurn(seq[r], t.darts, alive[id]);
        alive[id] = ev.after;
        if (!K.defaults(g.settings).allowNegative && alive[id] <= 0) out[id] = true;
        var dl = t.darts.map(function (d) { return B.label(d.seg, d.mult).replace(/^S/, ''); }).join(' ');
        row += '<td class="sc ' + (ev.delta > 0 ? 'co' : 'bust') + '">' + (ev.delta > 0 ? '+' : '') + ev.delta + ' <span class="muted">→ ' + ev.after + '</span><div class="darts-mini">' + esc(dl) + '</div></td>';
      });
      if (any) turns += row + '</tr>';
    }
    turns += '</tbody></table>';
    el.appendChild(h('div', { class: 'card table-wrap', html: '<div class="leg-head"><b>Rounds</b></div>' + turns }));
  };
})();
