"""Variety test: proves the studio never standardises, whatever the model does.

The question it answers: "if the model is lazy, deaf to my instructions or simply bad, does the app still hand back
scenes that obey the brief and differ from each other?"

How: the model is replaced by deliberately bad personalities (always the same list layout, same transition, same
centred title, text off the frame, no text at all...). The finished scenes are then measured by code, not by eye:
  * the brief's explicit demands (no lists, different transition / palette / font / background per scene, named
    transitions) are checked against what was really built;
  * every scene must clear the quality floor (headline, nothing off frame, no overlaps, nothing hidden);
  * no two scenes may share a structure (layer-grid fingerprint) AND the rendered frames must differ at pixel level
    (average-hash Hamming distance);
  * every scene must be freely composed: a stock layout is never a fallback (a list is allowed only when the
    brief explicitly asks for one);
  * negative controls: a brief that asks for ONE consistent transition must NOT be varied, a brief that asks for a list
    must be allowed one.
It also checks the constraint parser on ~50 phrasings (English, Chinese, Spanish, French, German).

Usage:
  python3 test/run-variety-test.py http://localhost:3000/ [--shots DIR]     (offline: use test/with-servers.sh)
  python3 test/run-variety-test.py http://localhost:3000/ --live [--shots DIR]
      --live = no stubs: the REAL model from .env, a few briefs, same objective checks, contact sheets saved to --shots
"""
import sys, json, os, base64
from playwright.sync_api import sync_playwright

URL = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:3000/')
LIVE = '--live' in sys.argv
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
if SHOTS: os.makedirs(SHOTS, exist_ok=True)
R = []
def check(name, ok, info=''):
    R.append((name, bool(ok), info)); print(('PASS ' if ok else 'FAIL ') + name + (('  | ' + str(info)[:400]) if info and not ok else ''))

