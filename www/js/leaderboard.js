/* SmartDarts — leaderboard.js (Agent B)
 * 'leaderboard' route: rankings across all players + Elo rating (SD.leaderboard.ratings()).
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

  /* ---------- Elo ---------- */
  var ELO_START = 1000, ELO_K = 32;
  /* bots have a fixed, seeded rating by level so that beating them moves a human's rating sensibly */
  function botRating(level) { return 600 + (+level || 1) * 45; }
  function botLevelOf(pid) { var p = U.player(pid); return p && p.isBot ? (p.botLevel || 1) : 0; }

  function gameTime(g) { return U.toTime(g.finishedAt) || U.toTime(g.startedAt) || 0; }
  function tScore(t) { return (SD.stats && SD.stats._turnScore) ? SD.stats._turnScore(t) : (t.bust ? 0 : (t.score || 0)); }

  /* Finishing order for a finished x01 game: array of {pid, key} best first. */
  function finishOrder(g) {
    var pids = g.playerIds || [];
    var legs = {}, lastRem = {};
    pids.forEach(function (p) { legs[p] = 0; lastRem[p] = (g.settings && g.settings.startScore) || 501; });
    (g.legWinners || []).forEach(function (w) { if (legs[w] != null) legs[w]++; });
    var turns = g.turns || [];
    var lastLeg = turns.length ? turns[turns.length - 1].leg : null;
    turns.forEach(function (t) {
      if (t.leg !== lastLeg || lastRem[t.playerId] == null) return;
      var rb = typeof t.remainingBefore === 'number' ? t.remainingBefore : lastRem[t.playerId];
      lastRem[t.playerId] = t.bust ? rb : rb - tScore(t);
    });
    return pids.map(function (p) {
      return { pid: p, win: p === g.winnerId ? 1 : 0, legs: legs[p], rem: lastRem[p] };
    }).sort(function (a, b) { return (b.win - a.win) || (b.legs - a.legs) || (a.rem - b.rem); });
  }

  function cmp(a, b) {
    if (a.win !== b.win) return a.win > b.win ? 1 : 0;
    if (a.legs !== b.legs) return a.legs > b.legs ? 1 : 0;
    if (a.rem !== b.rem) return a.rem < b.rem ? 1 : 0;
    return 0.5;
  }

  /* Replay finished multi-player X01 games in date order. Returns {pid: {rating, games, peak, history:[{date, rating}]}} */
  function ratings() {
    var R = {};
    var botLv = {};
    U.players().forEach(function (p) { if (p.isBot) botLv[p.id] = p.botLevel || 1; });
    function get(p) {
      if (R[p]) return R[p];
      var r0 = botLv[p] ? botRating(botLv[p]) : ELO_START;
      return (R[p] = { rating: r0, games: 0, peak: r0, wins: 0, history: [], bot: !!botLv[p], fixed: !!botLv[p] });
    }
    U.players().forEach(function (p) { get(p.id); });
    var list = U.games(function (g) { return g.type === 'x01' && g.finishedAt && (g.playerIds || []).length >= 2 && g.winnerId; })
      .slice().sort(function (a, b) { return gameTime(a) - gameTime(b); });
    list.forEach(function (g) {
      // bot-only games cannot change any rating (bots are fixed)
      if ((g.playerIds || []).every(function (id) { return botLv[id]; })) return;
      var ord = finishOrder(g);
      var n = ord.length, k = ELO_K / (n - 1);
      var delta = {};
      ord.forEach(function (o) { delta[o.pid] = 0; });
      for (var i = 0; i < n; i++) {
        for (var j = i + 1; j < n; j++) {
          var A = ord[i], B = ord[j];
          var ra = get(A.pid).rating, rb = get(B.pid).rating;
          var ea = 1 / (1 + Math.pow(10, (rb - ra) / 400));
          var sa = cmp(A, B);
          delta[A.pid] += k * (sa - ea);
          delta[B.pid] += k * ((1 - sa) - (1 - ea));
        }
      }
      var t = gameTime(g);
      ord.forEach(function (o) {
        var r = get(o.pid);
        if (!r.fixed) r.rating += delta[o.pid];
        r.games++;
        if (o.win) r.wins++;
        if (r.rating > r.peak) r.peak = r.rating;
        r.history.push({ date: t, rating: r.rating, gameId: g.id });
      });
    });
    return R;
  }

  function titles() {
    var T = {};
    var ts = (SD.store && SD.store.tournaments) ? (SD.store.tournaments() || []) : [];
    ts.forEach(function (t) { if (t.winnerId && t.status === 'complete') T[t.winnerId] = (T[t.winnerId] || 0) + 1; });
    return T;
  }

  /* ---------- metrics ---------- */
  var METRICS = [
    { key: 'elo', label: 'Rating', short: 'Elo', fmt: function (v) { return Math.round(v); }, desc: true },
    { key: 'avg3', label: '3-dart avg', short: 'Avg', fmt: function (v) { return U.fmt(v); }, desc: true },
    { key: 'first9', label: 'First 9', short: 'F9', fmt: function (v) { return U.fmt(v); }, desc: true },
    { key: 'checkoutPct', label: 'Checkout %', short: 'CO%', fmt: function (v) { return U.pct(v); }, desc: true },
    { key: 'count180', label: '180s', short: '180s', fmt: String, desc: true },
    { key: 'wins', label: 'Wins', short: 'Wins', fmt: String, desc: true },
    { key: 'winPct', label: 'Win %', short: 'Win%', fmt: function (v) { return U.pct(v, 0); }, desc: true },
    { key: 'highestFinish', label: 'High finish', short: 'HF', fmt: String, desc: true },
    { key: 'bestLegDarts', label: 'Best leg', short: 'Darts', fmt: function (v) { return v + ' darts'; }, desc: false },
    { key: 'atwBestDarts', label: 'ATW best', short: 'Darts', fmt: function (v) { return v + ' darts'; }, desc: false },
    { key: 'b27Best', label: "Bob's 27", short: 'B27', fmt: String, desc: true },
    { key: 'titles', label: 'Titles', short: 'Cups', fmt: function (v) { return v + (v === 1 ? ' title' : ' titles'); }, desc: true }
  ];

  function sub(m, s, row) {
    switch (m.key) {
      case 'elo': return row.eloGames + ' rated · peak ' + Math.round(row.eloPeak);
      case 'avg3': return s.x01Darts + ' darts';
      case 'first9': return s.legsPlayed + ' legs';
      case 'checkoutPct': return s.checkoutHits + '/' + s.checkoutAttempts;
      case 'count180': return s.count140 + '× 140+';
      case 'wins': return s.multiGames + ' games';
      case 'winPct': return s.wins + '/' + s.multiGames;
      case 'highestFinish': return 'high visit ' + (s.highestScore || '–');
      case 'bestLegDarts': return s.bestLeg501 != null ? '501' : 'any start';
      case 'atwBestDarts': return s.atwGames + ' ATW games';
      case 'b27Best': return 'avg ' + U.fmt(s.b27Avg, 0) + ' · ' + s.b27Games + ' games';
      case 'titles': return row.games + ' games';
    }
    return '';
  }

  function buildRows(opts) {
    var R = ratings(), T = titles(), withBots = !!(opts && opts.bots);
    return U.players().filter(function (p) { return withBots || !p.isBot; }).map(function (p) {
      var s = SD.stats ? SD.stats.forPlayer(p.id) : null;
      if (!s) return null;
      var r = R[p.id] || { rating: ELO_START, games: 0, peak: ELO_START };
      return {
        pid: p.id, s: s, games: s.games, eloGames: r.games, eloPeak: r.peak, bot: !!p.isBot, botLevel: p.botLevel,
        v: {
          elo: r.games ? r.rating : null,
          avg3: s.avg3, first9: s.first9, checkoutPct: s.checkoutAttempts ? s.checkoutPct : null,
          count180: s.x01Darts ? s.count180 : null, wins: s.multiGames ? s.wins : null, winPct: s.winPct,
          highestFinish: s.highestFinish, bestLegDarts: s.bestLegDarts, atwBestDarts: s.atwBestDarts, b27Best: s.b27Best,
          titles: T[p.id] || (s.games ? 0 : null)
        }
      };
    }).filter(Boolean);
  }

  var view = { metric: 'avg3', minGames: 0, bots: false };

  function renderLeaderboard(el) {
    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'b-page b-lb';
    el.appendChild(root);
    if (!SD.stats) { root.innerHTML = U.empty('⚠️', 'Stats unavailable', 'stats.js is missing.'); return; }
    if (!U.players().length) {
      root.innerHTML = U.empty('🏆', 'No players yet', 'Add players and play some games to fill the rankings.',
        '<button class="b-btn primary" data-act="players">Add players</button>');
      U.on(root, 'click', '[data-act="players"]', function () { U.go('players'); });
      return;
    }
    var rows = buildRows({ bots: view.bots });

    function draw() {
      var m = METRICS.filter(function (x) { return x.key === view.metric; })[0] || METRICS[1];
      var minG = +view.minGames || 0;
      var eligible = rows.filter(function (r) {
        var g = m.key === 'elo' ? r.eloGames : r.games;
        return g >= minG;
      });
      var ranked = eligible.filter(function (r) { return r.v[m.key] != null; }).sort(function (a, b) {
        var d = m.desc ? b.v[m.key] - a.v[m.key] : a.v[m.key] - b.v[m.key];
        return d || (b.games - a.games) || U.pname(a.pid).localeCompare(U.pname(b.pid));
      });
      var unranked = eligible.filter(function (r) { return r.v[m.key] == null && !r.bot; });
      // competition ranking (ties share a rank)
      var rank = 0, prev = null;
      ranked.forEach(function (r, i) { if (prev === null || r.v[m.key] !== prev) { rank = i + 1; prev = r.v[m.key]; } r.rank = rank; });

      var html = '<div class="b-lb-tabs">' + METRICS.map(function (x) {
        return '<button type="button" class="b-tab' + (x.key === m.key ? ' on' : '') + '" data-metric="' + x.key + '">' + U.esc(x.label) + '</button>';
      }).join('') + '</div>';
      html += '<div class="b-lb-filter"><label>Min. games <select class="b-select sm" id="b-lb-min">' + [0, 1, 3, 5, 10, 20].map(function (n) {
        return '<option value="' + n + '"' + (n === minG ? ' selected' : '') + '>' + (n ? n + '+' : 'Any') + '</option>';
      }).join('') + '</select></label>' + (SD.bots || rows.some(function (r) { return r.bot; }) || U.players().some(function (p) { return p.isBot; }) ?
        '<button type="button" class="b-chip b-botchip' + (view.bots ? ' on' : '') + '" data-act="bots" aria-pressed="' + view.bots + '">🤖 Show bots</button>' : '') +
        '<span class="b-muted">' + (m.desc ? 'Higher is better' : 'Fewer is better') + '</span></div>';

      if (!ranked.length) {
        html += U.empty('🏆', 'No rankings yet', m.key === 'elo' ? 'Ratings need finished X01 games between two or more players.' : 'Nobody has a "' + m.label + '" value yet' + (minG ? ' with ' + minG + '+ games' : '') + '.');
      } else {
        var top = ranked.slice(0, 3);
        var order = top.length === 3 ? [top[1], top[0], top[2]] : top.length === 2 ? [top[1], top[0]] : [top[0]];
        html += '<div class="b-podium">' + order.map(function (r) {
          var cls = r.rank === 1 ? 'gold' : r.rank === 2 ? 'silver' : 'bronze';
          var pos = r === top[0] ? 'p1' : r === top[1] ? 'p2' : 'p3';
          cls += ' ' + pos;
          return '<button type="button" class="b-pod ' + cls + '" data-pid="' + U.esc(r.pid) + '">' +
            '<div class="b-pod-medal">' + (r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : '🥉') + '</div>' +
            '<div class="b-pod-avatar" style="background:' + U.esc(U.pcolor(r.pid)) + '">' + U.esc((U.pname(r.pid) || '?').charAt(0).toUpperCase()) + '</div>' +
            '<div class="b-pod-name">' + U.esc(U.pname(r.pid)) + '</div>' +
            '<div class="b-pod-val">' + U.esc(m.fmt(r.v[m.key])) + '</div>' +
            '<div class="b-pod-step">' + r.rank + '</div></button>';
        }).join('') + '</div>';
        html += '<div class="b-lb-list">' + ranked.map(function (r) {
          return '<button type="button" class="b-lb-row' + (r.rank <= 3 ? ' top' + r.rank : '') + '" data-pid="' + U.esc(r.pid) + '">' +
            '<span class="b-lb-rank">' + r.rank + '</span>' + U.dot(r.pid) +
            '<span class="b-lb-name">' + (r.bot ? '🤖 ' : '') + U.esc(U.pname(r.pid)) + '<small>' + U.esc(r.bot && m.key === 'elo' ? 'fixed bot rating · level ' + r.botLevel : sub(m, r.s, r)) + '</small></span>' +
            '<span class="b-lb-val">' + U.esc(m.fmt(r.v[m.key])) + '</span></button>';
        }).join('') + '</div>';
      }
      if (unranked.length) {
        html += '<div class="b-muted b-small b-pad">No data yet: ' + unranked.map(function (r) { return U.esc(U.pname(r.pid)); }).join(', ') + '</div>';
      }
      if (m.key === 'elo') {
        html += '<p class="b-muted b-small b-pad">Elo rating: everyone starts at ' + ELO_START + '. Finished X01 games are replayed in date order (K=' + ELO_K +
          '); multi-player games count as head-to-head results between every pair (winner, then legs won, then lowest score left). Bots have a fixed rating of ' + botRating(1) + ' + 45 per level (L10 = ' + botRating(10) + ', L20 = ' + botRating(20) + '), so beating a bot moves your rating like beating a player of that strength.</p>';
      }
      root.innerHTML = html;
      var tab = root.querySelector('.b-tab.on');
      if (tab && tab.scrollIntoView) { try { tab.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* ignore */ } }
    }

    U.on(root, 'click', '[data-metric]', function (e, t) { view.metric = t.getAttribute('data-metric'); draw(); });
    U.on(root, 'change', '#b-lb-min', function (e, t) { view.minGames = +t.value; draw(); });
    U.on(root, 'click', '[data-act="bots"]', function () { view.bots = !view.bots; rows = buildRows({ bots: view.bots }); draw(); });
    U.on(root, 'click', '[data-pid]', function (e, t) { U.go('stats', { playerId: t.getAttribute('data-pid') }); });
    draw();
  }

  SD.leaderboard = { ratings: ratings, titles: titles, metrics: METRICS, rows: buildRows, botRating: botRating };

  if (SD.ui && SD.ui.register) {
    SD.ui.register('leaderboard', { title: 'Rankings', tab: 'ranks', render: renderLeaderboard });
  }
})();
