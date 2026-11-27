import asyncio, json, sys
from sdh import *

DART_JS = '''(mode)=>{ // throw one human dart via the keypad on the x01 screen; returns status
  const cur=SD.ui.current(); if(!cur||cur.name!=='x01') return 'notx01';
  const g=SD.store.game(cur.params.id); if(!g) return 'nogame'; if(g.finishedAt) return 'finished';
  const st=SD.x01.state(g), pid=st.currentId, p=SD.store.player(pid);
  if(p.isBot) return 'bot';
  const bar=document.querySelector('.confirm-bar.show'); if(bar) { bar.querySelector('.cb-ok').click(); return 'commit'; }
  const pend=g.pending&&g.pending.playerId===pid?g.pending.darts:[];
  if(pend.length>=3) return 'wait';
  const ev=SD.x01.evalTurn(st.players[pid].remaining, st.players[pid].isIn, pend, g.settings);
  let lbl='T20';
  if(mode==='miss') lbl='MISS';
  else { const co=SD.board.checkout(ev.remaining, 3-pend.length, g.settings.doubleOut); if(co) lbl=co[0]; else if(ev.remaining<=60){ lbl = ev.remaining>40 ? String(ev.remaining-32) : (ev.remaining%2? '1':'D'+(ev.remaining/2)); } }
  const kp=document.querySelector('.keypad'); if(!kp) { const b=[...document.querySelectorAll('.game-actions button')].find(b=>b.textContent.trim()==='Keypad'); if(b) b.click(); return 'tokeypad'; }
  if(lbl==='MISS'){ kp.querySelector('.kp-miss').click(); return 'dart'; }
  if(lbl==='BULL'||lbl==='DB'){ kp.querySelector('.kp-mult.m2').click(); kp.querySelector('.kp-bull').click(); return 'dart'; }
  if(lbl==='25'){ kp.querySelector('.kp-bull').click(); return 'dart'; }
  let m=1, n=lbl; if(/^[TDS]/.test(lbl)){ m={S:1,D:2,T:3}[lbl[0]]; n=lbl.slice(1); }
  if(m>1) kp.querySelector('.kp-mult.m'+m).click();
  [...kp.querySelectorAll('.kp-grid .kp-num')].find(b=>b.textContent.trim()===n).click(); return 'dart:'+lbl; }'''

async def play_match(pg, mode='win', tag=''):
    """play the user's X01 match until it's over (summary modal) """
    for i in range(3000):
        r = await pg.evaluate(DART_JS, mode)
        if r == 'finished':
            await pg.wait_for_timeout(2200)
            await pg.evaluate("(()=>{const b=[...document.querySelectorAll('.sd-modal-actions button')].pop(); if(b) b.click();})()")
            await pg.wait_for_timeout(600)
            return True
        if r in ('notx01', 'nogame'): return r
        await pg.wait_for_timeout(60 if r.startswith('dart') else 120)
    return 'timeout'