LIB = r'''
window.VT = (function () {
  var FIX = ['#14111c', '#f3efe7', '#ff5a1f'], P = window.MP, E = window.ME;
  var N_ = function (p) { var m = p.match(/exactly (\d+) objects/); return m ? +m[1] : 3; };
  var frame = function (p) { var m = p.match(/FRAME: (\d+)x(\d+)/) || [0, 960, 540]; return [+m[1], +m[2]]; };
  var idx = function (p) { var m = p.match(/beat (\d+)/); return m ? +m[1] - 1 : 0; };
  var content = function () { return { label: 'Kicker', hero: 'EMBER', sub: 'Slow roasted', foot: '', items: ['One', 'Two', 'Three', 'Four'], num: '7.4%', icons: [] }; };
  /* ---- directors ---- */
  function dirLazy(p) { var n = N_(p), sc = []; for (var i = 0; i < n; i++) sc.push({ name: 'Scene ' + (i + 1), role: i === n - 1 ? 'cta' : 'point', idea: 'beat ' + (i + 1) + ' of the story', layout: 'list', len: 6, pal: FIX, font: 'sans', bgfx: 'gradient', tx: { name: 'sweep' } }); return { kind: 'motion', title: 'Ember launch', rules: [], style: { pal: FIX, font: 'sans', bgfx: 'gradient', tx: { name: 'sweep' } }, scenes: sc }; }
  function dirCreative(p) { var n = N_(p), sc = []; for (var i = 0; i < n; i++) sc.push({ name: 'Scene ' + (i + 1), role: 'point', idea: 'beat ' + (i + 1) + ' of the story', layout: 'free', len: 6, pal: P.genPal(i, 2), font: E.FONTS[i % E.FONTS.length], bgfx: E.BGFX[i % E.BGFX.length], tx: { name: E.TR[(i * 5) % E.TR.length] } }); return { kind: 'motion', title: 'Ember launch', rules: [], style: { pal: FIX, font: 'sans', bgfx: 'none', tx: { name: 'iris' } }, scenes: sc }; }
  /* ---- composers (reply to "compose ONE scene") ---- */
  var T = function (t, x, y, s, al, c, en, at, o) { return Object.assign({ k: 'text', t: t, x: x, y: y, s: s, al: al, c: c || 'fg', en: en || 'fade', at: at || 0 }, o || {}); };
  var comp = {
    /* same centred title + a bulleted list, every time, deaf to every repair note */
    lazy: function (p) { var f = frame(p), W = f[0], H = f[1]; return { add: [T('EMBER', W / 2, H * .38, 76, 'c', 'fg', 'rise', 1), T('Slow roasted', W / 2, H * .5, 22, 'c', 'mu', 'fade', 2)].concat([0, 1, 2, 3].map(function (i) { return T('• benefit ' + (i + 1), W * .3, H * .62 + i * H * .07, 20, 'l', 'fg', 'fade', 3); })) }; },
    /* a perfectly good composition, but the same one every time */
    stubborn: function (p) { var f = frame(p), W = f[0], H = f[1]; return { add: [T('EMBER', W / 2, H * .45, 90, 'c', 'fg', 'rise', 1), T('Slow roasted, made to be shared', W / 2, H * .6, 24, 'c', 'mu', 'fade', 2)] }; },
    /* text off the frame, overlapping, tiny headline */
    junk: function (p) { var f = frame(p), W = f[0], H = f[1]; return { add: [T('EMBER', W + 400, H * .5, 80, 'l', 'fg', 'rise', 1), T('OVERLAP ONE', W * .3, H * .5, 60, 'l', 'fg', 'fade', 1), T('OVERLAP TWO', W * .32, H * .52, 60, 'l', 'fg', 'fade', 1)] }; },
    /* no text at all: the copy must be written and composed freely, never replaced by a stock layout */
    textless: function (p) { var f = frame(p), W = f[0], H = f[1]; return { add: [{ k: 'shape', sh: 'disc', x: W / 2, y: H / 2, w: 200, h: 200, c: 'ac', en: 'pop', at: 0 }, { k: 'shape', sh: 'ring', x: W / 2, y: H / 2, w: 300, h: 300, c: 'fg', en: 'pop', at: 1 }] }; },
    /* the model is down for composition */
    broken: function () { throw new Error('boom'); },
    /* a genuinely creative model: six different compositions */
    creative: function (p) {
      var f = frame(p), W = f[0], H = f[1], i = idx(p), v = i % 6, u = Math.min(W, H) / 540, hs = Math.min(W * .17, 150 * u), H1 = ['IGNITE', 'SLOW ROAST', 'BOLD START', 'EMBER', 'FIRST SIP', 'EVERY DAWN'][v];
      var A = [
        [{ k: 'shape', sh: 'ring', x: W * .78, y: H * .3, w: W * .3, h: W * .3, c: 'ac', o: .6, lw: 4, en: 'pop', at: 0 }, T(H1, W * .07, H * .8, hs, 'l', 'fg', 'rise', 1), T('Slow roasted', W * .07, H * .9, 22 * u, 'l', 'mu', 'fade', 3)],
        [T(H1, W / 2, H * .3, hs * .6, 'c', 'ac', 'zoom', .5), { k: 'icon', ic: 'cup', x: W / 2, y: H * .64, s: Math.min(W, H) * .34, c: 'fg', en: 'pop', at: 1.5 }],
        [{ k: 'shape', sh: 'disc', x: W * .25, y: H * .5, w: W * .38, h: W * .38, c: 'ac', o: .14, en: 'zoom', at: 0 }, T(H1, W * .93, H * .45, hs * .8, 'r', 'fg', 'left', 1, { rot: -5 })],
        [{ k: 'rule', x: W * .06, y: H * .2, w: W * .32, h: 4, c: 'ac', at: .5 }, T(H1, W * .06, H * .3, hs * .5, 'l', 'fg', 'blur', 1), { k: 'icon', ic: 'rocket', x: W * .72, y: H * .64, s: Math.min(W, H) * .3, c: 'ac', en: 'drop', at: 2 }],
        [T(H1, W / 2, H * .56, hs * 1.1, 'c', 'fg', 'flip', 1), T('ONE SIP AT A TIME', W / 2, H * .15, 18 * u, 'c', 'ac', 'fade', 0)],
        [T(H1, W * .1, H * .5, hs * .7, 'l', 'fg', 'type', 1), { k: 'shape', sh: 'tri', x: W * .8, y: H * .5, w: W * .2, h: W * .2, c: 'ac', en: 'spin', at: 1 }]
      ];
      return { add: A[v] };
    }
  };
  var stubs = {}, dirs = { lazy: dirLazy, stubborn: dirLazy, junk: dirLazy, textless: dirLazy, broken: dirLazy, creative: dirCreative };
  Object.keys(comp).forEach(function (k) { stubs[k] = async function (p) { if (/showrunner/.test(p)) return dirs[k](p); if (/motion designer composing ONE scene/.test(p)) return comp[k](p); if (/Write the on-screen content/.test(p)) { if (k === 'broken') throw new Error('boom'); return content(); } return {}; }; });

  /* ---- pixel-level proof: where is the content in the rendered frame? 144-bit map of "differs from the background" */
  function hashOf(S) {
    var cw = S.cw || 960, ch = S.ch || 540, w = 96, h = Math.max(24, Math.round(96 * ch / cw)), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var C = Object.assign({}, S, { tx: Object.assign({}, S.tx, { name: 'none' }), boxes: {} }); E.paint(cv, C, (S.len || 7.4) * .78, { n: 1 });
    var d = cv.getContext('2d').getImageData(0, 0, w, h).data, gw = 16, gh = 9, cells = [], gy, gx, x, y;
    for (gy = 0; gy < gh; gy++) for (gx = 0; gx < gw; gx++) { var s = 0, c = 0; for (y = Math.floor(gy * h / gh); y < Math.floor((gy + 1) * h / gh); y++) for (x = Math.floor(gx * w / gw); x < Math.floor((gx + 1) * w / gw); x++) { var o = (y * w + x) * 4; s += .3 * d[o] + .59 * d[o + 1] + .11 * d[o + 2]; c++; } cells.push(s / c); }
    var med = cells.slice().sort(function (a, b) { return a - b; })[Math.floor(cells.length / 2)];
    return cells.map(function (v) { return Math.abs(v - med) > 7 ? 1 : 0; });
  }
  function minHamming(scenes) {
    var H = scenes.map(function (s) { return hashOf(s.S); }), m = 999, ink = 999;
    H.forEach(function (a) { ink = Math.min(ink, a.reduce(function (x, y) { return x + y; }, 0)); });
    for (var i = 0; i < H.length; i++) for (var j = i + 1; j < H.length; j++) { var d = 0; for (var k = 0; k < H[i].length; k++) if (H[i][k] !== H[j][k]) d++; m = Math.min(m, d); }
    return { min: H.length > 1 ? m : 999, ink: ink };
  }
  function sheet(scenes, cols) {
    var n = scenes.length, c = Math.min(cols || 4, n), r = Math.ceil(n / c), cw = 320, ch = 180, cv = document.createElement('canvas'); cv.width = c * (cw + 8) + 8; cv.height = r * (ch + 8) + 8; var g = cv.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, cv.width, cv.height);
    scenes.forEach(function (s, i) { var t = document.createElement('canvas'), a = (s.S.cw || 960) / (s.S.ch || 540), w = a >= cw / ch ? cw : Math.round(ch * a), h = a >= cw / ch ? Math.round(cw / a) : ch; t.width = w; t.height = h; var C = Object.assign({}, s.S, { tx: Object.assign({}, s.S.tx, { name: 'none' }), boxes: {} }); E.paint(t, C, (s.S.len || 7.4) * .78, { n: 1 }); g.drawImage(t, 8 + (i % c) * (cw + 8), 8 + Math.floor(i / c) * (ch + 8)); });
    return cv.toDataURL('image/png');
  }
  async function runOne(model, brief, dur, w, h) {
    var real = window.MS.LLM.json; if (model) window.MS.LLM.json = stubs[model];
    var r; try { r = await P.generate({ brief: brief, dur: dur, w: w, h: h }, {}); } catch (e) { return { ok: false, threw: String(e && e.message || e) }; } finally { window.MS.LLM.json = real; }
    if (!r.ok) return { ok: false, code: r.code, msg: String(r.message).slice(0, 160) };
    var cons = P.constraints(brief), a = P.audit(r.P.scenes, cons), hh = minHamming(r.P.scenes);
    return { ok: true, n: r.P.scenes.length, v: a.violations, div: a.div, ham: hh.min, ink: hh.ink, layouts: r.P.scenes.map(function (s) { return s.layout; }), tx: r.P.scenes.map(function (s) { return s.S.tx.name; }), notes: r.notes.length, sheet: window.__sheet ? sheet(r.P.scenes, 4) : null };
  }
  async function demosOne(model, brief, N) {
    var real = window.MS.LLM.json; window.MS.LLM.json = stubs[model];
    var concepts = []; for (var i = 0; i < N; i++) concepts.push({ name: 'Concept ' + (i + 1), idea: 'take number ' + (i + 1), layout: 'list', pal: FIX, font: 'sans', bgfx: 'gradient', tx: { name: 'sweep' } });
    var r; try { r = await P.buildDemos({ brief: brief, concepts: concepts, N: N }, {}); } finally { window.MS.LLM.json = real; }
    if (r.error) return { ok: false, error: r.error, n: 0, v: [], div: {}, ham: 999, ink: 0 };
    var cons = r.cons, sc = r.out, a = P.audit(sc, cons), hh = minHamming(sc);
    return { n: sc.length, v: a.violations, div: a.div, ham: hh.min, ink: hh.ink, sheet: window.__sheet ? sheet(sc, 4) : null };
  }
  function parse(txt, alt) { var c = P.constraints(txt, !!alt); return { noList: c.noList, wantList: c.wantList, varyTx: c.varyTx, varyPal: c.varyPal, varyFont: c.varyFont, varyBg: c.varyBg, txNamed: c.txNamed.slice().sort() }; }
  return { runOne: runOne, demosOne: demosOne, parse: parse, sheet: sheet, models: Object.keys(stubs), minHamming: minHamming, stubs: stubs };
})();
'''

