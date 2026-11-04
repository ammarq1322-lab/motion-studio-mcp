# Custom transition code: the cover rule is checked and, when the model only misread it, mended without changing the design.
# Run: test/with-servers.sh python3 test/run-tx-test.py http://localhost:3000/
import json, sys
from playwright.sync_api import sync_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3000/'
HEART = "var cx=W/2,cy=H/2,r=Math.hypot(W,H)*0.55*u;ctx.fillStyle=C.a;ctx.beginPath();ctx.moveTo(cx,cy+r*0.9);ctx.bezierCurveTo(cx-r*1.4,cy-r*0.2,cx-r*0.6,cy-r*1.1,cx,cy-r*0.4);ctx.bezierCurveTo(cx+r*0.6,cy-r*1.1,cx+r*1.4,cy-r*0.2,cx,cy+r*0.9);ctx.fill();"
# an "opening" branch that only decorates (a small shape that peaks mid-way and vanishes at u=1), the way a model reads "iris OPENS" for d=-1
OPENBRANCH = "if(d<0){ctx.fillStyle=C.b;ctx.beginPath();ctx.arc(W/2,H/2,Math.max(0,Math.min(W,H)*0.3*Math.sin(u*3.1416)),0,6.2832);ctx.fill();return;}"
IRIS = "var R=Math.hypot(W,H)/2*1.01*(1-u);ctx.beginPath();ctx.rect(0,0,W,H);ctx.arc(W/2,H/2,Math.max(R,0),0,6.2832,true);ctx.fillStyle=C.a;ctx.fill('evenodd');"
CASES = [
  # name, code, must be ok, must be changed by the repair
  ('iris whose opening branch covers 0% at u=1 (the reported error)', OPENBRANCH + IRIS, True, True),
  ('shape that stops short of the corners at u=1', "var R=Math.min(W,H)*0.6*u;ctx.fillStyle=C.a;ctx.beginPath();ctx.arc(W/2,H/2,R,0,6.2832);ctx.fill();", True, True),
  ('heart whose opening branch covers 0% at u=1', OPENBRANCH + HEART, True, True),
  ('heart that stops short of the corners AND has an opening branch', OPENBRANCH + HEART.replace('0.55', '0.3'), True, True),
  ('already valid code is left exactly as written', "ctx.globalAlpha=u;ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H);ctx.globalAlpha=1;", True, False),
  ('code that draws nothing at all is still refused', "var x=1;", False, False),
  ('code that is visible at u=0 is still refused', "ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H);", False, False),
  ('forbidden code is still refused', "eval('1');ctx.fillRect(0,0,W,H);", False, False),
]
ok_all = True
def check(name, cond, info=None):
    global ok_all
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  | ' + json.dumps(info)[:300])); ok_all &= bool(cond)
with sync_playwright() as p:
    br = p.chromium.launch(args=['--no-sandbox']); pg = br.new_page(viewport={'width': 1280, 'height': 900})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
    pg.goto(URL, wait_until='domcontentloaded'); pg.wait_for_function('window.MS&&window.ME', timeout=20000)
    for name, code, want_ok, want_fixed in CASES:
        for size in ([1920, 1080], [1080, 1920], [1080, 1080]):
            r = pg.evaluate('''async a => { const C = ME.colorsFor({ pal: ME.pal('ember'), tx: {} }); const v = await ME.validateTx(a[0], C, a[1]); return { ok: v.ok, fixed: !!v.fixed, err: v.err || '', same: v.code === a[0] }; }''', [code, size])
            check(f'{name} {size[0]}x{size[1]}', r['ok'] == want_ok and (not want_ok or r['fixed'] == want_fixed) and (want_fixed or r['same']), r)
    check('no page errors', not errs, errs)
    br.close()
print('\nALL PASSED' if ok_all else '\nFAILED'); sys.exit(0 if ok_all else 1)
