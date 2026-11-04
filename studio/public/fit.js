/* Motion Studio: fit and meaning.
   The model keeps all of its creative freedom (concept, copy, which layers exist, where they sit, how big, how they move),
   but it no longer has to guess pixels. It places every layer in PERCENT boxes of the frame and this module solves the geometry:
   text is wrapped and sized to fit its box (never overflows, never silently shrinks), graphics are centred in theirs,
   type sizes follow one proportional scale, and entrances are staggered. A second gate checks MEANING, not only geometry:
   real copy, no placeholders or gibberish, a clear focal point, graphics that can say why they are there.
   A library of composition archetypes (also valid fallbacks that use the model's own words) gives every scene a distinct direction.
   Layers that carry pixel coordinates (x/y) pass through untouched, so older replies and Studio edits keep working. */
(function (g) {
'use strict';
var ME = g.ME;

/* ---------- type scale: fractions of the SHORT side of the frame ---------- */
var TIER = { fill: .5, giant: .30, xl: .20, l: .13, m: .08, s: .05, xs: .034 };
/* role -> defaults. lo = hard legibility floor, hi = size at which the role reads as intended (both x short side) */
var ROLE = {
  kicker:   { k: 'text', size: 'xs', c: 'ac', en: 'fade', at: .5, lo: .024, hi: .026, ls: 3, caps: true, n: 'Kicker', box: [6, 8, 60, 14] },
  headline: { k: 'text', size: 'xl', c: 'fg', en: 'rise', at: 1.5, lo: .06, hi: .09, n: 'Headline', box: [6, 24, 94, 66] },
  number:   { k: 'text', size: 'giant', c: 'fg', en: 'rise', at: 1, lo: .09, hi: .14, n: 'Number', box: [6, 16, 62, 62] },
  support:  { k: 'text', size: 's', c: 'mu', en: 'fade', at: 3.5, lo: .03, hi: .04, n: 'Support', box: [6, 70, 80, 84] },
  caption:  { k: 'text', size: 'xs', c: 'mu', en: 'fade', at: 4.5, lo: .022, hi: .026, n: 'Caption', box: [6, 91, 94, 96] },
  graphic:  { c: 'ac', en: 'pop', at: 1, n: 'Hero graphic', box: [60, 16, 94, 82] },
  accent:   { c: 'ac', en: 'pop', at: .5, n: 'Accent', box: [6, 66, 26, 67] },
  backdrop: { c: 'ac', o: .14, en: 'zoom', at: 0, n: 'Backdrop', bleed: true, box: [56, 4, 100, 100] }
};
var ALIAS = { hero: 'headline', title: 'headline', heading: 'headline', head: 'headline', main: 'headline', sub: 'support', subline: 'support', subtitle: 'support', body: 'support', secondary: 'support', description: 'support',
  label: 'kicker', eyebrow: 'kicker', tag: 'kicker', footer: 'caption', foot: 'caption', note: 'caption', cta: 'support', stat: 'number', figure: 'number', metric: 'number',
  icon: 'graphic', hero_graphic: 'graphic', herographic: 'graphic', image: 'graphic', illustration: 'graphic', visual: 'graphic', art: 'graphic', picture: 'graphic',
  decor: 'accent', decoration: 'accent', detail: 'accent', ornament: 'accent', rule: 'accent', line: 'accent', shape: 'accent', dot: 'accent', ring: 'accent',
  background: 'backdrop', bg: 'backdrop', panel: 'backdrop', texture: 'backdrop', field: 'backdrop' };
var CJK = /[\u3000-\u9fff\uac00-\ud7af\u3040-\u30ff\uff00-\uffef]/, CJK_G = /[\u3000-\u9fff\uac00-\ud7af\u3040-\u30ff]/g;
var DSLKEYS = ['box', 'role', 'size', 'va', 'why', 'bleed', 'stack', 's_', 'slot'];

/* ---------- text measuring (same font strings as the engine) ---------- */
var _cx = null;
function ctx2() { if (!_cx) _cx = document.createElement('canvas').getContext('2d'); return _cx; }
function fontCss(f, s) { var fam = ME.fontSafe(f), css = ME.FT[f] || (fam ? '700 {s}px "' + fam + '", Inter, sans-serif' : ME.FT.sans); return css.replace('{s}', s.toFixed(1)); }
function setFont(c, f, s, ls) { c.font = fontCss(f, s); if ('letterSpacing' in c) c.letterSpacing = ls + 'px'; }
function lspFor(e, s) { return e.ls != null ? +e.ls : (s <= 16 ? 2 : 0); }
/* greedy wrap of one paragraph; CJK text may break between any two characters */
function wrapPara(c, para, maxW) {
  para = String(para); if (!para) return [''];
  var cj = CJK.test(para), toks = cj ? para.split('') : para.split(/\s+/).filter(Boolean), lines = [], cur = '';
  toks.forEach(function (t) {
    var tryL = cur ? (cj ? cur + t : cur + ' ' + t) : t;
    if (!cur || c.measureText(tryL).width <= maxW) cur = tryL; else { lines.push(cur); cur = t; }
  });
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}
/* largest size in [sMin, sMax] at which txt, wrapped to bw, fits in bh. Returns {s, text (with \n), lines, ok, w, h} */
function fitText(S, e, txt, bw, bh, sMax, sMin) {
  var f = e.f || S.font, c = ctx2(), hard = String(txt).split('\n');
  function lay(s) {
    setFont(c, f, s, lspFor(e, s)); var out = [], w = 0;
    hard.forEach(function (p) { wrapPara(c, p, bw).forEach(function (l) { out.push(l); }); });
    out.forEach(function (l) { w = Math.max(w, c.measureText(l).width); });
    return { lines: out, w: w, h: out.length * s * 1.08 };
  }
  var s = Math.max(sMin, sMax), r = lay(s);
  for (var i = 0; i < 60; i++) {
    if (r.w <= bw * 1.005 && r.h <= bh + s * .1) break;
    if (s <= sMin + .01) break;
    s = Math.max(sMin, s * .95); r = lay(s);
  }
  return { s: s, text: r.lines.join('\n'), lines: r.lines.length, ok: r.w <= bw * 1.01 && r.h <= bh + s * .25, w: r.w, h: r.h };
}

/* ---------- boxes ---------- */
function parseBox(b) {
  if (typeof b === 'string') b = b.split(/[\s,;]+/).filter(Boolean).map(parseFloat);
  if (!Array.isArray(b) || b.length < 4) return null;
  b = b.slice(0, 4).map(function (v) { return +v; }); if (b.some(function (v) { return !isFinite(v); })) return null;
  if (b.every(function (v) { return v >= 0 && v <= 1.0001; }) && b[2] > b[0] && b[3] > b[1] && (b[2] <= 1 && b[3] <= 1) && b.some(function (v) { return v > 0 && v < 1; })) b = b.map(function (v) { return v * 100; });
  var l = Math.max(0, Math.min(b[0], b[2])), r = Math.min(100, Math.max(b[0], b[2])), t = Math.max(0, Math.min(b[1], b[3])), bt = Math.min(100, Math.max(b[1], b[3]));
  if (r - l < 1.5) r = Math.min(100, l + 1.5); if (bt - t < 1) bt = Math.min(100, t + 1);
  return [l, t, r, bt];
}
function roleOf(a) {
  var r = String(a.role || '').toLowerCase().replace(/[\s-]+/g, '_'); if (ROLE[r]) return r; if (ALIAS[r]) return ALIAS[r];
  var n = String(a.n || a.name || '').toLowerCase().replace(/[\s-]+/g, '_'); if (ROLE[n]) return n; if (ALIAS[n]) return ALIAS[n];
  return '';
}
function kindOf(a, role) {
  var k = String(a.k || a.type || a.kind || '').toLowerCase(); if (k) return k;
  if (a.code) return 'code'; if (a.ic || a.icon || a.path) return a.path && !a.ic && !a.icon ? 'icon' : 'icon'; if (a.sh || a.shape) return 'shape'; if (a.t != null || a.text != null) return 'text';
  var d = ROLE[role]; if (d && d.k) return d.k; return role === 'accent' ? 'rule' : role === 'backdrop' ? 'shape' : role === 'graphic' ? 'icon' : 'text';
}
function nth(list, i) { return list[((i % list.length) + list.length) % list.length]; }

/* ---------- resolve: DSL layers (percent boxes) -> engine layers (pixels) + meta aligned by index ---------- */
function resolve(S, adds, opt) {
  opt = opt || {}; var W = S.cw || 960, H = S.ch || 540, u = Math.min(W, H), out = [], meta = [], len = S.len || 7.4;
  var entranceWindow = Math.max(3, len);
  var maxAt = Math.max(0, Math.min((entranceWindow * .55 - .6) / .5, (entranceWindow * .75 - 1.3) / .5)), seed = +opt.seed || 0, idx = +opt.idx || 0, texts = [];
  (Array.isArray(adds) ? adds : []).forEach(function (raw, ai) {
    if (!raw || typeof raw !== 'object') return;
    var a = Object.assign({}, raw), role = roleOf(a), kind = kindOf(a, role), def = ROLE[role] || {}, box = parseBox(a.box);
    /* legacy / Studio-style layer: pixels given, nothing to solve */
    if (!box && (a.x != null || a.y != null)) { var pass = {}; Object.keys(a).forEach(function (k) { if (DSLKEYS.indexOf(k) < 0 && k !== 'why') pass[k] = a[k]; }); if (pass.k == null) pass.k = kind; out.push(pass); meta.push({ role: role || '', why: a.why || '', dsl: false }); return; }
    if (!box) box = (def.box || [10, 30, 90, 70]).slice();
    var L = {}; Object.keys(a).forEach(function (k) { if (DSLKEYS.indexOf(k) < 0 && ['text', 'size', 'name', 'type', 'kind'].indexOf(k) < 0) L[k] = a[k]; });
    var txtSrc = a.t != null ? a.t : a.text; L.k = kind; if (txtSrc != null) L.t = txtSrc;
    if (a.n || a.name) L.n = a.n || a.name; else if (def.n) L.n = def.n;
    if (L.c == null) L.c = def.c || (kind === 'text' ? 'fg' : 'ac'); if (L.en == null) L.en = def.en || (kind === 'text' ? 'rise' : 'pop');
    if (role === 'headline' && a.en == null) L.en = nth(['rise', 'zoom', 'blur', 'left', 'drop', 'flip'], seed + idx + ai);
    if (L.o == null && def.o != null) L.o = def.o;
    var at = L.at != null ? +L.at : (def.at != null ? def.at : .5 * ai); if (!isFinite(at)) at = 0; L.at = Math.max(0, Math.min(maxAt, Math.round(at * 2) / 2));
    var bleed = !!(a.bleed || def.bleed), m = bleed ? 0 : 3, bl = Math.max(m, box[0]), bt = Math.max(m, box[1]), br = Math.min(100 - m, box[2]), bb = Math.min(100 - m, box[3]);
    if (br - bl < 2) { bl = Math.max(m, br - 2); } if (bb - bt < 1.2) { bt = Math.max(m, bb - 1.2); }
    var px = { l: bl / 100 * W, t: bt / 100 * H, r: br / 100 * W, b: bb / 100 * H }, bw = px.r - px.l, bh = px.b - px.t, mt = { role: role, why: String(a.why || '').slice(0, 120), dsl: true, box: [bl, bt, br, bb] };
    if (kind === 'text') {
      var t = String(L.t == null ? '' : L.t).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim(); if (!t) return;
      if (def.caps && !opt.preserveCase && !CJK.test(t)) t = t.toUpperCase();
      var tier = a.size != null ? a.size : (a.s != null && isNaN(+a.s) ? a.s : def.size || 'm'), sMax = typeof tier === 'number' || (!isNaN(+tier) && +tier > 1) ? Math.min(+tier, 240) : (TIER[String(tier).toLowerCase()] || TIER.m) * u;
      if (!isFinite(sMax) || sMax <= 0) sMax = TIER.m * u; if (a.s != null && !isNaN(+a.s) && +a.s > 1 && a.size == null) sMax = Math.min(+a.s, 240);
      // A counter inside a chart can use its label box without inheriting a hero number's minimum.
      var lo = Math.max(10, (role === 'number' ? .04 : (def.lo || .03)) * u), probe = { f: L.f, ls: L.ls != null ? L.ls : (def.ls != null ? def.ls : undefined) }; if (probe.ls == null) delete probe.ls;
      var ft = fitText(S, probe, t, bw - 12, bh - 12, sMax, lo), tries = 0;
      // Honor a tight authored box before expanding into neighbouring labels.
      if (!ft.ok) {
        lo = Math.max(12, .023 * u);
        ft = fitText(S, probe, t, bw - 12, bh - 12, sMax, lo);
      }
      /* a box that is too small for its words grows towards the free space instead of crushing the text */
      while (!ft.ok && tries < 4) { tries++; var gy = Math.min(H * .06, (H - 2 * m / 100 * H - (px.b - px.t)) / 2); if (gy < 2 && tries > 1) break; px.t = Math.max(m / 100 * H, px.t - gy); px.b = Math.min(H - m / 100 * H, px.b + gy); bh = px.b - px.t; ft = fitText(S, probe, t, bw - 12, bh - 12, sMax, lo); }
      var al = String(L.al || a.al || (def.k === 'text' && role === 'kicker' ? 'l' : 'l')).toLowerCase(); al = { left: 'l', center: 'c', centre: 'c', right: 'r', l: 'l', c: 'c', r: 'r' }[al] || 'l';
      var va = String(a.va || 't').toLowerCase()[0], blockH = ft.lines * ft.s * 1.08, ty = va === 'm' ? px.t + (bh - blockH) / 2 : va === 'b' ? px.b - blockH - 8 : px.t + 2;
      L.t = ft.text; L.s = Math.round(ft.s * 10) / 10; L.al = al; L.x = Math.round((al === 'l' ? px.l + 6 : al === 'r' ? px.r - 6 : (px.l + px.r) / 2) * 10) / 10;
      L.y = Math.round(Math.max(ft.s + 2, Math.min(H - blockH - 6 + ft.s, ty + ft.s)) * 10) / 10; L.mw = Math.round(Math.max(60, Math.min(bw, W - 20)));
      if (probe.ls != null) L.ls = probe.ls; mt.fit = { s: L.s, ok: ft.ok, lines: ft.lines, max: Math.round(sMax) };
      texts.push({ L: L, mt: mt, px: px, blockH: blockH, ft: ft });
    } else if (kind === 'icon' || kind === 'code') {
      L.s = Math.round(Math.max(16, Math.min(bw, bh)) * 10) / 10; L.x = Math.round((px.l + px.r) / 2 * 10) / 10; L.y = Math.round((px.t + px.b) / 2 * 10) / 10;
      if (kind === 'code') { delete L.ic; } else if (L.path && L.ic) delete L.ic;
    } else if (kind === 'image') {
      L.w = Math.round(bw * 10) / 10; L.h = Math.round(bh * 10) / 10;
      L.x = Math.round((px.l + px.r) / 2 * 10) / 10; L.y = Math.round((px.t + px.b) / 2 * 10) / 10;
    } else if (kind === 'shape') {
      var sh = String(L.sh || a.shape || '').toLowerCase(); if (!sh) sh = role === 'backdrop' ? (bw / bh > 1.6 || bleed && bw / bh > 1.3 ? 'rect' : 'disc') : 'disc'; L.sh = sh;
      var bar = sh === 'rect' || sh === 'rrect' || sh === 'line'; L.w = Math.round((bar ? bw : Math.min(bw, bh)) * 10) / 10; L.h = Math.round((bar ? bh : Math.min(bw, bh)) * 10) / 10;
      if (sh === 'ring' && L.lw == null) L.lw = Math.max(2, Math.round(u * .008));
      L.x = Math.round((px.l + px.r) / 2 * 10) / 10; L.y = Math.round((px.t + px.b) / 2 * 10) / 10;
    } else if (kind === 'rule') {
      L.w = Math.round(Math.max(8, bw) * 10) / 10; L.h = Math.round(Math.max(2, Math.min(24, bh)) * 10) / 10; L.x = Math.round(px.l * 10) / 10; L.y = Math.round(px.t * 10) / 10; if (L.en === 'pop') L.en = 'fade';
    } else if (kind === 'dot') {
      L.r = Math.round(Math.max(3, Math.min(60, Math.min(bw, bh) / 2)) * 10) / 10; L.x = Math.round((px.l + px.r) / 2 * 10) / 10; L.y = Math.round((px.t + px.b) / 2 * 10) / 10;
    }
    if (mt.dsl) out.push(L), meta.push(mt);
  });
  /* text boxes that still collide are pushed apart (the later one moves down), never shrunk below the floor */
  var order = texts.slice().sort(function (p, q) { return p.L.y - q.L.y; });
  for (var i = 0; i < order.length; i++) for (var j = i + 1; j < order.length; j++) {
    var p = order[i], q = order[j]; if (p.L.rot || q.L.rot) continue;
    var px0 = p.L.al === 'l' ? p.L.x : p.L.al === 'r' ? p.L.x - p.ft.w : p.L.x - p.ft.w / 2, qx0 = q.L.al === 'l' ? q.L.x : q.L.al === 'r' ? q.L.x - q.ft.w : q.L.x - q.ft.w / 2;
    var ox = Math.min(px0 + p.ft.w, qx0 + q.ft.w) - Math.max(px0, qx0), pBot = p.L.y - p.L.s + p.blockH + 8, qTop = q.L.y - q.L.s;
    if (ox > 4 && qTop < pBot - 1) { var dy = pBot - qTop + 2; if (q.L.y + dy - q.L.s + q.blockH + 8 <= H - 6) q.L.y = Math.round((q.L.y + dy) * 10) / 10; }
  }
  return { adds: out, meta: meta };
}
/* the layers just applied are the last ones in S.els, in order: tag them with their role and "why" */
function attach(S, meta) {
  if (!meta || !meta.length) return; var off = S.els.length - meta.length;
  meta.forEach(function (m, i) { var e = S.els[off + i]; if (e) e._m = m; });
}

/* ---------- compositions: every direction is a valid fallback that uses the model's own words ---------- */
var T_ = function (slot, role, box, size, o) { return Object.assign({ s: slot, role: role, box: box, size: size }, o || {}); };
var A = {
  giant: { desc: 'a giant headline filling most of the frame, a tiny kicker above it, one short support line below',
    L: [T_('k', 'kicker', [6, 8, 60, 14], 'xs'), T_('h', 'headline', [6, 20, 94, 70], 'giant', { va: 'm', en: 'rise' }), T_('p', 'support', [6, 74, 72, 86], 's'), T_('c', 'caption', [6, 91, 94, 96], 'xs'), T_('g', 'graphic', [80, 5, 95, 26])],
    P: [T_('k', 'kicker', [8, 7, 92, 11], 'xs'), T_('h', 'headline', [8, 18, 92, 62], 'giant', { va: 'm' }), T_('p', 'support', [8, 66, 92, 80], 's'), T_('c', 'caption', [8, 93, 92, 97], 'xs'), T_('g', 'graphic', [64, 3, 92, 13])] },
  statement: { desc: 'a centred statement: one big headline in the middle, a small label above, a quiet line below, the picture on top',
    L: [T_('g', 'graphic', [41, 4, 59, 24]), T_('k', 'kicker', [20, 26, 80, 32], 'xs', { al: 'c' }), T_('h', 'headline', [10, 34, 90, 64], 'xl', { al: 'c', va: 'm' }), T_('p', 'support', [20, 68, 80, 80], 's', { al: 'c' }), T_('c', 'caption', [20, 90, 80, 95], 'xs', { al: 'c' })],
    P: [T_('g', 'graphic', [26, 6, 74, 30]), T_('k', 'kicker', [8, 33, 92, 37], 'xs', { al: 'c' }), T_('h', 'headline', [8, 40, 92, 68], 'xl', { al: 'c', va: 'm' }), T_('p', 'support', [10, 71, 90, 82], 's', { al: 'c' }), T_('c', 'caption', [8, 93, 92, 97], 'xs', { al: 'c' })] },
  split: { desc: 'a split frame: the words on one side, the hero picture on a tinted panel on the other',
    L: [T_('', 'backdrop', [54, 0, 100, 100], '', { k: 'shape', sh: 'rect', o: .12 }), T_('k', 'kicker', [6, 10, 48, 16], 'xs'), T_('h', 'headline', [6, 22, 52, 66], 'xl', { va: 'm' }), T_('p', 'support', [6, 70, 50, 82], 's'), T_('c', 'caption', [6, 91, 50, 96], 'xs'), T_('g', 'graphic', [60, 16, 94, 84])],
    P: [T_('', 'backdrop', [0, 0, 100, 42], '', { k: 'shape', sh: 'rect', o: .12 }), T_('g', 'graphic', [20, 5, 80, 38]), T_('k', 'kicker', [8, 46, 92, 50], 'xs'), T_('h', 'headline', [8, 52, 92, 77], 'xl', { va: 'm' }), T_('p', 'support', [8, 80, 92, 90], 's'), T_('c', 'caption', [8, 93, 92, 97], 'xs')] },
  card: { desc: 'a rounded card in the accent tint holding the words, the picture tucked into its corner',
    L: [T_('', 'backdrop', [8, 12, 92, 88], '', { k: 'shape', sh: 'rrect', o: .14 }), T_('k', 'kicker', [13, 18, 70, 24], 'xs'), T_('h', 'headline', [13, 28, 72, 62], 'xl', { va: 'm' }), T_('p', 'support', [13, 66, 72, 78], 's'), T_('c', 'caption', [13, 80, 72, 85], 'xs'), T_('g', 'graphic', [74, 20, 88, 52])],
    P: [T_('', 'backdrop', [6, 10, 94, 90], '', { k: 'shape', sh: 'rrect', o: .14 }), T_('g', 'graphic', [30, 14, 70, 32]), T_('k', 'kicker', [12, 36, 88, 40], 'xs'), T_('h', 'headline', [12, 42, 88, 68], 'xl', { va: 'm' }), T_('p', 'support', [12, 71, 88, 82], 's'), T_('c', 'caption', [12, 84, 88, 88], 'xs')] },
  data: { desc: 'one huge figure as the hero, with a rule, a short headline that explains it and a quiet line',
    L: [T_('k', 'kicker', [6, 8, 60, 14], 'xs'), T_('n', 'number', [6, 16, 94, 56], 'giant', { va: 'm', en: 'zoom' }), T_('', 'accent', [6, 60, 36, 61], '', { k: 'rule' }), T_('h', 'headline', [6, 64, 94, 78], 'l'), T_('p', 'support', [6, 80, 80, 88], 's'), T_('c', 'caption', [6, 92, 94, 96], 'xs'), T_('g', 'graphic', [80, 6, 95, 26])],
    P: [T_('k', 'kicker', [8, 7, 92, 11], 'xs'), T_('n', 'number', [8, 14, 92, 46], 'giant', { va: 'm', en: 'zoom' }), T_('', 'accent', [8, 49, 38, 50], '', { k: 'rule' }), T_('h', 'headline', [8, 53, 92, 72], 'l'), T_('p', 'support', [8, 75, 92, 88], 's'), T_('c', 'caption', [8, 93, 92, 97], 'xs'), T_('g', 'graphic', [66, 3, 92, 12])] },
  stack: { desc: 'left-aligned words stacked on an accent rule, the picture bottom right',
    L: [T_('k', 'kicker', [6, 8, 60, 14], 'xs'), T_('', 'accent', [6, 17, 24, 18], '', { k: 'rule' }), T_('h', 'headline', [6, 22, 68, 62], 'xl', { stack: true, va: 'm', en: 'left' }), T_('p', 'support', [6, 68, 58, 80], 's'), T_('c', 'caption', [6, 91, 58, 96], 'xs'), T_('g', 'graphic', [66, 38, 94, 90])],
    P: [T_('k', 'kicker', [8, 7, 92, 11], 'xs'), T_('', 'accent', [8, 14, 30, 15], '', { k: 'rule' }), T_('h', 'headline', [8, 18, 92, 50], 'xl', { stack: true, va: 'm', en: 'left' }), T_('p', 'support', [8, 53, 92, 64], 's'), T_('c', 'caption', [8, 93, 92, 97], 'xs'), T_('g', 'graphic', [22, 66, 78, 90])] },
  corner: { desc: 'a diagonal composition: right-aligned headline top right, the picture bottom left, support bottom right',
    L: [T_('k', 'kicker', [40, 8, 94, 13], 'xs', { al: 'r' }), T_('h', 'headline', [28, 16, 94, 52], 'xl', { al: 'r', va: 'm', en: 'right', rot: -3 }), T_('p', 'support', [44, 58, 94, 70], 's', { al: 'r' }), T_('c', 'caption', [44, 91, 94, 96], 'xs', { al: 'r' }), T_('g', 'graphic', [6, 46, 40, 92])],
    P: [T_('k', 'kicker', [8, 7, 92, 11], 'xs', { al: 'r' }), T_('h', 'headline', [8, 16, 92, 46], 'xl', { al: 'r', va: 'm', en: 'right' }), T_('p', 'support', [30, 49, 92, 60], 's', { al: 'r' }), T_('c', 'caption', [8, 93, 92, 97], 'xs', { al: 'r' }), T_('g', 'graphic', [8, 62, 60, 90])] },
  band: { desc: 'a full-width tinted band across the middle carrying a giant headline, the label and support line above and below it',
    L: [T_('', 'backdrop', [0, 34, 100, 66], '', { k: 'shape', sh: 'rect', o: .16 }), T_('k', 'kicker', [6, 24, 60, 30], 'xs'), T_('h', 'headline', [6, 37, 94, 63], 'giant', { va: 'm', en: 'blur' }), T_('p', 'support', [6, 70, 80, 80], 's'), T_('c', 'caption', [6, 91, 94, 96], 'xs'), T_('g', 'graphic', [82, 6, 95, 24])],
    P: [T_('', 'backdrop', [0, 32, 100, 58], '', { k: 'shape', sh: 'rect', o: .16 }), T_('k', 'kicker', [8, 24, 92, 29], 'xs'), T_('h', 'headline', [8, 34, 92, 56], 'giant', { va: 'm', en: 'blur' }), T_('p', 'support', [8, 63, 92, 76], 's'), T_('c', 'caption', [8, 93, 92, 97], 'xs'), T_('g', 'graphic', [62, 4, 92, 18])] }
};
var ARCH = ['giant', 'statement', 'split', 'card', 'data', 'stack', 'corner', 'band'];
var PREF = { hook: ['giant', 'corner', 'band'], context: ['split', 'statement', 'stack'], point: ['stack', 'split', 'card'], proof: ['data', 'card', 'split'], benefit: ['card', 'split', 'stack'], cta: ['statement', 'band', 'giant'], outro: ['statement', 'giant', 'band'] };
/* one direction per scene, all different from their neighbours; data only where the scene talks about a figure */
function assign(cs, seed) {
  var n = cs.length, used = {}, prev = '', out = [];
  cs.forEach(function (c, i) {
    var role = String(c.role || '').toLowerCase(), prefs = (PREF[role] || []).concat(ARCH), pick = null, wantData = /\d+(?:[.,]\d+)?\s*(?:%|×|x\b|k\b|m\b|\+|percent)|[$€£¥]\s*\d|\b\d{2,}\b/i.test(String(c.idea || '') + ' ' + String(c.headline || '') + ' ' + String(c.support || ''));
    if (wantData && role !== 'hook' && !used.data && prev !== 'data') pick = 'data';
    for (var k = 0; k < prefs.length && !pick; k++) { var p = prefs[(k + (k > 2 ? seed + i : 0)) % prefs.length]; if (p !== prev && !used[p] && !(p === 'data' && !wantData)) pick = p; }
    for (var k2 = 0; k2 < ARCH.length && !pick; k2++) { var p2 = ARCH[(seed + i + k2) % ARCH.length]; if (p2 !== prev && !(p2 === 'data' && !wantData)) pick = p2; }
    pick = pick || ARCH[(seed + i) % ARCH.length]; used[pick] = (used[pick] || 0) + 1; prev = pick;
    out.push({ arch: pick, mir: ((seed + i) % 2 === 1) });
  });
  return out;
}
function isPort(S) { return (S.cw || 960) / (S.ch || 540) < 1.25; }
function mirror(list) {
  return list.map(function (o) {
    var c = Object.assign({}, o); if (c.box) c.box = [100 - c.box[2], c.box[1], 100 - c.box[0], c.box[3]];
    if (c.al === 'l' || c.al == null && (c.s === 'h' || c.s === 'p' || c.s === 'k' || c.s === 'c' || c.s === 'n')) c.al = 'r'; else if (c.al === 'r') c.al = 'l';
    if (c.rot) c.rot = -c.rot; return c;
  });
}
/* builds DSL layers for an archetype. copy = {kicker, headline, support, caption, num, gr}. gr = raw graphic fields ({ic}|{path}|{code,...}).
   placeholder = true fills slots with "…" text (used to show the model an example). */
function layout(S, name, copy, opt) {
  opt = opt || {}; copy = copy || {}; var def = A[name] || A.giant, list = def[isPort(S) ? 'P' : 'L'].map(function (o) { return Object.assign({}, o); });
  if (opt.mir) list = mirror(list);
  var hasNum = !!String(copy.num || '').trim(), res = [], hasGr = !!(copy.gr || opt.placeholder);
  list.forEach(function (o) {
    var slot = o.s, L = Object.assign({}, o); delete L.s; delete L.stack;
    if (slot === 'n' && !hasNum && !opt.placeholder) return;
    if (slot === 'g') { if (!hasGr) return; if (copy.gr) Object.assign(L, copy.gr, { box: L.box, role: L.role }); else Object.assign(L, { k: 'icon', ic: 'star', why: 'the one object this scene is about' }); L.k = L.k || (L.code ? 'code' : 'icon'); }
    else if (slot) {
      var key = { k: 'kicker', h: 'headline', p: 'support', c: 'caption', n: 'num' }[slot], txt = opt.placeholder ? '…' : String(copy[key] == null ? '' : copy[key]).trim();
      if (!txt) return;
      if (o.stack) { var ws = txt.replace(/\s*\n\s*/g, ' ').split(/\s+/); if (ws.length > 1 && ws.length <= 4 && !CJK.test(txt)) txt = ws.join('\n'); }
      L.k = 'text'; L.t = txt;
    }
    res.push(L);
  });
  /* data archetype without a figure: the headline takes the hero slot */
  if (name === 'data' && !hasNum && !opt.placeholder) return layout(S, 'giant', copy, opt);
  return res;
}
/* compact example of a direction for the prompt: DSL layers with placeholder words */
function example(S, name, mir) {
  var L = layout(S, name, {}, { placeholder: true, mir: mir });
  return JSON.stringify(L.map(function (o) { var q = {}; ['role', 'k', 'sh', 'box', 'size', 'al', 'va', 'rot', 'o', 'ic', 'why'].forEach(function (k) { if (o[k] != null) q[k] = o[k]; }); if (o.t) q.t = o.t; return q; }));
}
/* pull the words and the hero graphic out of a composed scene so they can be re-placed in an archetype */
function copyOf(S) {
  var T = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); }), byRole = function (r) { return T.filter(function (e) { return e._m && e._m.role === r; })[0]; };
  var flat = function (e) { return e ? String(e.t).replace(/\s*\n\s*/g, ' ').trim() : ''; };
  var hero = byRole('headline') || T.slice().sort(function (a, b) { return b.s - a.s; })[0], rest = T.filter(function (e) { return e !== hero; }).sort(function (a, b) { return b.s - a.s; });
  var num = byRole('number'), kick = byRole('kicker'), sup = byRole('support'), cap = byRole('caption');
  if (!kick) kick = rest.filter(function (e) { return e.y < (hero ? hero.y : 1e9) && String(e.t).length <= 30; }).sort(function (a, b) { return a.s - b.s; })[0];
  if (!sup) sup = rest.filter(function (e) { return e !== kick && e !== num; })[0];
  if (!cap) cap = rest.filter(function (e) { return e !== kick && e !== sup && e !== num && e.y > (hero ? hero.y : 0); }).sort(function (a, b) { return a.s - b.s; })[0];
  var gr = null, ge = S.els.filter(function (e) { return e.k === 'icon' || e.k === 'code'; }).sort(function (a, b) { return (b.s || 0) - (a.s || 0); })[0];
  if (ge && ge.k === 'code' && !(ge._m && ge._m.why && String(ge._m.why).trim().split(/\s+/).length >= 2)) ge = null;
  if (ge) { gr = { k: ge.k, c: ge.c, why: ge._m && ge._m.why || '', n: ge.n }; if (ge.ic) gr.ic = ge.ic; if (ge.path) gr.path = ge.path; if (ge.k === 'code') gr.code = ge.code; if (ge.en === 'custom') { gr.en = 'custom'; gr.encode = ge.encode; } if (ge.lp) { gr.lp = ge.lp; if (ge.lpcode) gr.lpcode = ge.lpcode; } }
  return { kicker: flat(kick), headline: flat(num ? hero : hero), support: flat(sup), caption: flat(cap), num: num ? flat(num) : '', gr: gr };
}

