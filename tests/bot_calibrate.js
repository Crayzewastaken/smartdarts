#!/usr/bin/env node
/* Monte Carlo calibration of the SmartDarts bot levels.
 * Loads the real www/js/board.js, x01.js and bots.js (with tiny DOM/UI stubs) so the simulation uses exactly the
 * same board geometry, checkout table, bot strategy and X01 rules engine as the app.
 *
 *   node tests/bot_calibrate.js            # verify the table stored in bots.js (prints simulated averages)
 *   node tests/bot_calibrate.js --fit      # re-fit sigma per level (bisection) and print the new table
 *   node tests/bot_calibrate.js --fit --write   # ... and write it into www/js/bots.js
 *   options: --legs N (legs per verification, default 6000), --curve (print avg vs sigma, no wild darts)
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.join(__dirname, '..', 'www', 'js');
var args = process.argv.slice(2);
function opt(name, def) { var i = args.indexOf(name); return i >= 0 ? (args[i + 1] && !/^--/.test(args[i + 1]) ? args[i + 1] : true) : def; }

function load() {
  var players = {};
  var sandbox = { console: console, Math: Math, JSON: JSON, Date: Date };
  sandbox.window = sandbox;
  sandbox.document = { createElement: function () { return {}; }, addEventListener: function () {} };
  var noop = function () {};
  sandbox.SD = {
    ui: { h: noop, esc: function (s) { return s; }, register: noop, current: noop, go: noop, toast: noop, modal: noop, flash: noop },
    store: {
      uid: function () { return Math.random().toString(36).slice(2); },
      players: function () { return Object.keys(players).map(function (k) { return players[k]; }); },
      player: function (id) { return players[id] || null; },
      savePlayer: function (p) { p.id = p.id || 'p' + Object.keys(players).length; players[p.id] = p; return p; },
      settings: function () { return {}; }, saveSettings: noop, saveGame: function (g) { return g; }, emit: noop, on: noop
    }
  };
  vm.createContext(sandbox);
  ['board.js', 'bots.js', 'x01.js', 'atw.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
  });
  return sandbox.SD;
}
var SD = load();
var bots = SD.bots, LEVELS = bots.LEVELS;

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

var SETTINGS = { startScore: 501, doubleOut: true, doubleIn: false, legs: 1 };
/** Simulated 3-dart average (501 double out, whole legs incl. checkout) for a level with the given sigma/wild. */
function simAvg(level, sigma, wild, legs, seed) {
  var L = LEVELS[level], s0 = L.sigma, w0 = L.wild;
  L.sigma = sigma; L.wild = wild;
  bots.rng = mulberry32(seed);
  var darts = 0, points = 0, lens = [];
  for (var i = 0; i < legs; i++) {
    var g = bots.simulateX01({ playerIds: ['bot'], settings: SETTINGS, levels: { bot: level } });
    var n = 0;
    g.turns.forEach(function (t) { n += t.darts.length; points += t.bust ? 0 : t.score; });
    darts += n; lens.push(n);
  }
  L.sigma = s0; L.wild = w0;
  lens.sort(function (a, b) { return a - b; });
  return { avg: points / darts * 3, dartsPerLeg: darts / legs, median: lens[lens.length >> 1] };
}

function fit(level, target, wild) {
  var lo = 3, hi = 90, legs = +opt('--fitlegs', 2500);
  for (var it = 0; it < 22; it++) {
    var mid = (lo + hi) / 2, a = simAvg(level, mid, wild, legs, 1000 + level).avg;
    if (a > target) lo = mid; else hi = mid;   // bigger sigma -> lower average
    if (hi - lo < 0.05) break;
  }
  return Math.round((lo + hi) / 2 * 10) / 10;
}

if (opt('--curve', false)) {
  [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300].forEach(function (s) {
    var r = simAvg(10, s, 0, 1500, 7);
    console.log('sigma ' + s + ' mm -> avg ' + r.avg.toFixed(1) + '  darts/leg ' + r.dartsPerLeg.toFixed(1));
  });
  process.exit(0);
}

var sig = [null], wild = [null];
for (var l = 1; l <= 20; l++) { sig.push(LEVELS[l].sigma); wild.push(LEVELS[l].wild); }
if (opt('--fit', false)) {
  for (l = 1; l <= 20; l++) { sig[l] = fit(l, LEVELS[l].avg3, wild[l]); process.stdout.write('fit L' + l + ' sigma=' + sig[l] + '\n'); }
}

var VLEGS = +opt('--legs', 6000), ok = true;
console.log('\nLevel  name                     target  sigma(mm)  loose%   sim avg   darts/leg  median   diff');
for (l = 1; l <= 20; l++) {
  var r = simAvg(l, sig[l], wild[l], VLEGS, 99991 + l * 7);
  var d = r.avg - LEVELS[l].avg3;
  if (Math.abs(d) > 2) ok = false;
  console.log(('L' + l).padEnd(7) + LEVELS[l].name.padEnd(25) + String(LEVELS[l].avg3).padStart(6) + String(sig[l]).padStart(11) +
    (wild[l] * 100).toFixed(1).padStart(8) + r.avg.toFixed(2).padStart(10) + r.dartsPerLeg.toFixed(1).padStart(12) + String(r.median).padStart(8) +
    ((d >= 0 ? '+' : '') + d.toFixed(2)).padStart(8) + (Math.abs(d) > 2 ? '  <-- OUT OF RANGE' : ''));
}
console.log(ok ? '\nAll levels within ±2 of target.' : '\nSome levels are outside ±2!');

if (opt('--write', false)) {
  var file = path.join(ROOT, 'bots.js'), src = fs.readFileSync(file, 'utf8');
  var block = '/* @@CALIBRATION-START (generated by tests/bot_calibrate.js — do not edit by hand) */\n' +
    '  var SIGMA = [null, ' + sig.slice(1).join(', ') + '];\n' +
    '  var WILD = [null, ' + wild.slice(1).join(', ') + '];\n' +
    '  /* @@CALIBRATION-END */';
  src = src.replace(/\/\* @@CALIBRATION-START[\s\S]*?@@CALIBRATION-END \*\//, block);
  fs.writeFileSync(file, src);
  console.log('wrote ' + file);
}
process.exit(ok ? 0 : 1);
