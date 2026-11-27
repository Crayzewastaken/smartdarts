/* SmartDarts — ui.js : app shell, router, tab bar, modals, toasts, DOM helpers */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};

  var routes = {};
  var stack = []; // [{name, params, scroll}]
  var root, header, titleEl, backBtn, actionsEl, main, tabbar;
  var cleanup = null;
  var modals = [];
  var started = false;

  var TABS = [
    { id: 'play', label: 'Play', route: 'home', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>' },
    { id: 'stats', label: 'Stats', route: 'stats', icon: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' },
    { id: 'ranks', label: 'Ranks', route: 'leaderboard', icon: '<svg viewBox="0 0 24 24"><path d="M3 21h18M5 21V12h4v9M10 21V7h4v14M15 21v-6h4v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' },
    { id: 'cups', label: 'Cups', route: 'tournaments', icon: '<svg viewBox="0 0 24 24"><path d="M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
    { id: 'players', label: 'Players', route: 'players', icon: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6 6 0 0 1 3.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' }
  ];

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function h(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) {
      append(e, attrs); attrs = null;
    }
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class' || k === 'className') e.className = v;
        else if (k === 'style' && typeof v === 'object') Object.keys(v).forEach(function (sk) { if (sk.slice(0, 2) === '--') e.style.setProperty(sk, v[sk]); else e.style[sk] = v[sk]; });
        else if (k === 'html') e.innerHTML = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'dataset') Object.assign(e.dataset, v);
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'value') e.value = v;
        else if (k === 'checked' || k === 'disabled' || k === 'selected') e[k] = !!v;
        else e.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(e, arguments[i]);
    return e;
  }
  function append(e, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(e, x); }); return; }
    if (c.nodeType) e.appendChild(c); else e.appendChild(document.createTextNode(String(c)));
  }

  /* ---------- toast ---------- */
  var toastEl, toastTimer;
  function toast(msg, ms) {
    if (!toastEl) { toastEl = h('div', { class: 'sd-toast' }); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 2200);
  }

  /* ---------- big overlay (180 / ton / game shot) ---------- */
  var flashEl, flashTimer;
  function flash(big, small, kind) {
    if (!flashEl) { flashEl = h('div', { class: 'sd-flash' }); document.body.appendChild(flashEl); flashEl.addEventListener('click', function () { flashEl.classList.remove('show'); }); }
    flashEl.className = 'sd-flash ' + (kind || '');
    flashEl.innerHTML = '<div class="sd-flash-inner"><div class="sd-flash-big">' + esc(big) + '</div>' + (small ? '<div class="sd-flash-small">' + esc(small) + '</div>' : '') + '</div>';
    void flashEl.offsetWidth;
    flashEl.classList.add('show');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { flashEl.classList.remove('show'); }, kind === 'gameshot' ? 1900 : 1500);
  }

  /* ---------- modal ---------- */
  function modal(opts) {
    opts = opts || {};
    var backdrop = h('div', { class: 'sd-modal-backdrop' });
    var box = h('div', { class: 'sd-modal' + (opts.className ? ' ' + opts.className : '') });
    if (opts.title) box.appendChild(h('div', { class: 'sd-modal-title' }, opts.title));
    var body = h('div', { class: 'sd-modal-body' });
    if (opts.body != null) {
      if (typeof opts.body === 'string') body.innerHTML = opts.body; else append(body, opts.body);
    }
    box.appendChild(body);
    var m = { el: box, body: body, close: close, onClose: opts.onClose };
    var actions = opts.actions || [{ label: 'OK', primary: true }];
    if (actions.length) {
      var bar = h('div', { class: 'sd-modal-actions' });
      actions.forEach(function (a) {
        var b = h('button', { class: 'btn ' + (a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : 'btn-ghost') }, a.label);
        b.addEventListener('click', function () {
          var r = a.onClick ? a.onClick(m) : undefined;
          if (r !== false) close();
        });
        bar.appendChild(b);
      });
      box.appendChild(bar);
    }
    backdrop.appendChild(box);
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop && opts.dismissible !== false) close();
    });
    document.body.appendChild(backdrop);
    void backdrop.offsetWidth;
    backdrop.classList.add('show');
    modals.push(m);
    var closed = false;
    function close() {
      if (closed) return; closed = true;
      var i = modals.indexOf(m); if (i >= 0) modals.splice(i, 1);
      backdrop.classList.remove('show');
      setTimeout(function () { if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop); }, 180);
      if (m.onClose) m.onClose();
    }
    return m;
  }

  function confirm(msg, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var done = false;
      modal({
        title: opts.title || 'Please confirm',
        body: h('p', { class: 'muted' }, msg),
        actions: [
          { label: opts.cancel || 'Cancel', onClick: function () { done = true; resolve(false); } },
          { label: opts.ok || 'OK', primary: !opts.danger, danger: !!opts.danger, onClick: function () { done = true; resolve(true); } }
        ],
        onClose: function () { if (!done) resolve(false); }
      });
    });
  }

  var PALETTE = ['#22c55e', '#3b82f6', '#ef4444', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#e5e7eb'];

  function initials(name) {
    var p = String(name || '?').replace(/\s*\([^)]*\)\s*$/, '').trim().split(/\s+/);
    return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
  }
  function avatar(p, size) {
    var a = h('span', { class: 'avatar' + (size ? ' avatar-' + size : '') + (p && p.isBot ? ' avatar-bot' : '') }, p && p.isBot && p.botLevel ? 'L' + p.botLevel : initials(p && p.name));
    a.style.background = (p && p.color) || '#334155';
    return a;
  }

  function pickPlayers(opts) {
    opts = opts || {};
    var min = opts.min || 1, max = opts.max || 4;
    var selected = (opts.selected || []).slice();
    return new Promise(function (resolve) {
      var done = false;
      var list = h('div', { class: 'pick-list' });
      var nameIn = h('input', { class: 'input', placeholder: 'New player name', maxlength: 24 });
      var addBtn = h('button', { class: 'btn btn-ghost' }, 'Add');
      var hint = h('div', { class: 'muted small pick-hint' });
      var withBots = opts.bots !== false && !!SD.bots;
      if (!withBots) selected = selected.filter(function (id) { var p = SD.store.player(id); return !(p && p.isBot); });
      var botBox = h('div', { class: 'pick-bots' });
      function row(p) {
        var idx = selected.indexOf(p.id);
        var r = h('button', { class: 'pick-row' + (idx >= 0 ? ' on' : '') + (p.isBot ? ' bot' : '') },
          avatar(p), h('span', { class: 'pick-name' }, p.name),
          h('span', { class: 'pick-num' }, idx >= 0 ? String(idx + 1) : ''));
        r.addEventListener('click', function () {
          var i = selected.indexOf(p.id);
          if (i >= 0) selected.splice(i, 1);
          else if (selected.length < max) selected.push(p.id);
          else toast('Maximum ' + max + ' players');
          draw();
        });
        return r;
      }
      function draw() {
        list.innerHTML = '';
        var players = SD.store.players().filter(function (p) { return !p.isBot; });
        if (!players.length) list.appendChild(h('div', { class: 'muted small', style: { padding: '8px 0' } }, 'No players yet — add one below.'));
        players.forEach(function (p) { list.appendChild(row(p)); });
        botBox.innerHTML = '';
        if (withBots) {
          var addBot = h('button', { class: 'btn btn-ghost btn-sm pick-addbot' }, '+ Add bot');
          addBot.addEventListener('click', function () {
            if (selected.length >= max) { toast('Maximum ' + max + ' players'); return; }
            SD.bots.pickLevel({ mode: opts.botMode || opts.mode || 'x01', allowAll: !!opts.botAllLevels }).then(function (lvl) {
              if (!lvl) return;
              var b = SD.bots.player(lvl);
              if (selected.indexOf(b.id) < 0 && selected.length < max) selected.push(b.id);
              draw();
            });
          });
          botBox.appendChild(h('div', { class: 'pick-sec' }, h('span', null, 'Bots'), addBot));
          var bl = h('div', { class: 'pick-list' });
          selected.forEach(function (id) { var p = SD.store.player(id); if (p && p.isBot) bl.appendChild(row(p)); });
          if (bl.children.length) botBox.appendChild(bl);
        }
        hint.textContent = 'Selected ' + selected.length + ' (' + (min === max ? min : min + '–' + max) + '). Tap order = throw order.';
      }
      function add() {
        var n = nameIn.value.trim();
        if (!n) return;
        var all = SD.store.players();
        var p = SD.store.savePlayer({ name: n, color: PALETTE[all.length % PALETTE.length] });
        if (selected.length < max) selected.push(p.id);
        nameIn.value = '';
        draw();
      }
      addBtn.addEventListener('click', add);
      nameIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') add(); });
      draw();
      modal({
        title: opts.title || 'Choose players',
        body: [list, h('div', { class: 'row gap' }, nameIn, addBtn), botBox, hint],
        actions: [
          { label: 'Cancel', onClick: function () { done = true; resolve(null); } },
          { label: 'Done', primary: true, onClick: function () {
            if (selected.length < min) { toast('Pick at least ' + min); return false; }
            done = true; resolve(selected.slice());
          } }
        ],
        onClose: function () { if (!done) resolve(null); }
      });
    });
  }

  /* ---------- router ---------- */
  function register(name, spec) { routes[name] = spec; }

  function tabForRoute(name) {
    var r = routes[name];
    if (r && r.tab) return r.tab;
    for (var i = 0; i < TABS.length; i++) if (TABS[i].route === name) return TABS[i].id;
    return 'play';
  }

  function current() { return stack[stack.length - 1] || null; }

  function renderCurrent() {
    var cur = current();
    if (!cur) return;
    if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { console.error(e); } }
    cleanup = null;
    actionsEl.innerHTML = '';
    main.innerHTML = '';
    main.scrollTop = 0;
    var spec = routes[cur.name];
    var tab = tabForRoute(cur.name);
    var hideTabs = spec && spec.hideTabs;
    root.classList.toggle('no-tabs', !!hideTabs);
    root.classList.toggle('fullscreen', !!(spec && spec.fullscreen));
    root.setAttribute('data-route', cur.name);
    Array.prototype.forEach.call(tabbar.children, function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    backBtn.style.visibility = stack.length > 1 ? 'visible' : 'hidden';
    var title = spec ? (typeof spec.title === 'function' ? spec.title(cur.params || {}) : spec.title) : 'Coming soon';
    titleEl.textContent = title || 'SmartDarts';
    var page = h('div', { class: 'page page-' + cur.name });
    main.appendChild(page);
    if (!spec) {
      page.appendChild(placeholder(cur.name));
      return;
    }
    try {
      var r = spec.render(page, cur.params || {});
      if (typeof r === 'function') cleanup = r;
    } catch (e) {
      console.error(e);
      page.innerHTML = '';
      page.appendChild(h('div', { class: 'card' }, h('h3', null, 'Something went wrong'), h('p', { class: 'muted small' }, String(e && e.message || e))));
    }
    if (cur.scroll) main.scrollTop = cur.scroll;
  }

  function placeholder(name) {
    var labels = { stats: 'Stats', leaderboard: 'Leaderboard', tournaments: 'Tournaments', tournament: 'Tournament', tips: 'Tips' };
    return h('div', { class: 'empty' },
      h('div', { class: 'empty-icon', html: '<svg viewBox="0 0 24 24" width="48" height="48"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 7v6l3 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' }),
      h('h3', null, (labels[name] || 'This page') + ' is coming soon'),
      h('p', { class: 'muted' }, 'This feature is not available in this build yet.'));
  }

  function go(name, params, opts) {
    opts = opts || {};
    var cur = current();
    if (cur) cur.scroll = main.scrollTop;
    var entry = { name: name, params: params || {} };
    if (opts.reset) stack = [entry];
    else if (opts.replace && stack.length) stack[stack.length - 1] = entry;
    else stack.push(entry);
    renderCurrent();
  }

  function back() {
    if (stack.length > 1) {
      var spec = routes[current().name];
      if (spec && typeof spec.onLeave === 'function') { try { spec.onLeave(); } catch (e) {} }
      stack.pop();
      renderCurrent();
      return true;
    }
    return false;
  }

  function refresh() { var cur = current(); if (cur) { cur.scroll = main.scrollTop; renderCurrent(); } }

  function setActions(nodes) {
    actionsEl.innerHTML = '';
    append(actionsEl, nodes);
  }
  function setTitle(t) { titleEl.textContent = t; }

  window.SD_onBack = function () {
    if (modals.length) { modals[modals.length - 1].close(); return true; }
    if (flashEl && flashEl.classList.contains('show')) { flashEl.classList.remove('show'); return true; }
    var cur = current();
    var spec = cur && routes[cur.name];
    if (spec && typeof spec.onBack === 'function') {
      try { if (spec.onBack() === true) return true; } catch (e) { console.error(e); }
    }
    if (back()) return true;
    if (cur && cur.name !== 'home') { go('home', {}, { reset: true }); return true; }
    return false;
  };

  function buildShell() {
    root = document.getElementById('app') || document.body.appendChild(h('div', { id: 'app' }));
    root.innerHTML = '';
    root.className = 'sd-app';
    backBtn = h('button', { class: 'hdr-btn', 'aria-label': 'Back', html: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
    backBtn.addEventListener('click', function () { window.SD_onBack(); });
    titleEl = h('div', { class: 'hdr-title' }, 'SmartDarts');
    actionsEl = h('div', { class: 'hdr-actions' });
    header = h('header', { class: 'sd-header' }, backBtn, titleEl, actionsEl);
    main = h('main', { class: 'sd-main' });
    tabbar = h('nav', { class: 'sd-tabbar' });
    TABS.forEach(function (t) {
      var b = h('button', { class: 'tab', dataset: { tab: t.id } }, h('span', { class: 'tab-icon', html: t.icon }), h('span', { class: 'tab-label' }, t.label));
      b.addEventListener('click', function () {
        var cur = current();
        if (cur && cur.name === t.route && stack.length === 1) { main.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        go(t.route, {}, { reset: true });
      });
      tabbar.appendChild(b);
    });
    root.appendChild(header); root.appendChild(main); root.appendChild(tabbar);
  }

  function start() {
    if (started) return; started = true;
    buildShell();
    go('home', {}, { reset: true });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') window.SD_onBack();
    });
  }

  SD.ui = {
    register: register,
    go: go,
    back: back,
    refresh: refresh,
    current: current,
    routes: routes,
    setActions: setActions,
    setTitle: setTitle,
    toast: toast,
    flash: flash,
    hideFlash: function () { if (flashEl) flashEl.classList.remove('show'); },
    modal: modal,
    confirm: confirm,
    pickPlayers: pickPlayers,
    h: h,
    esc: esc,
    avatar: avatar,
    initials: initials,
    PALETTE: PALETTE,
    start: start
  };
})();