/* ---------- the meaning gate ---------- */
var PLACE = /lorem|ipsum|\bplaceholder\s+(?:text|copy|headline|title|logo|graphic)\b|your (?:text|headline|title|brand|logo|tagline|message|copy)\b|(?:headline|title|subtitle|subhead|tagline|text|copy) (?:here|goes)|sample text|insert (?:text|headline|title)|click here|\btbd\b|\bxxx+\b|^\s*(?:placeholder|headline|title|subtitle|subline|label|hero|text|scene (?:\d+|title|name|headline|text)|main (?:title|headline)|beat \d+|item \d+|untitled|kicker|support|caption|number|footer)\s*$|标题|副标题|占位|示例文字|^[.…\s]+$/i;
var STOP = /^(the|a|an|and|or|of|to|for|in|on|with|your|our|is|are|be|it|its|this|that|you|we|at|by|from|as|about|into|one|all|more|new|make|made|video|scene|motion|graphic|brand|story|beat|show|shows|says|say)$/;
var KEYRUN = ['qwer', 'asdf', 'zxcv', 'hjkl', 'uiop', 'sdfg', 'dfgh', 'xcvb'], VOWEL = /[aeiouyàáâãäåæèéêëìíîïòóôõöøùúûüýœāēīōūаеёиоуыэюя]/i;
function realWord(w) {
  var orig = w; w = w.toLowerCase(); if (w.length > 24) return false; if (/(.)\1{3,}/.test(w)) return false; var rv = w.split('').reverse().join('');
  for (var i = 0; i < KEYRUN.length; i++) if (w.indexOf(KEYRUN[i]) > -1 || rv.indexOf(KEYRUN[i]) > -1) return false;
  if (!VOWEL.test(w)) return /^[A-Z0-9&.%$+-]{1,5}$/.test(orig) && w.length <= 5; if (/[bcdfghjklmnpqrstvwxz]{6,}/i.test(w)) return false; return true;
}
function toks(s) {
  s = String(s || '').toLowerCase(); var out = {}, lat = s.replace(CJK_G, ' ').match(/[a-z\u00c0-\u024f\u0400-\u04ff0-9]{3,}/g) || [];
  lat.forEach(function (w) { if (!STOP.test(w)) out[w.replace(/(ing|ed|es|s)$/, '')] = 1; });
  var cj = s.match(CJK_G) || []; for (var i = 0; i < cj.length - 1; i++) out[cj[i] + cj[i + 1]] = 1; if (cj.length === 1) out[cj[0]] = 1;
  return out;
}
function norm(t) { return String(t || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); }
function gibberish(t) { t = String(t || ''); var latin = (t.replace(CJK_G, ' ').match(/[A-Za-z\u00c0-\u024f\u0400-\u04ff]{3,}/g) || []); return latin.length >= 2 && latin.filter(realWord).length / latin.length < .6; }
/* ctx.others contains other headlines and ctx.required contains copy assigned to this scene. */
function meaning(S, ctx) {
  ctx = ctx || {}; var I = [], u = Math.min(S.cw || 960, S.ch || 540);
  var T = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); }), flat = function (e) { return String(e.t).replace(/\s*\n\s*/g, ' ').trim(); };
  var hero = T.filter(function (e) { return e._m && e._m.role === 'headline'; })[0] || T.slice().sort(function (a, b) { return b.s - a.s; })[0];
  T.forEach(function (e) {
    var t = flat(e);
    if (PLACE.test(t)) I.push({ code: 'placeholder', block: true, ids: [e.id], msg: '“' + t.slice(0, 30) + '” is placeholder copy: write the real words for this scene, specific to the brief' });
    else if (gibberish(t)) I.push({ code: 'gibberish', block: true, ids: [e.id], msg: '“' + t.slice(0, 30) + '” does not read as real words' });
  });
  var hlay = T.filter(function (e) { return e._m && e._m.role === 'headline'; })[0] || hero;
  if (hlay && ctx.others && ctx.others.length) {
    var hn = norm(flat(hlay)), required = (ctx.required || []).some(function (line) { return norm(line) === hn; });
    if (!required && hn.length > 3 && ctx.others.some(function (o) { return norm(o) === hn; })) I.push({ code: 'duplicate_headline', block: true, ids: [hlay.id], msg: 'the headline “' + flat(hlay).slice(0, 30) + '” is already used by another scene: each scene says something different' });
  }
  /* hierarchy and legibility, from what is really drawn (the engine silently shrinks text that is too wide) */
  var B = ME.measure(S);
  T.forEach(function (e) {
    var b = B[e.id]; if (!b) return;
    var role = e._m?.role || '', decorative = ['accent', 'backdrop'].includes(role);
    var required = (ctx.required || []).some(function (line) { return norm(line) === norm(flat(e)); });
    var n = String(e.t).split('\n').length, drawn = (b.h - 8) / (1.08 * n);
    var headline = role === 'headline' || (!role && e === hero);
    var lo = (headline ? .05 : decorative && !required ? .012 : .02) * u * (e.rot ? .9 : 1);
    if (drawn < lo * .98) I.push({ code: 'unreadable', block: true, ids: [e.id], msg: '“' + flat(e).slice(0, 24) + '” is drawn at only ' + Math.round(drawn) + ' px because it is wider than its space: shorten it or give it more room' });
    else if (drawn < e.s * .8 && e.s >= (hero ? hero.s : 0) * .9) I.push({ code: 'shrunk', block: false, ids: [e.id], msg: '“' + flat(e).slice(0, 24) + '” was shrunk to fit: give it more room' });
  });
  if (hero) {
    var gMax = Math.max.apply(null, [0].concat(S.els.filter(function (e) { return e.k === 'icon' || e.k === 'code'; }).map(function (e) { return e.s || 0; }))), others = T.filter(function (e) { return e !== hero; }), second = others.length ? Math.max.apply(null, others.map(function (e) { return e.s; })) : 0;
    var heroDrawn = (B[hero.id] ? (B[hero.id].h - 8) / (1.08 * String(hero.t).split('\n').length) : hero.s);
    if (heroDrawn < .075 * u && gMax < .3 * u) I.push({ code: 'weak_focus', block: true, ids: [hero.id], msg: 'nothing dominates the frame: make the headline much bigger (at least ' + Math.round(.09 * u) + ' px) or make a graphic the clear hero' });
    if (second && hero.s < second * 1.4 && heroDrawn < .2 * u && gMax < .3 * u) I.push({ code: 'flat_hierarchy', block: false, ids: [hero.id], msg: 'the headline is barely bigger than the secondary text: widen the size contrast' });
  }
  /* is the frame used? ink coverage of the rendered scene */
  var ph = ME.pixHash(S); if (ph && ph.length) { var cov = ph.reduce(function (a, b) { return a + b; }, 0) / ph.length; if (cov < .06) I.push({ code: 'empty', block: true, ids: [], msg: 'the frame is almost empty: use scale, a bigger headline or a graphic' }); }
  /* graphics must be able to say why they are there (only enforced when the model composed in boxes, because that is when it was asked to) */
  var dsl = S.els.some(function (e) { return e._m && e._m.dsl; });
  if (dsl) {
    var G = S.els.filter(function (e) { return (e.k === 'icon' || e.k === 'code') && !(e._m && e._m.role === 'backdrop') && !(e.o != null && e.o < .3); });
    var bare = G.filter(function (e) { var w = e._m && e._m.why ? String(e._m.why).trim().split(/\s+/).filter(Boolean).length : 0; return w < 2; });
    bare.forEach(function (e) { I.push({ code: 'unjustified_graphic', block: !!(e.k === 'code'), ids: [e.id], msg: (e.n || e.k) + ' has no "why": add a short reason it belongs to THIS scene, or remove it' }); });
    if (S.els.filter(function (e) { return e._m && e._m.role === 'accent'; }).length > 4) I.push({ code: 'decor_overload', block: false, ids: [], msg: 'too many decorative layers: keep at most four' });
  }
  /* does the copy talk about the brief? soft: it ranks candidates and shapes the repair note */
  var src = toks((ctx.brief || '') + ' ' + (ctx.idea || '') + ' ' + (ctx.name || '')), words = Object.keys(src), cp = toks(T.map(flat).join(' ')), cw = Object.keys(cp), hit = cw.filter(function (w) { return src[w]; }).length;
  var rel = cw.length ? Math.min(1, hit / Math.max(3, cw.length)) : 0;
  if (words.length >= 6 && cw.length >= 3 && hit === 0) I.push({ code: 'generic_copy', block: false, ids: [], msg: 'the words say nothing specific to the brief: use its real names, facts, numbers or promise' });
  return { issues: I, block: I.filter(function (x) { return x.block; }), rel: rel };
}

g.MF = { TIER: TIER, ROLE: ROLE, ARCH: ARCH, ARCH_DESC: function (n) { return (A[n] || A.giant).desc; }, parseBox: parseBox, fitText: fitText, resolve: resolve, attach: attach, assign: assign, layout: layout, example: example, copyOf: copyOf, meaning: meaning, realWord: realWord, isPort: isPort, placeholder: function (t) { return PLACE.test(String(t || '')); }, gibberish: gibberish };
})(window);
