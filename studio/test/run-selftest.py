import json,time
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    br=p.chromium.launch(args=['--no-sandbox']);pg=br.new_page(viewport={'width':1280,'height':900})
    errs=[];pg.on('pageerror',lambda e:errs.append(str(e)[:160]))
    pg.goto((__import__('sys').argv[1] if len(__import__('sys').argv)>1 else 'http://localhost:3000/') ,wait_until='domcontentloaded');pg.wait_for_function('window.MSTest&&window.MS&&window.ME',timeout=20000)
    print('tests loaded:',pg.evaluate('MSTest.tests.length'))
    pg.evaluate('MSTest.run("All")')
    pg.wait_for_function('window.__stDone',timeout=420000)
    d=pg.evaluate('window.__stDone')
    print('total',d['total'],'failed',d['failed'])
    by={}
    for r in d['results']:
        by.setdefault(r['cat'],[0,0]);by[r['cat']][0 if r['pass'] else 1]+=1
    print({k:f'{v[0]} pass/{v[1]} fail' for k,v in by.items()})
    for r in d['results']:
        if not r['pass']: print('FAIL',r['cat'],'|',r['q'][:70],'=>',(r['why'] or '')[:150],'| attempts',r['attempts'])
    print('page errors:',errs)
    br.close()
