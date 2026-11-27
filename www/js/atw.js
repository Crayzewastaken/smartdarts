/* SmartDarts — atw.js : Around the World engine + setup + game screen */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var ui = SD.ui, h = ui.h, esc = ui.esc, B = SD.board, W = SD.gameUI;
  SD.games = SD.games || {};

  var A = SD.atw = {};

  // House rules: single +1, double +2, treble +3 on the current number, but you can never jump
  // past the bulls: after 20 you must hit the green (25) and then the red (bullseye, stored as 50).
  A.isHouse = function (settings) { return settings && settings.mode === 'house'; };
  A.sequence = function (settings) {
    var s = [];
    for (var i = 1; i <= 20; i++) s.push(i);
    if (A.isHouse(settings)) { s.push(25); s.push(50); }
    else if (settings.includeBull) s.push(25);
    return s;
  };
  A.requiredMult = function (settings, seg) {
    if (seg === 50) return 2;
    if (A.isHouse(settings)) return 1;
    if (settings.mode === 'doubles') return 2;
    if (settings.mode === 'trebles') return seg === 25 ? 2 : 3;
    return 1;
  };
  A.targetOf = function (settings, stage) {
    return stage === 50 ? { seg: 25, mult: 2 } : { seg: stage, mult: A.requiredMult(settings, stage) };
  };
  A.stageLabel = function (stage) { return stage === 50 ? 'Bullseye' : stage === 25 ? (/* green */ 'Green 25') : String(stage); };
  A.isHit = function (settings, target, d) {
    if (!d || !d.seg) return false;
    if (target === 50) return d.seg === 25 && d.mult === 2;
    if (d.seg !== target) return false;
    if (A.isHouse(settings)) return d.mult >= 1;          // green: outer or inner bull both count as the green
    if (settings.mode === 'doubles') return d.mult === 2;
    if (settings.mode === 'trebles') return target === 25 ? d.mult === 2 : d.mult === 3;
    return d.mult >= 1;
  };
  // progress after one dart
  A.advance = function (settings, seq, p, d) {
    if (p >= seq.length || !A.isHit(settings, seq[p], d)) return p;
    if (A.isHouse(settings) && seq[p] <= 20) {
      var cap = seq.indexOf(25);                             // can't skip the green
      return Math.min(p + Math.max(1, d.mult), cap < 0 ? seq.length : cap);
    }
    return p + 1;
  };
  A.evalTurn = function (settings, progressBefore, darts) {
    var seq = A.sequence(settings), p = progressBefore, hits = 0, finished = false, used = 0;
    for (var i = 0; i < darts.length; i++) {
      used++;
      var np = A.advance(settings, seq, p, darts[i]);
      if (np > p) hits++;
      p = np;
      if (p >= seq.length) { finished = true; break; }
    }
    return { progress: p, hits: hits, finished: finished, ended: finished || darts.length >= 3, dartsUsed: used, target: seq[Math.min(p, seq.length - 1)] };
  };

  A.state = function (g) {
    var seq = A.sequence(g.settings);
    var ps = {};
    g.playerIds.forEach(function (id) { ps[id] = { progress: 0, darts: 0, hits: 0, finishedAtDart: null, finishOrder: null }; });
    var order = 0;
    g.turns.forEach(function (t) {
      var p = ps[t.playerId]; if (!p) return;
      p.darts += t.darts.length;
      var ev = A.evalTurn(g.settings, p.progress, t.darts);
      p.progress = ev.progress; p.hits += ev.hits;
      if (ev.finished && p.finishedAtDart == null) { p.finishedAtDart = p.darts; p.finishOrder = ++order; }
    });
    var unfinished = g.playerIds.filter(function (id) { return ps[id].finishedAtDart == null; });
    var currentId = null;
    if (unfinished.length) {
      if (!g.turns.length) currentId = unfinished[0];
      else {
        var last = g.playerIds.indexOf(g.turns[g.turns.length - 1].playerId);
        for (var k = 1; k <= g.playerIds.length; k++) {
          var id = g.playerIds[(last + k) % g.playerIds.length];
          if (ps[id].finishedAtDart == null) { currentId = id; break; }
        }
      }
    }
    return { seq: seq, players: ps, currentId: currentId, allDone: !unfinished.length };
  };

  A.ranking = function (g) {
    var st = A.state(g);
    return g.playerIds.slice().sort(function (a, b) {
      var pa = st.players[a], pb = st.players[b];
      var fa = pa.finishedAtDart != null, fb = pb.finishedAtDart != null;
      if (fa && fb) return pa.finishedAtDart - pb.finishedAtDart || pa.finishOrder - pb.finishOrder;
      if (fa !== fb) return fa ? -1 : 1;
      return pb.progress - pa.progress || pa.darts - pb.darts;
    });
  };

  /** Apply a completed visit (pure rules; shared by the game screen and bot simulation). Returns {turn, ev}. */
  A.commitTurn = function (g, darts, st) {
    st = st || A.state(g);
    var pid = st.currentId, before = st.players[pid].progress;
    var ev = A.evalTurn(g.settings, before, darts);
    var turn = { playerId: pid, leg: 1, set: 1, darts: darts.slice(0, ev.dartsUsed), score: ev.hits, bust: false, remainingBefore: before, checkout: ev.finished };
    g.turns.push(turn);
    g.pending = null;
    return { turn: turn, ev: ev };
  };
  /** Bot "skip to end": play every remaining visit (all unfinished players must be bots). */
  A.playOut = function (g) {
    var guard = 0;
    while (guard++ < 20000) {
      var st = A.state(g);
      if (st.allDone || !st.currentId) break;
      var pid = st.currentId, p = SD.store.player(pid);
      var pend = g.pending && g.pending.playerId === pid ? g.pending.darts : [];
      g.pending = null;
      A.commitTurn(g, SD.bots.atwVisit(p && p.isBot ? p.botLevel : 10, g.settings, st.players[pid].progress, pend), st);
    }
    syncAtw(g);
    return g;
  };

  function syncAtw(g) {
    var st = A.state(g);
    g.atw = {};
    g.playerIds.forEach(function (id) { g.atw[id] = { finishedAtDart: st.players[id].finishedAtDart, progress: st.players[id].progress }; });
    var first = g.playerIds.filter(function (id) { return st.players[id].finishOrder === 1; })[0];
    g.winnerId = first || null;
    return st;
  }

  SD.games.startATW = function (o) {
    o = o || {};
    var st = Object.assign({ mode: 'house', includeBull: true }, o.settings || {});
    var g = { type: 'atw', startedAt: Date.now(), finishedAt: null, playerIds: (o.playerIds || []).slice(0, 4), winnerId: null, settings: st, turns: [], legWinners: [], pending: null, atw: {} };
    syncAtw(g);
    g = SD.store.saveGame(g);
    if (typeof o.onFinish === 'function') SD.games._finishCallbacks[g.id] = o.onFinish;
    var cur = ui.current();
    ui.go('atw', { id: g.id }, { replace: !!(cur && /-setup$/.test(cur.name)) });
    return g;
  };

  /* ---------- setup ---------- */
  ui.register('atw-setup', {
    title: 'Around the World', tab: 'play',
    render: function (el) {
      var stg = SD.store.settings();
      var cfg = Object.assign({ mode: 'house', includeBull: true }, stg.lastATW || {});
      var selected = (stg.lastPlayers || []).filter(function (id) { return SD.store.player(id); }).slice(0, 4);
      var card = h('div', { class: 'card' });
      card.appendChild(W.playerSelector(selected, 4, function () {}, { botMode: 'atw' }));
      var note = h('p', { class: 'muted small' });
      var bullToggle = W.toggle('Finish on bull', 'Hit the bull after 20', cfg.includeBull, function (v) { cfg.includeBull = v; });
      function syncNote() {
        bullToggle.style.display = cfg.mode === 'house' ? 'none' : '';
        note.innerHTML = cfg.mode === 'house'
          ? '<b>House rules:</b> hit your number to move on — single <b>+1</b>, double <b>+2</b>, treble <b>+3</b> (treble 1 takes you to 4). After 20 you must hit the <b style="color:#22c55e">green</b> and then the <b style="color:#ef4444">red bullseye</b>; you can\'t jump past them.'
          : 'Hit 1 to 20 in order. Each hit moves you to the next number. Fewest darts wins the ranking; first to finish wins the game.';
      }
      card.appendChild(W.seg('Mode', [{ label: 'House', value: 'house' }, { label: 'Any', value: 'any' }, { label: 'Doubles', value: 'doubles' }, { label: 'Trebles', value: 'trebles' }], cfg.mode, function (v) { cfg.mode = v; syncNote(); }));
      card.appendChild(bullToggle);
      card.appendChild(note);
      syncNote();
      el.appendChild(card);
      var start = h('button', { class: 'btn btn-primary btn-lg btn-block' }, 'Start game');
      start.addEventListener('click', function () {
        if (!selected.length) { ui.toast('Add at least one player'); return; }
        SD.store.saveSettings({ lastATW: cfg, lastPlayers: selected.slice() });
        SD.games.startATW({ playerIds: selected.slice(), settings: Object.assign({}, cfg) });
      });
      el.appendChild(h('div', { class: 'sticky-cta' }, start));
    }
  });

  /* ---------- game ---------- */
  ui.register('atw', {
    title: 'Around the World', tab: 'play', hideTabs: true,
    render: function (el, params) {
      var g = SD.store.game(params.id);
      if (!g) { el.appendChild(h('div', { class: 'empty' }, h('h3', null, 'Game not found'))); return; }
      if (g.finishedAt) { ui.go('game-detail', { id: g.id }, { replace: true }); return; }
      return atwScreen(el, g);
    },
    onLeave: function () { ui.toast('Game saved — resume it from Home'); }
  });

  function targetLabel(settings, seg) {
    if (seg === 50) return 'Bullseye';
    if (A.isHouse(settings)) return seg === 25 ? 'Green' : String(seg);
    var m = A.requiredMult(settings, seg);
    if (seg === 25) return m === 2 ? 'BULL' : 'Bull';
    return settings.mode === 'any' ? String(seg) : B.label(seg, m);
  }

  function atwScreen(el, g) {
    var S = g.settings;
    var players = g.playerIds.map(function (id) { return SD.store.player(id) || { id: id, name: '?', color: '#64748b' }; });
    var pmap = {}; players.forEach(function (p) { pmap[p.id] = p; });
    var cur = g.pending && g.pending.darts ? g.pending : null;
    var locked = false, finished = false;
    var mode = SD.store.settings().inputMode === 'keypad' ? 'keypad' : 'board';
    var confirmDelay = SD.store.settings().confirmDelay || 1600;
    var hasBots = !!SD.bots && players.some(function (p) { return p.isBot; });
    var botTimer = null, builtMode = null;
    function isBotId(id) { return !!(hasBots && pmap[id] && pmap[id].isBot); }
    function botTurn() { return !finished && isBotId(state().currentId); }
    function onlyBotsLeft() {
      if (!hasBots || finished) return false;
      var st = state();
      return g.playerIds.every(function (id) { return st.players[id].finishedAtDart != null || isBotId(id); });
    }
    function effMode() { return hasBots && (botTurn() || onlyBotsLeft()) ? 'board' : mode; }
    el.classList.add('game-page', 'atw-page');
    ui.setTitle('Around the World · ' + ({ house: 'House rules', any: 'Any', doubles: 'Doubles', trebles: 'Trebles' })[S.mode] || 'Any');

    var strips = h('div', { class: 'atw-strips' });
    var turnRow = h('div', { class: 'turn-row atw-turn' });
    var inputArea = h('div', { class: 'input-area' });
    var actions = h('div', { class: 'game-actions' });
    el.appendChild(strips); el.appendChild(turnRow); el.appendChild(inputArea); el.appendChild(actions);
    var hitBtn = h('button', { class: 'btn btn-primary act' }, 'Hit');
    var missBtn = h('button', { class: 'btn btn-ghost act' }, 'Miss');
    var undoBtn = h('button', { class: 'btn btn-ghost act' }, 'Undo');
    var modeBtn = h('button', { class: 'btn btn-ghost act' });
    var endBtn = h('button', { class: 'hdr-btn hdr-text' }, 'End');
    ui.setActions(hasBots ? [SD.bots.speedButton(), endBtn] : endBtn);
    actions.appendChild(hitBtn); actions.appendChild(missBtn); actions.appendChild(undoBtn); actions.appendChild(modeBtn);
    var skipBtn = h('button', { class: 'btn btn-primary act skip-btn' }, 'Skip to end');
    skipBtn.style.display = 'none';
    actions.appendChild(skipBtn);
    skipBtn.addEventListener('click', function () {
      if (finished || !onlyBotsLeft()) return;
      stopBot(); cbar.hide();
      g.pending = cur && cur.darts.length ? { playerId: cur.playerId, darts: cur.darts } : null;
      cur = null;
      A.playOut(g);
      endGame();
    });
    var cbar = W.confirmBar(el);
    var board = null, keypad = null, unfit = null;
    var zoomOn = SD.store.settings().atwZoom !== false;
    var zoomBtn = null, lastZoomStage = null;
    // Zoom the board onto the part around the current number (e.g. aiming 1 -> roughly 12 round to 6),
    // or right in on the bulls for the green / bullseye stages.
    function applyZoom(stage) {
      if (!board || !board.setView) return;
      if (!zoomOn || stage == null) { board.setView(null); lastZoomStage = null; return; }
      if (stage === lastZoomStage) return;
      lastZoomStage = stage;
      if (stage === 25 || stage === 50) { board.setView({ x: 0, y: 0, size: 130 }); return; }
      var i = B.ORDER.indexOf(stage), a = i * 18 * Math.PI / 180;
      var c = 105;  // centre of the window, mm out from the bull towards the number
      board.setView({ x: Math.sin(a) * c, y: -Math.cos(a) * c, size: 265 });
    }

    function state() { return A.state(g); }
    function curDarts() { var st = state(); return cur && cur.playerId === st.currentId ? cur.darts : []; }
    function liveTarget() {
      var st = state(); if (!st.currentId) return null;
      var ev = A.evalTurn(S, st.players[st.currentId].progress, curDarts());
      return ev.target;
    }

    function buildInput() {
      if (board) { board.destroy(); board = null; }
      if (keypad) { keypad.destroy(); keypad = null; }
      if (unfit) { unfit(); unfit = null; }
      inputArea.innerHTML = '';
      builtMode = effMode();
      inputArea.className = 'input-area mode-' + builtMode;
      if (builtMode === 'board') {
        board = B.render(inputArea, { onDart: function (d) { addDart(d); } });
        var unfitSq = W.fitBoard(inputArea, board.el);
        var onRs = function () { lastZoomStage = null; setTimeout(update, 0); };
        window.addEventListener('resize', onRs);
        unfit = function () { unfitSq(); window.removeEventListener('resize', onRs); };
        lastZoomStage = null;
        zoomBtn = h('button', { class: 'atw-zoom-btn' + (zoomOn ? ' on' : '') }, zoomOn ? 'Full board' : 'Zoom in');
        zoomBtn.addEventListener('click', function () {
          zoomOn = !zoomOn; SD.store.saveSettings({ atwZoom: zoomOn });
          zoomBtn.textContent = zoomOn ? 'Full board' : 'Zoom in'; zoomBtn.classList.toggle('on', zoomOn);
          lastZoomStage = null; update();
        });
        inputArea.appendChild(zoomBtn);
        curDarts().forEach(function (d, i) { board.addMark(d.x, d.y, i + 1); });
      } else {
        keypad = W.keypad(inputArea, function (seg, mult) {
          var p = B.estimatedPoint(seg, mult, A.targetOf(S, liveTarget()));
          addDart({ x: p.x, y: p.y, seg: seg, mult: seg ? mult : 0, points: seg === 25 ? (mult === 2 ? 50 : 25) : seg * mult, estimated: true });
        });
      }
      modeBtn.textContent = mode === 'board' ? 'Keypad' : 'Board';
      update();
    }
    modeBtn.addEventListener('click', function () { mode = mode === 'board' ? 'keypad' : 'board'; SD.store.saveSettings({ inputMode: mode }); buildInput(); });
    hitBtn.addEventListener('click', function () {
      var t = liveTarget(); if (!t) return;
      var tg = A.targetOf(S, t), m = tg.mult;
      var p = tg.seg === 25 ? B.estimatedPoint(25, m) : B.targetPoint(tg.seg, m);
      addDart({ x: p.x, y: p.y, seg: tg.seg, mult: m, points: tg.seg === 25 ? (m === 2 ? 50 : 25) : tg.seg * m, estimated: true });
    });
    missBtn.addEventListener('click', function () {
      var p = B.estimatedPoint(0, 0, A.targetOf(S, liveTarget() || 20));
      addDart({ x: p.x, y: p.y, seg: 0, mult: 0, points: 0, estimated: true });
    });
    undoBtn.addEventListener('click', undo);
    endBtn.addEventListener('click', function () {
      ui.confirm('End the game now? Players are ranked by progress and darts.', { ok: 'End game' }).then(function (ok) {
        if (!ok || finished) return;
        stopBot(); cbar.hide(); cur = null; g.pending = null; endGame();
      });
    });

    function addDart(d, fromBot) {
      if (locked || finished) return;
      if (!fromBot && botTurn()) return;   // no human input while a bot throws
      var st = state(), pid = st.currentId; if (!pid) return;
      if (!cur || cur.playerId !== pid) cur = { playerId: pid, darts: [] };
      if (cur.darts.length >= 3) return;
      var t = A.evalTurn(S, st.players[pid].progress, cur.darts).target;
      d.target = A.targetOf(S, t);
      cur.darts.push(d);
      if (board) board.addMark(d.x, d.y, cur.darts.length);
      g.pending = { playerId: pid, darts: cur.darts };
      SD.store.saveGame(g);
      var ev = A.evalTurn(S, st.players[pid].progress, cur.darts);
      if (A.advance(S, st.seq, A.evalTurn(S, st.players[pid].progress, cur.darts.slice(0, -1)).progress, d) > A.evalTurn(S, st.players[pid].progress, cur.darts.slice(0, -1)).progress && navigator.vibrate) { try { navigator.vibrate([10, 40, 10]); } catch (_) {} }
      update();
      if (ev.ended) {
        locked = true; update();
        showEnded(pid, st, ev);
      }
    }
    function showEnded(pid, st, ev) {
      var name = esc(pmap[pid].name), bot = isBotId(pid);
      var ms = bot ? SD.bots.commitDelay() : confirmDelay;
      var hd = bot ? { onCommit: commit, noUndo: true } : { onCommit: commit, onUndo: undo };
      if (ev.finished) cbar.show('<b class="win">Finished!</b> <span class="muted">' + name + ' · ' + (st.players[pid].darts + ev.dartsUsed) + ' darts</span>', 'checkout', ms, hd);
      else cbar.show('<b>' + ev.hits + ' hit' + (ev.hits === 1 ? '' : 's') + '</b> <span class="muted">' + name + ' · next ' + targetLabel(S, ev.target) + '</span>', '', ms, hd);
    }

    /* ---- bots ---- */
    function scheduleBot() {
      if (botTimer || !botTurn() || locked) return;
      botTimer = setTimeout(botStep, SD.bots.speed());
    }
    function botStep() {
      botTimer = null;
      if (!botTurn() || locked) return;
      var st = state(), pid = st.currentId;
      var ev = A.evalTurn(S, st.players[pid].progress, curDarts());
      if (ev.ended) return;
      addDart(SD.bots.throwAt(pmap[pid].botLevel, SD.bots.atwAim(S, ev.target, pmap[pid].botLevel)), true);
    }
    function stopBot() { clearTimeout(botTimer); botTimer = null; }
    function lastHumanTurnIdx() {
      for (var k = g.turns.length - 1; k >= 0; k--) if (!isBotId(g.turns[k].playerId)) return k;
      return -1;
    }

    function commit() {
      if (!cur || finished) { locked = false; return; }
      var st = state(), pid = cur.playerId;
      var ev = A.commitTurn(g, cur.darts, st).ev;
      cur = null; g.pending = null; locked = false;
      if (board) board.clearMarks();
      var ns = syncAtw(g);
      if (ev.finished) {
        var place = ns.players[pid].finishOrder;
        ui.flash(place === 1 ? 'WINNER' : 'FINISHED', pmap[pid].name + ' · ' + ns.players[pid].finishedAtDart + ' darts', 'gameshot');
      }
      if (ns.allDone) { endGame(); return; }
      SD.store.saveGame(g);
      update();
    }

    function endGame() {
      finished = true; locked = false; stopBot();
      var st = syncAtw(g);
      var realWinner = g.winnerId;   // first player to finish (null if ended early with nobody done)
      if (!g.winnerId) g.winnerId = A.ranking(g)[0] || null;
      g.finishedAt = Date.now(); g.pending = null;
      SD.store.saveGame(g);
      SD.store.emit('gameFinished', g);
      var lad = SD.bots && realWinner && st.players[realWinner].finishOrder === 1 ? SD.bots.afterGame(g, 'atw') : [];
      if (board) board.clearMarks();
      update();
      setTimeout(function () { showAtwSummary(g, pmap, lad); }, 1500);
    }

    function undo() {
      if (finished) return;
      if (botTurn()) { ui.toast('Wait for the bot to finish its visit'); return; }
      if (hasBots && !(cur && cur.darts.length) && lastHumanTurnIdx() < 0) { ui.toast('Nothing to undo'); return; }
      stopBot();
      cbar.hide(); locked = false;
      if (cur && cur.darts.length) { cur.darts.pop(); if (!cur.darts.length) cur = null; }
      else if (g.turns.length) {
        var hk = hasBots ? lastHumanTurnIdx() : g.turns.length - 1;
        while (g.turns.length - 1 > hk) g.turns.pop();   // roll back bot visits since the last human dart
        var t = g.turns.pop();
        var ds = t.darts.slice(0, -1);
        cur = ds.length ? { playerId: t.playerId, darts: ds } : null;
      } else { ui.toast('Nothing to undo'); return; }
      g.pending = cur ? { playerId: cur.playerId, darts: cur.darts } : null;
      syncAtw(g);
      SD.store.saveGame(g);
      if (board) { board.clearMarks(); curDarts().forEach(function (d, i) { board.addMark(d.x, d.y, i + 1); }); }
      update();
    }

    function update() {
      if (effMode() !== builtMode) { buildInput(); return; }
      var st = state(), pid = st.currentId;
      var darts = curDarts();
      var bt = botTurn();
      el.classList.toggle('bot-turn', bt);
      var live = pid ? A.evalTurn(S, st.players[pid].progress, darts) : null;
      var rankIds = A.ranking(g);
      strips.innerHTML = '';
      players.forEach(function (p) {
        var s = st.players[p.id];
        var active = p.id === pid && !finished;
        var prog = active ? live.progress : s.progress;
        var dcount = s.darts + (active ? darts.length : 0);
        var row = h('div', { class: 'atw-row' + (active ? ' active' : '') + (s.finishedAtDart != null ? ' done' : '') + (p.isBot ? ' is-bot' : ''), style: { '--pc': p.color || '#22c55e' } });
        var head = h('div', { class: 'atw-head' },
          h('span', { class: 'atw-name' }, p.isBot && SD.bots ? SD.bots.shortName(p) : p.name, p.isBot ? h('span', { class: 'pc-bot' }, 'BOT L' + p.botLevel) : null),
          s.finishedAtDart != null ? h('span', { class: 'badge' }, '#' + (rankIds.indexOf(p.id) + 1) + ' · ' + s.finishedAtDart + ' darts')
            : h('span', { class: 'muted small' }, 'Target ', h('b', null, targetLabel(S, st.seq[Math.min(prog, st.seq.length - 1)])), ' · ' + dcount + ' darts'));
        var bar = h('div', { class: 'atw-cells' });
        st.seq.forEach(function (n, i) {
          bar.appendChild(h('span', { class: 'atw-cell' + (i < prog ? ' hit' : '') + (i === prog && s.finishedAtDart == null ? ' cur' : '') + (n === 25 && A.isHouse(S) ? ' green' : '') + (n === 50 ? ' red' : '') }, n === 50 ? 'BE' : n === 25 ? 'B' : String(n)));
        });
        row.appendChild(head); row.appendChild(bar);
        strips.appendChild(row);
      });
      turnRow.innerHTML = '';
      if (pid) {
        var slots = W.dartSlots(darts, 3);
        // mark hits
        var tmpP = st.players[pid].progress;
        darts.forEach(function (d, i) {
          var np = A.advance(S, st.seq, tmpP, d);
          if (np > tmpP) { slots.children[i].classList.add('hit'); if (np - tmpP > 1) slots.children[i].setAttribute('data-plus', '+' + (np - tmpP)); }
          tmpP = np;
        });
        turnRow.appendChild(h('div', { class: 'atw-target' }, h('span', { class: 'muted small' }, pmap[pid].name + ' aiming'), h('b', null, targetLabel(S, live.target))));
        turnRow.appendChild(slots);
        if (board) { var tg = A.targetOf(S, live.target); board.setTarget(tg.seg, (S.mode === 'any' || A.isHouse(S)) && live.target <= 20 ? 'all' : tg.mult); applyZoom(live.target); }
        hitBtn.textContent = 'Hit ' + targetLabel(S, live.target);
      } else if (board) board.setTarget(null);
      if (board) board.setEnabled(!locked && !finished && !bt);
      hitBtn.disabled = missBtn.disabled = locked || finished || bt;
      undoBtn.disabled = finished || bt || (!g.turns.length && !darts.length) || (hasBots && !darts.length && lastHumanTurnIdx() < 0);
      modeBtn.disabled = hasBots && (bt || onlyBotsLeft());
      var obl = onlyBotsLeft();
      skipBtn.style.display = obl ? '' : 'none';
      hitBtn.style.display = missBtn.style.display = obl ? 'none' : '';
      skipBtn.disabled = finished;
      if (hasBots && !finished) scheduleBot();
    }

    buildInput();
    (function () {   // resumed with a complete visit that was never committed
      if (!cur || !cur.darts.length || finished) return;
      var st = state(); if (cur.playerId !== st.currentId) return;
      var ev = A.evalTurn(S, st.players[cur.playerId].progress, cur.darts);
      if (ev.ended) { locked = true; update(); showEnded(cur.playerId, st, ev); }
    })();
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

  function showAtwSummary(g, pmap, ladder) {
    if (ui.hideFlash) ui.hideFlash();
    var st = A.state(g);
    var rank = A.ranking(g);
    var html = '<div class="table-wrap"><table class="stat-table"><thead><tr><th>#</th><th>Player</th><th>Darts</th><th>Hit %</th><th>Reached</th></tr></thead><tbody>';
    rank.forEach(function (id, i) {
      var s = st.players[id], p = pmap[id] || { name: '?' };
      html += '<tr><td>' + (i + 1) + '</td><td><span class="dot" style="background:' + esc(p.color) + '"></span>' + esc(p.name) + '</td><td>' + (s.finishedAtDart != null ? s.finishedAtDart : s.darts + '*') + '</td><td>' +
        (s.darts ? Math.round(s.hits / s.darts * 100) : 0) + '%</td><td>' + (s.finishedAtDart != null ? 'Done' : A.stageLabel(st.seq[s.progress])) + '</td></tr>';
    });
    html += '</tbody></table></div><p class="muted small">* did not finish</p>';
    var done = false;
    function fin() { if (done) return; done = true; SD.games.finish(g); }
    var body = h('div', { html: html });
    var banner = SD.bots && SD.bots.ladderBanner(ladder);
    if (banner) body.insertBefore(banner, body.firstChild);
    var acts = [{ label: 'Continue', primary: true, onClick: fin }];
    var next = SD.bots && SD.bots.nextLevelAction(ladder, g, 'atw', fin);
    if (next) acts.unshift(next);
    ui.modal({ title: 'Around the World — results', body: body, className: 'summary-modal', actions: acts, onClose: fin, dismissible: false });
  }
})();