# the briefs: (label, text, what a human reading the brief would demand)
NONE = dict(noList=False, wantList=False, varyTx=False, varyPal=False, varyFont=False, varyBg=False, txNamed=[])
def E(**k):
    d = dict(NONE); d.update(k); return d
BRIEFS = [
    ('no-lists+diff-tx', 'A launch film for Ember coffee, warm and bold. No lists, and use a different transition in every scene.', E(noList=True, varyTx=True)),
    ('no-lists+pal+font', "A product tour for a banking app. Don't make lists. Each scene should have its own colour palette and a different font.", E(noList=True, varyPal=True, varyFont=True)),
    ('named-transitions', 'Brand film for an electric bike startup. Use the glitch, iris and sweep transitions.', E(txNamed=['glitch', 'iris', 'sweep'])),
    ('no-bullets+bg+tx', 'Explainer about how solar panels turn light into power. Without bullet points, vary the background effect and the transitions.', E(noList=True, varyTx=True, varyBg=True)),
    ('everything', 'Promo for a jazz festival. No lists. A different transition, colour palette, font and background in every scene.', E(noList=True, varyTx=True, varyPal=True, varyFont=True, varyBg=True)),
    ('plain', 'A cinematic title sequence for a documentary about deep sea exploration and the people who study it.', E()),
    ('wants-list', 'An explainer with a bulleted list of the four benefits of our cloud backup service for small offices.', E(wantList=True)),
    ('chinese', '为咖啡品牌Ember制作一个发布视频，温暖而大胆。不要列表，每个场景使用不同的转场。', E(noList=True, varyTx=True)),
    ('spanish', 'Un vídeo para una marca de café artesanal. Sin listas y una transición diferente en cada escena.', E(noList=True, varyTx=True)),
    ('same-look', 'Teaser for a fitness watch launch. Keep one consistent transition and the same colour palette in every scene.', E()),
]
SIZES = [(18, 1920, 1080), (30, 1080, 1920), (48, 1080, 1080)]

