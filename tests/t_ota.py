"""End-to-end test of in-app OTA updates against a fake GitHub.
Usage: python3 t_ota.py <extracted_www_dir_from_apk> <repo_www_dir>"""
import asyncio, json, hashlib, sys, os
from playwright.async_api import async_playwright
SHIP, SRC = sys.argv[1], sys.argv[2]
REPO = 'Crayzewastaken/smartdarts'
def sha(b): return hashlib.sha1(b'blob %d\0' % len(b) + b).hexdigest()

def remote_tree(overrides):
    files = {}
    for root, _, fs in os.walk(SRC):
        for f in fs:
            p = os.path.relpath(os.path.join(root, f), SRC).replace(os.sep, '/')
            files[p] = open(os.path.join(root, f), 'rb').read()
    files.update(overrides)
    return files

async def run(tag, overrides, native='2'):
    files = remote_tree(overrides)
    hits = []
    async def handle(route):
        u = route.request.url
        h = {'Access-Control-Allow-Origin': '*'}
        if u.endswith('/releases/latest'):
            return await route.fulfill(status=200, headers=h, content_type='application/json', body=json.dumps({'tag_name': tag, 'body': 'Test notes\nversionCode: 9', 'assets': [{'name': 'SmartDarts.apk', 'browser_download_url': 'https://x/a.apk'}]}))
        if '/git/trees/' in u:
            return await route.fulfill(status=200, headers=h, content_type='application/json', body=json.dumps({'tree': [{'type': 'blob', 'path': 'www/' + p, 'sha': sha(b)} for p, b in files.items()]}))
        if 'raw.githubusercontent.com' in u:
            p = u.split('/' + tag + '/', 1)[1]
            if p == 'android/NATIVE_VERSION': return await route.fulfill(status=200, headers=h, body=native)
            hits.append(p[4:])
            return await route.fulfill(status=200, headers=h, body=files[p[4:]])
        await route.abort()
    return files, hits, handle

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        url = 'file://' + os.path.abspath(SHIP) + '/index.html'
        # 1) a good update changing one file
        app = open(os.path.join(SRC, 'js/app.js'), 'rb').read()
        good = app.replace(b"SD.app = {", b"window.__OTA_MARK = 'v1.9'; SD.app = {")
        files, hits, handle = await run('v1.9', {'js/app.js': good})
        await ctx.route('**/*', lambda r: handle(r) if r.request.url.startswith('https://') else r.continue_())
        await pg.goto(url); await pg.evaluate('localStorage.clear()'); await pg.reload()
        await pg.wait_for_timeout(500)
        print('bundled version:', await pg.evaluate('SD_VERSION.name'))
        r = await pg.evaluate('SD.updater.check(true)')
        print('check ->', r, '| downloaded files:', hits)
        await pg.wait_for_timeout(2500)
        print('after reload: version', await pg.evaluate('SD_VERSION.name'), 'ota', await pg.evaluate('!!SD_VERSION.ota'), 'mark', await pg.evaluate('window.__OTA_MARK||null'))
        await pg.wait_for_timeout(4500)
        print('boot flag cleared:', await pg.evaluate("localStorage.getItem('sd.ota.boot')") is None, '| whats-new shown:', await pg.evaluate("!!document.querySelector('.modal, [class*=modal]')"))
        await pg.screenshot(path='/home/claude/app/shots/o-whatsnew.png')
        r = await pg.evaluate('SD.updater.check(true)'); print('second check ->', r)
        # 2) a broken update: must roll back to the last good state automatically
        await ctx.unroute('**/*')
        bad = app.replace(b"SD.app = {", b"throw new Error('broken build'); SD.app = {")
        files, hits, handle = await run('v1.10', {'js/app.js': bad})
        await ctx.route('**/*', lambda r: handle(r) if r.request.url.startswith('https://') else r.continue_())
        await pg.evaluate("localStorage.setItem('smartdarts.lastUpdateCheck','0')")
        r = await pg.evaluate('SD.updater.check(true)'); print('bad check ->', r)
        await pg.wait_for_timeout(5500)
        print('broken boot shows app?', await pg.evaluate("!document.querySelector('#app > .boot')"))
        await pg.reload(); await pg.wait_for_timeout(1500)
        print('after rollback: version', await pg.evaluate("window.SD_VERSION && SD_VERSION.name"), 'app ok', await pg.evaluate("!document.querySelector('#app > .boot')"), 'bad=', await pg.evaluate("localStorage.getItem('sd.ota.bad')"))
        # 3) native bump -> reinstall prompt, no OTA
        await ctx.unroute('**/*')
        files, hits, handle = await run('v1.11', {}, native='3')
        await ctx.route('**/*', lambda r: handle(r) if r.request.url.startswith('https://') else r.continue_())
        r = await pg.evaluate('SD.updater.check(true)'); print('native check ->', r, 'downloads', hits)
        print('page errors (expected only broken build):', errs)
        await b.close()
asyncio.run(main())
