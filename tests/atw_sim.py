"""Around the World analysis: seeds biased ATW games through SD.store, then checks that the
target-aware analysis (SD.tips.atwAnalyse / atwGameSummary, tips ATW section, stats heatmap)
recovers the injected bias. Run: python3 tests/atw_sim.py
Screenshots -> /home/claude/app/shots/w-*.png
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

URL = 'file:///home/claude/smartdarts/www/index.html'
SH = '/home/claude/app/shots/'
os.makedirs(SH, exist_ok=True)

SEED_JS = r'''
(cfg) => {
  let seed = cfg.seed >>> 0;
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const gauss = () => { let u = 0; while (!u) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };
  const ORDER = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
  const REG = { top:[12,5,20,1,18], right:[4,13,6,10,15], bottom:[2,17,3,19,7], left:[16,8,11,14,9] };
  const regionOf = s => Object.keys(REG).find(k => REG[k].includes(s));
  const A = SD.atw, B = SD.board;
  const ids = cfg.players.map((p, i) => SD.store.savePlayer({ name: p.name, color: SD.ui.PALETTE ? SD.ui.PALETTE[i] : ['#22c55e','#3b82f6'][i] }).id);
  const truth = { estimated: 0, positional: 0, x01T20: 0 };

  function throwAt(tg, bias) {
    if (tg.seg === 25) {
      return { x: (bias.bullDx || 0) + gauss() * 9, y: (bias.bullDy || 0) + gauss() * 9 };
    }
    const aimR = tg.mult === 3 ? 103 : tg.mult === 2 ? 166 : 134.5;
    const reg = regionOf(tg.seg);
    const angOff = ((bias.ang && bias.ang[reg]) || 0) * 18;
    const radOff = (bias.rad && bias.rad[reg]) || 0;
    const r = aimR + radOff + gauss() * 18;
    const a = (ORDER.indexOf(tg.seg) * 18 + angOff + gauss() * (15 / aimR) * 180 / Math.PI) * Math.PI / 180;
    return { x: r * Math.sin(a), y: -r * Math.cos(a) };
  }
  function makeDart(tg, bias, estProb) {
    const p = throwAt(tg, bias), sc = B.scoreAt(p.x, p.y);
    const d = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, seg: sc.seg, mult: sc.mult, points: sc.points, target: tg };
    if (rnd() < estProb) {           // keypad / Hit / Miss style: real result, fake position
      const q = B.estimatedPoint(sc.seg, sc.mult, tg); d.x = q.x; d.y = q.y; d.estimated = true;
    }
    return d;
  }
  function playATW(settings, startedAt, pidx) {
    const S = settings, seq = A.sequence(S), pids = pidx.map(i => ids[i]);
    const g = { type: 'atw', startedAt, finishedAt: null, playerIds: pids, winnerId: null, settings: S, turns: [], legWinners: [], pending: null, atw: {} };
    const prog = {}, done = {}; pids.forEach(id => { prog[id] = 0; done[id] = false; });
    for (let round = 0; round < 80 && pids.some(id => !done[id]); round++) {
      pids.forEach((id, k) => {
        if (done[id]) return;
        const bias = cfg.players[pidx[k]].bias, darts = [];
        let ev;
        for (let i = 0; i < 3; i++) {
          const stage = A.evalTurn(S, prog[id], darts).target;
          darts.push(makeDart(A.targetOf(S, stage), bias, cfg.players[pidx[k]].est));
          ev = A.evalTurn(S, prog[id], darts);
          if (ev.finished) break;
        }
        g.turns.push({ playerId: id, leg: 1, set: 1, darts: darts.slice(0, ev.dartsUsed), score: ev.hits, bust: false, remainingBefore: prog[id], checkout: ev.finished });
        prog[id] = ev.progress; if (ev.finished) done[id] = true;
      });
    }
    const st = A.state(g);
    pids.forEach(id => { g.atw[id] = { finishedAtDart: st.players[id].finishedAtDart, progress: st.players[id].progress }; });
    g.winnerId = A.ranking(g)[0]; g.finishedAt = startedAt + 15 * 60000;
    return SD.store.saveGame(g);
  }
  const now = Date.now(), DAY = 86400000;
  const gameIds = [];
  for (let i = 0; i < cfg.games; i++) {
    gameIds.push(playATW({ mode: 'house', includeBull: true }, now - (cfg.games - i) * 2 * DAY + 3600000, [0, 1]).id);
  }
  // one ATW trebles-mode game for Alex: its T20 darts must NOT enter the X01 T20 analysis
  gameIds.push(playATW({ mode: 'trebles', includeBull: true }, now - 3 * 3600000, [0]).id);
  // one X01 game for Alex: 20 visits at T20, unbiased
  const xg = { type: 'x01', startedAt: now - 5 * DAY, finishedAt: now - 5 * DAY + 1800000, playerIds: [ids[0]], winnerId: ids[0],
    settings: { startScore: 501, doubleOut: true, legs: 1 }, turns: [], legWinners: [] };
  for (let v = 0; v < 20; v++) {
    const darts = [0, 1, 2].map(() => makeDart({ seg: 20, mult: 3 }, {}, 0));
    truth.x01T20 += 3;
    xg.turns.push({ playerId: ids[0], leg: 1, set: 1, darts, score: darts.reduce((s, d) => s + d.points, 0), bust: false, remainingBefore: 501, checkout: false });
  }
  SD.store.saveGame(xg);
  // the most recent game = a short house game for Alex only (for the "last game" filter + detail)
  gameIds.push(playATW({ mode: 'house', includeBull: true }, now - 3600000, [0]).id);
  const detailId = gameIds[cfg.games - 1];   // latest 2-player house game
  // third player (Cy): pulls to the middle on side numbers + high on both sides
  if (cfg.players[2]) for (let i = 0; i < cfg.games; i++) playATW({ mode: 'house', includeBull: true }, now - (cfg.games - i) * 2 * DAY + 7200000, [2]);
  return { ids, gameIds, detailId, x01Id: xg.id, truth };
}
'''

CHECK_JS = r'''
(ids) => {
  const out = {};
  const A = SD.tips.atwAnalyse(ids[0], { period: 'all' });
  const B = SD.tips.atwAnalyse(ids[1], { period: 'all' });
  const reg = o => Object.fromEntries(Object.entries(o.regions).map(([k, r]) => [k, { meanSeg: r.meanSeg, sig: r.sig, radC: r.radC, radSig: r.radSig, pos: r.pos, hitPct: r.hitPct }]));
  out.alex = { total: A.total, positional: A.positional, estimated: A.estimated, hits: A.hits, games: A.games, regions: reg(A), overall: A.overall.meanSeg,
    G: { dx: A.byKey.G.meanDx, dy: A.byKey.G.meanDy, n: A.byKey.G.n }, BE: { dx: A.byKey.BE.meanDx, dy: A.byKey.BE.meanDy },
    tips: A.tips.map(t => t.title), patterns: A.patterns.map(p => p.key), worst: A.worstKeys, best: A.bestKeys, toHit: A.toHit,
    n11: { meanSeg: A.byKey[11].meanSeg, into: A.byKey[11].driftInto, word: A.byKey[11].driftWord },
    n20: { meanRad: A.byKey[20].meanRad, meanSeg: A.byKey[20].meanSeg } };
  out.alex.sumN = A.numbers.reduce((t, s) => t + s.n, 0);
  out.alex.regionN = Object.values(A.regions).reduce((t, r) => t + r.n, 0);
  out.bea = { total: B.total, regions: reg(B), tips: B.tips.map(t => t.title) };
  // independent recomputation from the store with SD.atw.isHit (engine rules)
  let tot = 0, hits = 0, est = 0, toHit = [];
  SD.store.games(g => g.type === 'atw' && g.playerIds.includes(ids[0])).forEach(g => {
    let cur = null, cnt = 0;
    g.turns.filter(t => t.playerId === ids[0]).forEach(t => t.darts.forEach(d => {
      const stage = d.target.seg === 25 && d.target.mult === 2 && g.settings.mode === 'house' ? 50 : d.target.seg;
      const h = SD.atw.isHit(g.settings, stage, d);
      const key = d.target.seg + ':' + d.target.mult;
      if (key !== cur) { cur = key; cnt = 0; } cnt++;
      tot++; if (h) { hits++; toHit.push(cnt); cur = null; } if (d.estimated) est++;
    }));
  });
  out.indep = { tot, hits, est, toHit: toHit.reduce((a, b) => a + b, 0) / toHit.length };
  // X01 analysis must ignore ATW darts
  const X = SD.tips.analyse(ids[0]);
  out.x01 = { targets: (X.targets || []).map(t => t.key + ':' + t.n), totalTargeted: X.totalTargeted };
  out.periods = { last: SD.tips.atwAnalyse(ids[0], { period: 'last' }).games, d7: SD.tips.atwAnalyse(ids[0], { period: '7' }).games,
    d30: SD.tips.atwAnalyse(ids[0], { period: '30' }).games, all: A.games };
  return out;
}
'''


def check(cond, msg, fails):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond:
        fails.append(msg)


async def shoot_scroll(pg, name, max_shots=6):
    """main is the scroll container: take successive viewport shots while scrolling it."""
    h = await pg.evaluate("(()=>{const m=document.querySelector('main')||document.scrollingElement;m.scrollTop=0;return [m.scrollHeight,m.clientHeight]})()")
    total, view = h
    i, y = 1, 0
    while i <= max_shots:
        await pg.evaluate(f"(()=>{{const m=document.querySelector('main')||document.scrollingElement;m.scrollTop={y};}})()")
        await pg.wait_for_timeout(120)
        await pg.screenshot(path=f'{SH}{name}-{i}.png')
        if y + view >= total:
            break
        y += view - 80; i += 1


async def main():
    fails = []
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        pg = await ctx.new_page(); errs = []
        pg.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(300)
        cfg = {'seed': 12345, 'games': 25, 'players': [
            {'name': 'Alex', 'est': 0.12, 'bias': {'ang': {'left': 0.35}, 'rad': {'top': -18}, 'bullDx': 8}},
            {'name': 'Bea', 'est': 0.05, 'bias': {}},
            {'name': 'Cy', 'est': 0.0, 'bias': {'rad': {'left': -16, 'right': -16}, 'ang': {'left': 0.3, 'right': -0.3}}}]}
        seeded = await pg.evaluate(SEED_JS, cfg)
        ids = seeded['ids']
        r = await pg.evaluate(CHECK_JS, ids)
        a, ind = r['alex'], r['indep']
        print(json.dumps({k: a[k] for k in ('total', 'positional', 'estimated', 'hits', 'games', 'toHit', 'overall', 'G', 'BE', 'n11', 'n20', 'worst', 'best', 'patterns')}, indent=1))
        print('regions alex', json.dumps(a['regions'], indent=1))
        print('tips alex', a['tips']); print('tips bea', r['bea']['tips'])
        print('x01', r['x01'], 'periods', r['periods'])
        # --- numeric recovery of the injected bias ---
        L = a['regions']['left']
        check(0.25 <= L['meanSeg'] <= 0.45 and L['sig'], f"left-side clockwise drift recovered: {L['meanSeg']:.3f} seg (injected 0.35)", fails)
        for k in ('top', 'right', 'bottom'):
            check(abs(a['regions'][k]['meanSeg']) < 0.1 and not a['regions'][k]['sig'], f"{k}: no angular drift ({a['regions'][k]['meanSeg']:.3f})", fails)
        T = a['regions']['top']
        check(-24 <= T['radC'] <= -12 and T['radSig'], f"top numbers low (towards bull) recovered: {T['radC']:.1f} mm (injected -18)", fails)
        for k in ('right', 'bottom', 'left'):
            check(abs(a['regions'][k]['radC']) < 6 and not a['regions'][k]['radSig'], f"{k}: no radial bias ({a['regions'][k]['radC']:.1f} mm)", fails)
        check(5 <= a['G']['dx'] <= 11 and abs(a['G']['dy']) < 4, f"green bias x=+8 recovered: dx={a['G']['dx']:.1f} dy={a['G']['dy']:.1f}", fails)
        check(a['n11']['meanSeg'] > 0.2 and a['n11']['into'] == 14 and a['n11']['word'] == 'up', f"number 11 drifts up (clockwise) into 14: {a['n11']}", fails)
        check(a['n20']['meanRad'] < -10, f"number 20 lands inside the big single: {a['n20']['meanRad']:.1f} mm", fails)
        # --- hit logic / counts vs the engine ---
        check(a['total'] == ind['tot'] and a['hits'] == ind['hits'], f"hits match SD.atw.isHit: {a['hits']}/{a['total']} vs {ind['hits']}/{ind['tot']}", fails)
        check(a['estimated'] == ind['est'] and a['positional'] + a['estimated'] == a['total'], f"estimated darts excluded from positions: {a['estimated']} est, {a['positional']} positional", fails)
        check(abs(a['toHit'] - ind['toHit']) < 1e-9, f"darts-to-hit matches turn sequence: {a['toHit']:.3f}", fails)
        check(a['sumN'] == a['total'], f"per-number dart counts add up: {a['sumN']} == {a['total']}", fails)
        # --- tips ---
        check(any('left-side numbers you drift clockwise' in t for t in a['tips']), 'tip: left-side clockwise drift', fails)
        check(any('top numbers' in t and 'low' in t for t in a['tips']), 'tip: top numbers land low', fails)
        check(3 <= len(a['tips']) <= 6, f"3-6 tips ({len(a['tips'])})", fails)
        bea_regs = r['bea']['regions']
        check(not any(v['sig'] or v['radSig'] for v in bea_regs.values()), 'unbiased player: no significant region drift', fails)
        check(not any('drift' in t and 'numbers' in t for t in r['bea']['tips']), 'unbiased player: no drift tips', fails)
        # --- X01 not polluted ---
        t20 = [t for t in r['x01']['targets'] if t.startswith('T20:')]
        check(t20 == [f"T20:{seeded['truth']['x01T20']}"], f"X01 T20 group only has X01 darts: {r['x01']['targets']}", fails)
        check(not any(t.startswith('OTHER') for t in r['x01']['targets']), 'X01 has no "Other targets" from ATW', fails)
        check(r['periods']['last'] == 1 and r['periods']['d7'] < r['periods']['d30'] < r['periods']['all'], f"period filter: {r['periods']}", fails)

        # --- Cy: combined side-number patterns ---
        cy = await pg.evaluate("""id => { const A = SD.tips.atwAnalyse(id); return { p: A.patterns.map(x => x.key), t: A.tips.map(x => x.title),
          r: Object.fromEntries(Object.values(A.regions).map(r => [r.key, [r.meanSeg, r.radC, r.radSig]])) }; }""", ids[2])
        print('cy', cy)
        check('pullMiddle' in cy['p'] and 'sidesHigh' in cy['p'], 'Cy: pull-to-middle + high-on-both-sides patterns detected', fails)
        check(-20 <= cy['r']['left'][1] <= -12 and -20 <= cy['r']['right'][1] <= -12, f"Cy: sides 16 mm towards the middle ({cy['r']['left'][1]:.1f}, {cy['r']['right'][1]:.1f})", fails)
        check(not cy['r']['top'][2] and not cy['r']['bottom'][2], 'Cy: no false top/bottom depth claims', fails)
        check(0.22 <= cy['r']['left'][0] <= 0.4 and -0.4 <= cy['r']['right'][0] <= -0.22, f"Cy: side angles +0.3/-0.3 recovered ({cy['r']['left'][0]:.2f}, {cy['r']['right'][0]:.2f})", fails)
        # --- UI: tips (auto → ATW since more ATW darts) ---
        await pg.evaluate("ids => SD.ui.go('tips', { playerId: ids[0] })", ids); await pg.wait_for_timeout(500)
        on = await pg.evaluate("[...document.querySelectorAll('[data-chip=tmode].on')].map(e=>e.dataset.val)")
        check(on == ['atw'], f'tips defaults to ATW section: {on}', fails)
        info = await pg.evaluate("""(()=>({rows: document.querySelectorAll('.b-atw-row').length, worst: document.querySelectorAll('.b-atw-row.worst').length,
          best: document.querySelectorAll('.b-atw-row.best').length, arrows: document.querySelectorAll('.b-atw-arrow').length, ov: document.querySelectorAll('.b-ov-dot').length,
          tips: document.querySelectorAll('.b-tip').length, overflow: document.documentElement.scrollWidth > window.innerWidth || [...document.querySelectorAll('.b-card')].some(c=>c.scrollWidth>c.clientWidth+1)}))()""")
        print('tips UI', info)
        check(info['rows'] == 22 and info['worst'] == 3 and info['best'] == 3 and info['arrows'] > 0 and info['ov'] > 100 and 3 <= info['tips'] <= 6, 'ATW tips UI rendered (table, board arrows, overlay, tips)', fails)
        check(not info['overflow'], 'no horizontal overflow at 390px', fails)
        await shoot_scroll(pg, 'w-tips-atw', 8)
        # expand a row
        await pg.evaluate("document.querySelector('.b-atw-row[data-key=\"11\"]').click()"); await pg.wait_for_timeout(200)
        det = await pg.evaluate("(document.querySelector('.b-atw-det')||{}).textContent||''")
        print('row 11 detail:', det)
        check('clockwise' in det and 'into 14' in det, 'row detail shows drift into 14', fails)
        await pg.evaluate("document.querySelector('.b-atw-row[data-key=\"11\"]').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(150)
        await pg.screenshot(path=SH + 'w-tips-atw-row.png')
        # period: last game
        await pg.evaluate("document.querySelector('[data-chip=tperiod][data-val=last]').click()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + 'w-tips-atw-last.png')
        # X01 section still works
        await pg.evaluate("document.querySelector('[data-chip=tmode][data-val=x01]').click()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + 'w-tips-x01.png')
        x01t = await pg.evaluate("[...document.querySelectorAll('.b-target .b-h3')].map(e=>e.textContent)")
        print('x01 target cards:', x01t)
        check(not any('Other' in t for t in x01t), 'X01 tips UI has no ATW "Other targets"', fails)
        # Bea (few-bias) view
        await pg.evaluate("ids => { SD.ui.go('tips', { playerId: ids[1], mode: 'atw' }); }", ids); await pg.wait_for_timeout(400)
        await pg.evaluate("document.querySelector('[data-chip=tperiod][data-val=all]').click()"); await pg.wait_for_timeout(300)
        await shoot_scroll(pg, 'w-tips-atw-bea', 2)

        # --- game detail ---
        gid = seeded['detailId']
        await pg.evaluate("id => SD.ui.go('game-detail', { id })", gid); await pg.wait_for_timeout(500)
        gs = await pg.evaluate("(()=>({n: document.querySelectorAll('.b-atw-gsum').length, cells: document.querySelectorAll('.b-atw-gsum .b-gs-cell').length}))()")
        print('game summary', gs)
        check(gs['n'] == 2 and gs['cells'] >= 20, 'game detail shows per-number strip for both players', fails)
        await pg.evaluate("document.querySelector('.b-atw-gsum').scrollIntoView({block:'start'})"); await pg.wait_for_timeout(150)
        await pg.screenshot(path=SH + 'w-detail.png')
        # direct API returns the analysis too
        gsa = await pg.evaluate("([id,p]) => { const e = SD.tips.atwGameSummary(SD.store.game(id), p); return e && e.analysis.games }", [gid, ids[0]])
        check(gsa == 1, 'atwGameSummary analyses exactly that game', fails)

        # --- stats ATW heatmap ---
        await pg.evaluate("ids => SD.ui.go('stats', { playerId: ids[0] })", ids); await pg.wait_for_timeout(400)
        await pg.evaluate("document.querySelector('[data-chip=type][data-val=atw]').click()"); await pg.wait_for_timeout(400)
        hm = await pg.evaluate("""ids => { const hit = document.querySelectorAll('.b-hm-hit').length, miss = document.querySelectorAll('.b-hm-miss').length;
          let eh = 0, em = 0; SD.store.games(g => g.type === 'atw' && g.playerIds.includes(ids[0])).forEach(g => g.turns.forEach(t => { if (t.playerId !== ids[0]) return;
            t.darts.forEach(d => { if (d.estimated) return; if (SD.tips.atwHit(d)) eh++; else em++; }); }));
          return { hit, miss, eh, em }; }""", ids)
        print('heatmap', hm)
        check(hm['hit'] == hm['eh'] and hm['miss'] == hm['em'], 'stats ATW heatmap colours hit/miss vs own target (positional only)', fails)
        await pg.evaluate("document.querySelector('#b-stats-heat').scrollIntoView({block:'start'})"); await pg.wait_for_timeout(150)
        await pg.screenshot(path=SH + 'w-stats-atw.png')

        check(not errs, f'zero console errors {errs}', fails)
        await b.close()
    print('\n%d failure(s)' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
