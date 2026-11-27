/* SmartDarts — players.js : player list, player page, add/edit/delete */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};
  var ui = SD.ui, h = ui.h;

  function quickStats(pid) {
    var games = SD.store.games(function (g) { return g.finishedAt && g.playerIds.indexOf(pid) >= 0; });
    var wins = 0, darts = 0, pts = 0, c180 = 0, hiFin = 0, x01 = 0, atwBest = null;
    games.forEach(function (g) {
      if (g.winnerId === pid && g.playerIds.length > 1) wins++;
      if (g.type === 'x01') {
        x01++;
        g.turns.forEach(function (t) {
          if (t.playerId !== pid) return;
          darts += t.darts.length; pts += t.bust ? 0 : t.score;
          if (!t.bust && t.score === 180) c180++;
          if (t.checkout && t.score > hiFin) hiFin = t.score;
        });
      } else if (g.type === 'atw' && g.atw && g.atw[pid] && g.atw[pid].finishedAtDart != null) {
        var d = g.atw[pid].finishedAtDart;
        if (atwBest == null || d < atwBest) atwBest = d;
      }
    });
    var multi = games.filter(function (g) { return g.playerIds.length > 1; }).length;
    return { games: games.length, multi: multi, wins: wins, avg3: darts ? pts / darts * 3 : 0, c180: c180, hiFin: hiFin, x01: x01, atwBest: atwBest };
  }
  SD.players = { quickStats: quickStats, edit: editPlayer };

  function editPlayer(p, onSaved) {
    var isNew = !p;
    p = p ? Object.assign({}, p) : { name: '', color: ui.PALETTE[SD.store.players().length % ui.PALETTE.length] };
    var name = h('input', { class: 'input', value: p.name, placeholder: 'Name', maxlength: 24 });
    var sw = h('div', { class: 'swatches' });
    function drawSw() {
      sw.innerHTML = '';
      ui.PALETTE.forEach(function (c) {
        var b = h('button', { class: 'swatch' + (c === p.color ? ' on' : ''), style: { background: c }, 'aria-label': c });
        b.addEventListener('click', function () { p.color = c; drawSw(); });
        sw.appendChild(b);
      });
    }
    drawSw();
    var m = ui.modal({
      title: isNew ? 'New player' : 'Edit player',
      body: [h('div', { class: 'field' }, h('div', { class: 'field-label' }, 'Name'), name), h('div', { class: 'field' }, h('div', { class: 'field-label' }, 'Colour'), sw)],
      actions: [
        { label: 'Cancel' },
        { label: 'Save', primary: true, onClick: function () {
          var n = name.value.trim();
          if (!n) { ui.toast('Enter a name'); return false; }
          var dup = SD.store.players().some(function (x) { return x.id !== p.id && x.name.toLowerCase() === n.toLowerCase(); });
          if (dup) { ui.toast('That name is already used'); return false; }
          p.name = n;
          var saved = SD.store.savePlayer(p);
          if (onSaved) onSaved(saved);
        } }
      ]
    });
    setTimeout(function () { if (isNew) name.focus(); }, 60);
    return m;
  }

  ui.register('players', {
    title: 'Players', tab: 'players',
    render: function (el) {
      var add = h('button', { class: 'hdr-btn hdr-text', 'aria-label': 'Add player' }, '+ Add');
      add.addEventListener('click', function () { editPlayer(null, function () { ui.refresh(); }); });
      ui.setActions(add);
      var players = SD.store.players();
      if (!players.length) {
        el.appendChild(h('div', { class: 'empty' },
          h('h3', null, 'No players yet'),
          h('p', { class: 'muted' }, 'Add yourself and your friends to start tracking games and stats.'),
          h('button', { class: 'btn btn-primary', onclick: function () { editPlayer(null, function () { ui.refresh(); }); } }, 'Add player')));
        return;
      }
      var list = h('div', { class: 'list' });
      players.forEach(function (p) {
        var q = quickStats(p.id);
        var row = h('button', { class: 'list-row' },
          ui.avatar(p),
          h('div', { class: 'lr-main' }, h('div', { class: 'lr-title' }, p.name),
            h('div', { class: 'lr-sub muted small' }, q.games + ' games · ' + q.wins + ' wins' + (q.x01 ? ' · avg ' + q.avg3.toFixed(1) : ''))),
          h('span', { class: 'chev' }, '›'));
        row.addEventListener('click', function () { ui.go('player', { id: p.id }); });
        list.appendChild(row);
      });
      el.appendChild(list);
      el.appendChild(h('button', { class: 'btn btn-ghost btn-block', style: { marginTop: '12px' }, onclick: function () { editPlayer(null, function () { ui.refresh(); }); } }, '+ Add player'));
    }
  });

  ui.register('player', {
    title: function (pr) { var p = SD.store.player(pr.id); return p ? p.name : 'Player'; }, tab: 'players',
    render: function (el, params) {
      var p = SD.store.player(params.id);
      if (!p) { el.appendChild(h('div', { class: 'empty' }, h('h3', null, 'Player not found'))); return; }
      var q = quickStats(p.id);
      el.appendChild(h('div', { class: 'card player-hero', style: { '--pc': p.color } },
        ui.avatar(p, 'lg'),
        h('div', null, h('div', { class: 'hero-name' }, p.name), h('div', { class: 'muted small' }, 'Joined ' + new Date(p.createdAt || Date.now()).toLocaleDateString()))));
      var grid = h('div', { class: 'stat-grid' });
      [['Games', q.games], ['Wins', q.wins], ['Win %', q.multi ? Math.round(q.wins / q.multi * 100) + '%' : '–'], ['3-dart avg', q.x01 ? q.avg3.toFixed(1) : '–'],
        ['180s', q.c180], ['Best finish', q.hiFin || '–'], ['ATW best', q.atwBest != null ? q.atwBest + ' darts' : '–'], ['X01 games', q.x01]].forEach(function (s) {
        grid.appendChild(h('div', { class: 'stat' }, h('div', { class: 'stat-v' }, String(s[1])), h('div', { class: 'stat-k' }, s[0])));
      });
      el.appendChild(grid);
      var btns = h('div', { class: 'btn-col' });
      btns.appendChild(h('button', { class: 'btn btn-primary btn-block', onclick: function () { ui.go('stats', { playerId: p.id }); } }, 'Detailed stats & heatmap'));
      btns.appendChild(h('button', { class: 'btn btn-ghost btn-block', onclick: function () { ui.go('tips', { playerId: p.id }); } }, 'Coaching tips'));
      btns.appendChild(h('button', { class: 'btn btn-ghost btn-block', onclick: function () { ui.go('history', { playerId: p.id }); } }, 'Game history'));
      btns.appendChild(h('div', { class: 'row gap' },
        h('button', { class: 'btn btn-ghost', style: { flex: 1 }, onclick: function () { editPlayer(p, function () { ui.refresh(); }); } }, 'Edit'),
        h('button', { class: 'btn btn-danger', style: { flex: 1 }, onclick: function () {
          ui.confirm('Delete ' + p.name + '? Their past games stay in history.', { ok: 'Delete', danger: true }).then(function (ok) {
            if (!ok) return;
            SD.store.deletePlayer(p.id);
            ui.toast('Player deleted');
            ui.back() || ui.go('players', {}, { reset: true });
          });
        } }, 'Delete')));
      el.appendChild(btns);
    }
  });
})();
