/* SmartDarts — app.js : home, history, game detail, settings; boots the UI (loaded last) */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var ui = SD.ui, h = ui.h, esc = ui.esc;

  function pname(id) { var p = SD.store.player(id); return p ? p.name : 'Deleted player'; }
  function pcolor(id) { var p = SD.store.player(id); return p ? p.color : '#475569'; }
  function fmtDate(ts) {
    var d = new Date(ts), now = new Date();
    var t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return 'Today ' + t;
    var y = new Date(now.getTime() - 864e5);
    if (d.toDateString() === y.toDateString()) return 'Yesterday ' + t;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) + ' ' + t;
  }
  function gameTitle(g) {
    if (g.type === 'bobs27') return "Bob's 27";
    if (g.type === 'x01') return g.settings.startScore + (g.settings.legs > 1 ? ' · Bo' + g.settings.legs : '') + (g.settings.doubleOut ? '' : ' · SO') + (g.settings.doubleIn ? ' · DI' : '');
    return 'Around the World' + (g.settings.mode === 'house' ? ' · House rules' : g.settings.mode !== 'any' ? ' · ' + g.settings.mode : '');
  }
  function gameScoreLine(g) {
    if (g.type === 'x01' && g.settings.legs > 1) {
      return g.playerIds.map(function (id) { return g.legWinners.filter(function (w) { return w === id; }).length; }).join('–');
    }
    return '';
  }

  function gameRow(g) {
    var names = g.playerIds.map(function (id) {
      var won = g.winnerId === id && g.finishedAt;
      return '<span class="' + (won ? 'winner' : '') + '"><i class="dot" style="background:' + esc(pcolor(id)) + '"></i>' + esc(pname(id)) + '</span>';
    }).join('<span class="vs">vs</span>');
    var right = g.finishedAt ? (gameScoreLine(g) || (g.playerIds.length > 1 ? '' : 'Solo')) : '<span class="badge badge-live">Live</span>';
    var row = h('button', { class: 'list-row game-row' },
      h('div', { class: 'gr-type ' + g.type }, g.type === 'x01' ? String(g.settings.startScore) : g.type === 'bobs27' ? 'B27' : 'ATW'),
      h('div', { class: 'lr-main' },
        h('div', { class: 'lr-title', html: names }),
        h('div', { class: 'lr-sub muted small' }, gameTitle(g) + ' · ' + fmtDate(g.startedAt) + (g.tournamentId ? ' · Cup' : ''))),
      h('div', { class: 'gr-right', html: right }));
    row.addEventListener('click', function () {
      if (!g.finishedAt) SD.games.resume(g.id); else ui.go('game-detail', { id: g.id });
    });
    return row;
  }

  /* ---------------- Home ---------------- */
  ui.register('home', {
    title: 'SmartDarts', tab: 'play',
    render: function (el) {
      var gear = h('button', { class: 'hdr-btn', 'aria-label': 'Settings', html: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' });
      gear.addEventListener('click', function () { ui.go('settings'); });
      ui.setActions(gear);

      var live = SD.store.games(function (g) { return !g.finishedAt; });
      live.slice(0, 3).forEach(function (g) {
        var sub;
        if (g.type === 'x01' && SD.x01) {
          var st = SD.x01.state(g);
          sub = g.playerIds.map(function (id) { return esc(pname(id)) + ' <b>' + st.players[id].remaining + '</b>'; }).join(' · ');
        } else if (g.type === 'atw' && SD.atw) {
          var as = SD.atw.state(g);
          sub = g.playerIds.map(function (id) { var p = as.players[id].progress; return esc(pname(id)) + ' <b>' + (p >= as.seq.length ? '✓' : SD.atw.stageLabel(as.seq[p])) + '</b>'; }).join(' · ');
        } else if (g.type === 'bobs27' && SD.bobs27) {
          var bs = SD.bobs27.state(g);
          sub = (bs.current ? SD.bobs27.label(bs.current.seg) + ' · ' : '') + g.playerIds.map(function (id) { return esc(pname(id)) + ' <b>' + bs.players[id].score + '</b>'; }).join(' · ');
        }
        var card = h('div', { class: 'resume-card' },
          h('div', { class: 'rc-main' },
            h('div', { class: 'rc-label' }, 'Unfinished · ' + fmtDate(g.startedAt)),
            h('div', { class: 'rc-title' }, gameTitle(g)),
            h('div', { class: 'rc-sub small', html: sub || '' })),
          h('div', { class: 'rc-btns' },
            h('button', { class: 'btn btn-primary', onclick: function () { SD.games.resume(g.id); } }, 'Resume'),
            h('button', { class: 'btn btn-ghost btn-sm rc-discard', onclick: function () {
              ui.confirm('Discard this unfinished game?', { ok: 'Discard', danger: true }).then(function (ok) { if (ok) { SD.store.deleteGame(g.id); ui.refresh(); } });
            } }, 'Discard')));
        el.appendChild(card);
      });

      var modes = h('div', { class: 'mode-grid' });
      function modeBtn(cls, title, sub, icon, fn) {
        var b = h('button', { class: 'mode-btn ' + cls }, h('div', { class: 'mb-icon', html: icon }), h('div', { class: 'mb-text' }, h('div', { class: 'mb-title' }, title), h('div', { class: 'mb-sub' }, sub)));
        b.addEventListener('click', fn);
        modes.appendChild(b);
      }
      modeBtn('big x01', 'X01', '301 · 501 · 701 — legs, double out',
        '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="24" cy="24" r="12" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="24" cy="24" r="4" fill="currentColor"/></svg>',
        function () { ui.go('x01-setup'); });
      modeBtn('atw', 'Around the World', '1 → 20 → Bull',
        '<svg viewBox="0 0 48 48"><path d="M24 6a18 18 0 1 1-17 12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M4 12l3 7 7-3" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        function () { ui.go('atw-setup'); });
      if (SD.bobs27) modeBtn('b27', "Bob's 27", 'Doubles drill · D1 → Bull',
        '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 4a20 20 0 0 1 14.1 5.9l-3.5 3.5A15 15 0 0 0 24 9z" fill="currentColor"/><circle cx="24" cy="24" r="3.5" fill="currentColor"/></svg>',
        function () { ui.go('bobs27-setup'); });
      if (SD.career) modeBtn('career', 'Career', 'Pub Night → World Championship',
        '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
        function () { ui.go('career'); });
      if (SD.bots) modeBtn('bots', 'Bot ladder', 'Beat 20 bots, level by level',
        '<svg viewBox="0 0 24 24"><rect x="4" y="7" width="16" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9.5" cy="13" r="1.5" fill="currentColor"/><circle cx="14.5" cy="13" r="1.5" fill="currentColor"/><path d="M12 7V4M9 4h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
        function () { ui.go('bots'); });
      modeBtn('cup', 'Tournament', 'Knockout & leagues',
        '<svg viewBox="0 0 24 24"><path d="M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        function () { ui.go('tournaments'); });
      modeBtn('tips', 'Tips', 'Coaching from your darts',
        '<svg viewBox="0 0 24 24"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9V16h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        function () { ui.go('tips'); });
      modeBtn('hist', 'History', 'All your games',
        '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        function () { ui.go('history'); });
      el.appendChild(modes);

      var recent = SD.store.games(function (g) { return !!g.finishedAt && !g.simulated; });
      var head = h('div', { class: 'section-head' }, h('h3', null, 'Recent games'));
      if (recent.length) head.appendChild(h('button', { class: 'link', onclick: function () { ui.go('history'); } }, 'See all'));
      el.appendChild(head);
      if (!recent.length) {
        el.appendChild(h('div', { class: 'card muted small center' }, SD.store.players().length ? 'No finished games yet. Start an X01 game above!' : 'Welcome! Add players and start your first game.'));
      } else {
        var list = h('div', { class: 'list' });
        recent.slice(0, 6).forEach(function (g) { list.appendChild(gameRow(g)); });
        el.appendChild(list);
      }
    }
  });

  /* ---------------- History ---------------- */
  ui.register('history', {
    title: function (p) { return p.playerId ? pname(p.playerId) + ' · history' : 'Game history'; }, tab: 'play',
    render: function (el, params) {
      var filter = params.type || 'all';
      var bar = h('div', { class: 'segmented' });
      [['all', 'All'], ['x01', 'X01'], ['atw', 'ATW'], ['bobs27', "Bob's 27"], ['live', 'Unfinished']].forEach(function (f) {
        var b = h('button', { class: 'seg' + (filter === f[0] ? ' on' : '') }, f[1]);
        b.addEventListener('click', function () { params.type = f[0]; ui.refresh(); });
        bar.appendChild(b);
      });
      el.appendChild(bar);
      var games = SD.store.games(function (g) {
        if (params.playerId && g.playerIds.indexOf(params.playerId) < 0) return false;
        if (g.simulated && !params.playerId) return false;   // simulated bot-vs-bot tournament games
        if (filter === 'live') return !g.finishedAt;
        if (filter !== 'all' && g.type !== filter) return false;
        return true;
      });
      if (!games.length) { el.appendChild(h('div', { class: 'empty' }, h('p', { class: 'muted' }, 'No games here yet.'))); return; }
      var list = h('div', { class: 'list', style: { marginTop: '12px' } });
      games.forEach(function (g) { list.appendChild(gameRow(g)); });
      el.appendChild(list);
    }
  });

  /* ---------------- Game detail ---------------- */
  ui.register('game-detail', {
    title: 'Game', tab: 'play',
    render: function (el, params) {
      var g = SD.store.game(params.id);
      if (!g) { el.appendChild(h('div', { class: 'empty' }, h('h3', null, 'Game not found'))); return; }
      ui.setTitle(gameTitle(g));
      var del = h('button', { class: 'hdr-btn', 'aria-label': 'Delete game', html: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
      del.addEventListener('click', function () {
        ui.confirm('Delete this game permanently? Stats will be recalculated.', { ok: 'Delete', danger: true }).then(function (ok) {
          if (!ok) return;
          SD.store.deleteGame(g.id); ui.toast('Game deleted');
          if (!ui.back()) ui.go('home', {}, { reset: true });
        });
      });
      ui.setActions(del);

      var hero = h('div', { class: 'card detail-hero' });
      hero.appendChild(h('div', { class: 'muted small' }, fmtDate(g.startedAt) + (g.finishedAt ? ' · ' + Math.max(1, Math.round((g.finishedAt - g.startedAt) / 60000)) + ' min' : ' · in progress') + (g.tournamentId ? ' · Tournament match' : '')));
      if (g.winnerId) hero.appendChild(h('div', { class: 'detail-winner' }, h('span', { class: 'muted' }, 'Winner '), h('b', null, pname(g.winnerId)), gameScoreLine(g) ? h('span', { class: 'detail-score' }, gameScoreLine(g)) : null));
      if (!g.finishedAt) hero.appendChild(h('button', { class: 'btn btn-primary btn-block', style: { marginTop: '10px' }, onclick: function () { SD.games.resume(g.id); } }, 'Resume game'));
      el.appendChild(hero);

      if (g.type === 'bobs27') { if (SD.bobs27) SD.bobs27.detail(el, g); }
      else if (g.type === 'x01') x01Detail(el, g); else atwDetail(el, g);
      if (g.tournamentId) el.appendChild(h('button', { class: 'btn btn-ghost btn-block', style: { marginTop: '12px' }, onclick: function () { ui.go('tournament', { id: g.tournamentId }); } }, 'Open tournament'));
    }
  });

  function x01Detail(el, g) {
    if (SD.x01) {
      var stats = g.playerIds.map(function (id) { return SD.x01.playerStats(g, id); });
      var t = '<table class="stat-table"><thead><tr><th></th>' + g.playerIds.map(function (id) { return '<th><span class="dot" style="background:' + esc(pcolor(id)) + '"></span>' + esc(pname(id)) + '</th>'; }).join('') + '</tr></thead><tbody>';
      [['Legs', function (s) { return s.legsWon; }], ['3-dart avg', function (s) { return s.avg3.toFixed(1); }], ['First 9', function (s) { return s.first9.toFixed(1); }],
        ['Checkout', function (s) { return s.attempts ? Math.round(s.checkoutPct) + '% (' + s.hits + '/' + s.attempts + ')' : '–'; }], ['180s', function (s) { return s.c180; }],
        ['100+', function (s) { return s.c100 + s.c140; }], ['Best finish', function (s) { return s.highestFinish || '–'; }], ['Darts', function (s) { return s.darts; }]].forEach(function (r) {
        t += '<tr><td>' + r[0] + '</td>' + stats.map(function (s) { return '<td>' + r[1](s) + '</td>'; }).join('') + '</tr>';
      });
      t += '</tbody></table>';
      el.appendChild(h('div', { class: 'card table-wrap', html: t }));
    }
    var legs = {};
    g.turns.forEach(function (t) { (legs[t.leg] = legs[t.leg] || []).push(t); });
    Object.keys(legs).sort(function (a, b) { return a - b; }).forEach(function (leg) {
      var turns = legs[leg];
      var winner = g.legWinners[leg - 1];
      var byP = {}; g.playerIds.forEach(function (id) { byP[id] = []; });
      turns.forEach(function (t) { if (byP[t.playerId]) byP[t.playerId].push(t); });
      var rounds = Math.max.apply(null, g.playerIds.map(function (id) { return byP[id].length; }));
      var html = '<div class="leg-head"><b>Leg ' + leg + '</b>' + (winner ? '<span class="muted small">won by <b style="color:' + esc(pcolor(winner)) + '">' + esc(pname(winner)) + '</b></span>' : '<span class="muted small">in progress</span>') + '</div>';
      html += '<table class="turn-table"><thead><tr><th>#</th>' + g.playerIds.map(function (id) { return '<th colspan="2">' + esc(pname(id)) + '</th>'; }).join('') + '</tr></thead><tbody>';
      for (var r = 0; r < rounds; r++) {
        html += '<tr><td class="muted">' + ((r + 1) * 3) + '</td>';
        g.playerIds.forEach(function (id) {
          var t = byP[id][r];
          if (!t) { html += '<td></td><td></td>'; return; }
          var after = t.bust ? t.remainingBefore : t.remainingBefore - t.score;
          var cls = t.bust ? 'bust' : t.checkout ? 'co' : t.score >= 100 ? 'ton' : '';
          var dl = t.darts.map(function (d) { return SD.board.label(d.seg, d.mult).replace(/^S/, ''); }).join(' ');
          html += '<td class="sc ' + cls + '" title="' + esc(dl) + '">' + (t.bust ? 'BUST' : t.score) + '<div class="darts-mini">' + esc(dl) + '</div></td><td class="rem">' + after + '</td>';
        });
        html += '</tr>';
      }
      html += '</tbody></table>';
      el.appendChild(h('div', { class: 'card table-wrap', html: html }));
    });
  }

  function atwDetail(el, g) {
    if (!SD.atw) return;
    var st = SD.atw.state(g), rank = SD.atw.ranking(g);
    var t = '<table class="stat-table"><thead><tr><th>#</th><th>Player</th><th>Darts</th><th>Hit %</th><th>Result</th></tr></thead><tbody>';
    rank.forEach(function (id, i) {
      var s = st.players[id];
      t += '<tr><td>' + (i + 1) + '</td><td><span class="dot" style="background:' + esc(pcolor(id)) + '"></span>' + esc(pname(id)) + '</td><td>' + s.darts + '</td><td>' + (s.darts ? Math.round(s.hits / s.darts * 100) : 0) + '%</td><td>' +
        (s.finishedAtDart != null ? 'Finished' : 'Reached ' + SD.atw.stageLabel(st.seq[s.progress])) + '</td></tr>';
    });
    t += '</tbody></table>';
    el.appendChild(h('div', { class: 'card table-wrap', html: '<div class="leg-head"><b>' + esc(g.settings.mode === 'house' ? 'House rules (+1/+2/+3, green then bullseye)' : g.settings.mode === 'any' ? 'Any segment' : g.settings.mode) + (g.settings.mode !== 'house' && g.settings.includeBull ? ' · with bull' : '') + '</b></div>' + t }));
    if (SD.tips && SD.tips.atwGameSummary) rank.forEach(function (id) { var s = SD.tips.atwGameSummary(g, id); if (s) el.appendChild(s); });
    var turns = '<table class="turn-table"><thead><tr><th>Player</th><th>Target</th><th>Darts</th><th>Hits</th></tr></thead><tbody>';
    g.turns.forEach(function (tu) {
      var tgt = st.seq[Math.min(tu.remainingBefore, st.seq.length - 1)];
      turns += '<tr><td>' + esc(pname(tu.playerId)) + '</td><td>' + (tgt === 25 ? 'Bull' : tgt) + '</td><td class="darts-mini">' + tu.darts.map(function (d) { return SD.board.label(d.seg, d.mult).replace(/^S/, ''); }).join(' ') + '</td><td>' + tu.score + (tu.checkout ? ' ✓' : '') + '</td></tr>';
    });
    turns += '</tbody></table>';
    el.appendChild(h('div', { class: 'card table-wrap', html: '<div class="leg-head"><b>Turns</b></div>' + turns }));
  }

  /* ---------------- Settings ---------------- */
  ui.register('settings', {
    title: 'Settings', tab: 'play',
    render: function (el) {
      var s = SD.store.settings();
      var card = h('div', { class: 'card' });
      card.appendChild(SD.gameUI.seg('Default input', [{ label: 'Dartboard', value: 'board' }, { label: 'Keypad', value: 'keypad' }], s.inputMode, function (v) { SD.store.saveSettings({ inputMode: v }); ui.toast('Saved'); }));
      card.appendChild(SD.gameUI.seg('Turn confirmation', [{ label: 'Fast', value: 900 }, { label: 'Normal', value: 1600 }, { label: 'Slow', value: 2600 }], s.confirmDelay, function (v) { SD.store.saveSettings({ confirmDelay: v }); ui.toast('Saved'); }));
      if (SD.bots) card.appendChild(SD.gameUI.seg('Bot speed', [{ label: 'Slow', value: 'slow' }, { label: 'Normal', value: 'normal' }, { label: 'Fast', value: 'fast' }, { label: 'Instant', value: 'instant' }], SD.bots.speedName(), function (v) { SD.store.saveSettings({ botSpeed: v }); ui.toast('Saved'); }));
      el.appendChild(card);

      var data = h('div', { class: 'card' });
      data.appendChild(h('h3', null, 'Backup'));
      data.appendChild(h('p', { class: 'muted small' }, 'All data is stored only on this device. Export a backup to keep it safe or move it to another phone.'));
      data.appendChild(h('div', { class: 'btn-col' },
        h('button', { class: 'btn btn-primary btn-block', onclick: exportData }, 'Export backup'),
        h('button', { class: 'btn btn-ghost btn-block', onclick: importData }, 'Import backup'),
        h('button', { class: 'btn btn-danger btn-block', onclick: resetData }, 'Reset all data')));
      el.appendChild(data);
      if (SD.updater) el.appendChild(SD.updater.settingsCard());

      var counts = SD.store.players().length + ' players · ' + SD.store.games().length + ' games · ' + SD.store.tournaments().length + ' tournaments';
      el.appendChild(h('p', { class: 'muted small center' }, 'SmartDarts offline · ' + counts));
    }
  });

  function exportData() {
    var json = SD.store.exportJSON();
    if (window.SDNative && typeof window.SDNative.shareText === 'function') {
      try { window.SDNative.shareText(json); return; } catch (e) { console.error(e); }
    }
    var ta = h('textarea', { class: 'input mono', rows: 10, readonly: true }, json);
    ui.modal({
      title: 'Export backup', body: [h('p', { class: 'muted small' }, 'Copy this text and keep it somewhere safe.'), ta],
      actions: [
        { label: 'Close' },
        { label: 'Copy', primary: true, onClick: function () {
          ta.select();
          var ok = false;
          try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(json); ok = true; } } catch (e) {}
          try { ok = document.execCommand('copy') || ok; } catch (e) {}
          ui.toast(ok ? 'Copied to clipboard' : 'Select the text and copy it');
          return false;
        } }
      ]
    });
    setTimeout(function () { ta.focus(); ta.select(); }, 80);
  }
  function importData() {
    var ta = h('textarea', { class: 'input mono', rows: 10, placeholder: 'Paste backup JSON here' });
    ui.modal({
      title: 'Import backup', body: [h('p', { class: 'muted small' }, 'This replaces all current data on this device.'), ta],
      actions: [
        { label: 'Cancel' },
        { label: 'Import', primary: true, onClick: function () {
          try { SD.store.importJSON(ta.value.trim()); ui.toast('Backup imported'); ui.go('home', {}, { reset: true }); }
          catch (e) { ui.toast('Import failed: ' + (e.message || 'invalid JSON')); return false; }
        } }
      ]
    });
  }
  function resetData() {
    ui.confirm('Delete ALL players, games and tournaments? This cannot be undone.', { ok: 'Reset', danger: true }).then(function (ok) {
      if (!ok) return;
      SD.store.reset(); ui.toast('All data reset'); ui.go('home', {}, { reset: true });
    });
  }

  SD.app = { gameTitle: gameTitle, fmtDate: fmtDate, gameRow: gameRow };

  function boot() { ui.start(); if (SD.updater) SD.updater.autoCheck(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
