"""Shared Playwright harness for Agent B tests. Uses the real www/index.html; injects tests/bots_stub.js
as an init script when www/js/bots.js does not exist yet (or when STUB=1)."""
import os, math, asyncio
from playwright.async_api import async_playwright
ROOT = '/home/claude/smartdarts'
URL = 'file://' + ROOT + '/www/index.html'
SH = '/home/claude/app/shots/'
REAL = os.path.exists(ROOT + '/www/js/bots.js') and os.environ.get('STUB') != '1'
ORDER = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5]
def bed(seg, r):
    a = math.radians(ORDER.index(seg)*18); return (math.sin(a)*r, -math.cos(a)*r)

async def open_page(p, w=390, hgt=844):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={'width': w, 'height': hgt}, device_scale_factor=2, has_touch=True)
    if not REAL:
        await ctx.add_init_script(path=ROOT + '/tests/bots_stub.js')
    pg = await ctx.new_page(); errs = []
    pg.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    await pg.goto(URL); await pg.wait_for_function('window.SD && SD.ui && SD.app')
    await pg.evaluate('localStorage.clear()'); await pg.reload(); await pg.wait_for_function('window.SD && SD.ui && SD.app')
    await pg.wait_for_timeout(200)
    return b, pg, errs

async def tap_mm(pg, x, y):
    pt = await pg.evaluate('''([x,y])=>{const s=document.querySelector('.sd-board-svg');const m=s.getScreenCTM();const p=s.createSVGPoint();p.x=x;p.y=y;const q=p.matrixTransform(m);return [q.x,q.y];}''', [x, y])
    await pg.mouse.move(pt[0], pt[1]); await pg.mouse.down(); await pg.wait_for_timeout(50); await pg.mouse.up(); await pg.wait_for_timeout(120)

async def click_text(pg, text, sel='button'):
    ok = await pg.evaluate('''([t,s])=>{const b=[...document.querySelectorAll(s)].filter(x=>x.offsetParent!==null&&x.textContent.trim()===t).pop(); if(!b) return false; b.click(); return true;}''', [text, sel])
    if not ok: raise Exception('no button ' + text)
    await pg.wait_for_timeout(120)

async def small_targets(pg):
    """visible buttons smaller than 44px in either dimension (excluding inline links)"""
    return await pg.evaluate('''()=>[...document.querySelectorAll('button, select, input')].filter(b=>b.offsetParent!==null).map(b=>{const r=b.getBoundingClientRect();return [b.className, (b.textContent||'').trim().slice(0,18), Math.round(r.width), Math.round(r.height)]}).filter(x=>x[3]<44 && !/link|b-tab|atw-zoom|pchip-x|kp-/.test(x[0]))''')
