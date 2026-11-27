import asyncio, json, sys
from sdh import *
async def main():
    async with async_playwright() as p:
        b, pg, errs = await open_page(p, 360, 780)
        print('REAL bots' if REAL else 'STUB bots')
        # ---- engine rules ----
        r = await pg.evaluate('''()=>{ const K=SD.bobs27, D=(s,m)=>({seg:s,mult:m});
          const ids=['A','B'].map((n,i)=>SD.store.savePlayer({name:n,color:SD.ui.PALETTE[i]}).id);
          const mk=(st,turns)=>({playerIds:[ids[0]],settings:st,turns:turns.map(d=>({playerId:ids[0],darts:d}))});
          const miss=[D(0,0),D(0,0),D(0,0)];
          let out={};
          out.seqLen=K.rounds({includeBull:true}).length; out.seqNoBull=K.rounds({includeBull:false}).length;
          out.hitD1=K.state(mk({},[[D(1,2),D(1,1),D(0,0)]])).players[ids[0]].score;          // 27+2
          out.twoD1=K.state(mk({},[[D(1,2),D(1,2),D(20,2)]])).players[ids[0]].score;         // 27+4
          out.missD1=K.state(mk({},[miss])).players[ids[0]].score;                           // 25
          // miss D1..D4: 27-2-4-6-8 = 7, D5 miss -> -3 out
          let st=K.state(mk({},[miss,miss,miss,miss,miss])); out.outScore=st.players[ids[0]].score; out.out=st.players[ids[0]].out; out.done=st.allDone; out.outAt=K.label(st.seq[st.players[ids[0]].outRound]);
          st=K.state(mk({allowNegative:true},[miss,miss,miss,miss,miss,miss])); out.negScore=st.players[ids[0]].score; out.negOut=st.players[ids[0]].out; out.negCur=st.current&&st.current.seg;
          // exactly 0 -> out: 27 -2 -4 -6 = 15? use hits: build to exactly 0 impossible quickly; check <=0 rule with allowNegative false on score 7-10=-3 above
          // full perfect: every round 3 hits
          const all=[]; K.rounds({}).forEach(s=>all.push([D(s,2),D(s,2),D(s,2)]));
          st=K.state(mk({},all)); out.perfect=st.players[ids[0]].score; out.perfectDone=st.allDone;
          // bull round worth 50 per hit
          const nb=all.slice(0,20); nb.push([D(25,2),D(25,1),D(0,0)]); out.bullOne=K.state(mk({},nb)).players[ids[0]].score;
          // two players, rotation per round, out player skipped
          const g2={playerIds:ids,settings:{},turns:[]};
          const push=(pid,d)=>g2.turns.push({playerId:pid,darts:d});
          for(let i=0;i<5;i++){ push(ids[0],miss); push(ids[1],[D(i+1,2),D(0,0),D(0,0)]); }
          st=K.state(g2); out.rot=[st.current.playerId===ids[1], st.current.seg, st.players[ids[0]].out];
          out.rank=K.ranking(g2).map(i=>SD.store.player(i).name).join('');
          return out; }''')
        print('engine', json.dumps(r))
        exp = {'seqLen':21,'seqNoBull':20,'hitD1':29,'twoD1':31,'missD1':25,'outScore':-3,'out':True,'done':True,'outAt':'D5','negScore':-15,'negOut':False,'negCur':7,'perfect':27+3*(420+50),'perfectDone':True,'bullOne':27+3*420+50,'rot':[True,6,True],'rank':'BA'}
        bad = {k:(r.get(k),v) for k,v in exp.items() if r.get(k)!=v}
        print('ENGINE', 'OK' if not bad else 'FAIL '+str(bad))
        await pg.evaluate("localStorage.clear()"); await pg.reload(); await pg.wait_for_function('window.SD && SD.app')
        # ---- setup screen ----
        await pg.evaluate('''()=>{ SD.store.savePlayer({name:'Jake',color:'#22c55e'}); SD.store.saveSettings({confirmDelay:300, botSpeed:'instant'}); SD.ui.go('home'); }''')
        await pg.wait_for_timeout(300); await pg.screenshot(path=SH+'c-home.png')
        await pg.evaluate("[...document.querySelectorAll('.mode-btn')].find(b=>b.textContent.includes(\"Bob's 27\")).click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("SD.store.saveSettings({lastBobsPlayers:[SD.store.players()[0].id]}); SD.ui.refresh()"); await pg.wait_for_timeout(200)
        await click_text(pg, 'Change'); await pg.wait_for_timeout(300); await click_text(pg, '+ Add bot'); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-b27-botpick.png')
        # level 1 unlocked only; pick L1
        await pg.evaluate("document.querySelector('.lvl-btn:not(.locked), .b27-lvl:not(.locked)').click()"); await pg.wait_for_timeout(300)
        await click_text(pg, 'Done', '.sd-modal-actions button'); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-b27-setup.png')
        print('small targets setup:', await small_targets(pg))
        await click_text(pg, 'Start game'); await pg.wait_for_timeout(700)
        await pg.screenshot(path=SH+'c-b27-start.png')
        # Jake: board taps -> hit D1 twice + miss
        await tap_mm(pg, *bed(1,166)); await tap_mm(pg, *bed(1,166)); await pg.wait_for_timeout(100)
        await pg.screenshot(path=SH+'c-b27-2darts.png')
        await tap_mm(pg, *bed(1,140)); await pg.wait_for_timeout(200)
        await pg.screenshot(path=SH+'c-b27-confirm.png')
        await pg.wait_for_timeout(900)   # commit + bot turn (instant)
        await pg.wait_for_timeout(1200)
        s = await pg.evaluate("(()=>{const g=SD.store.games()[0];return {turns:g.turns.length,scores:SD.bobs27.state(g).players, pend:g.pending}})()")
        print('after round1', json.dumps({k:v['score'] for k,v in s['scores'].items()}), 'turns', s['turns'])
        # undo after a bot turn: should go back to Jake's last dart
        await click_text(pg, 'Undo', '.game-actions button'); await pg.wait_for_timeout(300)
        s2 = await pg.evaluate("(()=>{const g=SD.store.games()[0];return {turns:g.turns.length, pend:g.pending&&g.pending.darts.length}})()")
        print('after undo', s2, 'EXPECT turns 0 pend 2')
        await click_text(pg, 'Miss', '.game-actions button'); await click_text(pg, 'Miss', '.game-actions button'); await pg.wait_for_timeout(2500)
        # keypad mode for round 2
        await click_text(pg, 'Keypad'); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-b27-keypad.png')
        await click_text(pg, 'Hit D2'); await click_text(pg, 'Miss'); await click_text(pg, 'Miss'); await pg.wait_for_timeout(1500)
        await click_text(pg, 'Board'); await pg.wait_for_timeout(1000)
        # resume test: leave and come back
        await pg.evaluate("SD.ui.go('home',{}, {reset:true})"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH+'c-b27-resume-card.png')
        await click_text(pg, 'Resume'); await pg.wait_for_timeout(600)
        await pg.screenshot(path=SH+'c-b27-resumed.png')
        # play out the rest with Hit/Miss alternation
        for i in range(60):
            fin = await pg.evaluate("!!SD.store.games()[0].finishedAt")
            if fin: break
            st = await pg.evaluate("(()=>{const g=SD.store.games()[0];const s=SD.bobs27.state(g);return s.current&&SD.store.player(s.current.playerId).isBot})()")
            if st: await pg.wait_for_timeout(400); continue
            await click_text(pg, 'Miss' if i % 3 == 0 else [x for x in await pg.evaluate("[...document.querySelectorAll('.game-actions button')].map(b=>b.textContent)") if x.startswith('Hit')][0])
            await click_text(pg, 'Miss', '.game-actions button'); await click_text(pg, 'Miss', '.game-actions button'); await pg.wait_for_timeout(700)
        await pg.wait_for_timeout(1800)
        await pg.screenshot(path=SH+'c-b27-summary.png')
        g = await pg.evaluate("(()=>{const g=SD.store.games()[0];return {fin:!!g.finishedAt, w:g.winnerId&&SD.store.player(g.winnerId).name, b:g.bobs27, rec:window.__recorded||null}})()")
        print('finished', json.dumps(g))
        await click_text(pg, 'Continue'); await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH+'c-b27-detail.png', full_page=True)
        h = await pg.evaluate("document.querySelector('.sd-main').scrollHeight"); print('detail height', h)
        # ---- bot-only game with skip ----
        await pg.evaluate('''()=>{ const a=SD.bots.player(3).id, c=SD.bots.player(8).id; SD.store.saveSettings({botSpeed:'normal'}); SD.games.startBobs27({playerIds:[a,c], settings:{includeBull:true}}); }''')
        await pg.wait_for_timeout(1400); await pg.screenshot(path=SH+'c-b27-botonly.png')
        await click_text(pg, 'Skip to end'); await pg.wait_for_timeout(800)
        await pg.screenshot(path=SH+'c-b27-botonly-summary.png')
        g = await pg.evaluate("(()=>{const g=SD.store.games()[0];return {fin:!!g.finishedAt, turns:g.turns.length, b:g.bobs27}})()")
        print('botonly', json.dumps(g))
        await click_text(pg, 'Continue'); await pg.wait_for_timeout(300)
        # history + filter
        await pg.evaluate("SD.ui.go('history')"); await pg.wait_for_timeout(300)
        await click_text(pg, "Bob's 27"); await pg.wait_for_timeout(200)
        await pg.screenshot(path=SH+'c-b27-history.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