# the constraint parser, 1 phrase at a time. Expectations are written by hand, not derived from the code.
PARSE = [
    ('no lists please', E(noList=True)), ("don't make lists", E(noList=True)), ('dont use bullet points', E(noList=True)), ('without any bullets', E(noList=True)),
    ('avoid lists', E(noList=True)), ('never use checklists', E(noList=True)), ('a list-free design', E(noList=True)), ('not a list, a story', E(noList=True)), ('do not use numbered items', E(noList=True)),
    ('add a bulleted list of features', E(wantList=True)), ('show a checklist of steps', E(wantList=True)), ('four numbered points', E(wantList=True)),
    ('a different transition in every scene', E(varyTx=True)), ('different transitions for different places', E(varyTx=True)), ('vary the transitions', E(varyTx=True)),
    ('each scene has its own transition', E(varyTx=True)), ('transitions should change between scenes', E(varyTx=True)), ('use multiple transitions', E(varyTx=True)),
    ('use the same transition throughout', E()), ('one consistent transition', E()), ('a single transition for all scenes', E()),
    ('each scene with a different colour palette', E(varyPal=True)), ('varied colors in every scene', E(varyPal=True)), ('the same colour palette everywhere', E()),
    ('a different font in each scene', E(varyFont=True)), ('vary the typography', E(varyFont=True)), ('one font only, the same font in every scene', E()),
    ('every scene gets a different background', E(varyBg=True)), ('the same background throughout', E()),
    ('use the glitch transition', E(txNamed=['glitch'])), ('the iris and diamond transitions', E(txNamed=['diamond', 'iris'])), ('a sweep transition into the logo', E(txNamed=['sweep'])),
    ('a calm product video for a bakery', E()), ('transitions are not important', E()),
    ('不要列表', E(noList=True)), ('别用清单，也不要要点', E(noList=True)), ('每个场景使用不同的转场', E(varyTx=True)), ('转场要不一样', E(varyTx=True)), ('使用统一的转场', E()),
    ('每个场景不同的配色', E(varyPal=True)), ('每个场景用不同字体', E(varyFont=True)), ('背景每个场景都不同', E(varyBg=True)),
    ('sin listas ni viñetas', E(noList=True)), ('una transición diferente en cada escena', E(varyTx=True)),
    ('pas de listes', E(noList=True)), ('une transition différente pour chaque scène', E(varyTx=True)),
    ('keine Listen bitte', E(noList=True)), ('ohne Stichpunkte', E(noList=True)), ('verschiedene Übergänge in jeder Szene', E(varyTx=True)),
]

