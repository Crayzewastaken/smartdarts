import asyncio
from playwright.async_api import async_playwright
URL='file:///home/claude/smartdarts/www/index.html'; SH='/home/claude/app/shots/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, has_touch=True)
        pg = await ctx.new_page(); errs=[]
        pg.on('console', lambda m: errs.append(m.type+': '+m.text) if m.type=='error' else None)
        pg.on('pageerror', lambda e: errs.append('PAGEERROR '+str(e)))
        await pg.goto(URL); await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_timeout(300)
        print(await pg.evaluate('''()=>{ const A=SD.atw,S={mode:'house'},d=(s,m)=>({seg:s,mult:m});
          const r=(p,ds)=>A.evalTurn(S,p,ds).progress, seq=A.sequence(S);
          return JSON.stringify({seq:seq.join(','),
            t1:seq[r(0,[d(1,3)])], d1:seq[r(0,[d(1,2)])], s1:seq[r(0,[d(1,1)])], miss:seq[r(0,[d(5,3)])],
            chain:seq[r(0,[d(1,3),d(4,3),d(7,2)])],
            t19cap:seq[r(18,[d(19,3)])], t20cap:seq[r(19,[d(20,3)])], redOnGreen:seq[r(20,[d(25,2)])],
            greenOnRed:seq[r(21,[d(25,1)])], fin:A.evalTurn(S,21,[d(25,2)]).finished })}'''))
        await pg.evaluate('''()=>{ const ids=['Jake','Sam'].map((n,i)=>SD.store.savePlayer({name:n,color:SD.ui.PALETTE[i]}).id);
          SD.store.saveSettings({inputMode:'board', confirmDelay:600}); SD.ui.go('atw-setup'); }''')
        await pg.wait_for_timeout(400); await pg.screenshot(path=SH+'h-setup.png')
        await pg.evaluate('''()=>{ const ids=SD.store.players().map(p=>p.id); SD.games.startATW({playerIds:ids, settings:{mode:'house'}}); }''')
        await pg.wait_for_timeout(700); await pg.screenshot(path=SH+'h-target1.png')
        # tap treble 1 on the zoomed board via real touch at the mm location
        async def tap_mm(x,y):
            pt = await pg.evaluate('''([x,y])=>{const s=document.querySelector('.sd-board-svg');const m=s.getScreenCTM();const p=s.createSVGPoint();p.x=x;p.y=y;const q=p.matrixTransform(m);return [q.x,q.y];}''',[x,y])
            await pg.mouse.move(pt[0],pt[1]); await pg.mouse.down(); await pg.wait_for_timeout(60); await pg.mouse.up(); await pg.wait_for_timeout(150)
        import math
        def bed(seg, r):
            order=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5]; a=math.radians(order.index(seg)*18); return (math.sin(a)*r, -math.cos(a)*r)
        await tap_mm(*bed(1,103)); await pg.wait_for_timeout(500)
        print('after T1 target:', await pg.evaluate("document.querySelector('.atw-target b').textContent"))
        await pg.screenshot(path=SH+'h-after-t1.png')
        await tap_mm(*bed(4,140)); await tap_mm(*bed(5,140)); await pg.wait_for_timeout(1300)
        # Sam's turn: target 1; play Jake to 7 to check 7 zoom
        await pg.evaluate("document.querySelectorAll('.game-actions button')[1].click()"); await pg.wait_for_timeout(100)
        for _ in range(2): await pg.evaluate("document.querySelectorAll('.game-actions button')[1].click()"); await pg.wait_for_timeout(100)
        await pg.wait_for_timeout(1200)
        await tap_mm(*bed(5,140)); await tap_mm(*bed(6,140)); await pg.wait_for_timeout(500)
        print('Jake target now:', await pg.evaluate("document.querySelector('.atw-target b').textContent"))
        await tap_mm(*bed(6,103)); await pg.wait_for_timeout(1400)
        await pg.screenshot(path=SH+'h-target-after.png')
        # jump to green: set progress via a game with turns
        await pg.evaluate('''()=>{ const ids=SD.store.players().map(p=>p.id); SD.games.startATW({playerIds:[ids[0]], settings:{mode:'house'}});
          const g=SD.store.games(x=>!x.finishedAt&&x.playerIds.length===1)[0]; }''')
        await pg.wait_for_timeout(500)
        for seg in [1,4,7,10,13,16,19]:
            await tap_mm(*bed(seg,103)); await pg.wait_for_timeout(1300 if seg in (7,16) else 150)
        await pg.wait_for_timeout(1300)
        print('solo target:', await pg.evaluate("document.querySelector('.atw-target b').textContent"))
        await pg.screenshot(path=SH+'h-green.png')
        await tap_mm(0,-11); await pg.wait_for_timeout(300)
        print('solo target after green:', await pg.evaluate("document.querySelector('.atw-target b').textContent"))
        await pg.screenshot(path=SH+'h-red.png')
        await tap_mm(0,0); await pg.wait_for_timeout(2500)
        await pg.screenshot(path=SH+'h-done.png')
        await pg.evaluate("document.querySelector('.atw-zoom-btn') && 0")
        print('errors:', errs)
        await b.close()
asyncio.run(main())
