import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await (await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2)).new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.route('**/api.github.com/**', lambda r: r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin':'*'},
            body=json.dumps({'tag_name':'v1.3','body':'Added house rules tweaks\nversionCode: 4','assets':[{'name':'SmartDarts.apk','browser_download_url':'https://example.com/a.apk'}]})))
        await pg.add_init_script("window.__V={code:3,name:'1.2',repo:'Crayzewastaken/smartdarts'}; Object.defineProperty(window,'SD_VERSION',{get(){return window.__V}, set(v){}})")
        await pg.goto('file:///home/claude/smartdarts/www/index.html'); await pg.evaluate('localStorage.clear()'); await pg.reload()
        await pg.wait_for_timeout(3500); await pg.screenshot(path='/home/claude/app/shots/u-modal.png')
        print('modal:', await pg.evaluate("(document.querySelector('.modal, .sd-modal, [class*=modal]')||{}).innerText"))
        print('code(v1.3)=', await pg.evaluate("SD.updater.codeFromTag('v1.3')"), 'errors', errs); await b.close()
asyncio.run(main())
