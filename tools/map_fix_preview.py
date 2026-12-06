#!/usr/bin/env python3
# Before/after screenshots of map-fix proposals (tools/map_fix.mjs), as an HTML page to review.
#
#   uv run --with playwright python tools/map_fix_preview.py <dir> [--ids 1,2,3 | --kind edge] [--limit 40]
#
# Starts two local servers on copies of <dir>'s content: "before" (as pulled) and "after" (with
# the chosen proposals applied by map_fix.mjs apply), warps the staff account gm1 to each area in
# both, and writes <dir>/report.html with the two views side by side and what would change.
import asyncio, json, os, shutil, subprocess, sys, time, urllib.request

ROOT = '/home/james/odyssey-web'
NODE = '/home/james/.hermes/tools/node-26.12.1-linux-x64/bin'
CHROME = '/home/james/.hermes/tools/chromium-1248/chrome-linux64/chrome'
args = sys.argv[1:]
d = os.path.abspath(args[0])
opt = lambda n, default=None: args[args.index('--' + n) + 1] if '--' + n in args else default
proposals = json.load(open(os.path.join(d, 'proposals.json')))
ids, kind, limit = opt('ids'), opt('kind'), int(opt('limit', '40'))
chosen = [p for p in proposals if (not ids or str(p['id']) in ids.split(',')) and (not kind or p['kind'] == kind)][:limit]
if not chosen:
    sys.exit('nothing chosen')
env = dict(os.environ, PATH=NODE + ':' + os.environ['PATH'], TMPDIR=ROOT + '/.saves/work/tmp')


def prepare(name, apply_ids):
    # A server directory: the pulled content, the test accounts (gm1) from the candidate save.
    s = os.path.join(d, 'preview-' + name)
    shutil.rmtree(s, ignore_errors=True)
    os.makedirs(s)
    shutil.copy(os.path.join(d, 'pulled.json'), os.path.join(s, 'sessions-content.json'))
    shutil.copy(os.path.join(d, 'proposals.json'), os.path.join(s, 'proposals.json'))
    if apply_ids:
        subprocess.run(['node', 'tools/map_fix.mjs', 'apply', s, '--ids', apply_ids], cwd=ROOT, env=env, check=True,
                       stdout=subprocess.DEVNULL)
    shutil.copy(ROOT + '/.saves/work/cand.json', os.path.join(s, 'sessions.json'))
    return s


def start(s, port):
    e = dict(env, PORT=str(port), SAVE_FILE=os.path.join(s, 'sessions.json'), ODYSSEY_DEV='1', ODYSSEY_ADMINS='gm1:4')
    p = subprocess.Popen(['node', 'server.mjs'], cwd=ROOT, env=e, stdout=open(os.path.join(s, 'server.log'), 'w'),
                         stderr=subprocess.STDOUT)
    for _ in range(120):
        try:
            if urllib.request.urlopen(f'http://127.0.0.1:{port}/api/health', timeout=2).status == 200:
                return p
        except Exception:
            time.sleep(1)
    p.kill()
    sys.exit(f'server on {port} did not start')


async def shoot(port, tag):
    from playwright.async_api import async_playwright
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=CHROME)
        page = await (await b.new_context(viewport={'width': 1366, 'height': 768})).new_page()
        await page.goto(f'http://127.0.0.1:{port}/')
        await page.wait_for_timeout(1000)
        await page.fill('#account-username', 'gm1')
        await page.fill('#account-password', 'pw')
        await page.click('#account-login')
        await page.wait_for_selector('#game-screen:not([hidden])', timeout=20000)
        await page.wait_for_timeout(1500)
        got = await page.query_selector("text=Got it, let's play")
        if got:
            await got.click()
        await page.evaluate("(async()=>{const q=await import('/client/quests.mjs');await q.setWaypoint(0,{quiet:true})})()")
        for p in chosen:
            x, y = p['center']
            await page.focus('#chat-input')
            await page.fill('#chat-input', f"/god warp {p['map']} {x} {y}")
            await page.press('#chat-input', 'Enter')
            await page.wait_for_timeout(2600)
            await page.evaluate("document.getElementById('quest-step')?.remove()")
            await page.locator('#world').screenshot(path=os.path.join(d, 'shots', f"{p['id']}-{tag}.png"))
        await b.close()


os.makedirs(os.path.join(d, 'shots'), exist_ok=True)
fix = ','.join(str(p['id']) for p in chosen if p['fixable'])
before, after = prepare('before', ''), prepare('after', fix or '0')
servers = [start(before, 8093), start(after, 8094)]
try:
    asyncio.run(shoot(8093, 'before'))
    asyncio.run(shoot(8094, 'after'))
finally:
    for s in servers:
        s.kill()

rows = []
for p in chosen:
    changes = '<br>'.join(
        f"({t['x']}, {t['y']}) " + ', '.join(f"{c['field']} {c['from']}→{c['to']}" for c in t['changes'])
        for t in p['tiles'][:12]) + ('<br>…' if len(p['tiles']) > 12 else '')
    rows.append(f"""<tr><td><b>#{p['id']}</b><br>{p['kind']}<br>map {p['map']}<br>{p['mapName']}<br>
      ({p['box'][0]}, {p['box'][1]})–({p['box'][2]}, {p['box'][3]})<br>{len(p['tiles'])} tiles
      {'' if p['fixable'] else '<br><i>report only</i>'}<br><small>{changes}</small></td>
      <td><img src="shots/{p['id']}-before.png"></td><td><img src="shots/{p['id']}-after.png"></td></tr>""")
open(os.path.join(d, 'report.html'), 'w').write(f"""<!doctype html><meta charset=utf-8><title>Map fixes</title>
<style>body{{font:13px sans-serif;background:#222;color:#ddd}}td{{vertical-align:top;padding:6px}}img{{width:333px}}</style>
<h1>Map fix proposals ({len(chosen)})</h1><p>Before | after. Approve by number: tools/map_fix.mjs apply &lt;dir&gt; --ids …</p>
<table>{''.join(rows)}</table>""")
print('report', os.path.join(d, 'report.html'))
