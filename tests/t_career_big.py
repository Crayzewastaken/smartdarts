import asyncio, json, time
from sdh import *
async def main():
    async with async_playwright() as p:
        b, pg, errs = await open_page(p, 360, 780)
        await pg.evaluate('''()=>{ const j=SD.store.savePlayer({name:'Jake',color:'#22c55e'}).id; const c={playerId:j, byPlayer:{}}; c.byPlayer[j]={unlocked:5,titles:[],runs:[],active:null}; SD.store.saveSettings({career:c}); }''')
        res = {}
        for tier in (4, 5):
            t0 = time.time()
            r = await pg.evaluate('''(tier)=>{ const t0=performance.now(); const t=SD.career.start(SD.career.playerId(), tier);
              const lv=t.matches.filter(m=>m.round===1).map(m=>[m.p1,m.p2].map(id=>{const p=SD.store.player(id);return p.isBot?p.botLevel:'U'}));
              // user loses immediately -> everything is simulated
              const me=t.career.userId, m=t.matches.find(m=>m.round===1&&(m.p1===me||m.p2===me)); SD.tournament.setManualResult(t.id, m.id, m.p1===me?0:4, m.p1===me?4:0);
              const t1=performance.now(); const tt=SD.career.tick(t.id); const t2=performance.now();
              return {ms:Math.round(t2-t1), r1:lv, res:tt.career.result, champ:SD.store.player(tt.winnerId).name, sims:SD.store.games(g=>g.simulated&&g.tournamentId===t.id).length, ls:localStorage.getItem('smartdarts.v1').length,
                pathLv: [1,2,3,4,5].map(r=>{const mm=tt.matches.filter(x=>x.round===r); return mm.map(x=>[x.p1,x.p2].map(id=>SD.store.player(id).botLevel||0)).flat().filter(Boolean)}).map(a=>a.length?(a.reduce((s,x)=>s+x,0)/a.length).toFixed(1):'-')}; }''', tier)
            print('tier', tier, json.dumps(r))
        await pg.evaluate("SD.ui.go('career',{}, {reset:true})"); await pg.wait_for_timeout(400)
        await pg.screenshot(path=SH+'c-career-360.png', full_page=True)
        tid = await pg.evaluate("SD.store.tournaments().find(t=>t.career&&t.career.tier===5).id")
        await pg.evaluate("(id)=>SD.ui.go('tournament',{id:id})", tid); await pg.wait_for_timeout(500)
        await pg.screenshot(path=SH+'c-career-worlds-out.png', full_page=True)
        # bot player count + names unique within each tournament
        print(await pg.evaluate('''()=>{ const ts=SD.store.tournaments().filter(t=>t.career); return ts.map(t=>{const n=t.playerIds.map(id=>SD.store.player(id).name); return [n.length, new Set(n).size]}) }'''))
        print('career bots', await pg.evaluate("SD.store.players().filter(p=>p.careerKey).length"))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
