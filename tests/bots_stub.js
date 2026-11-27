/* Test stub of SD.bots (Agent A's real bots.js replaces this). Follows docs/BOTS.md API. */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var NAMES = ['', 'Rookie Rob', 'Casual Cath', 'Pub Pete', 'Steady Sue', 'League Lou', 'Club Colin', 'Darts Dee', 'Treble Tom', 'County Kate', 'Sharp Sam',
    'Arrow Ann', 'Pro Phil', 'Ace Alice', 'Big Ben', 'Laser Lee', 'Elite Ella', 'Master Mo', 'Champ Chris', 'Legend Lin', 'World Wes'];
  var LEVELS = {};
  for (var l = 1; l <= 20; l++) LEVELS[l] = { level: l, name: NAMES[l] + ' (L' + l + ')', avg3: [0, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 64, 68, 72, 76, 80, 84, 88, 92, 97, 102][l], sigma: 70 - l * 3 };
  var B = {
    LEVELS: LEVELS, rng: Math.random, stub: true,
    player: function (level) {
      var ex = SD.store.players().filter(function (p) { return p.isBot && p.botLevel === level; })[0];
      if (ex) return ex;
      return SD.store.savePlayer({ name: LEVELS[level].name, color: '#64748b', isBot: true, botLevel: level });
    },
    throwAt: function (level, aim) {
      var tp = SD.board.targetPoint(aim.seg, aim.mult), s = LEVELS[level].sigma;
      var u = Math.max(1e-9, B.rng()), v = B.rng(), r = Math.sqrt(-2 * Math.log(u)) * s;
      var x = tp.x + r * Math.cos(2 * Math.PI * v), y = tp.y + r * Math.sin(2 * Math.PI * v);
      var sc = SD.board.scoreAt(x, y);
      return { x: x, y: y, seg: sc.seg, mult: sc.mult, points: sc.points, target: { seg: aim.seg, mult: aim.mult }, bot: true };
    },
    x01Aim: function (rem, dartsLeft, settings, isIn) { return SD.x01.defaultAim(rem, dartsLeft, settings, isIn); },
    atwAim: function (settings, stage) { return stage === 50 ? { seg: 25, mult: 2 } : { seg: stage, mult: 1 }; },
    bobsAim: function (stage) { return { seg: stage === 25 ? 25 : stage, mult: 2 }; },
    speed: function () { var s = SD.store.settings().botSpeed || 'fast'; return { slow: 900, normal: 550, fast: 200, instant: 0 }[s]; },
    simulateX01: function (o) {
      var X = SD.x01, S = Object.assign({ startScore: 501, doubleOut: true, doubleIn: false, legs: 1 }, o.settings || {});
      var g = { id: SD.store.uid(), type: 'x01', startedAt: Date.now(), finishedAt: null, playerIds: o.playerIds.slice(), winnerId: null, settings: S, turns: [], legWinners: [], simulated: true };
      if (o.tournamentId) g.tournamentId = o.tournamentId;
      if (o.matchId) g.matchId = o.matchId;
      var lv = {}; g.playerIds.forEach(function (id) { var p = SD.store.player(id); lv[id] = p && p.botLevel || 5; });
      for (var guard = 0; guard < 5000 && !g.finishedAt; guard++) {
        var st = X.state(g), pid = st.currentId, ps = st.players[pid], darts = [], ev;
        for (var i = 0; i < 3; i++) {
          var e0 = X.evalTurn(ps.remaining, ps.isIn, darts, S);
          var aim = B.x01Aim(e0.remaining, 3 - i, S, e0.isIn);
          darts.push(B.throwAt(lv[pid], aim));
          ev = X.evalTurn(ps.remaining, ps.isIn, darts, S);
          if (ev.ended) break;
        }
        g.turns.push({ playerId: pid, leg: st.leg, set: 1, darts: darts.slice(0, ev.dartsUsed), score: ev.score, bust: ev.bust, remainingBefore: ps.remaining, checkout: ev.checkout });
        if (ev.checkout) {
          g.legWinners.push(pid);
          if (g.legWinners.filter(function (w) { return w === pid; }).length >= X.legsToWin(S)) { g.finishedAt = Date.now(); g.winnerId = pid; }
        }
      }
      return g;
    },
    ladder: function (mode) { var L = (SD.store.settings().botLadder || {})[mode] || { unlocked: 1, beaten: [] }; return { unlocked: L.unlocked || 1, beaten: (L.beaten || []).slice() }; },
    recordResult: function (mode, level, userWon) {
      var all = SD.store.settings().botLadder || {}, L = all[mode] || { unlocked: 1, beaten: [] };
      if (userWon) { if (L.beaten.indexOf(level) < 0) L.beaten.push(level); L.unlocked = Math.max(L.unlocked, Math.min(20, level + 1)); }
      all[mode] = L; SD.store.saveSettings({ botLadder: all });
      window.__recorded = (window.__recorded || []).concat([[mode, level, userWon]]);
    }
  };
  SD.bots = B;
})();
