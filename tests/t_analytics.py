import asyncio, json
from sdh import *
async def main():
    async with async_playwright() as p:
        b, pg, errs = await open_page(p, 360, 780)
        r = await pg.evaluate('''()=>{
          const jake=SD.store.savePlayer({name:'Jake',color:'#22c55e'}).id, sam=SD.store.savePlayer({name:'Sam',color:'#3b82f6'}).id;
          const b10=SD.bots.player(10).id, b5=SD.bots.player(5).id;
          // Bob's 27 game for Jake: hit 1 dart per round D1..D20 + bull miss -> 27 + 420 - 50 = 397 (only first dart hits)
          const t=[]; for(let s=1;s<=21;s++){ const seg=s===21?25:s; const tg={seg:seg,mult:2};
            const hit=s<21; t.push({playerId:jake, round:s, darts:[{x:0,y:0,seg:hit?seg:0,mult:hit?2:0,points:0,target:tg},{x:0,y:0,seg:seg===25?25:seg,mult:1,points:0,target:tg},{x:0,y:0,seg:0,mult:0,points:0,target:tg}]}); }
          let g={type:'bobs27',startedAt:Date.now()-5000,finishedAt:Date.now()-4000,playerIds:[jake],winnerId:jake,settings:{includeBull:true},turns:t,legWinners:[]};
          SD.bobs27.sync(g); SD.store.saveGame(g);
          // second game: out at D5 (all misses) -> -3
          const t2=[]; for(let s=1;s<=5;s++){ const tg={seg:s,mult:2}; t2.push({playerId:jake,round:s,darts:[0,1,2].map(()=>({x:0,y:0,seg:0,mult:0,points:0,target:tg}))}); }
          g={type:'bobs27',startedAt:Date.now()-3000,finishedAt:Date.now()-2000,playerIds:[jake],winnerId:jake,settings:{includeBull:true},turns:t2,legWinners:[]};
          SD.bobs27.sync(g); SD.store.saveGame(g);
          const s=SD.stats.forPlayer(jake,{type:'bobs27'}), all=SD.stats.forPlayer(jake);
          const A=SD.tips.analyse(jake);
          // Elo: Jake beats bot L10 (constructed), Sam loses to bot L5
          const e1=SD.bots.simulateX01({playerIds:[jake,b10]}); e1.winnerId=jake; e1.legWinners=[jake]; SD.store.saveGame(e1);
          const e2=SD.bots.simulateX01({playerIds:[sam,b5]}); e2.winnerId=b5; e2.legWinners=[b5]; SD.store.saveGame(e2);
          const e3=SD.bots.simulateX01({playerIds:[b5,b10]}); SD.store.saveGame(e3);
          const R=SD.leaderboard.ratings();
          return {best:s.b27Best, avg:s.b27Avg, games:s.b27Games, d1:s.b27PerDouble.find(x=>x.seg===1), bull:s.b27PerDouble.find(x=>x.seg===25),
            dblAtt:all.doubleAttempts, dblHit:all.doubleHits, tipsPerD1:A.perDouble.find(x=>x.seg===1), tipsDbl:A.doubles, b27Darts:A.b27Darts, bullFinish:A.bullFinish,
            jakeElo:R[jake].rating, samElo:R[sam].rating, b10:R[b10].rating, b5:R[b5].rating, rowsDefault:SD.leaderboard.rows().length, rowsBots:SD.leaderboard.rows({bots:true}).length};
        }''')
        print(json.dumps(r))
        ok = r['best']==397 and r['avg']==197 and r['games']==2 and r['d1']['hits']==1 and r['d1']['att']==6 and r['bull']['att']==3 and r['tipsPerD1']['att']==6 and r['b27Darts']==78 and r['b10']==1050 and r['b5']==825 and r['jakeElo']>1000 and r['samElo']<1000 and r['rowsDefault']==2
        print('ANALYTICS', 'OK' if ok else 'FAIL')
        # stats screen bobs27 + per double
        await pg.evaluate("SD.ui.go('stats',{}, {reset:true})"); await pg.wait_for_timeout(300)
        await click_text(pg, "Bob's 27", '.b-chip'); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-stats-b27.png', full_page=True)
        await pg.evaluate("SD.ui.go('tips',{}, {reset:true})"); await pg.wait_for_timeout(400)
        print('tips default player:', await pg.evaluate("document.querySelector('#b-tips-player').selectedOptions[0].textContent"))
        await pg.screenshot(path=SH+'c-tips.png', full_page=True)
        # leaderboard toggle
        await pg.evaluate("SD.ui.go('leaderboard',{}, {reset:true})"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('[data-metric=\"elo\"]').click()"); await pg.wait_for_timeout(200)
        n0 = await pg.evaluate("document.querySelectorAll('.b-lb-row').length")
        await pg.screenshot(path=SH+'c-lb-nobots.png')
        await pg.evaluate("document.querySelector('[data-act=\"bots\"]').click()"); await pg.wait_for_timeout(300)
        n1 = await pg.evaluate("document.querySelectorAll('.b-lb-row').length")
        print('leaderboard rows', n0, '->', n1)
        await pg.screenshot(path=SH+'c-lb-bots.png', full_page=True)
        print('small targets lb:', await small_targets(pg))
        # ---- normal tournament with bots ----
        await pg.evaluate("SD.ui.go('tournaments',{}, {reset:true})"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('[data-act=\"new\"]').click()"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('[data-act=\"addbot\"]').click()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH+'c-t-addbot.png')
        await pg.evaluate("[...document.querySelectorAll('.lvl-btn, .b27-lvl')].find(b=>b.textContent.trim().startsWith('3')||b.textContent.includes('L3')).click()"); await pg.wait_for_timeout(300)
        # select bots L5 and L10 too
        for _ in range(4):
            await pg.evaluate("(()=>{const b=document.querySelector('.b-pick-item.bot:not(.on)'); if(b) b.click();})()"); await pg.wait_for_timeout(150)
        await pg.evaluate("[...document.querySelectorAll('.b-pick-item.on')].find(b=>b.textContent.includes('Sam')).click()"); await pg.wait_for_timeout(200)
        await pg.screenshot(path=SH+'c-t-create.png', full_page=True)
        sel = await pg.evaluate("[...document.querySelectorAll('.b-pick-item.on span')].map(s=>s.textContent)")
        print('selected', sel)
        await pg.evaluate("document.querySelector('[data-act=\"create\"]').click()"); await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH+'c-t-detail.png', full_page=True)
        nsim = await pg.evaluate("document.querySelectorAll('[data-sim]').length"); print('simulate buttons', nsim)
        if nsim:
            await pg.evaluate("document.querySelector('[data-sim]').click()"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH+'c-t-simmed.png', full_page=True)
        t = await pg.evaluate('''()=>{const t=SD.store.tournaments()[0]; return t.matches.filter(m=>m.winnerId&&!m.bye).map(m=>[SD.store.player(m.p1).name,SD.store.player(m.p2).name,m.legs1,m.legs2,!!m.gameId, m.gameId&&SD.store.game(m.gameId).simulated])}''')
        print('results', json.dumps(t))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
