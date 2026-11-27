/* SmartDarts — board.js : dartboard geometry, SVG rendering with loupe, heatmaps, checkout table */
(function () {
  'use strict';
  var SD = window.SD = window.SD || {};

  var ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  var R = {
    bullIn: 6.35, bullOut: 15.9, trebleIn: 99, trebleOut: 107,
    doubleIn: 162, doubleOut: 170, edge: 225, numbers: 197
  };
  var COLORS = {
    black: '#1b1b1b', cream: '#f1e2bf', red: '#e0262b', green: '#0f9a4c',
    wire: '#c9ced4', surround: '#101010', number: '#f5f5f5'
  };
  var NS = 'http://www.w3.org/2000/svg';
  var uidCounter = 0;

  function rad(deg) { return deg * Math.PI / 180; }
  function pt(r, deg) { return { x: r * Math.sin(rad(deg)), y: -r * Math.cos(rad(deg)) }; }
  function f(n) { return Math.round(n * 100) / 100; }

  function segIndex(seg) { return ORDER.indexOf(seg); }
  function segAngle(seg) { var i = segIndex(seg); return i < 0 ? 0 : i * 18; }

  function scoreAt(x, y) {
    var r = Math.sqrt(x * x + y * y);
    if (r <= R.bullIn) return { seg: 25, mult: 2, points: 50 };
    if (r <= R.bullOut) return { seg: 25, mult: 1, points: 25 };
    if (r > R.doubleOut) return { seg: 0, mult: 0, points: 0 };
    var ang = Math.atan2(x, -y) * 180 / Math.PI; // clockwise from top
    if (ang < 0) ang += 360;
    var idx = Math.floor((ang + 9) / 18) % 20;
    var seg = ORDER[idx];
    var mult = 1;
    if (r >= R.trebleIn && r <= R.trebleOut) mult = 3;
    else if (r >= R.doubleIn) mult = 2;
    return { seg: seg, mult: mult, points: seg * mult };
  }

  function targetPoint(seg, mult) {
    if (seg === 25 || seg === 50) return { x: 0, y: 0 };
    if (!seg) return { x: 0, y: -(R.edge - 25) };
    var r = mult === 3 ? (R.trebleIn + R.trebleOut) / 2 : mult === 2 ? (R.doubleIn + R.doubleOut) / 2 : (R.trebleOut + R.doubleIn) / 2;
    var p = pt(r, segAngle(seg));
    return { x: f(p.x), y: f(p.y) };
  }

  // Point used for keypad-entered ("estimated") darts. Like targetPoint, but keeps the outer bull
  // in the outer-bull ring and places misses just outside the double ring at the aimed segment.
  function estimatedPoint(seg, mult, aim) {
    if (seg === 25) return mult === 2 ? { x: 0, y: 0 } : { x: 0, y: -11.1 };
    if (!seg) {
      var a = aim && aim.seg && aim.seg !== 25 ? segAngle(aim.seg) : 0;
      var p = pt(R.doubleOut + 14, a);
      return { x: f(p.x), y: f(p.y) };
    }
    return targetPoint(seg, mult);
  }

  function label(seg, mult) {
    if (!seg || !mult) return 'MISS';
    if (seg === 25 || seg === 50) return mult === 2 || seg === 50 ? 'BULL' : '25';
    return (mult === 3 ? 'T' : mult === 2 ? 'D' : 'S') + seg;
  }

  function parse(lbl) {
    if (!lbl) return null;
    lbl = String(lbl).toUpperCase();
    if (lbl === 'BULL' || lbl === 'DB' || lbl === '50') return { seg: 25, mult: 2 };
    if (lbl === '25' || lbl === 'SB' || lbl === 'OB') return { seg: 25, mult: 1 };
    if (lbl === 'MISS') return { seg: 0, mult: 0 };
    var m = /^([SDT]?)(\d{1,2})$/.exec(lbl);
    if (!m) return null;
    var seg = +m[2];
    if (seg < 1 || seg > 20) return null;
    return { seg: seg, mult: m[1] === 'T' ? 3 : m[1] === 'D' ? 2 : 1 };
  }

  /* ---------- SVG markup ---------- */
  function sectorPath(r0, r1, a1, a2) {
    var p1 = pt(r1, a1), p2 = pt(r1, a2), p3 = pt(r0, a2), p4 = pt(r0, a1);
    return 'M' + f(p1.x) + ' ' + f(p1.y) + 'A' + r1 + ' ' + r1 + ' 0 0 1 ' + f(p2.x) + ' ' + f(p2.y) +
      'L' + f(p3.x) + ' ' + f(p3.y) + 'A' + r0 + ' ' + r0 + ' 0 0 0 ' + f(p4.x) + ' ' + f(p4.y) + 'Z';
  }

  function bedPath(seg, mult) {
    if (seg === 25) {
      if (mult >= 2) return circlePath(R.bullIn);
      return circlePath(R.bullOut) + circlePath(R.bullIn);
    }
    var a = segAngle(seg), a1 = a - 9, a2 = a + 9;
    if (mult === 'all') return sectorPath(R.bullOut, R.doubleOut, a1, a2);
    if (mult === 3) return sectorPath(R.trebleIn, R.trebleOut, a1, a2);
    if (mult === 2) return sectorPath(R.doubleIn, R.doubleOut, a1, a2);
    return sectorPath(R.trebleOut, R.doubleIn, a1, a2);
  }
  function circlePath(r) {
    return 'M' + (-r) + ' 0A' + r + ' ' + r + ' 0 1 0 ' + r + ' 0A' + r + ' ' + r + ' 0 1 0 ' + (-r) + ' 0Z';
  }

  var cachedMarkup = null;
  function boardMarkup() {
    if (cachedMarkup) return cachedMarkup;
    var s = [];
    s.push('<circle r="' + R.edge + '" fill="' + COLORS.surround + '"/>');
    s.push('<circle r="' + (R.edge - 1) + '" fill="none" stroke="#2a2f3a" stroke-width="2"/>');
    for (var i = 0; i < 20; i++) {
      var a1 = i * 18 - 9, a2 = i * 18 + 9;
      var even = i % 2 === 0;
      var single = even ? COLORS.black : COLORS.cream;
      var ring = even ? COLORS.red : COLORS.green;
      s.push('<path d="' + sectorPath(R.doubleIn, R.doubleOut, a1, a2) + '" fill="' + ring + '"/>');
      s.push('<path d="' + sectorPath(R.trebleOut, R.doubleIn, a1, a2) + '" fill="' + single + '"/>');
      s.push('<path d="' + sectorPath(R.trebleIn, R.trebleOut, a1, a2) + '" fill="' + ring + '"/>');
      s.push('<path d="' + sectorPath(R.bullOut, R.trebleIn, a1, a2) + '" fill="' + single + '"/>');
    }
    s.push('<circle r="' + R.bullOut + '" fill="' + COLORS.green + '"/>');
    s.push('<circle r="' + R.bullIn + '" fill="' + COLORS.red + '"/>');
    // wires
    var w = '<g fill="none" stroke="' + COLORS.wire + '" stroke-width="0.9" opacity="0.75">';
    [R.bullIn, R.bullOut, R.trebleIn, R.trebleOut, R.doubleIn, R.doubleOut].forEach(function (r) {
      w += '<circle r="' + r + '"/>';
    });
    for (var j = 0; j < 20; j++) {
      var p0 = pt(R.bullOut, j * 18 - 9), p1 = pt(R.doubleOut, j * 18 - 9);
      w += '<line x1="' + f(p0.x) + '" y1="' + f(p0.y) + '" x2="' + f(p1.x) + '" y2="' + f(p1.y) + '"/>';
    }
    w += '</g>';
    s.push(w);
    // numbers
    var n = '<g fill="' + COLORS.number + '" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="25" text-anchor="middle" dominant-baseline="central">';
    for (var k = 0; k < 20; k++) {
      var p = pt(R.numbers, k * 18);
      var rot = k * 18; if (rot > 90 && rot < 270) rot -= 180;
      n += '<text x="' + f(p.x) + '" y="' + f(p.y) + '" transform="rotate(' + rot + ' ' + f(p.x) + ' ' + f(p.y) + ')">' + ORDER[k] + '</text>';
    }
    n += '</g>';
    s.push(n);
    cachedMarkup = s.join('');
    return cachedMarkup;
  }

  function el(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs.hasOwnProperty(k)) e.setAttribute(k, attrs[k]);
    return e;
  }

  function makeSvg(cls) {
    var svg = el('svg', { viewBox: (-R.edge) + ' ' + (-R.edge) + ' ' + (2 * R.edge) + ' ' + (2 * R.edge), 'class': cls || 'sd-board-svg' });
    svg.innerHTML = '<g class="sd-board-base">' + boardMarkup() + '</g>';
    return svg;
  }

  /* ---------- interactive board ---------- */
  function render(container, opts) {
    opts = opts || {};
    var showMarks = opts.showMarks !== false;
    var wrap = document.createElement('div');
    wrap.className = 'sd-board';
    var svg = makeSvg('sd-board-svg');
    var targetG = el('g', { 'class': 'sd-target' });
    var marksG = el('g', { 'class': 'sd-marks' });
    var touchG = el('g', { 'class': 'sd-touch' });
    svg.appendChild(targetG); svg.appendChild(marksG); svg.appendChild(touchG);
    wrap.appendChild(svg);
    container.appendChild(wrap);

    var enabled = true;
    var markCount = 0;

    // loupe (position: fixed, appended to body so it is never clipped)
    var loupe = document.createElement('div');
    loupe.className = 'sd-loupe';
    var lsvg = makeSvg('sd-loupe-svg');
    var lTarget = el('g', {}); lsvg.appendChild(lTarget);
    var lMarks = el('g', { opacity: '0.55' }); lsvg.appendChild(lMarks);
    var lCross = el('g', { 'class': 'sd-loupe-cross' });
    lsvg.appendChild(lCross);
    loupe.appendChild(lsvg);
    var lLabel = document.createElement('div');
    lLabel.className = 'sd-loupe-label';
    loupe.appendChild(lLabel);
    document.body.appendChild(loupe);
    var ZOOM_MM = 56; // loupe shows a ~56mm window

    function toMM(clientX, clientY) {
      var ctm = svg.getScreenCTM();
      if (!ctm) return null;
      var p = svg.createSVGPoint(); p.x = clientX; p.y = clientY;
      var q = p.matrixTransform(ctm.inverse());
      return { x: q.x, y: q.y };
    }
    function inside(clientX, clientY) {
      var r = svg.getBoundingClientRect();
      return clientX >= r.left - 2 && clientX <= r.right + 2 && clientY >= r.top - 2 && clientY <= r.bottom + 2;
    }

    var active = null; // {id, x, y}
    function showLoupe(clientX, clientY, mm) {
      var size = 128;
      var lx = clientX - size / 2, ly = clientY - size - 64;
      if (ly < 6) { ly = Math.max(6, clientY - size / 2); lx = clientX + (clientX > window.innerWidth / 2 ? -size - 56 : 56); }
      lx = Math.max(6, Math.min(window.innerWidth - size - 6, lx));
      loupe.style.transform = 'translate(' + Math.round(lx) + 'px,' + Math.round(ly) + 'px)';
      var h = ZOOM_MM / 2;
      lsvg.setAttribute('viewBox', f(mm.x - h) + ' ' + f(mm.y - h) + ' ' + ZOOM_MM + ' ' + ZOOM_MM);
      lCross.innerHTML = '<circle cx="' + f(mm.x) + '" cy="' + f(mm.y) + '" r="2.6" fill="none" stroke="#00e5ff" stroke-width="0.7"/>' +
        '<line x1="' + f(mm.x - 7) + '" y1="' + f(mm.y) + '" x2="' + f(mm.x - 3.4) + '" y2="' + f(mm.y) + '" stroke="#00e5ff" stroke-width="0.6"/>' +
        '<line x1="' + f(mm.x + 3.4) + '" y1="' + f(mm.y) + '" x2="' + f(mm.x + 7) + '" y2="' + f(mm.y) + '" stroke="#00e5ff" stroke-width="0.6"/>' +
        '<line x1="' + f(mm.x) + '" y1="' + f(mm.y - 7) + '" x2="' + f(mm.x) + '" y2="' + f(mm.y - 3.4) + '" stroke="#00e5ff" stroke-width="0.6"/>' +
        '<line x1="' + f(mm.x) + '" y1="' + f(mm.y + 3.4) + '" x2="' + f(mm.x) + '" y2="' + f(mm.y + 7) + '" stroke="#00e5ff" stroke-width="0.6"/>';
      var sc = scoreAt(mm.x, mm.y);
      lLabel.textContent = sc.seg ? label(sc.seg, sc.mult) + ' · ' + sc.points : 'MISS';
      loupe.classList.add('show');
      touchG.innerHTML = '<circle cx="' + f(mm.x) + '" cy="' + f(mm.y) + '" r="5" fill="rgba(0,229,255,.35)" stroke="#00e5ff" stroke-width="1.2"/>';
    }
    function hideLoupe() { loupe.classList.remove('show'); touchG.innerHTML = ''; }

    function clampMM(mm) {
      var r = Math.sqrt(mm.x * mm.x + mm.y * mm.y), max = R.edge - 2;
      if (r > max) { mm.x = mm.x * max / r; mm.y = mm.y * max / r; }
      mm.x = f(mm.x); mm.y = f(mm.y);
      return mm;
    }

    function onDown(e) {
      if (!enabled || active) return;
      if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      try { svg.setPointerCapture(e.pointerId); } catch (_) {}
      var mm = toMM(e.clientX, e.clientY); if (!mm) return;
      active = { id: e.pointerId };
      showLoupe(e.clientX, e.clientY, clampMM(mm));
    }
    function onMove(e) {
      if (!active || e.pointerId !== active.id) return;
      e.preventDefault();
      var mm = toMM(e.clientX, e.clientY); if (!mm) return;
      if (inside(e.clientX, e.clientY)) showLoupe(e.clientX, e.clientY, clampMM(mm));
      else { loupe.classList.remove('show'); touchG.innerHTML = ''; }
    }
    function onUp(e) {
      if (!active || e.pointerId !== active.id) return;
      e.preventDefault();
      active = null;
      hideLoupe();
      if (!enabled) return;
      if (!inside(e.clientX, e.clientY)) return; // released outside the board = cancel
      var mm = toMM(e.clientX, e.clientY); if (!mm) return;
      mm = clampMM(mm);
      var sc = scoreAt(mm.x, mm.y);
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
      if (opts.onDart) opts.onDart({ x: mm.x, y: mm.y, seg: sc.seg, mult: sc.mult, points: sc.points });
    }
    function onCancel(e) { if (active && e.pointerId === active.id) { active = null; hideLoupe(); } }

    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onCancel);
    svg.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    function setTarget(seg, mult) {
      targetG.innerHTML = ''; lTarget.innerHTML = '';
      if (seg && typeof seg === 'object') { mult = seg.mult; seg = seg.seg; }
      if (!seg) return;
      var d = bedPath(seg, mult || 1);
      var html = '<path d="' + d + '" fill="rgba(250,204,21,.28)" stroke="#facc15" stroke-width="2.2" fill-rule="evenodd" class="sd-target-path"/>';
      targetG.innerHTML = html;
      lTarget.innerHTML = '<path d="' + d + '" fill="none" stroke="#facc15" stroke-width="0.8" fill-rule="evenodd"/>';
    }
    function addMark(x, y, text) {
      if (!showMarks) return;
      markCount++;
      var t = text != null ? text : markCount;
      var g = el('g', { 'class': 'sd-mark' });
      g.innerHTML = '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="6.5" fill="#00e5ff" stroke="#05070c" stroke-width="2"/>' +
        '<text x="' + f(x) + '" y="' + f(y) + '" font-size="8" font-weight="700" fill="#05070c" text-anchor="middle" dominant-baseline="central" font-family="Arial">' + t + '</text>';
      marksG.appendChild(g);
      lMarks.appendChild(g.cloneNode(true));
    }
    function clearMarks() { marksG.innerHTML = ''; lMarks.innerHTML = ''; markCount = 0; }

    if (opts.target) setTarget(opts.target.seg, opts.target.mult);

    // Zoomed view: v = {x, y, size} in mm (size = window WIDTH, centred on x,y) or null for the full board.
    // When zoomed the board fills the whole container (taller than wide on a phone), so you see more of
    // the board above/below. Taps keep mapping correctly because toMM() uses the live screen transform.
    var full = { x: 0, y: 0, w: 2 * R.edge, h: 2 * R.edge }, view = full, anim = null, curV = null;
    function applyView(v) {
      svg.setAttribute('viewBox', f(v.x - v.w / 2) + ' ' + f(v.y - v.h / 2) + ' ' + f(v.w) + ' ' + f(v.h));
    }
    function sizeWrap(zoomed) {
      var cw = container.clientWidth, ch = container.clientHeight;
      if (!cw || !ch) return 1;
      if (zoomed) { wrap.style.width = cw + 'px'; wrap.style.height = ch + 'px'; return ch / cw; }
      var s = Math.max(120, Math.floor(Math.min(cw, ch))); wrap.style.width = s + 'px'; wrap.style.height = s + 'px'; return 1;
    }
    function setView(v) {
      curV = v || null;
      var aspect = sizeWrap(!!v);
      wrap.classList.toggle('zoomed', !!v);
      var to = full;
      if (v) {
        var w = Math.min(v.size, 2 * R.edge), hgt = Math.min(w * aspect, 2 * R.edge + 30);
        var lx = R.edge + 12 - w / 2, ly = R.edge + 12 - hgt / 2;
        to = { x: lx > 0 ? Math.max(-lx, Math.min(lx, v.x)) : 0, y: ly > 0 ? Math.max(-ly, Math.min(ly, v.y)) : 0, w: w, h: hgt };
      }
      if (anim) cancelAnimationFrame(anim);
      var from = view, t0 = null, dur = 280;
      // aspect changes instantly with the element size, so start the animation from the same aspect
      if (Math.abs(from.h / from.w - to.h / to.w) > 0.01) from = { x: from.x, y: from.y, w: from.w, h: from.w * to.h / to.w };
      function step(ts) {
        if (t0 == null) t0 = ts;
        var k = Math.min(1, (ts - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e };
        applyView(view);
        anim = k < 1 ? requestAnimationFrame(step) : null;
      }
      if (!window.requestAnimationFrame) { view = to; applyView(view); } else anim = requestAnimationFrame(step);
    }

    return {
      setView: setView,
      el: wrap,
      svg: svg,
      setTarget: setTarget,
      addMark: addMark,
      clearMarks: clearMarks,
      setEnabled: function (v) { enabled = !!v; wrap.classList.toggle('disabled', !enabled); if (!enabled) { active = null; hideLoupe(); } },
      destroy: function () {
        hideLoupe();
        if (loupe.parentNode) loupe.parentNode.removeChild(loupe);
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      }
    };
  }

  /* ---------- static heatmap ---------- */
  function heatmap(container, darts, opts) {
    opts = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'sd-board sd-heatmap';
    var svg = makeSvg('sd-board-svg');
    svg.querySelector('.sd-board-base').setAttribute('opacity', opts.dim === false ? '1' : '0.55');
    var g = el('g', {});
    var list = (darts || []).filter(function (d) { return d && typeof d.x === 'number' && typeof d.y === 'number'; });
    var color = opts.color || '#00e5ff';
    var r = opts.dotRadius || 4;
    var html = '';
    list.forEach(function (d) {
      html += '<circle cx="' + f(d.x) + '" cy="' + f(d.y) + '" r="' + r + '" fill="' + color + '" fill-opacity="0.55" stroke="#000" stroke-opacity="0.4" stroke-width="0.6"/>';
    });
    if (opts.target && opts.target.seg) {
      var t = targetPoint(opts.target.seg, opts.target.mult || 1);
      html += '<g stroke="#facc15" stroke-width="2"><line x1="' + (t.x - 12) + '" y1="' + t.y + '" x2="' + (t.x + 12) + '" y2="' + t.y + '"/>' +
        '<line x1="' + t.x + '" y1="' + (t.y - 12) + '" x2="' + t.x + '" y2="' + (t.y + 12) + '"/></g>' +
        '<path d="' + bedPath(opts.target.seg, opts.target.mult || 1) + '" fill="none" stroke="#facc15" stroke-width="1.5" fill-rule="evenodd"/>';
      if (list.length) {
        var mx = 0, my = 0;
        list.forEach(function (d) { mx += d.x; my += d.y; });
        mx /= list.length; my /= list.length;
        html += '<circle cx="' + f(mx) + '" cy="' + f(my) + '" r="7" fill="none" stroke="#ef4444" stroke-width="2.5"/>' +
          '<circle cx="' + f(mx) + '" cy="' + f(my) + '" r="2" fill="#ef4444"/>';
      }
    }
    g.innerHTML = html;
    svg.appendChild(g);
    wrap.appendChild(svg);
    if (container) container.appendChild(wrap);
    return wrap;
  }

  /* ---------- checkout table ---------- */
  var ALL = [];
  (function buildDarts() {
    var t, s, d;
    for (t = 20; t >= 1; t--) ALL.push({ l: 'T' + t, p: t * 3, dbl: false, c: t === 20 ? 0.3 : t === 19 ? 0.35 : t === 18 ? 0.45 : t >= 16 ? 0.5 : t === 15 ? 0.6 : t >= 10 ? 0.8 : 1.0 + (10 - t) * 0.05 });
    for (s = 20; s >= 1; s--) ALL.push({ l: 'S' + s, p: s, dbl: false, c: 0.2 + (20 - s) * 0.002 });
    ALL.push({ l: '25', p: 25, dbl: false, c: 1.0 });
    ALL.push({ l: 'BULL', p: 50, dbl: true, c: 1.6 });
    for (d = 20; d >= 1; d--) ALL.push({ l: 'D' + d, p: d * 2, dbl: true, c: 1.4 });
  })();
  var FINISH_COST = {
    D20: 0.02, D16: 0, D8: 0.3, D18: 0.5, D12: 0.5, D10: 0.5, D14: 0.8, D4: 0.9, D6: 0.9, D2: 1.3,
    D19: 1.1, D17: 1.2, D15: 1.2, D13: 1.3, D11: 1.3, D9: 1.4, D7: 1.4, D5: 1.5, D3: 1.7, D1: 2.5, BULL: 2.0
  };
  var FINISHERS = ALL.filter(function (d) { return d.dbl; });
  var DART_W = 1.5;
  var coCache = {};

  function checkout(remaining, dartsLeft, doubleOut) {
    if (dartsLeft == null) dartsLeft = 3;
    if (doubleOut == null) doubleOut = true;
    remaining = Math.round(remaining);
    if (remaining <= 0 || dartsLeft <= 0) return null;
    if (doubleOut && (remaining < 2 || remaining > 170)) return null;
    if (!doubleOut && remaining > 180) return null;
    var key = remaining + '|' + dartsLeft + '|' + (doubleOut ? 1 : 0);
    if (coCache.hasOwnProperty(key)) return coCache[key] ? coCache[key].slice() : null;

    var fins = doubleOut ? FINISHERS : ALL;
    function fc(d) { return doubleOut ? FINISH_COST[d.l] : (d.l === 'T20' ? 0 : d.c); }
    var best = null, bestCost = Infinity;
    var i, j, k, a, b, c, cost;
    for (k = 0; k < fins.length; k++) {
      c = fins[k];
      if (c.p === remaining) {
        cost = DART_W + fc(c);
        if (cost < bestCost) { bestCost = cost; best = [c.l]; }
      }
    }
    if (dartsLeft >= 2) {
      for (i = 0; i < ALL.length; i++) {
        a = ALL[i];
        var rest = remaining - a.p;
        if (rest <= 0) continue;
        for (k = 0; k < fins.length; k++) {
          c = fins[k];
          if (c.p !== rest) continue;
          cost = 2 * DART_W + a.c + fc(c);
          if (cost < bestCost - 1e-9) { bestCost = cost; best = [a.l, c.l]; }
        }
      }
    }
    if (dartsLeft >= 3 && (best === null || bestCost > 3 * DART_W)) {
      for (i = 0; i < ALL.length; i++) {
        a = ALL[i];
        for (j = 0; j < ALL.length; j++) {
          b = ALL[j];
          var rest2 = remaining - a.p - b.p;
          if (rest2 <= 0) continue;
          for (k = 0; k < fins.length; k++) {
            c = fins[k];
            if (c.p !== rest2) continue;
            cost = 3 * DART_W + a.c + b.c + fc(c) + (b.p > a.p ? 0.01 : 0);
            if (cost < bestCost - 1e-9) { bestCost = cost; best = [a.l, b.l, c.l]; }
          }
        }
      }
    }
    if (best) best = best.map(function (l) { return l.charAt(0) === 'S' ? l.slice(1) : l; });
    coCache[key] = best;
    return best ? best.slice() : null;
  }

  SD.board = {
    ORDER: ORDER,
    RADII: R,
    COLORS: COLORS,
    scoreAt: scoreAt,
    targetPoint: targetPoint,
    estimatedPoint: estimatedPoint,
    segAngle: segAngle,
    bedPath: bedPath,
    render: render,
    heatmap: heatmap,
    checkout: checkout,
    label: label,
    parse: parse
  };
})();
