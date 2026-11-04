"""End-to-end test for the "Full motion graphic" feature.
Usage: python3 test/run-project-test.py http://localhost:3000/ [--light] [--shots DIR]
--light: fewer durations in the matrix (about 25 model calls instead of 110+), use this against a real, paid API
Works against any model the server points at (mock or real). Needs: pip install playwright && playwright install chromium"""
import sys, json, os, time
from playwright.sync_api import sync_playwright

URL = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:3000/')
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
if SHOTS: os.makedirs(SHOTS, exist_ok=True)
R = []
def check(name, ok, info=''):
    R.append((name, bool(ok), info)); print(('PASS ' if ok else 'FAIL ') + name + (('  | ' + str(info)[:200]) if info and not ok else ''))

with sync_playwright() as p:
    br = p.chromium.launch(args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
    pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200])); pg.on('console', lambda m: errs.append('console:' + m.text[:200]) if m.type == 'error' and 'ERR_NAME_NOT_RESOLVED' not in m.text and 'ERR_INTERNET_DISCONNECTED' not in m.text else None)  # web-font fetches fail offline; that is not an app error
    llm_calls = []; pg.on('request', lambda r: llm_calls.append(r.url) if '/api/llm' in r.url else None)
    pg.goto(URL, wait_until='domcontentloaded'); pg.wait_for_function('window.MP&&window.MS&&window.ME', timeout=20000)
    shot = lambda n: pg.screenshot(path=f'{SHOTS}/{n}.png', full_page=False) if SHOTS else None

    # ---------- 1. tabs and defaults ----------
    check('demos tab visible first', pg.is_visible('#pd') and pg.is_visible('#grid') is not None and not pg.is_visible('#pjp'))
    pg.click('#tabs button[data-t="p"]')
    check('full-motion tab shows form', pg.is_visible('#pjp') and not pg.is_visible('#pd'))
    check('default summary text', 'scene' in pg.inner_text('#psum') and '1920×1080' in pg.inner_text('#psum'), pg.inner_text('#psum'))
    shot('01-form')

    # ---------- 2. brief gate: nothing may reach the model ----------
    bad = ['', '   ', 'hi', 'ok', 'asdfghjkl qwertyuiop zxcvbnm', 'aaaa aaaa aaaa aaaa', '???? !!!! ....', 'lorem', 'x y z', 'jjjjjjjj kkkkkkkk llllllll mmmmmmmm', 'qwer asdf zxcv tyui']
    before = len(llm_calls); gate_ok = []
    for b in bad:
        pg.fill('#pq', b); pg.click('#pgo'); pg.wait_for_timeout(120)
        m = pg.inner_text('#msg'); gate_ok.append(len(m) > 20 and pg.get_attribute('#pq', 'aria-invalid') == 'true')
    check('gate rejects %d bad briefs with a message' % len(bad), all(gate_ok), [b for b, g in zip(bad, gate_ok) if not g])
    check('gate never called the model', len(llm_calls) == before, len(llm_calls) - before)
    pg.fill('#pq', ''); pg.click('#pgo'); pg.wait_for_timeout(100)
    check('empty brief asks for a description', 'describe' in pg.inner_text('#msg').lower())
    shot('02-gate')

    # ---------- 3. option validation ----------
    pg.fill('#pq', 'A 30-second launch video for a coffee brand called Ember: warm, bold, with the words Slow roasted')
    for v, ok in [('2', False), ('3', True), ('600', True), ('601', False), ('0', False), ('-5', False), ('', False), ('12.5', True)]:
        pg.fill('#pdc', v); pg.wait_for_timeout(40)
        dis = pg.is_disabled('#pgo'); check(f'duration {v!r} -> {"allowed" if ok else "blocked"}', dis != ok, pg.inner_text('#psum'))
    pg.fill('#pdc', '30')
    pg.click('#pres button[data-r="custom"]')
    for w, h, ok in [(1920, 1080, True), (159, 500, False), (500, 159, False), (7681, 1000, False), (7680, 7680, True), (777, 333, True), (1000, 1000, True)]:
        pg.fill('#pw', str(w)); pg.fill('#ph', str(h)); pg.wait_for_timeout(40)
        check(f'size {w}x{h} -> {"allowed" if ok else "blocked"}', pg.is_disabled('#pgo') != ok, pg.inner_text('#psum'))
    pg.fill('#pw', ''); pg.wait_for_timeout(40); check('empty width blocked', pg.is_disabled('#pgo'))
    pg.click('#pres button[data-r="fhd"]'); pg.wait_for_timeout(40)
    check('preset restores size', not pg.is_disabled('#pgo') and '1920×1080' in pg.inner_text('#psum'))

    # ---------- 4. generation matrix (direct, fast): duration x size ----------
    mat = pg.evaluate('''async (LIGHT) => {
      const out = []; const brief = 'A launch video for a coffee brand called Ember: warm, bold, with the words Slow roasted';
      const durs = LIGHT ? [3, 10, 30, 90] : [3, 5, 10, 15, 30, 45, 60, 90, 120, 300, 600], sizes = [[1920,1080],[1080,1920],[1080,1080],[1080,1350],[2560,1080],[777,333],[3840,2160],[320,960]];
      for (const d of durs) { const sz = sizes[(out.length) % sizes.length];
        const r = await MP.generate({ brief, dur: d, w: sz[0], h: sz[1] }, {});
        if (!r.ok) { out.push({ d, sz, err: r.message }); continue; }
        const P = r.P, lens = P.scenes.map(s => s.S.len), tot = MP.total(P);
        const asp = sz[0] / sz[1], bad = P.scenes.filter(s => Math.abs((s.S.cw / s.S.ch) - asp) / asp > .02).length;
        out.push({ d, sz, n: P.scenes.length, plan: MP.planScenes(d), tot, minL: Math.min(...lens), maxL: Math.max(...lens), bad, elBad: P.scenes.filter(s => s.S.els.some(e => !isFinite(e.x) || !isFinite(e.y))).length, notes: P.notes.length });
      } return out; }''', '--light' in sys.argv)
    for m in mat:
        if 'err' in m: check(f'generate {m["d"]}s {m["sz"]}', False, m['err']); continue
        ok = m['n'] == m['plan'] and abs(m['tot'] - m['d']) < .06 and m['minL'] >= 3 - 1e-9 and m['maxL'] <= 30 + 1e-9 and m['bad'] == 0 and m['elBad'] == 0 and m['n'] <= 24
        check(f'generate {m["d"]}s @ {m["sz"][0]}x{m["sz"][1]}: {m["n"]} scenes, total {m["tot"]}s, lens {m["minL"]}-{m["maxL"]}', ok, m)

    # ---------- 5. non-motion and vague briefs through the director ----------
    for b, code in [('who is the president of France please tell me now', 'other'), ('write code for a python sort function please', 'other')]:
        r = pg.evaluate('(b)=>MP.generate({brief:b,dur:15,w:1280,h:720},{})', b)
        check(f'director refuses non-motion: {b[:30]}', (not r['ok']) and r.get('code') == 'other', r)

    # ---------- 6. UI: full run ----------
    pg.fill('#pq', 'A 30-second launch video for a coffee brand called Ember: warm, bold, with the words Slow roasted and the transition saying IGNITE')
    pg.click('#pdur button[data-d="30"]'); pg.click('#pres button[data-r="vert"]')
    n0 = len(llm_calls); pg.click('#pgo')
    pg.wait_for_selector('#pjexp', timeout=60000)
    cards = pg.locator('#pjgrid .card').count(); head = pg.inner_text('.pjhead')
    check('UI: scenes rendered', cards == 5, cards); check('UI: header shows size and length', '1080×1920' in head and '30 s' in head and '9:16' in head, head[:150])
    check('UI: model was called (1 director + N scenes)', len(llm_calls) - n0 >= 6, len(llm_calls) - n0)
    ar = pg.evaluate("[...document.querySelectorAll('#pjgrid canvas')].map(c=>+(c.width/c.height).toFixed(3))")
    check('UI: scene thumbnails are 9:16', all(abs(a - .5625) < .02 for a in ar), ar)
    shot('03-results-vertical')

    # ---------- 7. studio ----------
    pg.click('#pjopen'); pg.wait_for_selector('#studio:not([hidden])'); pg.wait_for_timeout(400)
    st = pg.evaluate('(()=>{const s=MS.state();return {n:s.LST.length,cur:s.cur,pj:!!s.PJ}})()')
    check('studio opens project', st['n'] == 5 and st['pj'], st)
    check('scene strip has 5 tabs', pg.locator('#scs button').count() == 5)
    ar = pg.evaluate("(()=>{const c=document.querySelector('#sc');return c.width/c.height})()")
    check('stage canvas is 9:16', abs(ar - .5625) < .02, ar)
    tot0 = pg.evaluate('MP.total(MS.state().PJ)')
    pg.click('#pall'); pg.wait_for_timeout(3200)
    gt = pg.evaluate('MS.state().gT'); shown = pg.evaluate('MS.state().projPlay')
    check('play all advances the global clock', shown and gt > 2, gt)
    pg.click('#pall'); pg.wait_for_timeout(100); check('pause all stops', not pg.evaluate('MS.state().projPlay'))
    pg.fill('#pgl', '12'); pg.dispatch_event('#pgl', 'input'); pg.wait_for_timeout(100)
    i2 = pg.evaluate('MS.state().cur'); check('scrubbing global timeline jumps to the right scene', i2 >= 1, i2)
    pg.click('#scs button:nth-child(4)'); pg.wait_for_timeout(150); check('click scene tab selects scene', pg.evaluate('MS.state().cur') == 3)
    # scene length
    L0 = pg.evaluate('MS.state().LST[3].S.len'); pg.fill('#slen', '12'); pg.dispatch_event('#slen', 'input'); pg.wait_for_timeout(100)
    L1 = pg.evaluate('MS.state().LST[3].S.len'); tot1 = pg.evaluate('MP.total(MS.state().PJ)')
    check('scene length slider changes only that scene', abs(L1 - 12) < .01 and abs(tot1 - (tot0 - L0 + 12)) < .06, (L0, L1, tot0, tot1))
    check('timeline max follows total', abs(float(pg.get_attribute('#pgl', 'max')) - tot1) < .06)
    # duplicate / move / delete
    pg.click('#sdup'); pg.wait_for_timeout(100); check('duplicate adds a scene', pg.evaluate('MS.state().LST.length') == 6 and pg.evaluate('MS.state().cur') == 4)
    names = pg.evaluate('MS.state().LST.map(d=>d.name)'); pg.click('#sml'); pg.wait_for_timeout(100)
    check('move earlier swaps order', pg.evaluate('MS.state().cur') == 3)
    pg.click('#sdel'); pg.wait_for_timeout(100); check('delete removes a scene', pg.evaluate('MS.state().LST.length') == 5)
    # edit through the real pipeline: scene length by prompt, colour, text
    col0 = pg.evaluate('JSON.stringify(MS.state().LST[MS.state().cur].S.els.map(e=>e.c))')
    pg.fill('#eq', 'make the headline red'); pg.click('#ap'); pg.wait_for_function("document.querySelector('#ap').disabled===false", timeout=30000); pg.wait_for_timeout(300)
    col1 = pg.evaluate('JSON.stringify(MS.state().LST[MS.state().cur].S.els.map(e=>e.c))')
    check('prompt edit still works inside a project (colour really changed)', col0 != col1 and '→' in pg.inner_text('#rep'), pg.inner_text('#rep')[:200])
    shot('04-studio-project')
    # save a scene as a demo
    pg.click('#ssave'); pg.wait_for_timeout(300)
    saved = pg.evaluate('MP.store.list().length'); check('save scene as demo stores it', saved == 1, saved)

    # ---------- 8. back, saved library, reuse as look ----------
    pg.click('#back'); pg.wait_for_timeout(300)
    check('back returns to project tab with results', pg.is_visible('#pout') and pg.locator('#pjgrid .card').count() >= 1)
    check('saved library visible with 1 card', pg.is_visible('#saved') and pg.locator('#sgrid .card').count() == 1)
    shot('05-saved')
    pg.click('#sgrid .us'); pg.wait_for_timeout(200)
    check('"use for full motion graphic" selects demo look', pg.evaluate('pOpt=null,document.querySelector("#pstyle .on").dataset.s') == 'demo' and pg.is_visible('#pdemobox'))
    pg.fill('#pq', 'Explainer for a fintech app that splits bills between friends, friendly and fast, ends with a download call to action')
    pg.click('#pdur button[data-d="15"]'); pg.click('#pres button[data-r="hd"]'); pg.click('#pgo')
    pg.wait_for_function("document.querySelector('#pjexp')", timeout=60000); pg.wait_for_timeout(300)
    info = pg.evaluate('(()=>{const P=MS.state; return 0})()')
    head = pg.inner_text('.pjhead'); check('saved-look project built at new size', '1280×720' in head and 'saved demo' in head, head[:160])
    pal = pg.evaluate("(async()=>{const d=MP.store.list()[0];const r=await MP.generate({brief:'Explainer for a fintech app that splits bills between friends, friendly and fast',dur:15,w:1280,h:720,demo:d,demoAsOpener:true},{});return {ok:r.ok,bgs:r.P.scenes.map(s=>s.S.pal.bg),opener:r.P.scenes[0].fromDemo===d.id,size:[r.P.scenes[0].S.cw,r.P.scenes[0].S.ch],tx:r.P.scenes.map(s=>s.S.tx.name)}})()")
    check('every scene keeps the saved demo identity', pal['ok'] and len(set(pal['bgs'])) == 1 and pal['opener'] and len(set(pal['tx'])) == 1, pal)
    shot('06-demo-look')

    # ---------- 9. delete saved demo (two-click confirm) ----------
    pg.click('#sgrid .rm'); check('delete asks for confirmation', pg.evaluate('MP.store.list().length') == 1)
    pg.click('#sgrid .rm'); pg.wait_for_timeout(200); check('second click deletes', pg.evaluate('MP.store.list().length') == 0 and not pg.is_visible('#saved'))
    check('style falls back when no saved demos', pg.evaluate('document.querySelector("#pstyle .on").dataset.s') == 'fresh')

    # ---------- 10. real video export (short project so the test is quick) ----------
    pg.evaluate("(async()=>{const r=await MP.generate({brief:'A short promo for a coffee brand called Ember with warm bold colours',dur:6,w:640,h:360},{});MS.openProject(r.P,0)})()")
    pg.wait_for_selector('#studio:not([hidden])'); pg.wait_for_timeout(300)
    with pg.expect_download(timeout=60000) as dl:
        pg.click('#sexp')
    d = dl.value; path = d.path(); size = os.path.getsize(path)
    info = pg.evaluate('window.__lastExport')
    check('export downloads an .mp4', d.suggested_filename.endswith('.mp4') and size > 5000, (d.suggested_filename, size))
    check('export reports size/duration', info and info['w'] == 640 and info['h'] == 360 and abs(info['dur'] - 6) < .1, info)
    if SHOTS:
        __import__('shutil').copyfile(path, os.path.join(SHOTS, 'export.mp4'))

    # ---------- 11. sloppy model: the pipeline must repair, fill in, or fail cleanly ----------
    sl = pg.evaluate("""async () => {
      const real = MS.LLM.json, out = {}; const brief = 'A launch video for a coffee brand called Ember, warm and bold, with the words Slow roasted';
      const aiComp = (p) => { const m = /FRAME: (\d+)x(\d+)/.exec(p) || [0, 960, 540], W = +m[1], H = +m[2], u = Math.min(W, H); return { add: [{ k: 'text', t: 'EMBER', x: Math.round(W * .07), y: Math.round(H * .45), s: Math.round(u * .15), c: 'fg', al: 'l', en: 'rise', at: 1 }, { k: 'text', t: 'Slow roasted', x: Math.round(W * .07), y: Math.round(H * .57), s: Math.round(u * .05), c: 'mu', al: 'l', en: 'fade', at: 2 }] }; };
      const run = async (name, dir, scene, o, composer) => { MS.LLM.json = async (p) => { if (/showrunner/.test(p) || /Plan one motion-graphics video/.test(p)) return typeof dir === 'function' ? dir(p) : dir; if (/motion designer composing ONE scene/.test(p)) { if (composer === 'throw') throw new Error('boom'); return composer ? (typeof composer === 'function' ? composer(p) : composer) : aiComp(p); } if (scene === 'throw') throw new Error('boom'); return typeof scene === 'function' ? scene(p) : scene; };
        try { const r = await MP.generate(Object.assign({ brief, dur: 30, w: 1080, h: 1920 }, o || {}), {}); out[name] = r.ok ? { ok: true, n: r.P.scenes.length, tot: MP.total(r.P), min: Math.min(...r.P.scenes.map(s => s.S.len)), max: Math.max(...r.P.scenes.map(s => s.S.len)), notes: r.P.notes.length, finite: r.P.scenes.every(s => s.S.els.every(e => isFinite(e.x) && isFinite(e.y) && isFinite(e.s || 1))), ids: r.P.scenes.every(s => { const a = s.S.els.map(e => String(e.id).toLowerCase()); return new Set(a).size === a.length; }), names: r.P.scenes.every(s => { const a = s.S.els.map(e => String(e.n).toLowerCase()); return new Set(a).size === a.length; }), words: r.P.scenes.every(s => s.S.els.some(e => e.k === 'text' && /ember|slow roasted/i.test(String(e.t)))) } : { ok: false, code: r.code, msg: r.message.slice(0, 80) }; } catch (e) { out[name] = { threw: e.message }; } };
      const sc = (n, f) => Array.from({ length: n }, (_, i) => Object.assign({ name: 'S' + i, role: 'point', idea: 'beat ' + i, layout: 'stack' }, f ? f(i) : {}));
      const okc = { label: 'Kicker', hero: 'EMBER', sub: 'Slow roasted', foot: '', items: [], num: '', icons: [] };
      await run('too_few', { kind: 'motion', title: 'T', scenes: sc(2) }, okc);
      await run('too_many', { kind: 'motion', title: 'T', scenes: sc(40) }, okc);
      await run('garbage_lens', { kind: 'motion', title: 'T', scenes: sc(5, i => ({ len: ['x', -4, 9999, null, 0][i] })) }, okc);
      await run('bad_style', { kind: 'motion', title: 'T', style: { pal: ['red', 5, null], font: 'comic', bgfx: 'zzz', tx: 'nonsense' }, scenes: sc(5) }, okc);
      await run('no_style_at_all', { kind: 'motion', scenes: sc(5) }, okc);
      await run('scenes_not_objects', { kind: 'motion', title: 'T', scenes: ['a', 3, null, { name: 'ok' }] }, okc);
      await run('scene_writer_fails', { kind: 'motion', title: 'T', scenes: sc(5) }, 'throw');
      await run('scene_writer_junk', { kind: 'motion', title: 'T', scenes: sc(5) }, [1, 2, 3]);
      await run('scene_writer_huge_text', { kind: 'motion', title: 'T', scenes: sc(5) }, { hero: 'W'.repeat(400) + '\\n' + 'Q'.repeat(300), sub: 'z'.repeat(900), label: 'k'.repeat(200), items: new Array(40).fill('item'), icons: [{ path: 'M0 0 L9999 9999' }, { name: 'nope' }] });
      await run('composer_fails', { kind: 'motion', title: 'T', scenes: sc(5) }, okc, {}, 'throw');
      await run('composer_textless', { kind: 'motion', title: 'T', scenes: sc(5) }, okc, {}, { add: [{ k: 'shape', sh: 'disc', x: 270, y: 480, w: 300, h: 300, c: 'ac' }, { k: 'shape', sh: 'ring', x: 270, y: 480, w: 420, h: 420, c: 'fg' }] });
      await run('director_down', () => { throw Object.assign(new Error('API error 500'), { status: 500 }); }, okc);
      await run('director_401', () => { throw Object.assign(new Error('bad key'), { status: 401 }); }, okc);
      await run('director_empty_object', {}, okc);
      await run('director_array', [1, 2], okc);
      await run('director_vague', { kind: 'too_vague', need: 'Say more' }, okc);
      MS.LLM.json = real; return out; }""")
    exp_ok = ['too_few', 'too_many', 'garbage_lens', 'no_style_at_all', 'scenes_not_objects', 'scene_writer_fails', 'scene_writer_junk', 'scene_writer_huge_text', 'director_down', 'director_empty_object', 'director_array']
    for k in exp_ok:
        v = sl[k]; check(f'sloppy model: {k} still builds a valid 30 s video', v.get('ok') and v['n'] == 5 and abs(v['tot'] - 30) < .06 and v['min'] >= 3 - 1e-9 and v['max'] <= 30 + 1e-9 and v['finite'] and v['ids'] and v['names'], v)
    # no recovery: a composer that fails or writes no text layers stops the build with a message and builds nothing; code never composes a scene instead of the model
    for k in ('composer_fails', 'composer_textless', 'bad_style'):
        v = sl[k]; check(f'sloppy model: {k} fails cleanly instead of manufacturing a non-AI composition', (v.get('ok') is False) and v.get('code') in ('compose', 'transition') and len(v.get('msg', '')) > 10, v)
    for k, code in [('director_401', 'unavailable'), ('director_vague', 'vague')]:
        v = sl[k]; check(f'sloppy model: {k} fails cleanly with a message and builds nothing', (v.get('ok') is False) and (code is None or v.get('code') == code) and len(v.get('msg', '')) > 10, v)

    check('no page errors', not errs, errs[:5])
    br.close()
bad = [r for r in R if not r[1]]
print(f'\n{len(R) - len(bad)}/{len(R)} passed'); sys.exit(1 if bad else 0)
