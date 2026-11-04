/* Meaning, fit and speed tests (browser side). Loaded by run-variety-test.py after the variety library.
   These model personalities talk the NEW protocol: layers placed in percent boxes, a story plan from the director.
   The audit is deliberately independent of the code under test: it re-measures the finished scenes itself. */
(function () {
  var VT = window.VT, E = window.ME, MF = window.MF, P = window.MP;
  var FIX = ['#14111c', '#f3efe7', '#ff5a1f'];
  var HEADS = ['Wake up bolder', 'Slow roasted, fully alive', 'Three farms, one cup', 'Traceable to the hill', 'Taste the first sip', 'Join the morning crowd', 'Roasted fresh weekly', 'Brewed for your ritual', 'Pour it your way', 'Fuel the long day', 'Share the warm cup', 'Start tomorrow with Ember'];
  var SUPS = ['Ember turns a slow roast into a bold morning', 'Small batches, dark and deliberate', 'Every bean follows its farm to your door', 'Scan the bag, meet the grower', 'Notes of cocoa, smoke and orange peel', 'Thousands already start their day this way', 'Ordered Monday, roasted Tuesday', 'Espresso, filter or cold brew', 'Your grind, your ratio, your cup', 'Steady energy without the crash', 'A bag shared is a morning shared', 'Subscribe and never run out'];
  var CHEADS = ['醒来更大胆', '慢烘焙，满是生命力', '三座农场一杯咖啡', '每一颗都可追溯', '品味第一口', '加入清晨的人群', '每周新鲜烘焙', '为你的仪式冲泡', '随你喜欢的方式', '为漫长的一天充电', '分享温暖的一杯', '从Ember开始明天'];
  var CSUPS = ['Ember把慢烘变成大胆的清晨', '小批量，深度烘焙', '每颗豆子都从农场到你家', '扫码认识种植者', '可可、烟熏与橙皮的风味', '数千人这样开始一天', '周一下单，周二烘焙', '意式、手冲或冷萃', '你的研磨，你的比例', '稳定的能量不会骤降', '分享一袋就是分享一个清晨', '订阅，永不断货'];
  var CJK = /[\u3000-\u9fff]/;
  var N_ = function (p) { var m = p.match(/exactly (\d+) objects/); return m ? +m[1] : 3; };
  var frame = function (p) { var m = p.match(/FRAME: (\d+)x(\d+)/) || [0, 960, 540]; return [+m[1], +m[2]]; };
  var sceneNo = function (p) { var m = p.match(/"name":"Scene (\d+)"/); return m ? +m[1] - 1 : 0; };
  var planOf = function (p) {
    var m = p.match(/STORY PLAN FOR THIS SCENE[^{]*(\{.*\})/); if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  };
  var cjk = false; /* set per run: the brief's language decides the language of the plan */
  var heads = function () { return cjk ? CHEADS : HEADS; }, sups = function () { return cjk ? CSUPS : SUPS; };

  /* ---- the director that WRITES the story plan, as the new director prompt asks ---- */
  function dirPlan(p) {
    var n = N_(p), sc = [], H = heads(), S = sups();
    for (var i = 0; i < n; i++) sc.push({
      name: 'Scene ' + (i + 1), role: i === 0 ? 'hook' : i === n - 1 ? 'cta' : 'point', idea: 'beat ' + (i + 1) + ' of the story: ' + (cjk ? 'Ember coffee' : S[i % S.length]), headline: H[i % H.length], support: S[i % S.length],
      visual: i % 2 ? (cjk ? '一杯冒着热气的咖啡，因为这一幕讲的就是冲泡' : 'a steaming cup, because this scene is about the brew') : '', layout: 'free', len: 6,
      pal: P.genPal(i, 2), font: E.FONTS[i % E.FONTS.length], bgfx: E.BGFX[i % E.BGFX.length], tx: { name: E.TR[(i * 5) % E.TR.length] }
    });
    return { kind: 'motion', title: 'Ember launch', rules: [], style: { pal: FIX, font: 'sans', bgfx: 'none', tx: { name: 'iris' } }, scenes: sc };
  }

  /* ---- composers: they place layers in PERCENT boxes ---- */
  var L = function (role, k, box, o) { return Object.assign({ role: role, k: k, box: box }, o || {}); };
  var TX = function (role, t, box, o) { return L(role, 'text', box, Object.assign({ t: t }, o || {})); };
  /* six genuinely different good compositions that use the planned words */
  function good(p) {
    var i = sceneNo(p), pl = planOf(p) || {}, H = heads(), S = sups(), h = pl.headline || H[i % H.length], s = pl.support || S[i % S.length], v = i % 6;
    var A = [
      [L('accent', 'shape', [62, 6, 94, 40], { sh: 'ring', c: 'ac', o: .6 }), TX('headline', h, [6, 50, 94, 84], { size: 'giant', al: 'l', va: 'b', en: 'rise', at: 1 }), TX('support', s, [6, 86, 80, 95], { size: 's', al: 'l', at: 2.5 })],
      [TX('headline', h, [8, 10, 92, 38], { size: 'xl', al: 'c', va: 'm', en: 'zoom', at: .5 }), L('graphic', 'icon', [32, 42, 68, 82], { ic: 'cup', why: 'the steaming cup is the product', en: 'pop', at: 1.5 }), TX('support', s, [12, 86, 88, 95], { size: 's', al: 'c', at: 3 })],
      [L('backdrop', 'shape', [4, 15, 52, 85], { sh: 'disc', c: 'ac', o: .14, en: 'zoom', at: 0 }), TX('headline', h, [46, 28, 95, 62], { size: 'xl', al: 'r', va: 'm', en: 'left', at: 1 }), TX('support', s, [46, 66, 95, 80], { size: 's', al: 'r', at: 2.5 })],
      [L('accent', 'rule', [6, 15, 36, 17], { c: 'ac', at: .5 }), TX('headline', h, [6, 22, 94, 50], { size: 'xl', al: 'l', va: 't', en: 'blur', at: 1 }), L('graphic', 'icon', [62, 52, 92, 90], { ic: 'rocket', why: 'launch energy for the new roast', en: 'drop', at: 2 }), TX('support', s, [6, 56, 56, 70], { size: 's', al: 'l', at: 3 })],
      [TX('kicker', cjk ? '清晨来临' : 'ONE SIP AT A TIME', [10, 10, 90, 16], { al: 'c', at: .5 }), TX('headline', h, [4, 28, 96, 68], { size: 'giant', al: 'c', va: 'm', en: 'flip', at: 1 }), TX('support', s, [15, 76, 85, 86], { size: 's', al: 'c', at: 3 })],
      [TX('headline', h, [8, 34, 62, 68], { size: 'xl', al: 'l', va: 'm', en: 'type', at: 1 }), L('accent', 'shape', [68, 30, 92, 64], { sh: 'tri', c: 'ac', en: 'spin', at: 1 }), TX('support', s, [8, 72, 62, 84], { size: 's', al: 'l', at: 3 })]
    ];
    return { concept: 'composition ' + (v + 1) + ' of six', add: A[v] };
  }
  /* placeholder words in every text slot */
  function placeholder(p) {
    var i = sceneNo(p);
    return { concept: 'placeholder scene', add: [TX('kicker', 'Kicker', [6, 8, 60, 14]), TX('headline', ['Headline', 'Your Title Here', 'Lorem ipsum', 'Scene title'][i % 4], [6, 24, 94, 56], { size: 'xl', al: 'l' }), TX('support', 'Lorem ipsum dolor sit amet', [6, 60, 80, 72], { size: 's' })] };
  }
  /* one headline for every scene */
  function dupe(p) {
    var i = sceneNo(p), S = sups();
    return { concept: 'same again', add: [TX('headline', 'EMBER', [6, 30, 94, 60], { size: 'xl', al: 'l', va: 'm' }), TX('support', S[i % S.length], [6, 64, 80, 76], { size: 's' })] };
  }
  /* tiny boxes, huge words, boxes off the frame, boxes on top of each other */
  function overflow(p) {
    var i = sceneNo(p), pl = planOf(p) || {};
    return { concept: 'too much text, too little room', add: [TX('headline', 'A very very long headline that keeps going and going and never seems to end at all ' + (pl.headline || ''), [88, 90, 99, 96], { size: 'giant' }), TX('support', 'Another long supporting sentence that is much wider than the space it was given on the frame', [90, 92, 140, 99], { size: 'l' }), TX('caption', 'Overlapping footer', [88, 91, 99, 97])] };
  }
  /* nonsense words */
  function gibberish(p) {
    var i = sceneNo(p);
    return { concept: 'noise', add: [TX('headline', ['Qwxz vbnt prlk', 'Asdf jklm zxcv', 'Xzqv wrtp hgfd', 'Bnmk plqx rtzv'][i % 4], [6, 24, 94, 56], { size: 'xl', al: 'l' }), TX('support', 'Qwrt zxcv bnmk lpoi', [6, 60, 80, 72], { size: 's' })] };
  }
  var comp = { boxed: good, placeholder: placeholder, overflow: overflow, dupe: dupe, gibberish: gibberish, mixed: function (p) { var i = sceneNo(p) % 3; return i === 0 ? good(p) : i === 1 ? placeholder(p) : dupe(p); } };
  var content = function () { return { label: 'Kicker', hero: 'EMBER', sub: 'Slow roasted', foot: '', items: ['One', 'Two', 'Three', 'Four'], num: '7.4%', icons: [] }; };
  var stubs = {};
  Object.keys(comp).forEach(function (k) {
    stubs[k] = async function (p) {
      if (/showrunner/.test(p)) return dirPlan(p);
      if (/motion designer composing ONE scene/.test(p)) return comp[k](p);
      if (/Write the on-screen content/.test(p)) return content();
      return {};
    };
  });
  /* down: planning works, composing and writing copy both fail */
  stubs.down = async function (p) {
    if (/showrunner/.test(p)) return dirPlan(p);
    if (/motion designer composing ONE scene/.test(p) || /Write the on-screen content/.test(p)) throw new Error('boom');
    return {};
  };
  Object.keys(stubs).forEach(function (k) { VT.stubs[k] = stubs[k]; });
  VT.models = Object.keys(VT.stubs);

  /* ---- the audit: re-measures every finished scene without asking the code under test ---- */
  var PH = /lorem|ipsum|dolor sit|your (title|text|headline|words)|^headline$|^kicker$|^title$|^scene title$|placeholder|untitled|sample text|click to/i;
  function bad(t) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    if (PH.test(t)) return 'ph';
    var w = (t.replace(/[\u3000-\u9fff]/g, ' ').match(/[A-Za-z]{3,}/g) || []);
    if (w.length >= 2) {
      var nonsense = w.filter(function (x) { x = x.toLowerCase(); return !/[aeiouy]/.test(x) || /qw|zx|xz|qx|asdf|jkl|bnm|wrt|vbn|hgf|plq/.test(x); }).length;
      if (nonsense / w.length >= .5) return 'gib';
    }
    return '';
  }
  var nz = function (t) { return String(t || '').toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u3000-\u9fff]/g, ''); };
  function audit(scenes, plan) {
    var a = { ph: 0, gib: 0, off: 0, ovl: 0, tiny: 0, weak: 0, dup: 0, heads: [], planHit: 0, planN: 0 }, seen = {};
    scenes.forEach(function (sc, i) {
      var S = sc.S, W = S.cw || 960, H = S.ch || 540, u = Math.min(W, H), B = E.measure(S), T = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); });
      var hero = T.filter(function (e) { return e._m && e._m.role === 'headline'; })[0] || T.slice().sort(function (x, y) { return y.s - x.s; })[0], hl = hero ? String(hero.t).replace(/\s*\n\s*/g, ' ').trim() : '';
      a.heads.push(hl);
      T.forEach(function (e) {
        var r = bad(e.t); if (r === 'ph') a.ph++; if (r === 'gib') a.gib++;
        var b = B[e.id]; if (!b) return;
        if (b.x < -3 || b.y < -3 || b.x + b.w > W + 3 || b.y + b.h > H + 3) a.off++;
        var n = String(e.t).split('\n').length, drawn = (b.h - 8) / (1.08 * n); if (drawn < .016 * u) a.tiny++;
      });
      for (var x = 0; x < T.length; x++) for (var y = x + 1; y < T.length; y++) {
        var p = B[T[x].id], q = B[T[y].id]; if (!p || !q || T[x].rot || T[y].rot) continue;
        var w = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), h = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
        if (w > 0 && h > 0 && w * h > .08 * Math.min(p.w * p.h, q.w * q.h)) a.ovl++;
      }
      var gMax = Math.max.apply(null, [0].concat(S.els.filter(function (e) { return e.k === 'icon' || e.k === 'code'; }).map(function (e) { return e.s || 0; })));
      var drawnH = hero && B[hero.id] ? (B[hero.id].h - 8) / (1.08 * String(hero.t).split('\n').length) : 0;
      if (!hero || (drawnH < .07 * u && gMax < .28 * u)) a.weak++;
      var k = nz(hl); if (k.length > 3) { if (seen[k]) a.dup++; seen[k] = 1; }
      if (plan && plan[i]) { a.planN++; if (k && k === nz(plan[i])) a.planHit++; }
    });
    return a;
  }

  /* ---- one full build with a model personality, counting every model call by kind ---- */
  async function runMeaning(model, brief, dur, w, h) {
    cjk = CJK.test(brief);
    var real = window.MS.LLM.json, by = {}, calls = 0, base = VT.stubs[model];
    window.MS.LLM.json = async function (p, o) {
      var lab = /showrunner/.test(p) ? 'plan' : /motion designer composing ONE scene/.test(p) ? 'compose' : /Write the on-screen content/.test(p) ? 'copy' : 'other';
      by[lab] = (by[lab] || 0) + 1; calls++; return base(p, o);
    };
    var r; try { r = await P.generate({ brief: brief, dur: dur, w: w, h: h }, {}); } catch (e) { return { ok: false, threw: String(e && e.message || e), calls: calls, by: by }; } finally { window.MS.LLM.json = real; }
    if (!r.ok) return { ok: false, code: r.code, msg: String(r.message).slice(0, 200), calls: calls, by: by };
    var cons = P.constraints(brief), n = r.P.scenes.length, H = heads(), plan = []; for (var i = 0; i < n; i++) plan.push(H[i % H.length]);
    var v = P.audit(r.P.scenes, cons).violations, au = audit(r.P.scenes, plan);
    return { ok: true, n: n, audit: au, v: v, layouts: r.P.scenes.map(function (s) { return s.layout; }), calls: calls, by: by, notes: r.notes.length, notesText: r.notes };
  }
  VT.runMeaning = runMeaning; VT.audit = audit; VT.badCopy = bad;
})();