with sync_playwright() as p:
    br = p.chromium.launch(args=['--no-sandbox'])
    ctx = br.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.on('console', lambda m: errs.append('console:' + m.text[:200]) if m.type == 'error' and 'ERR_NAME_NOT_RESOLVED' not in m.text and 'ERR_INTERNET_DISCONNECTED' not in m.text else None)
    pg.goto(URL, wait_until='domcontentloaded'); pg.wait_for_function('window.MP&&window.MS&&window.ME', timeout=20000)
    pg.evaluate(LIB)
    pg.evaluate(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'meaning-lib.js'), encoding='utf-8').read())
    if SHOTS: pg.evaluate('window.__sheet = true')
    save = lambda name, url: open(f'{SHOTS}/{name}.png', 'wb').write(base64.b64decode(url.split(',')[1])) if SHOTS and url else None

    # ---------- 1. the constraint parser ----------
    bad = []
    for txt, want in PARSE:
        got = pg.evaluate('t => VT.parse(t, false)', txt)
        if got != want: bad.append((txt, {k: got[k] for k in got if got[k] != want[k]}))
    check(f'parser understands {len(PARSE)} phrasings (EN/ZH/ES/FR/DE, with negative controls)', not bad, bad[:4])
    d = pg.evaluate("VT.parse('Make a cool video for a shoe brand', true)")
    check('demos are alternatives: they differ in transition, palette, font and background by default', d['varyTx'] and d['varyPal'] and d['varyFont'] and d['varyBg'], d)
    d = pg.evaluate("VT.parse('Make a video with the sweep transition and the same palette', true)")
    check('...unless the text names a transition or asks for the same palette', not d['varyTx'] and not d['varyPal'], d)

    # ---------- 2. bad models x briefs x sizes ----------
    if not LIVE:
        # which briefs each personality sees: lazy sees all of them, the others a representative subset
        plan = {'lazy': BRIEFS, 'stubborn': [b for b in BRIEFS if b[0] in ('no-lists+diff-tx', 'everything', 'plain', 'wants-list', 'chinese')],
                'junk': [b for b in BRIEFS if b[0] in ('no-lists+pal+font', 'plain', 'spanish')], 'textless': [b for b in BRIEFS if b[0] in ('no-lists+diff-tx', 'plain', 'wants-list')],
                'broken': [b for b in BRIEFS if b[0] in ('everything', 'plain')], 'creative': [b for b in BRIEFS if b[0] in ('no-lists+diff-tx', 'everything', 'plain', 'named-transitions')]}
        stats = {}
        for model, briefs in plan.items():
            for label, text, want in briefs:
                got = pg.evaluate('t => VT.parse(t, false)', text)
                check(f'[{model}/{label}] parser reads the brief the way a person would', got == want, {k: (got[k], want[k]) for k in got if got[k] != want[k]})
                for dur, w, h in (SIZES if model == 'lazy' else SIZES[:2]):
                    tag = f'[{model}/{label}] {dur}s {w}x{h}'
                    r = pg.evaluate('a => VT.runOne(a[0], a[1], a[2], a[3], a[4])', [model, text, dur, w, h])
                    if not r['ok']:
                        # no recovery: a deliberately weak model (lazy, stubborn, junk, textless, broken) may fail the build, but only cleanly: code 'compose', a message, nothing built
                        if model != 'creative': check(tag + ' builds, or fails cleanly with nothing built (no recovery)', r.get('code') == 'compose' and len(str(r.get('msg', ''))) > 10, r)
                        else: check(tag + ' builds', False, r)
                        continue
                    save(f'{model}-{label}-{dur}s', r.get('sheet'))
                    st = stats.setdefault(model, dict(runs=0, ham=999, sim=0, free=0, scenes=0, lists=0)); st['runs'] += 1; st['ham'] = min(st['ham'], r['ham']); st['sim'] = max(st['sim'], r['div']['maxSim']); st['free'] += r['div']['free']; st['scenes'] += r['n']; st['lists'] += sum(1 for x in r['layouts'] if x == 'list')
                    check(tag + ' obeys the brief and the quality floor', not r['v'], r['v'])
                    check(tag + ' never fell back to a stock layout', all(x == 'free' or (x == 'list' and want['wantList']) for x in r['layouts']), r['layouts'])
                    check(tag + ' rendered frames differ (min Hamming %d of 144 bits)' % r['ham'], r['n'] < 2 or r['ham'] >= 8, r['ham'])
                    check(tag + ' every scene has visible content', r['ink'] >= 4, r['ink'])
                    if label == 'same-look' and model == 'lazy':
                        check(tag + ' NOT over-enforced: one consistent transition and palette were kept', r['div']['tx'] == 1 and r['div']['pal'] == 1, r['div'])
                    if label == 'wants-list' and model == 'lazy':
                        check(tag + ' a requested list is allowed (kept in at least one scene)', 'list' in r['layouts'], r['layouts'])
                    if label in ('no-lists+diff-tx', 'everything', 'chinese', 'spanish') and model == 'lazy':
                        check(tag + ' %d distinct transitions in %d scenes' % (r['div']['tx'], r['n']), r['div']['tx'] >= min(r['n'], 18), r['tx'])
        # ---------- 3. demos with a lazy plan (every concept identical) ----------
        for model in ('lazy', 'stubborn', 'textless'):
            for label, text, want in [b for b in BRIEFS if b[0] in ('no-lists+diff-tx', 'plain', 'everything')]:
                for N in (3, 5, 8):
                    tag = f'[demos/{model}/{label}] {N} concepts'
                    r = pg.evaluate('a => VT.demosOne(a[0], a[1], a[2])', [model, text, N])
                    save(f'demos-{model}-{label}-{N}', r.get('sheet'))
                    if not r.get('ok', True):
                        # no recovery: a weak model may fail the build, but only cleanly (an error message, nothing built)
                        check(tag + ' fails cleanly instead of faking a composition', bool(r.get('error')) and r.get('n', 0) == 0, r)
                        continue
                    check(tag + ' differ in look and structure, obey the brief', not r['v'], r['v'])
                    check(tag + ' rendered frames differ (min Hamming %d)' % r['ham'], r['ham'] >= 8, r['ham'])

        # ---------- 2b. meaning, fit and speed: models that speak the percent-box protocol, good and bad ----------
        MB = [b for b in BRIEFS if b[0] in ('no-lists+diff-tx', 'plain', 'chinese')]
        for model in ('boxed', 'placeholder', 'overflow', 'dupe', 'mixed', 'gibberish'):
            for label, text, want in MB:
                for dur, w, h in SIZES:
                    tag = f'[meaning/{model}/{label}] {dur}s {w}x{h}'
                    r = pg.evaluate('a => VT.runMeaning(a[0], a[1], a[2], a[3], a[4])', [model, text, dur, w, h])
                    if not r['ok']:
                        # no recovery: a bad model may fail the build, but only cleanly (code 'compose', nothing built); the good and the repeated-headline models must build
                        if model in ('overflow', 'placeholder', 'gibberish', 'mixed'): check(tag + ' either builds clean or fails cleanly with nothing built', r.get('code') == 'compose' and len(str(r.get('msg', ''))) > 10, r)
                        else: check(tag + ' builds', False, r)
                        continue
                    a = r['audit']
                    check(tag + ' no placeholder or gibberish copy reaches the output', a['ph'] == 0 and a['gib'] == 0, a)
                    check(tag + ' every text is inside the frame, nothing overlaps, nothing is unreadable', a['off'] == 0 and a['ovl'] == 0 and a['tiny'] == 0, a)
                    check(tag + ' every scene has a clear focal point', a['weak'] == 0, a)
                    check(tag + ' no two scenes share a headline', a['dup'] == 0, a['heads'])
                    check(tag + ' obeys the brief and the quality floor', not r['v'], r['v'])
                    check(tag + ' never fell back to a stock layout', all(x == 'free' or (x == 'list' and want['wantList']) for x in r['layouts']), r['layouts'])
                    if model in ('boxed',):
                        check(tag + ' uses the story plan words in at least 80%% of scenes (%d/%d)' % (a['planHit'], a['planN']), a['planN'] and a['planHit'] >= 0.8 * a['planN'], a)
                        check(tag + ' SPEED: one plan call + one compose call per scene, nothing more (%d calls for %d scenes)' % (r['calls'], r['n']), r['calls'] == r['n'] + 1, r['by'])
                    if model in ('placeholder', 'dupe', 'gibberish', 'mixed'):
                        need = {'mixed': 0.5, 'dupe': 1.0}.get(model, 1.0) * a['planN'] - (1 if model == 'dupe' else 0)   # dupe: the model's own EMBER may stand once, every repeat is repaired
                        check(tag + ' repaired from the story plan (%d/%d scenes carry the planned headline)' % (a['planHit'], a['planN']), a['planN'] and a['planHit'] >= need, a)
                        check(tag + ' SPEED: bad models cost at most 2 compose attempts per scene, no endless retries (%d calls)' % r['calls'], r['calls'] <= 1 + 2 * r['n'] + r['n'], r['by'])
        r = pg.evaluate('a => VT.runMeaning("down", a[0], a[1], a[2], a[3])', [BRIEFS[5][1], 18, 1920, 1080])
        check('[meaning/down] a model that is down for composition and copy fails cleanly instead of faking', (not r['ok']) and r.get('code') == 'compose', r)
        print('\nper model:', json.dumps(stats))
        check('every model composed freely; only requested list scenes are not free (no stock fallback)', all(s['free'] + s['lists'] == s['scenes'] for s in stats.values()), stats)

    # ---------- 4. through the real UI, with whatever model the server points at ----------
    ui_briefs = [BRIEFS[0], BRIEFS[4]] if not LIVE else [BRIEFS[0], BRIEFS[1], BRIEFS[5]]
    for label, text, want in ui_briefs:
        pg.click('#tabs button[data-t="d"]'); pg.fill('#q', text); pg.click('#seg button[data-n="5"]'); pg.click('#go')
        pg.wait_for_function("document.querySelector('#go').disabled===false", timeout=240000 if LIVE else 60000); pg.wait_for_timeout(500)
        r = pg.evaluate("""(a) => { const D = MS.state().D || []; const sc = D.map(d => ({ S: d.S, layout: 'free' })); const c = MP.constraints(a, true); const au = MP.audit(sc, c); return { n: sc.length, v: au.violations, ham: sc.length > 1 ? VT.minHamming(sc).min : 999 }; }""", text)
        check(f'UI demos [{label}]: 5 demos built', r['n'] == 5, r)
        check(f'UI demos [{label}]: obey the request, differ from each other', not r['v'], r['v'])
        check(f'UI demos [{label}]: rendered frames differ (min Hamming %d)' % r['ham'], r['ham'] >= 8, r['ham'])
        if SHOTS: pg.screenshot(path=f'{SHOTS}/ui-demos-{label}.png', full_page=True)
    for label, text, want in ui_briefs:
        pg.click('#tabs button[data-t="p"]'); pg.fill('#pq', text); pg.click('#pres button[data-r="fhd"]'); pg.fill('#pdc', '30')
        pg.click('#pgo'); pg.wait_for_selector('#pjexp', timeout=300000 if LIVE else 90000); pg.wait_for_timeout(800)
        r = pg.evaluate("""(a) => { const P = MS.state().P; const sc = P ? P.scenes : []; if (!sc.length) return { n: 0, v: ['no project scenes'], ham: 0 }; const c = MP.constraints(a, false); const au = MP.audit(sc, c); return { n: sc.length, v: au.violations, ham: sc.length > 1 ? VT.minHamming(sc).min : 999 }; }""", text)
        check(f'UI full motion graphic [{label}]: obeys the brief, differs scene to scene (%d scenes)' % r['n'], r['n'] > 1 and not r['v'], r)
        check(f'UI full motion graphic [{label}]: rendered frames differ (min Hamming %d)' % r['ham'], r['ham'] >= 8, r['ham'])
        if SHOTS: pg.screenshot(path=f'{SHOTS}/ui-project-{label}.png', full_page=True)
    check('no page errors', not errs, errs[:5])
    br.close()

f = [x for x in R if not x[1]]
print(f'\n{len(R) - len(f)}/{len(R)} passed')
if f: print('FAILED:\n' + '\n'.join(' - ' + x[0] for x in f[:40]))
sys.exit(1 if f else 0)