async def main():
    async with async_playwright() as p:
        b, pg, errs = await open_page(p, 390, 844)
        print('REAL bots' if REAL else 'STUB bots')
        await pg.evaluate('''()=>{ SD.store.savePlayer({name:'Jake',color:'#22c55e'}); SD.store.saveSettings({confirmDelay:300, botSpeed:'instant', inputMode:'keypad'}); }''')
        await pg.evaluate("SD.ui.go('tournaments',{}, {reset:true})"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-cups.png')
        await pg.evaluate("document.querySelector('.b-career-card').click()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-career.png')
        print('small targets career:', await small_targets(pg))
        await pg.evaluate("document.querySelector('[data-tier=\"1\"]').click()"); await pg.wait_for_timeout(300)
        print('locked toast:', await pg.evaluate("document.querySelector('.sd-toast').textContent"))
        await pg.evaluate("document.querySelector('[data-tier=\"0\"]').click()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-career-confirm.png')
        await click_text(pg, 'Start', '.sd-modal-actions button'); await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH+'c-career-t1-start.png', full_page=True)
        info = await pg.evaluate('''()=>{const t=SD.store.tournaments().find(t=>t.career); return {n:t.playerIds.length, levels:t.matches.filter(m=>m.round===1).map(m=>[m.p1,m.p2].map(id=>{const p=SD.store.player(id);return p.isBot?'L'+p.botLevel:'YOU'}).join(' v ')), legs:t.roundLegs.ko, st:t.settings.startScore}}''')
        print('tier1', json.dumps(info))
        rnd = 0
        while True:
            rnd += 1
            st = await pg.evaluate('''()=>{const t=SD.career.tick(SD.store.tournaments().find(t=>t.career).id); const me=t.career.userId;
               const m=t.matches.find(m=>!m.winnerId&&m.p1&&m.p2&&(m.p1===me||m.p2===me)); return {res:t.career.result, w:t.winnerId, m:m&&m.id, r:m&&m.round, opp:m&&SD.store.player(m.p1===me?m.p2:m.p1).name, done:t.matches.filter(x=>x.winnerId).length}}''')
            print('round', rnd, json.dumps(st))
            if st['res'] or not st['m']: break
            await pg.evaluate("SD.ui.refresh()"); await pg.wait_for_timeout(300)
            if rnd == 1:
                # simulate other matches manually first (button), then play
                await pg.evaluate("document.querySelector('[data-act=\"simall\"]').click()"); await pg.wait_for_timeout(400)
                await pg.screenshot(path=SH+'c-career-t1-simmed.png', full_page=True)
            await pg.evaluate("document.querySelector('.b-next [data-play]').click()"); await pg.wait_for_timeout(600)
            if rnd == 1: await pg.screenshot(path=SH+'c-career-x01.png')
            r = await play_match(pg, 'win')
            print('  match ->', r)
            await pg.wait_for_timeout(800)
            if rnd == 2: await pg.screenshot(path=SH+'c-career-after-r2.png', full_page=True)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=SH+'c-career-trophy.png')
        car = await pg.evaluate("JSON.stringify(SD.store.settings().career)")
        print('career', car)
        await pg.evaluate("(()=>{const b=[...document.querySelectorAll('.sd-modal-actions button')].find(b=>b.textContent==='Bracket'); if(b) b.click();})()"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH+'c-career-won.png', full_page=True)
        await pg.evaluate("SD.ui.go('career')"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-career-after.png', full_page=True)
        # ---- elimination path in tier 2 (Club Championship): user throws misses ----
        await pg.evaluate("document.querySelector('[data-tier=\"1\"]').click()"); await pg.wait_for_timeout(300)
        await click_text(pg, 'Start', '.sd-modal-actions button'); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('.b-next [data-play]').click()"); await pg.wait_for_timeout(600)
        r = await play_match(pg, 'miss'); print('loss match ->', r)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=SH+'c-career-out.png', full_page=True)
        st = await pg.evaluate('''()=>{const t=SD.store.tournaments().find(t=>t.career&&t.career.tier===1); return {res:t.career.result, champ:t.winnerId&&SD.store.player(t.winnerId).name, status:t.status, open:t.matches.filter(m=>!m.winnerId).length, active:SD.store.settings().career.byPlayer[t.career.userId].active}}''')
        print('elim', json.dumps(st))
        await click_text(pg, '↻ Try again'); await pg.wait_for_timeout(500)
        st = await pg.evaluate('''()=>{const ts=SD.store.tournaments().filter(t=>t.career&&t.career.tier===1); return ts.map(t=>[t.career.result, t.status])}''')
        print('after retry', st, 'route', await pg.evaluate("SD.ui.current().name"))
        # home tile + recent games excludes simulated
        await pg.evaluate("SD.ui.go('home',{}, {reset:true})"); await pg.wait_for_timeout(300)
        print('home recent rows', await pg.evaluate("document.querySelectorAll('.game-row').length"), 'sim games', await pg.evaluate("SD.store.games(g=>g.simulated).length"))
        await pg.screenshot(path=SH+'c-home2.png', full_page=True)
        print('errors:', errs)
        await b.close()
asyncio.run(main())
