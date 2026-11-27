"""Bots end-to-end: engine checks, legsControl fit, human vs bot (X01 + ATW) through the UI, ladder unlock,
undo-after-bot, bot vs bot unattended + Skip to end, resume mid-bot-turn, screenshots.
Run: python3 tests/t_bots.py            (both 360x780 and 390x844)
Screenshots -> /home/claude/app/shots/k-*.png
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

URL = 'file:///home/claude/smartdarts/www/index.html'
SH = '/home/claude/app/shots/'
os.makedirs(SH, exist_ok=True)
fails = []


def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name + (('  ' + str(info)) if info != '' else ''))
    if not ok:
        fails.append(name)


async def run(p, W, H):
    tag = '%d' % W
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, has_touch=True)
    pg = await ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type == 'error' and 'ERR_FILE_NOT_FOUND' not in m.text else None)
    pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    await pg.goto(URL)
    await pg.evaluate('localStorage.clear()')
    await pg.reload()
    await pg.wait_for_function('window.SD && SD.ui && document.querySelector(".sd-header")')
    if not await pg.evaluate('!!(window.SD && SD.bots)'):
        await pg.add_script_tag(path='/home/claude/smartdarts/www/js/bots.js')
    sleep = pg.wait_for_timeout

    async def shot(name):
        await pg.screenshot(path=SH + 'k-%s-%s.png' % (tag, name))

    async def click_text(sel, text):
        await pg.evaluate('([s,t])=>{const b=[...document.querySelectorAll(s)].find(e=>e.textContent.trim()===t && !e.disabled); if(!b) throw new Error("no "+s+" "+t); b.click();}', [sel, text])

    # ---------------- engine ----------------
    r = await pg.evaluate('''()=>{
      const B=SD.bots, S={startScore:501,doubleOut:true,doubleIn:false,legs:3}, L=x=>SD.board.label(x.seg,x.mult);
      const aims={a501:L(B.x01Aim(501,3,S,true)), a170:L(B.x01Aim(170,3,S,true)), a40_1:L(B.x01Aim(40,1,S,true)), a41_1:L(B.x01Aim(41,1,S,true)),
        a100_1:L(B.x01Aim(100,1,S,true)), a62_1:L(B.x01Aim(62,1,S,true)), a169:L(B.x01Aim(169,3,S,true)), a3_1:L(B.x01Aim(3,1,S,true)),
        din:L(B.x01Aim(501,3,{doubleIn:true,doubleOut:true},false)), so:L(B.x01Aim(60,1,{doubleOut:false},true)),
        atwLo:L(B.atwAim({mode:'house'},7,3)), atwHi:L(B.atwAim({mode:'house'},7,15)), atwGreen:L(B.atwAim({mode:'house'},25,15)), atwRed:L(B.atwAim({mode:'house'},50,1)),
        atwD:L(B.atwAim({mode:'doubles'},5,3)), bobs:L(B.bobsAim(12)), bobsB:L(B.bobsAim(25))};
      let consistent=true; for(let i=0;i<3000;i++){const d=B.throwAt(1+i%20,{seg:20,mult:3}); const s=SD.board.scoreAt(d.x,d.y); if(s.seg!==d.seg||s.mult!==d.mult||s.points!==d.points||!d.bot) consistent=false;}
      const b1=B.player(3), b2=B.player(3), b20=B.player(20);
      const g=B.simulateX01({playerIds:[b1.id,b20.id], settings:S});
      // replay through the engine to make sure every turn is consistent
      let ok=true; const g2=JSON.parse(JSON.stringify(g)); g2.turns=[]; g2.legWinners=[]; g2.finishedAt=null; g2.winnerId=null;
      g.turns.forEach(t=>{ const st=SD.x01.state(g2); if(st.currentId!==t.playerId) ok=false; const r=SD.x01.commitTurn(g2,t.darts,st); if(r.turn.score!==t.score||r.turn.bust!==t.bust) ok=false; });
      const ps=SD.x01.playerStats(g,b20.id);
      return {aims, consistent, same:b1.id===b2.id, isBot:b1.isBot&&b1.botLevel===3, name:b1.name, sim:{finished:!!g.finishedAt, simulated:g.simulated, winner:g.winnerId===b20.id, legs:g.legWinners.length, replay:ok&&g2.winnerId===g.winnerId, avg:ps.avg3.toFixed(1)},
        speed:B.speed(), levels:B.LEVELS.slice(1).map(l=>l.sigma)};
    }''')
    print(json.dumps(r))
    a = r['aims']
    check('x01Aim basics', a['a501'] == 'T20' and a['a170'] == 'T20' and a['a40_1'] == 'D20' and a['a41_1'] == 'S9' and a['a100_1'] == 'T20' and a['a62_1'] == 'T10' and a['a3_1'] == 'S1', a)
    check('x01Aim double-in / single-out', a['din'] == 'D20' and a['so'] == 'T20', a)
    check('atwAim / bobsAim', a['atwLo'] == 'S7' and a['atwHi'] == 'T7' and a['atwGreen'] == '25' and a['atwRed'] == 'BULL' and a['atwD'] == 'D5' and a['bobs'] == 'D12' and a['bobsB'] == 'BULL', a)
    check('throwAt seg/mult consistent with board geometry', r['consistent'])
    check('SD.bots.player reuses one record per level', r['same'] and r['isBot'], r['name'])
    check('simulateX01 finished/simulated/legs/replay', r['sim']['finished'] and r['sim']['simulated'] and r['sim']['legs'] >= 2 and r['sim']['replay'], r['sim'])

    # ---------------- legsControl fit ----------------
    await pg.evaluate("SD.ui.go('x01-setup')")
    await sleep(300)
    await click_text('.lc-mode .seg', 'First to')
    await sleep(100)
    fit = await pg.evaluate('''()=>{const segs=[...document.querySelectorAll('.lc-mode .seg')]; const ctl=document.querySelector('.legs-ctl'); const card=ctl.closest('.card').getBoundingClientRect(); const c=ctl.getBoundingClientRect();
      return {segs:segs.map(s=>({t:s.textContent, sw:s.scrollWidth, cw:s.clientWidth, h:s.getBoundingClientRect().height})), inside:c.right<=card.right+0.5, btn:[...ctl.querySelectorAll('.lc-btn')].map(b=>b.getBoundingClientRect().width)}}''')
    check('legsControl "First to" not truncated (%dpx)' % W, all(s['sw'] <= s['cw'] + 1 and s['h'] >= 44 for s in fit['segs']) and fit['inside'] and min(fit['btn']) >= 44, fit)
    await shot('legs')
    if W == 360:
        await pg.set_viewport_size({'width': 320, 'height': 700})
        await sleep(200)
        fit = await pg.evaluate('''()=>{const segs=[...document.querySelectorAll('.lc-mode .seg')]; const ctl=document.querySelector('.legs-ctl'); const card=ctl.closest('.card').getBoundingClientRect(); const c=ctl.getBoundingClientRect(); return {segs:segs.map(s=>[s.textContent,s.scrollWidth,s.clientWidth]), inside:c.right<=card.right+0.5}}''')
        check('legsControl fits at 320px', all(s[1] <= s[2] + 1 for s in fit['segs']) and fit['inside'], fit)
        await pg.screenshot(path=SH + 'k-320-legs.png')
        await pg.set_viewport_size({'width': W, 'height': H})
        await sleep(200)
    await click_text('.lc-mode .seg', 'Best of')

    # ---------------- pick players with a bot through the UI ----------------
    await pg.evaluate("SD.store.savePlayer({name:'Jake', color:'#22c55e'}); SD.store.saveSettings({confirmDelay:900, botSpeed:'fast', inputMode:'keypad', lastPlayers:[]}); SD.ui.go('x01-setup',{}, {replace:true})")
    await sleep(300)
    await click_text('.player-chips .btn', '+ Add players')
    await sleep(250)
    await pg.evaluate("[...document.querySelectorAll('.pick-row')].find(r=>r.textContent.includes('Jake')).click()")
    await click_text('.pick-addbot', '+ Add bot')
    await sleep(300)
    lv = await pg.evaluate("[...document.querySelectorAll('.lvl-btn')].map(b=>b.disabled)")
    check('level picker locks levels above ladder (only L1 open)', lv[0] is False and all(lv[1:]), lv[:4])
    await shot('levelpicker')
    await pg.evaluate("document.querySelector('.lvl-practice .switch').click()")
    await sleep(100)
    lv2 = await pg.evaluate("[...document.querySelectorAll('.lvl-btn')].filter(b=>!b.disabled).length")
    check('practice toggle unlocks every level in picker', lv2 == 20, lv2)
    await pg.evaluate("document.querySelector('.lvl-practice .switch').click()")
    await pg.evaluate("document.querySelectorAll('.lvl-btn')[0].click()")
    await sleep(300)
    await shot('pick')
    await pg.evaluate("[...document.querySelectorAll('.sd-modal-actions .btn')].find(b=>b.textContent==='Done').click()")
    await sleep(300)
    chips = await pg.evaluate("[...document.querySelectorAll('.pchip')].map(c=>c.textContent)")
    check('setup shows human + bot chips', len(chips) == 2 and 'Rookie Rob (L1)' in chips[1], chips)
    await shot('setup')
    await click_text('.sticky-cta .btn', 'Start game')
    await sleep(400)

    # ---------------- human vs L1 bot, perfect darts via keypad ----------------
    async def kp(mult, n):
        if mult == 3:
            await click_text('.kp-mult', 'Treble')
        elif mult == 2:
            await click_text('.kp-mult', 'Double')
        await click_text('.kp-num', str(n))
        await sleep(80)

    async def wait_human():
        await pg.wait_for_function("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; if(!g) return true; const st=SD.x01.state(g); const p=SD.store.player(st.currentId); return !p.isBot && document.querySelector('.kp-grid') && !document.querySelector('.confirm-bar.show');})()", timeout=30000)

    await kp(3, 20); await kp(3, 20); await kp(3, 20)
    await pg.wait_for_function("document.querySelector('.game-page.bot-turn')", timeout=5000)
    await sleep(250)
    bt = await pg.evaluate("({disabled: document.querySelector('.sd-board').classList.contains('disabled'), undo: [...document.querySelectorAll('.game-actions .act')].find(b=>b.textContent.includes('Undo')).disabled, chip: document.querySelector('.aim-chip').textContent})")
    check('bot turn: board shown + disabled, undo disabled, chip shows bot aim', bt['disabled'] and bt['undo'] and 'aims' in bt['chip'], bt)
    await pg.wait_for_function("document.querySelectorAll('.sd-mark').length>=2", timeout=5000)
    await shot('x01-botturn')
    await wait_human()
    st = await pg.evaluate("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; return {turns:g.turns.length, bot:g.turns[1]&&g.turns[1].darts.length, botDart:g.turns[1]&&g.turns[1].darts[0]}})()")
    check('bot visit auto-committed with 3 real darts', st['turns'] == 2 and st['botDart'] and st['botDart'].get('bot') and 'x' in st['botDart'], st)
    # Undo after the bot turn rolls back to the last human dart
    await pg.evaluate("[...document.querySelectorAll('.game-actions .act')].find(b=>b.textContent.includes('Undo')).click()")
    await sleep(200)
    u = await pg.evaluate("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; return {turns:g.turns.length, pending:g.pending&&g.pending.darts.length, pid:g.pending&&SD.store.player(g.pending.playerId).name}})()")
    check('undo after bot turn -> back to the human 3rd dart', u['turns'] == 0 and u['pending'] == 2 and u['pid'] == 'Jake', u)
    await kp(3, 20)
    await wait_human()
    await kp(3, 20); await kp(3, 20); await kp(3, 20)
    await wait_human()
    await kp(3, 20); await kp(3, 19); await kp(2, 12)
    await pg.wait_for_selector('.summary-modal', timeout=10000)
    await sleep(400)
    banner = await pg.evaluate("(document.querySelector('.ladder-banner')||{}).textContent")
    check('summary shows "Level 2 unlocked"', bool(banner) and 'Level 2 unlocked' in banner, banner)
    check('ladder x01 unlocked == 2', await pg.evaluate("SD.bots.ladder('x01').unlocked") == 2)
    await shot('x01-summary')
    await pg.evaluate("[...document.querySelectorAll('.sd-modal-actions .btn')].find(b=>b.textContent==='Continue').click()")
    await sleep(400)

    # ---------------- ATW human vs bot: human finishes first, then Skip to end ----------------
    await pg.evaluate("SD.store.saveSettings({inputMode:'board', botSpeed:'fast', atwZoom:true}); const j=SD.bots.humans()[0].id; SD.bots.startVs('atw', 1, j)")
    await sleep(500)
    zoom_ok = None
    for i in range(12):
        # human visit: three hits
        await pg.wait_for_function("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; if(!g) return true; const st=SD.atw.state(g); if(!st.currentId) return true; const p=SD.store.player(st.currentId); return !p.isBot && !document.querySelector('.confirm-bar.show') || st.players[SD.bots.humans()[0].id].finishedAtDart!=null;})()", timeout=30000)
        done = await pg.evaluate("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; if(!g) return true; const st=SD.atw.state(g); return st.players[SD.bots.humans()[0].id].finishedAtDart!=null})()")
        if done:
            break
        for k in range(3):
            if await pg.evaluate("(()=>{const b=document.querySelector('.game-actions .btn-primary.act'); return b && !b.disabled && b.textContent.startsWith('Hit')})()"):
                await pg.evaluate("document.querySelector('.game-actions .btn-primary.act').click()")
                await sleep(60)
        if zoom_ok is None:
            try:
                await pg.wait_for_function("document.querySelector('.game-page.bot-turn')", timeout=5000)
                await sleep(500)
                zoom_ok = await pg.evaluate('''(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; const st=SD.atw.state(g); const t=st.seq[st.players[st.currentId].progress];
                  const vb=document.querySelector('.sd-board-svg').getAttribute('viewBox').split(' ').map(Number); const cx=vb[0]+vb[2]/2, cy=vb[1]+vb[3]/2;
                  const a=SD.board.ORDER.indexOf(t)*18*Math.PI/180; return {t, zoomed:vb[2]<400, cx, cy, ex:Math.sin(a)*105, ey:-Math.cos(a)*105}})()''')
                await shot('atw-botturn')
            except Exception as e:
                zoom_ok = {'err': str(e)}
    check('ATW zoom follows the bot target', bool(zoom_ok) and zoom_ok.get('zoomed') and abs(zoom_ok['cx'] - zoom_ok['ex']) < 40, zoom_ok)
    await pg.wait_for_function("(()=>{const b=document.querySelector('.skip-btn'); return b && b.offsetParent})()", timeout=10000)
    await shot('atw-onlybots')
    await pg.evaluate("document.querySelector('.skip-btn').click()")
    await pg.wait_for_selector('.summary-modal', timeout=10000)
    await sleep(300)
    banner = await pg.evaluate("(document.querySelector('.ladder-banner')||{}).textContent")
    check('ATW: human won, Skip to end finished the bot, Level 2 unlocked', bool(banner) and 'Level 2 unlocked' in banner and await pg.evaluate("SD.bots.ladder('atw').unlocked") == 2, banner)
    g = await pg.evaluate("(()=>{const g=SD.store.games(x=>x.type==='atw')[0]; return {fin:!!g.finishedAt, all:Object.values(g.atw).every(a=>a.finishedAtDart!=null)}})()")
    check('ATW game saved finished with every player done', g['fin'] and g['all'], g)
    await shot('atw-summary')
    await pg.evaluate("[...document.querySelectorAll('.sd-modal-actions .btn')].find(b=>b.textContent==='Continue').click()")
    await sleep(300)

    # ---------------- bot vs bot X01 unattended (instant) ----------------
    await pg.evaluate("SD.store.saveSettings({botSpeed:'instant'}); SD.games.startX01({playerIds:[SD.bots.player(16).id, SD.bots.player(19).id], settings:{startScore:501,doubleOut:true,legs:3}})")
    await pg.wait_for_selector('.summary-modal', timeout=60000)
    g = await pg.evaluate("(()=>{const g=SD.store.games(x=>x.type==='x01')[0]; return {fin:!!g.finishedAt, legs:g.legWinners.length, w:g.winnerId && SD.store.player(g.winnerId).name}})()")
    check('bot vs bot X01 runs unattended to the end', g['fin'] and g['legs'] >= 2, g)
    await pg.evaluate("[...document.querySelectorAll('.sd-modal-actions .btn')].find(b=>b.textContent==='Continue').click()")
    await sleep(300)
    # ---------------- bot vs bot X01 Skip to end ----------------
    await pg.evaluate("SD.store.saveSettings({botSpeed:'normal'}); SD.games.startX01({playerIds:[SD.bots.player(5).id, SD.bots.player(6).id], settings:{startScore:501,doubleOut:true,legs:5}})")
    await sleep(1500)
    await shot('x01-botvbot')
    sp = await pg.evaluate("document.querySelector('.bot-speed-btn').textContent")
    await pg.evaluate("document.querySelector('.bot-speed-btn').click()")
    sp2 = await pg.evaluate("document.querySelector('.bot-speed-btn').textContent")
    check('speed toggle cycles', sp == 'Normal' and sp2 == 'Fast' and await pg.evaluate("SD.store.settings().botSpeed") == 'fast', [sp, sp2])
    await pg.evaluate("document.querySelector('.skip-btn').click()")
    await pg.wait_for_selector('.summary-modal', timeout=10000)
    g = await pg.evaluate("(()=>{const g=SD.store.games(x=>x.type==='x01')[0]; const w={}; g.legWinners.forEach(x=>w[x]=(w[x]||0)+1); return {fin:!!g.finishedAt, max:Math.max(...Object.values(w)), win:w[g.winnerId]}})()")
    check('bot vs bot X01 Skip to end (first to 3)', g['fin'] and g['win'] == 3, g)
    await pg.evaluate("[...document.querySelectorAll('.sd-modal-actions .btn')].find(b=>b.textContent==='Continue').click()")
    await sleep(300)
    # ---------------- bot vs bot ATW unattended + skip ----------------
    await pg.evaluate("SD.store.saveSettings({botSpeed:'instant'}); SD.games.startATW({playerIds:[SD.bots.player(12).id, SD.bots.player(14).id], settings:{mode:'house'}})")
    await pg.wait_for_selector('.summary-modal', timeout=60000)
    check('bot vs bot ATW runs unattended', await pg.evaluate("!!SD.store.games(x=>x.type==='atw')[0].finishedAt"))
    await pg.evaluate("[...document.querySelectorAll('.sd-modal-actions .btn')].find(b=>b.textContent==='Continue').click()")
    await sleep(300)
    await pg.evaluate("SD.store.saveSettings({botSpeed:'slow'}); SD.games.startATW({playerIds:[SD.bots.player(2).id, SD.bots.player(4).id], settings:{mode:'any', includeBull:true}})")
    await sleep(2500)
    await shot('atw-botvbot')
    await pg.evaluate("document.querySelector('.skip-btn').click()")
    await pg.wait_for_selector('.summary-modal', timeout=10000)
    check('bot vs bot ATW Skip to end', await pg.evaluate("!!SD.store.games(x=>x.type==='atw')[0].finishedAt"))
    await pg.evaluate("[...document.querySelectorAll('.sd-modal-actions .btn')].find(b=>b.textContent==='Continue').click()")
    await sleep(300)

    # ---------------- resume mid-bot-turn ----------------
    await pg.evaluate("SD.store.saveSettings({botSpeed:'slow'}); SD.games.startX01({playerIds:[SD.bots.player(10).id, SD.bots.humans()[0].id], settings:{startScore:501,doubleOut:true,legs:1}})")
    await pg.wait_for_function("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; return g && g.pending && g.pending.darts.length===1})()", timeout=5000)
    first = await pg.evaluate("JSON.stringify(SD.store.games(x=>!x.finishedAt)[0].pending.darts[0])")
    await pg.reload()
    await pg.wait_for_function('window.SD && SD.ui && document.querySelector(".resume-card")')
    await shot('home-resume')
    await pg.evaluate("document.querySelector('.resume-card .btn-primary').click()")
    await pg.wait_for_function("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; return g.turns.length===1})()", timeout=15000)
    rr = await pg.evaluate("(()=>{const g=SD.store.games(x=>!x.finishedAt)[0]; return {n:g.turns[0].darts.length, first:JSON.stringify(g.turns[0].darts[0]), bot:SD.store.player(g.turns[0].playerId).isBot}})()")
    check('resume mid-bot-turn continues the same visit', rr['bot'] and rr['first'] == first and (rr['n'] == 3 or rr['n'] >= 1), rr)
    await pg.evaluate("SD.ui.go('home',{}, {reset:true})")
    await sleep(300)

    # ---------------- screens ----------------
    await pg.evaluate("SD.ui.go('bots')")
    await sleep(500)
    lad = await pg.evaluate("[...document.querySelectorAll('.ladder-row')].slice(0,3).reverse().map(r=>[r.className, r.querySelector('.ladder-play').disabled])")
    check('ladder: L1 beaten, L2 next, L3 locked', 'beaten' in lad[2][0] and 'next' in lad[1][0] and 'locked' in lad[0][0] and lad[0][1], lad)
    await shot('ladder')
    await pg.evaluate("[...document.querySelectorAll('.ladder-modes .seg')][1].click()")
    await sleep(300)
    await shot('ladder-atw')
    await pg.evaluate("SD.ui.go('players',{}, {reset:true})")
    await sleep(400)
    await shot('players')
    await pg.evaluate("SD.ui.go('home',{}, {reset:true})")
    await sleep(300)
    await shot('home')
    await pg.evaluate("SD.ui.go('settings')")
    await sleep(300)
    await shot('settings')
    small = await pg.evaluate('''(()=>{ SD.ui.go('bots'); return new Promise(r=>setTimeout(()=>r([...document.querySelectorAll('.page button, .sd-header button')].filter(b=>b.offsetParent && !b.classList.contains('switch') && b.getBoundingClientRect().height<43.5).map(b=>b.className+':'+b.textContent.slice(0,15))),300)); })()''')
    check('ladder touch targets >= 44px', not small, small)
    check('zero console errors (%dpx)' % W, not errs, errs)
    await b.close()


async def main():
    async with async_playwright() as p:
        for W, H in [(360, 780), (390, 844)]:
            print('==== viewport %dx%d' % (W, H))
            await run(p, W, H)
    print('\n%d failure(s)' % len(fails) if fails else '\nALL PASS')
    sys.exit(1 if fails else 0)

asyncio.run(main())
