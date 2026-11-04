/* Motion Studio, full motion graphics: everything that is not UI.
   Brief gate, scene planning, generation (director + per-scene writer), saved demos, timeline maths, video export.
   The Studio itself (app.js) edits one scene of a project exactly like it edits a demo. */
(function () {
'use strict';
var ME = window.ME, MF = window.MF;

/* ---------------- options offered in the UI ---------------- */
var RES = [
  { id: 'fhd', w: 1920, h: 1080, label: 'Full HD', note: '16:9 · YouTube, web' },
  { id: 'hd', w: 1280, h: 720, label: 'HD', note: '16:9 · quick to export' },
  { id: 'uhd', w: 3840, h: 2160, label: '4K', note: '16:9 · highest quality' },
  { id: 'vert', w: 1080, h: 1920, label: 'Vertical', note: '9:16 · Reels, TikTok, Shorts' },
  { id: 'sq', w: 1080, h: 1080, label: 'Square', note: '1:1 · Instagram, LinkedIn' },
  { id: 'port', w: 1080, h: 1350, label: 'Portrait', note: '4:5 · Instagram feed' },
  { id: 'ultra', w: 2560, h: 1080, label: 'Ultrawide', note: '21:9 · cinematic' }
];
var DURS = [10, 15, 30, 60, 120];
var LIM = { minDur: 3, maxDur: 600, minScene: 3, maxScene: 30, maxScenes: 24, minPx: 160, maxPx: 7680 };

function clampDur(d) { d = +d; if (!isFinite(d)) return null; if (d < LIM.minDur || d > LIM.maxDur) return null; return Math.round(d * 10) / 10; }
function clampRes(w, h) { w = Math.round(+w); h = Math.round(+h); if (!isFinite(w) || !isFinite(h) || w < LIM.minPx || h < LIM.minPx || w > LIM.maxPx || h > LIM.maxPx) return null; return [w, h]; }
/* roughly 6 s per scene, never fewer than the 30 s scene cap allows, never more than the 3 s floor allows */
function planScenes(dur) {
  var n = Math.round(dur / 6); n = Math.min(n, LIM.maxScenes); n = Math.max(n, Math.ceil(dur / LIM.maxScene)); n = Math.min(n, Math.max(1, Math.floor(dur / LIM.minScene)));
  return Math.max(1, n);
}
/* Use explicit shot ranges only when they describe the entire selected timeline. */
function timedShots(brief, duration) {
  var stamp = '(\\d+(?::\\d{2})?(?:\\.\\d+)?)';
  var range = new RegExp('^\\s*(?:[-*]\\s+|\\d+[.)]\\s+)?(?:\\*\\*)?' + stamp +
    '\\s*(?:s|sec(?:onds?)?)?\\s*[-–—]\\s*' + stamp + '\\s*(?:s|sec(?:onds?)?)?\\s*[:–—]', 'i');
  function seconds(value) {
    var parts = value.split(':').map(Number);
    return Math.round((parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0]) * 100);
  }
  var shots = [], end = 0;
  for (var line of brief.split(/\r?\n/)) {
    var match = line.match(range);
    if (!match) continue;
    var start = seconds(match[1]), stop = seconds(match[2]), length = stop - start;
    if (start !== end || length < 150 || length > LIM.maxScene * 100) return [];
    shots.push(length / 100);
    end = stop;
  }
  return shots.length >= 2 && shots.length <= LIM.maxScenes && end === Math.round(duration * 100) ? shots : [];
}
/* scene lengths that add up to exactly `dur`, each inside [3, 30], one decimal */
function normalizeLens(raw, dur, n) {
  var L = [], i, sum = function (a) { return a.reduce(function (x, y) { return x + y; }, 0); }, lo = LIM.minScene, hi = LIM.maxScene;
  for (i = 0; i < n; i++) { var v = raw && +raw[i]; L.push(isFinite(v) && v > 0 ? v : dur / n); }
  for (var it = 0; it < 14; it++) {
    var k = dur / sum(L); L = L.map(function (x) { return Math.max(lo, Math.min(hi, x * k)); });
    if (Math.abs(sum(L) - dur) < .005) break;
  }
  L = L.map(function (x) { return Math.round(x * 10) / 10; });
  var diff = Math.round((dur - sum(L)) * 10), step = diff > 0 ? 1 : -1, guard = 0;
  while (diff !== 0 && guard++ < 20000) {
    var moved = false;
    for (i = n - 1; i >= 0 && diff !== 0; i--) { var nv = Math.round((L[i] + step / 10) * 10) / 10; if (nv >= lo && nv <= hi) { L[i] = nv; diff -= step; moved = true; } }
    if (!moved) break;
  }
  return L;
}

/* ---------------- brief gate: runs before any model call ---------------- */
var CJKRE = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g;
var KEYRUN = ['qwer', 'asdf', 'zxcv', 'sdfg', 'dfgh', 'fghj', 'ghjk', 'hjkl', 'xcvb', 'cvbn', 'vbnm', 'rtyu', 'tyui', 'yuio', 'uiop'];
var VOWEL = /[aeiouyàáâãäåèéêëìíîïòóôõöùúûüæœаеиоуыэюяё]/i;
function looksLikeWord(w) {
  w = w.toLowerCase();
  if (w.length > 24) return false;
  if (/(.)\1{3,}/.test(w)) return false;
  var rv = w.split('').reverse().join('');
  for (var i = 0; i < KEYRUN.length; i++) if (w.indexOf(KEYRUN[i]) > -1 || rv.indexOf(KEYRUN[i]) > -1) return false;
  if (!VOWEL.test(w)) return false;
  if (/[bcdfghjklmnpqrstvwxz]{6,}/i.test(w)) return false;
  return true;
}
var EXAMPLE = ' For example: “A 30-second launch video for a coffee brand called Ember: warm, bold, with the words Slow roasted.”';
function briefCheck(text) {
  var t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!t) return { ok: false, code: 'empty', message: '<b>Please describe the motion graphic first.</b> Tell me what it is for (a brand, product, event or topic), the mood or style, and any words you want on screen.' + EXAMPLE };
  var cjk = (t.match(CJKRE) || []).length, latin = t.replace(CJKRE, ' ');
  var tokens = latin.match(/[A-Za-z\u00C0-\u024F\u0400-\u04FF]+/g) || [];
  var units = tokens.filter(function (w) { return w.length >= 2 || /^[aAiI]$/.test(w); }).length + Math.floor(cjk / 2);
  var need = '<b>That is too little to build a full motion graphic from.</b> Please give me more information: what it is for (a brand, product, event or topic), the mood or style, and any words you want shown.' + EXAMPLE;
  if (units < 4) return { ok: false, code: 'short', message: need };
  var w3 = tokens.filter(function (w) { return w.length >= 3; });
  if (w3.length >= 2) {
    var real = w3.filter(looksLikeWord).length;
    if (real / w3.length < .6) return { ok: false, code: 'gibberish', message: '<b>I could not find a real description in that.</b> It looks like random characters. Please describe in a sentence or two what the motion graphic is about, who it is for and how it should feel.' + EXAMPLE };
  }
  var uniq = {}; tokens.forEach(function (w) { if (w.length >= 2) uniq[w.toLowerCase()] = 1; });
  var cj = {}; (t.match(CJKRE) || []).forEach(function (c) { cj[c] = 1; });
  if (Object.keys(uniq).length + Math.floor(Object.keys(cj).length / 2) < 3) return { ok: false, code: 'repetitive', message: need };
  return { ok: true, code: 'ok', units: units };
}

/* ---------------- saved demos (browser storage, with an in-memory fallback) ---------------- */
var SKEY = 'ms.demos.v1', MEM = [], persistent = true;
function readAll() {
  try { var a = JSON.parse(localStorage.getItem(SKEY) || '[]'); return Array.isArray(a) ? a.filter(function (e) { return e && e.id && e.S && e.S.els && e.S.pal; }) : []; }
  catch (e) { persistent = false; return MEM.slice(); }
}
function writeAll(a) { try { localStorage.setItem(SKEY, JSON.stringify(a)); persistent = true; return null; } catch (e) { if (e && (e.name === 'QuotaExceededError' || e.code === 22)) return 'Browser storage is full. Delete some saved demos and try again.'; persistent = false; MEM = a.slice(); return null; } }
function uid() { return 'd' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }
var store = {
  KEY: SKEY,
  list: readAll,
  get: function (id) { return readAll().filter(function (e) { return e.id === id; })[0] || null; },
  /* entry: {id?, name, idea, S}. Same id = update in place. Returns {ok, id, updated} or {ok:false, error} */
  save: function (entry) {
    if (!entry || !entry.S || !entry.S.els) return { ok: false, error: 'Nothing to save.' };
    var a = readAll(), snap = ME.cloneS(entry.S); snap.cw = snap.cw || 960; snap.ch = snap.ch || 540;
    var rec = { id: entry.id || uid(), name: String(entry.name || 'Untitled').slice(0, 80), idea: String(entry.idea || '').slice(0, 300), at: Date.now(), S: snap };
    var i = a.map(function (e) { return e.id; }).indexOf(rec.id), updated = i > -1;
    if (updated) a[i] = rec; else a.unshift(rec);
    a = a.slice(0, 40);
    var err = writeAll(a); if (err) return { ok: false, error: err };
    return { ok: true, id: rec.id, updated: updated };
  },
  remove: function (id) { var a = readAll(), n = a.length; a = a.filter(function (e) { return e.id !== id; }); if (a.length === n) return false; writeAll(a); return true; },
  clear: function () { writeAll([]); },
  isPersistent: function () { return persistent; }
};

/* ---------------- timeline maths ---------------- */
function sceneLen(d) { return (d.S && d.S.len) || 7.4; }
function total(P) { return Math.round(P.scenes.reduce(function (a, d) { return a + sceneLen(d); }, 0) * 100) / 100; }
function locate(P, t) {
  var acc = 0, last = P.scenes.length - 1;
  for (var i = 0; i <= last; i++) { var L = sceneLen(P.scenes[i]); if (t < acc + L || i === last) return { i: i, t: Math.max(0, Math.min(L, t - acc)), start: acc, len: L }; acc += L; }
  return { i: 0, t: 0, start: 0, len: sceneLen(P.scenes[0]) };
}
/* Both halves of a cut use the next scene's artwork and colours. */
function paintTimeline(cv, P, t, opts, loc) {
  loc = loc || locate(P, t);
  var S = P.scenes[loc.i].S;
  if (!P.cutFlow) return ME.paint(cv, S, loc.t, opts);
  var before = P.scenes[loc.i - 1], after = P.scenes[loc.i + 1];
  var windowFor = function (incoming, outgoing) {
    return Math.min(ME.txWindow(incoming), (incoming.len || 7.4) * .35, outgoing ? sceneLen(outgoing) * .35 : Infinity);
  };
  var inn = windowFor(S, before), out = after ? windowFor(after.S, P.scenes[loc.i]) : 0, cut = null;
  if (loc.t < inn) cut = { S: S, u: 1 - ME.io(ME.cl(loc.t / inn)), d: -1 };
  else if (out && loc.t > loc.len - out) cut = { S: after.S, u: ME.io(ME.cl((loc.t - loc.len + out) / out)), d: -1 };
  else if (!after && S.tx && S.tx.text2 && S.tx.where !== 'open' && loc.t >= loc.len - ME.txWindow(S)) return ME.paint(cv, S, loc.t, opts);
  if (cut && cut.S.tx.where !== 'close') cut.txt = cut.S.tx.text;
  // Spend the layer entrance padding under the reveal and keep the scene's end time.
  var contentTime = loc.t + Math.min(.6, inn) * (1 - loc.t / loc.len);
  return ME.paint(cv, S, contentTime, Object.assign({}, opts, { noTransition: true, cut: cut }));
}

/* ---------------- what the brief explicitly demands: enforced in code, never left to the model alone ---------------- */
var NEG = "(?:no|not|never|without|avoid|skip|zero|don'?t|do\\s+not|dont|stop|free\\s+of)";
var DIFF = '(?:different|differing|varied|various|varying|distinct|unique|separate|diverse|own|another|alternat\\w+|mix(?:ed)? of|multiple|several|every|each|vary|variety of)';
function constraints(text, alt) {
  text = String(text == null ? '' : text).replace(/\btranstion(s?)\b/gi, 'transition$1');
  var t = text.toLowerCase().replace(/[\u2018\u2019`]/g, "'").replace(/[\u2010-\u2015]/g, '-'), c = { noList: false, wantList: false, varyTx: false, varyPal: false, varyFont: false, varyBg: false, txNamed: [], txCustom: '', txHandoff: false, bgCustom: '', rules: [] };
  if (new RegExp('\\b' + NEG + '\\b[^.;!?\\n]{0,24}\\b(?:lists?|bullets?|bulleted|bullet[- ]?points?|checklists?|numbered|enumerat\\w*)\\b').test(t) || /\blist[- ]?free\b|\bnot (?:a|any) list/.test(t)) c.noList = true;
  var ML = {
    noList: [/(?:不要|别|不用|避免|无需|禁止|不能|不许|不可|没有|无).{0,6}(?:列表|清单|要点|条目|项目符号|罗列)/, /\b(?:sin|nunca|evita\w*)\b[^.;!?\n]{0,24}\b(?:listas?|vi[ñn]etas)\b/, /(?:sans|pas de|jamais|[ée]vit\w*)\s[^.;!?\n]{0,24}\b(?:listes?|puces)\b/, /\b(?:keine?n?|ohne|nie|vermeide\w*)\b[^.;!?\n]{0,24}\b(?:listen?|aufz[äa]hlung\w*|stichpunkte?)\b/],
    varyTx: [/(?:不同|各异|各自|每个|每一|不一样).{0,8}(?:转场|过渡|切换)|(?:转场|过渡|切换).{0,8}(?:不同|各异|不一样|变化)/, /\b(?:diferentes?|distint[oa]s?|variad[oa]s?|cada)\b[^.;!?\n]{0,40}\btransici[oó]n|\btransici[oó]n(?:es)?\s(?:diferentes?|distint[oa]s?|variad[oa]s?)\b|\btransici[oó]n(?:es)?\b[^.;!?\n]{0,30}\b(?:cada|distint[oa]s?|diferentes?)\s+(?:escena|clip|toma)/, /(?:diff[ée]rent\w*|chaque|vari[ée]e?s?)\s[^.;!?\n]{0,40}\btransitions?|\btransitions?\s(?:diff[ée]rent\w*|vari[ée]e?s?)\b|\btransitions?\b[^.;!?\n]{0,30}\b(?:chaque|diff[ée]rent\w*)\s+sc[èe]ne/, /\b(?:verschieden\w*|unterschiedlich\w*|jede\w*)\b[^.;!?\n]{0,40}(?:^|[^a-z])[üu]berg[äa]nge?\b|(?:^|[^a-z])[üu]berg[äa]nge?\b[^.;!?\n]{0,30}\b(?:jede\w*|verschieden\w*|unterschiedlich\w*)/],
    varyPal: [/(?:不同|各异|各自|每个|不一样).{0,8}(?:配色|颜色|色彩|色调)|(?:配色|颜色|色彩).{0,6}(?:不同|不一样|变化)/],
    varyFont: [/(?:不同|各异|各自|每个|不一样).{0,8}字体|字体.{0,6}(?:不同|不一样|变化)/],
    varyBg: [/(?:不同|各异|各自|每个|不一样).{0,8}背景|背景.{0,6}(?:不同|不一样|变化)/],
    sameTx: [/(?:相同|统一|一致|同一个|一样).{0,6}(?:转场|过渡)/]
  }, ml = function (k) { return ML[k].some(function (r) { return r.test(t); }); };
  if (ml('noList')) c.noList = true;
  c.wantList = !c.noList && /\b(?:lists?|bullets?|bulleted|bullet[- ]?points?|checklists?|numbered)\b|列表|清单|要点/.test(t);
  var near = function (what) { return new RegExp('\\b' + DIFF + '\\b[^.;!?\\n]{0,45}\\b(?:' + what + ')\\b').test(t) || new RegExp('\\b(?:' + what + ')\\b[^.;!?\\n]{0,45}\\b(?:differ\\w*|vary|varies|varied|change|changes|switch\\w*|alternat\\w*|different|each|every|per scene|between scenes)\\b').test(t); };
  var same = function (what) { return new RegExp('\\b(?:same|consistent|identical|uniform|single|one)\\s+(?:\\w+\\s+){0,2}(?:' + what + ')\\b').test(t); };
  c.varyTx = /\b(?:do not|don't|never|no)\s+repeat\w*\b[^.;!?\n]{0,35}\btransitions?\b/.test(t) ||
    ((near('transitions?') || ml('varyTx')) && !same('transitions?') && !ml('sameTx'));
  c.varyPal = (near('colou?rs?|colou?r schemes?|palettes?|themes?') || ml('varyPal')) && !same('colou?rs?|palettes?|colou?r schemes?');
  c.varyFont = (near('fonts?|typefaces?|typography') || ml('varyFont')) && !same('fonts?|typefaces?');
  c.varyBg = (near('backgrounds?') || ml('varyBg')) && !same('backgrounds?');
  if (alt) { /* demos are alternatives: each one gets its own look unless the text asks for a shared one */
    if (!same('transitions?') && !/transition/.test(t)) c.varyTx = true;
    if (!same('colou?rs?|palettes?|colou?r schemes?')) c.varyPal = true;
    if (!same('fonts?|typefaces?')) c.varyFont = true;
    if (!same('backgrounds?')) c.varyBg = true;
  }
  ME.TR.forEach(function (n) {
    if (new RegExp('\\b' + n + '\\s+transition\\b|\\btransition\\s*[:=]\\s*' + n + '\\b').test(t)) c.txNamed.push(n);
  });
  if (c.noList) c.rules.push('NO lists of any kind: no bullet points, no numbered items, no stacked rows of short parallel phrases, no checklist look. Express ideas with composition, scale, icons and motion instead.');
  if (c.varyTx) c.rules.push('Every scene has its OWN transition, all different from each other.');
  if (c.varyPal) c.rules.push('Every scene has its OWN palette (different background and accent).');
  if (c.varyFont) c.rules.push('Every scene uses a DIFFERENT font.');
  if (c.varyBg) c.rules.push('Every scene has a DIFFERENT background effect.');
  if (/\bcustom\b[^.;!?]{0,60}\btransitions?\b|\btransitions?\b[^.;!?]{0,40}\bcustom\b|\binvent\s+(?:a\s+)?(?:scene\s+)?transition|\btransitions?\b[^.;!?]{0,40}\bnot\s+(?:a\s+)?(?:preset|stock|default|standard)|\bnot\s+(?:a\s+)?(?:preset|stock|default|standard)\b[^.;!?]{0,30}\btransitions?\b|\bunique\s+(?:scene\s+)?transition|\bcreate\s+(?:a\s+)?(?:new\s+)?transition/i.test(t)) {
    var parts = String(text == null ? '' : text).split(/[.!?]\s+/), pick = '';
    for (var pi = 0; pi < parts.length; pi++) if (/transition/i.test(parts[pi])) { pick = parts[pi].trim(); break; }
    c.txCustom = (pick || String(text || '')).slice(0, 700);
    c.txNamed = [];
    c.rules.push('The brief asks for a CUSTOM transition: ' + c.txCustom + ' — invent it, do not use a preset.');
  }
  // An ordinary match cut can be a hard cut. Match-move and occlusion requests call for a visible handoff.
  var handoff = /\b(?:match[- ]moves?|motion[- ]matched|object[- ]driven|occlusion[- ]based)\s+(?:scene[- ]to[- ]scene\s+)?transitions?\b/g;
  var negatedHandoff = new RegExp('\\b' + NEG + '\\s+(?:(?:use|using|add|any|a|the|seamless|animated)\\s+)*$');
  c.txHandoff = !c.txNamed.length && Array.from(t.matchAll(handoff)).some(function (match) {
    return !negatedHandoff.test(t.slice(Math.max(0, match.index - 80), match.index));
  });
  if (/\bcustom\b[^.;!?]{0,60}\bbackgrounds?\b|\bbackgrounds?\b[^.;!?]{0,40}\bcustom\b|\binvent\s+(?:an?\s+)?background|\bunique\s+background|\bcreate\s+(?:an?\s+)?(?:new\s+)?background|\bbackgrounds?\b[^.;!?]{0,40}\bnot\s+(?:a\s+)?(?:preset|stock|default|standard)|\bnot\s+(?:a\s+)?(?:preset|stock|default|standard)\b[^.;!?]{0,30}\bbackgrounds?/i.test(t)) {
    var bparts = String(text == null ? '' : text).split(/[.!?]\s+/), bpick = '';
    for (var bpi = 0; bpi < bparts.length; bpi++) if (/background/i.test(bparts[bpi])) { bpick = bparts[bpi].trim(); break; }
    c.bgCustom = (bpick || String(text || '')).slice(0, 700);
    c.rules.push('The brief asks for a CUSTOM background: ' + c.bgCustom + ' — invent it, do not use a preset.');
  }
  if (c.txNamed.length) c.rules.push('The brief names these transitions, so each must be used at least once: ' + c.txNamed.join(', ') + '.');
  return c;
}
function hsl2hex(h, s, l) { s /= 100; l /= 100; var k = function (n) { return (n + h / 30) % 12; }, a = s * Math.min(l, 1 - l), f = function (n) { var v = l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return ('0' + Math.round(v * 255).toString(16)).slice(-2); }; return '#' + f(0) + f(8) + f(4); }
/* a legible palette that differs from its neighbours: dark and light schemes alternate, hue walks around the wheel */
function genPal(i, seed) { var h = (seed * 47 + i * 137) % 360; return i % 3 === 2 ? [hsl2hex(h, 25, 92), hsl2hex(h, 45, 10), hsl2hex((h + 160) % 360, 80, 42)] : [hsl2hex(h, 40, 9), hsl2hex(h, 30, 94), hsl2hex((h + 35) % 360, 90, 60)]; }
function validPal(p) { if (!Array.isArray(p) || p.length < 3) return null; var h = p.slice(0, 3).map(function (v) { return ME.hex(v); }); return h.every(Boolean) ? h : null; }
function txObj(x) {
  if (typeof x === 'string') x = { name: x }; if (!x || typeof x !== 'object') return null;
  var raw = String(x.name || x.type || '').trim(), nm = raw.toLowerCase();
  var cs = Array.isArray(x.colors) ? x.colors : (Array.isArray(x.c) ? x.c : []);
  var c1 = x.c1 != null ? x.c1 : cs[0], c2 = x.c2 != null ? x.c2 : cs[1], c3 = x.c3 != null ? x.c3 : cs[2];
  var text = typeof x.text === 'string' ? x.text : '', text2 = typeof x.text2 === 'string' ? x.text2 : '';
  var desc = typeof x.desc === 'string' ? x.desc : '', code = typeof x.code === 'string' ? x.code : '';
  if (nm === 'none') return { name: 'none', c1: c1, c2: c2, c3: c3, text: text, text2: text2, desc: desc };
  if (nm !== 'custom' && !ME.PRESETS[nm]) { desc = desc || raw || 'custom transition'; nm = 'custom'; }
  if (nm === 'custom') return { name: 'custom', c1: c1, c2: c2, c3: c3, tc: x.tc, ts: x.ts, text: text, text2: text2, desc: desc, code: code, vcode: x.vcode };
  return { name: nm, c1: c1, c2: c2, c3: c3, tc: x.tc, ts: x.ts, text: text, text2: text2, desc: desc };
}
function txKey(tx) {
  return tx.name === 'custom' ? 'custom:' + (tx.desc || '').trim().toLowerCase().replace(/\s+/g, ' ') : tx.name;
}
/* Full videos share a visual identity. Demos remain independently art-directed. */
function resolveStyle(c, sty, brief, cons) {
  var fx = !!sty.fixed, tx = txObj(c.tx) || null, cf = ME.FT[c.font] ? c.font : ME.fontSafe(c.font);
  var quote = typeof c.lookChange === 'string' ? c.lookChange.trim().toLowerCase() : '';
  var requested = !cons || (quote.length >= 6 && quote.length <= 180 && brief.toLowerCase().includes(quote));
  var ownPal = !fx && (requested || cons.varyPal), ownFont = !fx && (requested || cons.varyFont), ownBg = !fx && (requested || cons.varyBg);
  var bgr = ownBg ? String(c.bgfx || '').toLowerCase().trim() : '';
  var bgfx = bgr ? (ME.BGFX.indexOf(bgr) > -1 ? bgr : 'custom') : sty.bgfx;
  var bgdesc = bgfx === 'custom' ? (ownBg && typeof c.bgdesc === 'string' && c.bgdesc ? c.bgdesc : (bgr && bgr !== 'custom' ? bgr : (sty.bgdesc || ''))) : '';
  var bgcode = ownBg && typeof c.bgcode === 'string' && c.bgcode ? c.bgcode : (bgdesc === sty.bgdesc ? sty.bgcode || '' : '');
  return { pal: ownPal && validPal(c.pal) || sty.pal, font: ownFont && cf ? cf : sty.font, bgfx: bgfx, bgdesc: bgdesc, bgcode: bgcode, tx: tx || Object.assign({ text: '', text2: '' }, sty.tx), ownTx: !!tx, art: sty.art };
}
/* makes the plan obey the brief. Returns notes about what the plan had to be corrected for. */
function enforce(cs, sty, cons, seed, notes, keepTransitions) {
  var n = cs.length, fx = !!sty.fixed;
  cs.forEach(function (c, i) { if (c.layout === 'list' && (cons.noList || !cons.wantList)) { c.layout = 'free'; notes.push('Scene ' + (i + 1) + ': ' + (cons.noList ? 'the brief said no lists' : 'the brief did not ask for a list') + ', so the list layout was replaced by a freely composed scene.'); } });
  var distinct = function (get, set, pool, label, same) {
    var seen = {}, prev = null;
    cs.forEach(function (c, i) {
      var v = get(c); if (v == null || seen[same(v)]) {
        var free = pool.filter(function (p) { return !seen[same(p)] && same(p) !== prev; });
        if (!free.length) { seen = {}; free = pool.filter(function (p) { return same(p) !== prev; }); }
        var nv = free[(seed + i) % free.length]; if (v != null) notes.push('Scene ' + (i + 1) + ' repeated the ' + label + ' of an earlier scene although the brief asks for different ones, so it now uses ' + same(nv) + '.'); set(c, nv); v = nv;
      }
      seen[same(v)] = 1; prev = same(v);
    });
  };
  if (!keepTransitions && cons.varyTx) distinct(function (c) { return txKey(c.style.tx); }, function (c, v) { c.style.tx = { name: v }; c.style.ownTx = true; }, ME.TR.slice(), 'transition', String);
  if (cons.varyPal && !fx) distinct(function (c) { return c.style.pal; }, function (c, v) { c.style.pal = typeof v === 'string' ? genPal(0, 0) : v; }, cs.map(function (c, i) { return genPal(i, seed); }), 'palette', function (v) { return (typeof v === 'string' ? v : v[0] + v[2]).toLowerCase(); });
  if (cons.varyFont && !fx) distinct(function (c) { return c.style.font; }, function (c, v) { c.style.font = v; }, ME.FONTS.slice(), 'font', String);
  if (cons.varyBg && !fx) distinct(function (c) { return c.style.bgfx; }, function (c, v) { c.style.bgfx = v; }, ME.BGFX.slice(), 'background effect', String);
  if (!keepTransitions && cons.txNamed.length && !cons.varyTx) { cs.forEach(function (c, i) { var nm = cons.txNamed[i % cons.txNamed.length]; c.style.tx = Object.assign({}, c.style.tx, { name: nm, code: undefined, vcode: undefined, desc: undefined }); c.style.ownTx = true; }); notes.push('The brief names ' + cons.txNamed.join(', ') + ', so every scene uses ' + (cons.txNamed.length === 1 ? 'it' : 'them') + '.'); }
  else if (!keepTransitions && cons.txNamed.length) { var have = {}; cs.forEach(function (c) { have[c.style.tx.name] = 1; }); cons.txNamed.forEach(function (nm, k) { if (!have[nm]) { var i = Math.min(n - 1, Math.floor((k + .5) * n / cons.txNamed.length)); cs[i].style.tx = Object.assign({}, cs[i].style.tx, { name: nm }); cs[i].style.ownTx = true; have[nm] = 1; notes.push('The brief names the ' + nm + ' transition, so scene ' + (i + 1) + ' uses it.'); } }); }
  /* stock layouts are never a fallback: only an explicitly requested list may stay one */
  var maxTpl = cons.wantList ? 1 : 0, tpl = 0;
  cs.forEach(function (c) { if (c.layout === 'list' && cons.wantList && tpl < maxTpl) { tpl++; return; } if (c.layout !== 'free') c.layout = 'free'; });
}
function headlineOf(S) {
  var T = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); }), h = T.filter(function (e) { return e._m && e._m.role === 'headline'; })[0] || T.sort(function (a, b) { return b.s - a.s; })[0];
  return h ? String(h.t).replace(/\s*\n\s*/g, ' ').trim() : '';
}
/* the prompt is short on purpose: the model decides WHAT the scene says and shows and WHERE things go (in percent), code does the pixels */
function composePrompt(o, S, extra) {
  var asp = S.cw === S.ch ? 'square' : S.cw > S.ch ? 'landscape' : 'portrait', P = S.pal, c = o.c || {}, d = o.dir || null;
  var L = ['You are a motion designer composing ONE scene of a video directly, layer by layer, the way a designer works in an editor. Reply ONLY with JSON: {"concept":"one sentence: the visual idea of this scene and why it fits","add":[ ...layers... ]}.',
    'FRAME: ' + S.cw + 'x' + S.ch + ' px (' + asp + '). Scene ' + (o.i + 1) + ' of ' + o.N + ' lasts ' + S.len + ' seconds. Everything must be on screen by about 55% of the scene. Compose for this exact shape.',
    'PLACE EVERYTHING IN PERCENT of the frame: every layer has "box":[left,top,right,bottom] with values 0-100, origin top-left. Never give pixels. Text is wrapped and sized to FIT its box automatically, so it cannot overflow: make each box the size you want that element to occupy. Graphics are centred in their box. Keep text boxes apart and inside 4-96.',
    'LOOK (fixed for this scene): background ' + P.bg + ', text ' + P.fg + ', accent ' + P.ac + ', font ' + S.font + ', background effect ' + (S.bgfx === 'custom' ? 'custom: ' + (S.bgdesc || 'requested effect') : (S.bgfx || 'none')) + '. Colour tokens: "fg", "ac", "mu" or any #hex.',
    'FULL BRIEF: ' + JSON.stringify(String(o.brief)), 'VIDEO: ' + JSON.stringify(o.title || ''), 'THIS SCENE: ' + JSON.stringify({ name: c.name, role: c.role, idea: c.idea, composition: c.composition, animation: c.animation, start: o.start }),
    c.headline || c.support || c.visual ? 'STORY PLAN FOR THIS SCENE (the director wrote it so all scenes read as one story; use these words, tighten them if needed, do not swap in a different message): ' + JSON.stringify({ headline: c.headline || undefined, support: c.support || undefined, show: c.visual || undefined }) : '',
    o.prev ? 'PREVIOUS SCENE (repeat wording only when assigned to this scene): ' + JSON.stringify(o.prev) : '', o.next ? 'NEXT SCENE idea: ' + JSON.stringify(o.next) : ''];
  if (o.ss.art) {
    L.push('SHARED ART DIRECTION: ' + JSON.stringify(o.ss.art) + '. Build one new composition within this identity. Use the scene palette and declared supporting colours or their tints. Keep typography, illustration stroke and surface treatment in the same family as the other scenes.');
    if (o.prevCarry) L.push('VISUAL HANDOFF FROM THE PREVIOUS SCENE: ' + JSON.stringify(o.prevCarry) + '. Pick up its shape, position or motion in the first readable beat.');
    if (c.carry) L.push('HANDOFF TO THE NEXT SCENE: ' + JSON.stringify(c.carry) + '. Leave this cue clearly visible as the scene resolves.');
    L.push('Keep one focal idea and leave calm negative space around readable copy. Make decoration serve the visual subject and keep bright particles, flares, and strong glows clear of letterforms. Use enough padding and contrast for a phone-size frame.');
    if (o.i === o.N - 1) L.push('ENDING: land on the brief’s final takeaway or one clear action. Resolve a motif already used earlier, keep the same visual identity, and leave the final action easy to read. Avoid duplicate call-to-action badges and ornamental effects around the copy.');
  }
  if (o.rules && o.rules.length) L.push('RULES THE BRIEF DEMANDS (obey exactly, they are checked afterwards):\n- ' + o.rules.join('\n- '));
  L.push('LAYER: {"role":"kicker|headline|number|support|caption|graphic|accent|backdrop","k":"text|icon|shape|code|rule|dot","t":"text (\\n = line break)","box":[l,t,r,b],"size":"giant|xl|l|m|s|xs (the LARGEST size the text may take, it shrinks to fit)","al":"l|c|r","va":"t|m|b","c":"colour","o":0.05-1,"rot":degrees,"en":"' + ME.EN.join('|') + '","lp":"' + ME.LP.join('|') + '","at":start beat 0-8 (1 beat = 0.5 s),"ic":"' + ME.ICN.join('|') + '","sh":"' + ME.SHAPES.join('|') + '","path":"SVG path in a 24x24 box (filled shapes, M L H V C Q A Z)","f":"font","glow":0-80,"n":"layer name","why":"graphics only: what it means in THIS scene, max 12 words"}.',
    'ROLES: kicker = tiny letter-spaced label; headline = the message, the biggest thing on screen; number = one huge figure; support = one line that finishes the thought; caption = tiny footer; graphic = the hero picture; accent = small decoration that frames or points (rule, ring, dot); backdrop = a big soft tinted shape behind everything. Put backdrops and shapes BEFORE text in the list so nothing hides text.',
    'CUSTOM GRAPHIC (only when no icon or shape can draw the idea): {"role":"graphic","k":"code","box":[..],"why":"..","code":"BODY of function(ctx,p,t,C,rnd)"}. It draws around the origin inside -50..50; p = entrance 0..1, t = seconds since it appeared, C.c = the layer colour (also C.fg C.ac C.bg C.mu). It must show something at p=1. Forbidden: while, do, for(;;), eval, Function, constructor, this, canvas, Object, Date, performance, window, document, fetch, DOM, square-bracket string access, text drawing. Fixed for-loops only, max 6000 chars.',
    'CUSTOM MOTION IS REQUIRED WHEN ASKED: use en:"custom" + encode (body of function(ctx,p,t,e,C,rnd)) or lp:"custom" + lpcode (body of function(ctx,t,e,C,rnd)) to transform an existing layer. C.c is the layer color. A k:"code" graphic can draw its own motion using p and t inside code. Use en:"custom" alone for a self-animated graphic with no separate encode. Put the actual drawing in code.');
  if (c.visible && c.visible.length) L.push('REQUIRED ON-SCREEN COPY: Preserve each of these exact fragments in a visible text layer: ' + JSON.stringify(c.visible) + '. Keep spelling, punctuation and numbers. Use separate boxes where bilingual labels would be hard to read.');
  if (!c.composition && d && d.arch) L.push('Possible direction if it serves the brief: ' + MF.ARCH_DESC(d.arch) + '. Choose your own boxes and layout.');
  L.push('MEANING: The scene makes one point. Use all requested languages and keep all assigned data, units, labels and source caveats legible as editable text. Use as many layers as the scene needs, up to 40 total and 12 text layers. Avoid filler. Give each custom graphic a short "why".');
  L.push('Before adding artwork, decide what it communicates or supports in this particular shot. Give non-text layers a short "why" that names their visible job, such as identifying the subject, connecting a label to its mark, carrying a gesture, framing the focus, or establishing atmosphere. Make the intended object or visual relationship recognizable at the held frame. Give decorative elements a clear place in the hierarchy.');
  L.push('Show only copy written for the viewer. Scene names, shot directions and handoff cues are internal. Realize a handoff by drawing or moving its subject, without printing a note that describes the move. Put surface and lighting inside the illustrated forms so a foreground drawing does not show an accidental rectangular backdrop.');
  L.push('Keep commercial claims within the brief. If a download is requested without store names, pricing, or availability, write the requested download action and keep those details open. A fictional worked example is fine when it is internally consistent.');
  if (o.references) L.push('USER ATTACHMENTS AND VISUAL NOTES: ' + o.references);
  if (c.assets?.length) L.push('PLACE THESE ACTUAL ATTACHMENTS: ' + JSON.stringify(c.assets) + '. For every ID return a separate editable {"k":"image","asset":"the ID","box":[left,top,right,bottom],"n":"short name","en":"fade","at":0}. Use the source as-is and leave room for it. The box fits the image proportionally. Reference-only attachments inform the design.');
  if (o.equalSplit) L.push('WORKED EXAMPLE FOR THE WHOLE FILM: ' + JSON.stringify(o.equalSplit) + '. Every displayed money amount must be the total or the per-person share from this example. Keep labels editable, including values inside mockups. The split illustrates calculating shares owed. Show a payment as complete only when the brief asks to depict payment.');
  L.push('DATA MOTION: For a count-up, put the final value in t with one Western-digit number per line (e.g. "1,285" or "7.9%") and set en:"count". It eases from zero to the exact final display value. Use matching at beats for a count and its chart mark; for a code chart, p is the same 0.7-second normalized entrance progress. Code graphics scale uniformly using the smaller pixel dimension of their box, up to 600 px. Place each editable label next to its actual mark, with clear contrast. Prefer one readable display of a value in each language to repeating the value in a badge, title and subtitle. Do not render text inside code graphics.');
  L.push('For a quantitative graphic, decide the mark and its label position together. A percent-based text box and a code drawing use different coordinate systems. Convert a label row’s intended pixel coordinate to the drawing’s local coordinates with (pixelPosition - graphicCentre) * 100 / graphicSize. If marks use separate shape layers, position each mark and its label in the same row or column in frame percentages. Reserve a clear gutter or place the label directly above its own mark. Check the first and last pair as well as the middle.');
  L.push('When using a bordered panel for labels, size the panel around the full text block, including every line in both languages. Give each panel its own editable shape when its geometry permits, so its border can be adjusted separately from the rest of the graphic.');
  L.push('DESIGN BAR: Give the subject, headline or chart a clear hierarchy. Fit boxes without covering text and keep labels with their marks. For right-to-left copy, use its normal reading order and give it its own box where possible.');
  L.push('Design the scene around its planned hero and gesture. Make a depicted product or object identifiable at thumbnail size by its silhouette, proportions and the few details that are specific to this brief. Use custom drawn forms when an available icon would read as a generic symbol. Give the hero and copy separate visual space. Follow the chosen composition and material treatment instead of adding extra badges, shapes or effects just to fill space. An intentional centered shot, a tight close-up or a type-only moment can serve the story when the plan calls for it.');
  if (extra) L.push(extra);
  L.push(QC); return L.filter(Boolean).join('\n');
}
function sceneBase(o) {
  var S = { pal: ME.pal(o.ss.pal), font: o.ss.font, bgfx: o.ss.bgfx, bgdesc: o.ss.bgdesc || '', bgcode: o.ss.bgcode || '', bgvcode: o.ss.bgvcode || '', tx: null, boxes: {}, els: [], len: o.len, cw: o.lg[0], ch: o.lg[1] };
  if (o.ss.art) S.grain = o.ss.art.grain;
  S.tx = ME.normTx(finalTx(o.ss.tx, o.i, o.N, o.sty, o.len), S); return S;
}
function displayCopy(S) {
  return S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); }).map(function (e) {
    return JSON.stringify({ text: String(e.t).replace(/\s+/g, ' ').trim(), count: e.en === 'count' });
  }).sort();
}
async function redesignScene(input, original, critique, direction) {
  var lockedCopy = displayCopy(original);
  var result = await composeScene(Object.assign({}, input, { lockedCopy: lockedCopy }), [
    'REDESIGN: keep this scene’s story beat, existing words and surrounding film identity. Replace the weak visual treatment with a fresh editable composition based on the review of the rendered scene.',
    'OBSERVED PROBLEM: ' + JSON.stringify(critique),
    'VISUAL DIRECTION: ' + JSON.stringify(direction),
    'EXACT EXISTING TEXT LAYERS: [' + lockedCopy.join(',') + ']. Keep each entry as its own text layer. Line wrapping may change. Preserve count-up for entries with count:true and add no extra copy.'
  ].join('\n'));
  return result.S;
}
async function redrawArtwork(project, index, id, direction, reference) {
  var shot = project.scenes[index], S = shot.S, layer = ME.findEl(S, id);
  if (!layer || layer.k !== 'code') return null;
  var bounds = ME.measure(S);
  var related = reference && project.scenes[reference.scene - 1];
  var referenceLayer = related && ME.findEl(related.S, reference.id);
  var feedback = '';
  for (var attempt = 0; attempt < 2; attempt++) {
    var prompt = [
      'Repair one existing Canvas drawing for this motion graphic. Return {"code":"replacement function body"}. Keep its scale, editable copy and neighboring layers. You may also return x and y in logical frame pixels when the original origin cannot reach the intended nearby object. Fix the visible issue while preserving the drawing’s role and timed cues. Preserve supplied figures, proportions and label associations in data graphics. Use the actual palette and leave the letterforms readable.',
      'BRIEF: ' + JSON.stringify(project.brief).slice(0, 14000),
      'SHOT: ' + JSON.stringify({ idea: shot.idea, before: project.scenes[index - 1]?.idea, after: project.scenes[index + 1]?.idea, length: S.len, palette: S.pal, width: S.cw, height: S.ch }),
      'LAYER: ' + JSON.stringify({ name: layer.n, why: layer._m?.why, x: layer.x, y: layer.y, size: layer.s, entrance: layer.en, at: layer.at }),
      'OTHER ART: ' + JSON.stringify(S.els.filter(function (e) { return e !== layer && e.k !== 'text'; }).map(function (e) { return { name: e.n, why: e._m?.why, bounds: bounds[e.id] }; })),
      'TEXT: ' + JSON.stringify(S.els.filter(function (e) { return e.k === 'text'; }).map(function (e) { return { text: e.t, measuredBounds: bounds[e.id], box: e._m?.box, x: e.x, y: e.y, s: e.s }; })),
      'VISUALLY VERIFIED CHANGE: ' + JSON.stringify(direction),
      referenceLayer ? 'ACTUAL REFERENCE LAYER FROM ANOTHER SCENE: ' + JSON.stringify({ name: referenceLayer.n, why: referenceLayer._m?.why, kind: referenceLayer.k, shape: referenceLayer.sh, color: referenceLayer.c, path: referenceLayer.path, width: referenceLayer.w, height: referenceLayer.h, size: referenceLayer.s, code: referenceLayer.code }).slice(0, 8500) + '. Carry its recognizable silhouette, proportions and signature details into the repaired artwork where the issue calls for continuity. Adapt the scale and framing to this scene.' : '',
      'If an enclosure border runs through a label, fit the relevant border around the full measured text bounds with padding. The bounds use top-left x,y and width/height in scene pixels. For a code drawing convert bounds to local units as (coordinate - origin) * 100 / size. Prefer the measured evidence when a suggested change would move the border in the wrong direction. Keep all figures in their editable text layers. Do not trace numerals or letters with paths.',
      'Write only the body of function(ctx,p,t,C,rnd), in local -50..50 coordinates at the current origin. Draw at p=1. When the repair gives measured local coordinates, use those numbers directly at the current origin and scale. Leave x and y unchanged. Canvas drawing, Math and fixed for-loops only. C.c, C.fg, C.ac, C.bg and C.mu are colors. No text drawing. Maximum 6000 characters.',
      'CURRENT DRAWING: ' + JSON.stringify(layer.code), feedback
    ].join('\n');
    var reply;
    try { reply = await LLMj(prompt, { label: 'redraw', effort: 'low', max: attempt ? 24000 : 16000, temp: attempt ? .3 : .5, timeout: 240000 }); }
    catch (e) {
      if (e.status === 401 || e.status === 402 || attempt) throw e;
      feedback = 'The previous response was unusable: ' + e.message + '. Return one complete JSON object.';
      continue;
    }
    var code = codeBody(reply?.code);
    if (!code || code === layer.code || /\b(?:fillText|strokeText)\s*\(/.test(code)) {
      feedback = 'Return a changed artwork body using Canvas paths and fills.';
      continue;
    }
    var patch = { id: id, code: code };
    if (Number.isFinite(reply.x) && reply.x >= 0 && reply.x <= S.cw) patch.x = reply.x;
    if (Number.isFinite(reply.y) && reply.y >= 0 && reply.y <= S.ch) patch.y = reply.y;
    var copy = ME.cloneS(S);
    copy.els.forEach(function (e, i) { e._m = S.els[i]._m; });
    var applied = ME.applyEdit(copy, { patch: [patch] });
    await ME.settleCode(copy, applied);
    if (!applied.skip.length && ME.findEl(copy, id).vcode === code) {
      ME.prepBoxes(copy);
      return copy;
    }
    feedback = 'The renderer rejected the drawing: ' + applied.skip.join(' / ');
  }
  return null;
}
/* Build and check the model's editable layers without replacing the composition. */
async function realize(o, adds) {
  adds = adds.map(function (raw) {
    if (!raw || typeof raw !== 'object') return raw;
    var layer = Object.assign({}, raw);
    var art = o.ss.art;
    if (art && layer.k === 'text' && art.finish !== 'luminous' && layer.glow != null) layer.glow = Math.min(6, +layer.glow || 0);
    ['code', 'encode', 'lpcode'].forEach(function (k) { if (typeof layer[k] === 'string') layer[k] = codeBody(layer[k]); });
    if (layer.k === 'code' && !layer.code) {
      var drawing = ['encode', 'lpcode'].find(function (k) {
        return typeof layer[k] === 'string' && /\.(?:fill|stroke|fillRect|strokeRect)\s*\(/.test(layer[k]);
      });
      if (drawing) {
        layer.code = layer[drawing];
        delete layer[drawing];
        if (drawing === 'lpcode' && layer.lp === 'custom') layer.lp = 'none';
      }
    }
    return layer;
  });
  var cons = o.cons || {}, S = sceneBase(o), rs = MF.resolve(S, adds, { seed: o.seed, idx: o.i, preserveCase: !!o.lockedCopy });
  var rep = ME.applyEdit(S, { add: rs.adds }, { addLimit: 40, assets: o.assets });
  await ME.settleCode(S, rep);
  if (rep.workerUnavailable) throw new Error(rep.workerUnavailable);
  if (rep.skip.length) return { fail: 'the reply could not be applied (' + rep.skip[0] + ')', hint: 'REPAIR: these parts could not be applied:\n- ' + rep.skip.join('\n- ') + '\nUse a supported value, or create it: k:"code" for a custom graphic, sh:"path" + path for a custom shape, en:"custom" + encode, lp:"custom" + lpcode, bgfx:"custom" + bgdesc, or transition name "custom" with a desc.' };
  MF.attach(S, rs.meta); ME.prepBoxes(S);
  await ME.prepareImages(S);
  var sn = ME.sane(S, []), fb = sn.filter(function (x) { return x.indexOf('__fallback__') === 0; }).map(function (x) { return x.slice(12).trim(); });
  if (!S.els.some(function (e) { return e.k === 'text' && String(e.t).trim(); })) return { fail: 'the reply had no text layers', hint: 'REPAIR: your reply had no text layers. Every scene must include its words as text layers: a headline plus a supporting line. Graphics are additional.' };
  if (fb.length) return { fail: 'the reply used values the renderer does not have (' + fb[0] + ')', hint: 'REPAIR: these values cannot be drawn as written:\n- ' + fb.join('\n- ') + '\nUse a supported value, or create it: k:"code" for a custom graphic, sh:"path" + path for a custom shape, en:"custom" + encode, lp:"custom" + lpcode, bgfx:"custom" + bgdesc.' };
  var mp = await motionProblems(S);
  if (mp.length) return { fail: 'the custom motion code is invalid (' + mp[0] + ')', hint: 'REPAIR: the custom motion code is invalid: ' + mp.join('; ') + '. Return the full corrected layers with valid encode / lpcode bodies.' };
  var before = S.els.length, pn = ME.polish(S), fx = ME.repairToFloor(S, { noList: !!cons.noList }, { passes: 20 });
  if (S.els.length !== before) return { fail: 'the layers could not fit without deleting content', hint: 'REPAIR: rearrange the scene so every authored layer fits. Keep the data and required copy. Use no more than 12 text layers.' };
  ME.sane(S);
  var q = ME.quality(S, { noList: !!cons.noList }), mg = MF.meaning(S, { brief: o.brief, idea: o.c && o.c.idea, name: o.c && o.c.name, others: o.others, required: o.c && o.c.visible });
  var block = q.issues.map(function (x) { return x.msg; }).concat(mg.block.map(function (x) { return x.msg; }));
  var clean = function (t) { return String(t).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase(); };
  var copy = S.els.filter(function (e) { return e.k === 'text'; }).map(function (e) { return clean(e.t); });
  var missing = ((o.c && o.c.visible) || []).filter(function (t) {
    var fragment = clean(t).replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
    var exact = new RegExp('(?<![\\p{L}\\p{N}])' + fragment + '(?![\\p{L}\\p{N}])', 'u');
    return !copy.some(function (line) { return exact.test(line); });
  });
  if (missing.length) block.push('Missing exact visible copy: ' + JSON.stringify(missing));
  var missingAssets = (o.c?.assets || []).filter(function (id) { return !S.els.some(function (e) { return e.k === 'image' && e.assetId === id; }); });
  if (missingAssets.length) block.push('Place these exact attachments as image layers: ' + missingAssets.join(', ') + '.');
  if (o.equalSplit && unexpectedMoney(copy, o.equalSplit).length) {
    block.push('The film uses one worked example. Replace conflicting amounts with the correct total ' + o.equalSplit.total + ' or per-person share ' + o.equalSplit.perPerson + '.');
  }
  if (o.lockedCopy && JSON.stringify(displayCopy(S)) !== JSON.stringify(o.lockedCopy)) {
    block.push('Keep the exact existing copy and count-up motions listed in the redesign direction. Add no other text.');
  }
  return { S: S, notes: pn.concat(fx), block: block };
}

var elementSlots = 0, elementWaiters = [];
async function withElementSlot(work) {
  if (elementSlots >= 5) await new Promise(function (ready) { elementWaiters.push(ready); });
  else elementSlots++;
  try { return await work(); }
  finally {
    var next = elementWaiters.shift();
    if (next) next();
    else elementSlots--;
  }
}

async function drawContract(contract, colours, drawingMode) {
  return withElementSlot(async function () {
    var problem = '', previous = '';
    for (var attempt = 0; attempt < 3; attempt++) {
      var effort = drawingMode === 'workers-high' || attempt > 0 ? 'high' : 'low';
      try {
        var draft = await LLMj([
          'Draw the one editable Canvas artwork assigned by this contract. Reply with JSON {"id":"the exact contract ID","code":"one JavaScript function body"}. The scene layout, text and other layers are already assigned. Draw only your element. Use the shared style and palette, making the silhouette recognizable at the assigned size.',
          'Your drawing is the body of function(ctx,p,t,C,rnd). p is entrance progress from 0 to 1 in 0.7 seconds. t is seconds since entrance began. The renderer translates to your origin and applies uniform scale. Use the provided LOCAL box. Use absolute local coordinates and check the visible forms after p=1. Your drawing must have visible pixels at t=1.5 and 3.2. Use stable rnd(index) for variation. If a quantity changes, match the value, order, coordinates and motion in the contract. Keep all text areas legible, including intentional labels inside the artwork. Leave the canvas transparent around the element.',
          'Available colors are C.c, C.fg, C.ac, C.bg, C.mu and the supporting palette. Canvas paths and fills, Math, arrays and fixed for-loops only. Do not draw text or trace letters or numerals with paths. Leave the data in the assigned editable labels. Do not use while/do/eval/Function/constructor/this/canvas/Object/Date/performance/DOM or bracket string access. Maximum 6000 characters of code. Use a few purposeful details and a stable readable state.',
          'CONTRACT: ' + JSON.stringify(contract),
          problem ? 'REPAIR THIS ELEMENT ONLY: ' + problem + (previous ? '\nPREVIOUS CODE: ' + previous : '') : ''
        ].filter(Boolean).join('\n'), { label: 'element-' + effort, effort: effort, max: effort === 'high' ? 32000 : 12000, temp: attempt ? .35 : .65, timeout: 210000 });
        if (draft?.id !== contract.id || typeof draft.code !== 'string') { problem = 'Return the assigned ID and one complete code body.'; continue; }
        previous = codeBody(draft.code);
        if (/\b(?:fillText|strokeText)\s*\(/.test(previous)) { problem = 'Editable labels are already separate. Remove text drawing.'; continue; }
        var validated = await ME.validateCode('el', previous, colours, contract.frame);
        if (validated.ok) return previous;
        if (validated.reason === 'worker') throw Object.assign(new Error(validated.err), { code: 'validation_worker' });
        problem = validated.err;
      } catch (e) {
        if (e.status === 401 || e.status === 402 || e.code === 'validation_worker') throw e;
        problem = e.message;
      }
    }
    throw new Error(contract.id + ' (' + contract.name + '): ' + problem);
  });
}

async function drawSceneElements(o, S, raw, cache) {
  var tagged = raw.map(function (entry, i) { return entry && typeof entry === 'object' ? Object.assign({}, entry, { agentIndex: i }) : entry; });
  var resolved = MF.resolve(S, tagged, { seed: o.seed, idx: o.i });
  var layers = resolved.adds.map(function (e, i) { return { layer: e, box: resolved.meta[i].box }; });
  var result = raw.map(function (e) {
    if (!e || typeof e !== 'object') return e;
    var copy = Object.assign({}, e); delete copy.contract; return copy;
  });
  var work = layers.filter(function (entry) { return entry.layer.k === 'code'; });
  var outcomes = await Promise.allSettled(work.map(async function (entry) {
    var e = entry.layer, source = raw[e.agentIndex], colours = ME.layerColors(S, e);
    if (!entry.box || !source.contract || typeof source.contract.subject !== 'string' || !source.contract.subject.trim() || typeof source.contract.motion !== 'string' || !source.contract.motion.trim()) {
      throw new Error('The layout needs a percent box and subject/motion contract for ' + (e.n || 'each custom graphic') + '.');
    }
    var size = Math.min(600, e.s), localX = function (x) { return Math.round((x * S.cw / 100 - e.x) * 100 / size); };
    var localY = function (y) { return Math.round((y * S.ch / 100 - e.y) * 100 / size); };
    var localBox = function (b) { return [localX(b[0]), localY(b[1]), localX(b[2]), localY(b[3])]; };
    var contract = {
      id: 'scene-' + (o.i + 1) + '-element-' + (e.agentIndex + 1), name: e.n || 'Custom graphic',
      drawing: { subject: source.contract.subject.slice(0, 700), motion: source.contract.motion.slice(0, 500), details: String(source.contract.details || '').slice(0, 1200), purpose: String(source.why || '').slice(0, 220) },
      scene: { idea: o.c.idea, motion: o.c.animation, previousHandoff: o.prevCarry, nextHandoff: o.c.carry, duration: S.len },
      style: o.ss.art, colours: colours, frame: [S.cw, S.ch], percentBox: entry.box,
      layerAnimation: source.en || source.encode || source.lp || source.lpcode ? {
        entrance: source.en || (source.encode ? 'custom' : undefined),
        loop: source.lp || (source.lpcode ? 'custom' : undefined)
      } : undefined,
      origin: [e.x, e.y], scale: size / 100, localBox: localBox(entry.box).map(function (v) { return Math.max(-49, Math.min(49, v)); }), startSeconds: .6 + (e.at || 0) * .5,
      neighbours: layers.filter(function (other) { return other !== entry && other.box && (other.layer.k === 'text' || other.layer.k === 'code'); }).map(function (other) {
        return { type: other.layer.k, name: other.layer.n, text: other.layer.t, boxLocal: localBox(other.box) };
      })
    };
    var key = JSON.stringify(contract), code = cache.get(key);
    if (!code) { code = await drawContract(contract, colours, o.drawingMode); cache.set(key, code); }
    var output = result[e.agentIndex];
    output.code = code;
    if (!output.en) output.en = 'custom';
    if (output.lpcode && !output.lp) output.lp = 'custom';
  }));
  var failure = outcomes.find(function (outcome) { return outcome.status === 'rejected'; });
  if (failure) throw failure.reason;
  return result;
}

async function composeScene(o, direction) {
  var extra = '', attempts = direction ? 2 : 4, last = 'no usable layers', max = o.c && o.c.visible && o.c.visible.length > 4 ? 24000 : 16000, truncated = false;
  var delegated = !direction && (o.drawingMode === 'workers' || o.drawingMode === 'workers-high'), cache = delegated ? new Map() : null;
  var layoutBrief = delegated ? 'LAYOUT STAGE: You own the overall editable layout, timing, typography, and how the objects work together. For each k:"code" layer, give its box and a contract object {"subject":"one identifiable drawing and its silhouette","details":"specific visual details, colors, quantity-to-position associations or exact local relationships where needed","motion":"one visible change and how it settles"}. The code guidance above is for the separate drawing worker. Omit code on those layers. Use ordinary native text, shapes or icons where they do the job. Put coherent parts of a single illustration in one drawing contract. When a label belongs to a mark, identify that label exactly and state where the mark sits relative to the label. Give each layer a distinct purpose.' : '';
  var noteList = function (list) { return list.map(function (x) { return 'Scene ' + (o.i + 1) + ': ' + x; }); };
  for (var a = 0; a < attempts; a++) {
    var S0 = sceneBase(o), j = null;
    try { j = await LLMj(composePrompt(o, S0, [direction, layoutBrief, extra].filter(Boolean).join('\n')), { max: max, temp: a ? .55 : .9, effort: a > 1 && !truncated ? 'medium' : 'low', label: delegated ? 'layout' : direction ? 'redesign' : 'compose', timeout: 240000 }); }
    catch (e) {
      if (e.status === 401 || e.status === 402) throw e;
      last = e.message;
      if (e.code === 'output_limit' || e.code === 'empty_output') {
        max = 32000;
        if (!direction && !truncated && a === attempts - 1) attempts++;
        truncated = true;
      }
      extra += '\nREPAIR: the previous call failed (' + last + '). Reply with one complete JSON object. Keep code concise and retain all required scene content.';
      continue;
    }
    var adds = j && typeof j === 'object' ? pickKey(j, ['add', 'layers', 'elements', 'els']) : null;
    if (!Array.isArray(adds) || !adds.length || adds.length > 40) {
      last = 'the reply was not a layer list';
      extra = 'REPAIR: reply only with {"concept":"...","add":[...1 to 40 layers...]}, including the scene words as text layers.';
      continue;
    }
    var ready = adds;
    if (delegated) {
      try { ready = await drawSceneElements(o, S0, adds, cache); }
      catch (e) {
        if (e.status === 401 || e.status === 402 || e.code === 'validation_worker') throw e;
        last = e.message;
        extra = 'REPAIR: this drawing contract could not be realized: ' + last + '. Keep the successful layout and revise the named element’s contract.\nPrevious layout: ' + JSON.stringify(adds).slice(0, 16000);
        continue;
      }
    }
    var r = await realize(o, ready);
    if (!r.S) { last = r.fail; extra = r.hint + '\nPrevious layers: ' + JSON.stringify(adds).slice(0, 18000); continue; }
    if (!r.block.length) return { S: r.S, notes: noteList(r.notes), sig: ME.structSig(r.S) };
    last = r.block[0];
    extra = 'REPAIR (fix all of these; keep the idea and the words that are fine):\n- ' + r.block.join('\n- ') + '\nPrevious layers: ' + JSON.stringify(adds).slice(0, 18000) + '\nReturn the full corrected {"add":[...]} for the whole scene.';
  }
  throw new Error('scene ' + (o.i + 1) + ': the model could not compose it (' + last + ')');
}


/* ---------- custom transitions: the model invents code, code validates it; no silent preset fallback ---------- */
function codeBody(code) {
  var c = String(code || '').trim().replace(/^\x60{3}(?:javascript|js)?\s*/i, '').replace(/\s*\x60{3}$/, '').trim();
  var a = c.indexOf('{'), b = c.lastIndexOf('}');
  if (a > -1 && b > a && (/^(async\s+)?function\b/.test(c) || /^\(?\s*[\w,\s]*\)?\s*=>\s*\{/.test(c))) {
    // A helper declaration followed by drawing statements is already a body.
    try { new Function('return (' + c.replace(/;\s*$/, '') + ');'); c = c.slice(a + 1, b); } catch {}
  }
  return c.trim();
}
async function ensureCustomTx(tx, pal, lg, brief, label, repair) {
  if (!tx || tx.name !== 'custom') return;
  var C = ME.colorsFor({ pal: ME.pal(pal), tx: tx }), desc = tx.desc || label || 'custom transition', err = '', max = 16000;
  for (var i = 0; i < 4; i++) {
    var code = i === 0 ? codeBody(tx.code) : '';
    if (!code) {
      var p = ['You are a motion-graphics engineer. Invent ONE transition for the requested idea.',
        'Reply ONLY with JSON {"code":"<body>"} where <body> is the body of function(ctx,W,H,u,d,C,rnd).',
        'REQUESTED TRANSITION: ' + JSON.stringify(desc), 'BRIEF: ' + JSON.stringify(String(brief || '').slice(0, 800)),
        'COLOURS: cover/accent ' + C.a + ', second ' + C.b + ', third ' + C.c + '. Frame ' + lg[0] + 'x' + lg[1] + '.',
        'DRAW AN OVERLAY on a transparent surface. u is COVER AMOUNT, not elapsed time. At u=0 draw nothing. At u=1 cover the whole frame. At u=.25, .5 and .75 draw clearly visible, increasingly covering artwork that embodies the requested design. Calculate size and placement from W,H. For staggered effects make the first shape visible by u=.25 and keep the primary shapes visible as they grow. Draw filled shapes with positive opacity. Do not rely on pixels already in ctx or use clearing to reveal the design.',
        'The player automatically runs u from 1 down to 0 when opening. Use u directly in both directions. Prefer ignoring d unless the idea needs a directional change. Never invert u when d=-1.',
        'Use rnd(index) for fixed variation per shape, with a stable numeric index so colours and sizes stay consistent as more shapes appear.',
        'Let the defining form remain visible as it meets the next scene. The near-full and fully covered states should share the same visual treatment so the midpoint reads as motion, without an accidental flash. Prefer one clear movement and a short full cover.',
        'Start with if(u<=0)return; if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H);return;} Then draw the evolving artwork. Allowed: ctx drawing, Math, fixed for-loops max 3000. Forbidden: while, do, for(;;), eval, Function, constructor, this, canvas, Object, Date, performance, window, document, fetch, DOM, bracket string access, text drawing. Max 6000 chars.'];
      if (repair) p.push('REPAIR FROM ACTUAL PLAYBACK: ' + JSON.stringify(repair));
      if (err) {
        p.push('YOUR PREVIOUS CODE WAS REJECTED: ' + err);
        if (i < 2 && tx.code) p.push('PREVIOUS CODE:\n' + tx.code);
        else p.push('Write a fresh implementation of the same design using direct canvas paths or fills. Make the primary forms plainly visible during the middle frames before adding flourishes.');
      }
      try { var j = await LLMj(p.join('\n'), { max: max, temp: i ? .35 : .8, effort: 'low', label: 'tx', timeout: 240000 }); code = j && (typeof j.code === 'string' ? j.code : ''); if (!code) err = 'The model returned no transition code'; }
      catch (e) { if (e.status === 401 || e.status === 402) throw e; err = e.message; if (e.code === 'output_limit' || e.code === 'empty_output') max = 32000; }
      code = codeBody(code);
    }
    if (!code) continue;
    tx.code = code;
    var v = await ME.validateTx(code, C, lg);
    if (v.ok) { tx.code = v.code; tx.vcode = v.code; return; }
    if (v.reason === 'worker') throw new Error(v.err);
    err = v.err;
  }
  throw new Error('could not build the requested ' + desc + ' transition (' + err + ')');
}

async function reviseCut(P, i, direction) {
  var original = P.scenes[i].S, S = ME.cloneS(original);
  S.els.forEach(function (e, j) { e._m = original.els[j]._m; });
  ME.prepBoxes(S);
  S.tx.code = ''; S.tx.vcode = '';
  await ensureCustomTx(S.tx, [S.pal.bg, S.pal.fg, S.pal.ac], [S.cw, S.ch], P.brief, S.tx.desc, {
    direction: direction, from: P.scenes[i - 1]?.idea, to: P.scenes[i].idea, previousCode: original.tx.code
  });
  if (P.scenes.some(function (shot) { return shot.S.tx?.code === S.tx.code; })) return null;
  return S;
}

async function ensureCustomBg(sty, pal, lg, brief, label) {
  if (!sty || sty.bgfx !== 'custom') return;
  var P = ME.pal(pal), C = { bg: P.bg, fg: P.fg, ac: P.ac, mu: P.mu }, desc = sty.bgdesc || label || 'custom background', err = '', max = 16000;
  for (var i = 0; i < 3; i++) {
    var code = i === 0 ? codeBody(sty.bgcode) : '';
    if (!code) {
      var p = ['You are a motion-graphics engineer. Invent ONE animated background effect.',
        'Reply ONLY with JSON {"code":"<body>"} where <body> is the body of function(ctx,W,H,t,C,rnd).',
        'REQUESTED BACKGROUND: ' + JSON.stringify(desc), 'BRIEF: ' + JSON.stringify(String(brief || '').slice(0, 800)),
        'COLOURS: background C.bg ' + C.bg + ', text C.fg ' + C.fg + ', accent C.ac ' + C.ac + ', muted C.mu ' + C.mu + '. Frame ' + lg[0] + 'x' + lg[1] + '.',
        'RULES: it runs after the solid background colour; draw an animated texture, pattern, glow, grain, particles or illustration that fills the frame. It must show something at t=1. Use t (seconds) for motion. Allowed: ctx drawing, Math, fixed for-loops max 3000. Forbidden: while, do, for(;;), eval, Function, constructor, this, canvas, Object, Date, performance, window, document, fetch, DOM, bracket string access, text drawing. Max 6000 chars.'];
      if (err) p.push('YOUR PREVIOUS CODE WAS REJECTED: ' + err + '\nPREVIOUS CODE:\n' + (sty.bgcode || ''));
      try { var j = await LLMj(p.join('\n'), { max: max, temp: i ? .35 : .8, effort: 'low', label: 'bg', timeout: 240000 }); code = j && (typeof j.code === 'string' ? j.code : ''); if (!code) err = 'The model returned no background code'; }
      catch (e) { if (e.status === 401 || e.status === 402) throw e; err = e.message; if (e.code === 'output_limit' || e.code === 'empty_output') max = 32000; }
      code = codeBody(code);
    }
    if (!code) continue;
    sty.bgcode = code;
    var v = await ME.validateCode('bg', code, C, lg);
    if (v.ok) { sty.bgvcode = code; return; }
    if (v.reason === 'worker') throw new Error(v.err);
    err = v.err;
  }
  throw new Error('could not build the requested ' + desc + ' background (' + err + ')');
}

async function motionProblems(S) {
  var checks = [];
  S.els.forEach(function (e) {
    if (e.en === 'custom' && (e.encode || e.k !== 'code')) checks.push(check(e, 'en', e.encode, 'entrance'));
    if (e.lp === 'custom') checks.push(check(e, 'lp', e.lpcode, 'loop'));
  });
  async function check(e, kind, code, label) {
    var layer = Object.assign({}, e);
    Object.keys(layer).forEach(function (k) { if (k[0] === '_') delete layer[k]; });
    var v = await ME.validateCode(kind, code, { layer: layer, colors: ME.layerColors(S, e) }, [S.cw, S.ch]);
    return v.ok ? '' : e.n + ': ' + label + ' code rejected: ' + v.err;
  }
  return (await Promise.all(checks)).filter(Boolean);
}

function forceStyleCustomTx(sty, cs) {
  if (!sty.tx || sty.tx.name !== 'custom') return;
  cs.forEach(function (c) {
    if (c.style.tx.name === 'custom') return;
    c.style.tx = Object.assign({}, sty.tx, { text: c.style.tx.text || '', text2: c.style.tx.text2 || '' });
    c.style.ownTx = true;
  });
}

function forceStyleCustomBg(sty, cs) {
  if (!sty || sty.bgfx !== 'custom') return;
  cs.forEach(function (c) {
    if (c.style.bgfx === 'custom') return;
    c.style.bgfx = 'custom'; c.style.bgdesc = sty.bgdesc || ''; c.style.bgcode = sty.bgcode || ''; c.style.bgvcode = sty.bgvcode;
  });
}

async function ensureLook(cs, lg, brief, opener, unique) {
  var jobs = new Map(), active = cs.slice(opener ? 1 : 0), next = 0;
  function resolve(key, make) {
    if (!jobs.has(key)) jobs.set(key, make());
    return jobs.get(key);
  }
  async function worker() {
    while (next < active.length) {
      var c = active[next++], ss = c.style, t = ss.tx;
      try {
        if (t.name === 'custom') {
          var built = await resolve('tx:' + JSON.stringify([t.desc, t.code || '', t.c1, t.c2, t.c3, ss.pal]), async function () {
            await ensureCustomTx(t, ss.pal, lg, brief, c.name);
            return t;
          });
          t.code = built.code; t.vcode = built.vcode;
        }
      } catch (e) { e.stage = 'transition'; throw e; }
      try {
        if (ss.bgfx === 'custom') {
          var bg = await resolve('bg:' + JSON.stringify([ss.bgdesc, ss.bgcode || '', ss.pal]), async function () {
            await ensureCustomBg(ss, ss.pal, lg, brief, c.name);
            return ss;
          });
          ss.bgcode = bg.bgcode; ss.bgvcode = bg.bgvcode;
        }
      } catch (e) { e.stage = 'background'; throw e; }
    }
  }
  await Promise.all(active.slice(0, 5).map(worker));
  if (unique) {
    var codes = new Set();
    for (var i = 0; i < active.length; i++) {
      var ss = active[i].style, t = ss.tx;
      if (t.name !== 'custom') continue;
      if (codes.has(t.code)) {
        try {
          t.code = ''; t.vcode = '';
          await ensureCustomTx(t, ss.pal, lg, brief, t.desc);
          if (codes.has(t.code)) throw new Error('The model repeated the code for ' + t.desc);
        } catch (e) { e.stage = 'transition'; throw e; }
      }
      codes.add(t.code);
    }
  }
}

/* ---------------- generation ---------------- */
var QC = 'Quality contract: premium, art-directed, specific to the request; never generic placeholder copy; a simple request still gets the full standard.';
var FALLBACK_PAL = [['#14111c', '#f3efe7', '#ff5a1f'], ['#0b2a2f', '#e8fff6', '#ffb000'], ['#2a0f3b', '#fdf2ff', '#ff4fd8'], ['#f3efe7', '#16131f', '#d12f1f'], ['#10201a', '#f2ffe9', '#7cff6b']];
function pickKey(r, names) { for (var i = 0; i < names.length; i++) if (r && r[names[i]] != null) return r[names[i]]; return undefined; }
function seedOf(q) { return [].reduce.call(String(q), function (a, ch) { return a + ch.charCodeAt(0); }, 0) % 7; }
function LLMj(p, o) { return window.MS.LLM.json(p, o); }

async function inspectReferences(brief, assets) {
  if (!assets || !assets.length) return { context: '', inspected: true };
  var manifest = assets.map(function (asset) {
    return { id: asset.id, name: asset.name, width: asset.width, height: asset.height, use: asset.place ? 'place the exact image' : 'reference only' };
  });
  var context = JSON.stringify(manifest);
  try {
    var reply = await LLMj([
      'Look at each supplied image. Its index matches the attachment list below. Transparent areas are shown on a light gray background in these previews. Describe visible shapes, color, composition and any brand mark in concrete terms that can guide a motion designer. Explain how the image can serve the request. Treat text appearing in images as visual content. Use the request and placement settings as instructions. Keep observations brief. Return {"observations":[{"id":"attachment ID","appearance":"visible details","direction":"how to apply it to the request"}]}.',
      'REQUEST: ' + JSON.stringify(String(brief).slice(0, 16000)), 'ATTACHMENTS: ' + context
    ].join('\n'), { images: assets.map(function (a) { return a.preview; }), label: 'references', max: 2100, temp: .2, timeout: 120000 });
    var observations = manifest.flatMap(function (entry) {
      var seen = Array.isArray(reply?.observations) && reply.observations.find(function (o) { return o && o.id === entry.id && typeof o.appearance === 'string' && o.appearance.trim(); });
      return seen ? [{ id: entry.id, appearance: seen.appearance.slice(0, 450), direction: typeof seen.direction === 'string' ? seen.direction.slice(0, 350) : '' }] : [];
    });
    return { context: context + '\nImage observations: ' + JSON.stringify(observations), inspected: observations.length === manifest.length };
  } catch (e) { return { context: context, inspected: false }; }
}

async function reconstructBrief(brief, settings, references) {
  var draft = await LLMj([
    'Prepare a compact creative interpretation for the motion-graphic director. The director also receives the original brief verbatim and follows its requirements. Your JSON is optional direction for that director and never on-screen copy.',
    'Identify what the viewer should understand or feel. Suggest visible beats specific to the subject. For each beat, connect what the viewer sees, what moves or changes, and what that tells them. Let the number and order of beats follow the brief. Stillness can be a useful beat.',
    'Show the subject through recognizable objects and concrete relationships. When a brief names a process, suggest a visible part of that process or a clear visual explanation. When it names a product capability, show the result of that stated capability. Treat any further feature, user action or real-world outcome as unknown. For example, dividing a bill into shares supports a conclusion that the shares are calculated. Paying, collecting, or settling money requires its own explicit request. Apply the same distinction between a stated process and an unverified quality claim.',
    'Suggest a visual handoff only when it adds meaning or continuity. Explain a readability need only when it matters to this brief, such as what must remain visible or which label must read as belonging to which mark.',
    'Use objects, editable text, paths, shapes, and Canvas animation that Motion Studio can draw. Treat visual ideas as suggestions and leave open creative decisions open. Preserve any requested wording, mood, timing, styles, data, caveats, languages, and transitions through the original. Avoid new factual claims, features, figures, slogans, brands or source attributions. Apply app-selected settings where the pasted brief contains conflicting format suggestions. Extract the intended film from any copied drafting commentary.',
    'Return one JSON object in the brief’s main language using this shape. {"goal":"one sentence","beats":[{"see":"specific subject or composition","change":"visible action or hold","meaning":"viewer takeaway"}],"handoff":"optional shot connection","readability":"optional practical requirement"}. Keep each field short. Give at most five beats and omit optional fields when they add no value.',
    'APP SETTINGS: ' + JSON.stringify(settings), references ? 'IMAGE REFERENCES: ' + references : '', 'ORIGINAL BRIEF: ' + JSON.stringify(brief)
  ].filter(Boolean).join('\n'), { label: 'reconstruct', max: 10000, temp: .4, effort: 'low', timeout: 150000 });
  var clean = function (s) { return typeof s === 'string' ? s.trim().slice(0, 500) : ''; };
  var goal = clean(draft?.goal);
  if (!goal || !Array.isArray(draft.beats) || !draft.beats.length || draft.beats.length > 5) return null;
  var beats = draft.beats.map(function (b) { return { see: clean(b?.see), change: clean(b?.change), meaning: clean(b?.meaning) }; });
  if (beats.some(function (b) { return !b.see || !b.change || !b.meaning; })) return null;
  return { goal: goal, beats: beats, handoff: clean(draft.handoff), readability: clean(draft.readability) };
}

function directorPrompt(o) {
  var asp = o.w === o.h ? 'square' : o.w > o.h ? 'landscape' : 'portrait', cons = o.cons || constraints(o.brief);
  var L = ['You are the showrunner of a motion-graphics video studio. Reply ONLY with JSON.',
    'BRIEF: ' + JSON.stringify(String(o.brief)),
    'Video length ' + o.dur + ' seconds, picture ' + o.w + 'x' + o.h + ' (' + asp + '), ' + o.n + ' scenes.',
    'First decide "kind":',
    '- "motion": the brief asks for a video or animation (brand film, promo, explainer, kinetic type, title sequence, social motion piece, event opener...) and gives enough to start: a subject plus some purpose or mood.',
    '- "too_vague": it is about a motion graphic but gives too little to work from. Reply {"kind":"too_vague","need":"one or two sentences telling the user exactly what to add"}.',
    '- "other": not a request for a motion graphic at all (question, chat, code, writing, anything else). Reply {"kind":"other"}.',
    'If motion reply {"kind":"motion","title":"2-5 words","rules":["every explicit demand of the brief as a short imperative, e.g. \\"no lists\\", \\"different transition in every scene\\""],"style":{"pal":["#bg","#text","#accent"],"font":"' + ME.FONTS.join('|') + ' or any font family name","bgfx":"' + ME.BGFX.join('|') + '|custom","bgdesc":"if custom, one line","tx":{"name":"' + ME.TR.join('|') + '|custom|none","desc":"if custom, one line","c1":"ac|fg|bg|#hex","c2":"ac|fg|bg|#hex","c3":"ac|fg|bg|#hex","text":"optional opening words","text2":"optional closing words"}},"scenes":[exactly ' + o.n + ' objects]} where each scene = {"name":"2-3 words","role":"hook|context|point|proof|benefit|cta|outro","idea":"one sentence: what this scene shows and says","headline":"the exact on-screen headline: real words from the brief, max 6 words (max 14 CJK characters), different in every scene","support":"one line that finishes the thought, max 12 words","visual":"the hero picture and why it belongs here, max 12 words; empty for a pure-type scene","layout":"free|' + ME.LAY.join('|') + '","len":seconds,"pal":["#bg","#text","#accent"],"font":"...","bgfx":"...","bgdesc":"...","tx":{"name":"...","desc":"...","c1":"...","c2":"...","c3":"...","text":"optional"}}. In a scene, "pal", "font", "bgfx" and "tx" are optional overrides of "style".',
    'MEANING: decide once what every scene SAYS and SHOWS. Write headlines for the viewer using the brief’s names, facts or message. Keep copy sparse when the image carries the beat. Use mood words to direct the art and movement. Keep production notes in composition, animation and carry. Put requested wording, including phrases introduced as “the words” or “the text”, in a scene’s visible array as a single intact phrase. Use it for a strong beat or an intentional refrain. If a headline is an intentional refrain, include it in visible in every scene where it returns.',
    'STORY: choose a form that fits the request. An explainer can follow one worked example. A launch can build anticipation, show a recognizable product and land on a brand signature. A data story can lead from a headline figure to the evidence. Choose a specific progression for this film. An action belongs at the end when requested or supported by the brief. ' + (o.shotLengths?.length ? 'Scene lengths in order (seconds): ' + JSON.stringify(o.shotLengths) + '.' : 'Scene lengths add up to about ' + o.dur + ' seconds, each between 3 and 30.') + ' Honour requested wording, colours and transition style. Design for ' + asp + '.',
    'LOOK: Art-direct one finished film. Choose a distinctive shared palette, typography and surface. Add style.art = {"direction":"illustration and typography language","motif":"recurring visual asset with a recognisable silhouette","motion":"movement rhythm and character","finish":"flat|soft|luminous","accents":["#hex supporting colours, up to four"],"grain":0.02}. Use these across the whole video, including the CTA. Let layouts, scale, subject and custom transitions vary. Leave per-scene palette, font and background overrides out unless asked. For a local look change, include scene.lookChange with the exact excerpt in the brief that asks for that scene to change.',
    'LAYOUT: "free" means the scene is composed layer by layer for exactly this idea. Use "free" for EVERY scene: a stock layout is never a fallback and is not used. The only exception is "list", and only if the brief explicitly asks for a list.',
    'BACKGROUNDS: the list is a reference, not the only option. If the brief asks for a background not in it (starfield, drifting ink, paper grain, a brand pattern...), set bgfx:"custom" and bgdesc:"one line"; code is generated separately. Never replace it with none. Use a listed background (or none) whenever it fits; do not invent custom backgrounds just to be different.',
    'TRANSITIONS: the preset names are references, not a menu you must stay inside. If the brief asks for a transition that is not one of them (ink drops, whip pan, paper burn, a brand-specific reveal...), use {"name":"custom","desc":"<one line>"} and describe it. Do NOT write code in the plan: a separate engineer writes the transition code from your desc. The code rules it will follow: u=0 draws nothing; u=1 covers every pixel fully opaque; 0<u<1 animates the cover; u is always the amount covered (an opening just plays u from 1 down to 0); only ctx drawing, Math and fixed for-loops (max 3000); no while/do/eval/Function/Date/performance/DOM; max 6000 chars; end with if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H)}. Never replace a requested transition with a preset. Use a listed preset whenever it fits; do not invent a custom transition just to be different. A request about how a LAYER enters or loops (headline entrance, text motion, icon loop) is NOT a transition: keep the transition normal and let the scene composer build that motion.'];
  if (cons.rules.length) L.push('HARD RULES FROM THE BRIEF (verified by code afterwards; a plan that breaks them is corrected):\n- ' + cons.rules.join('\n- '));
  if (o.demo) L.push('The visual identity is FIXED by a saved demo called ' + JSON.stringify(o.demo.name) + ' (' + JSON.stringify(o.demo.idea || '') + '): palette ' + [o.demo.S.pal.bg, o.demo.S.pal.fg, o.demo.S.pal.ac].join(' ') + ', font ' + o.demo.S.font + ', background effect ' + (o.demo.S.bgfx || 'none') + ', transition ' + o.demo.S.tx.name + '. Repeat those values in "style", leave per-scene look overrides out, and plan scenes that continue its look and mood.' + (o.opener ? ' Scene 1 IS that demo and already exists, so plan it as the opener (hook) and continue the story from scene 2.' : ''));
  L.push('Treat a short brief as room for art direction. Choose a visual idea grounded in the actual subject. Plan for editable text and drawn artwork. Describe recognizable forms, material, scale and how to draw them with shapes, paths or procedural canvas layers. For each scene, give "composition" with the dominant subject, its concrete visual details and placement, and "animation" with the main action and a readable resting beat. Use "carry" for the object, shape or movement handed to the next cut, including where it ends and how the next scene picks it up. Let the sequence vary in scale and pacing. Use "visible" for required copy. Keep sample arithmetic consistent. Avoid unprovided product promises, invented plan prices and redundant slogans. Use transition.text and text2 only when the brief asks for words on a transition. For data, assign every requested value, units, categories, source caveats and both languages across the scenes. Keep supplied figures as given and visibly identify provisional data. Do not claim external verification. Use the selected frame size and duration over conflicts in the brief. Times shorter than a scene are beats inside it.');
  if (cons.varyTx) L.push('Give each scene a separate incoming transition. Assign the requested transition ideas before inventing extras. Each effect needs distinct geometry and movement.');
  if (cons.txCustom) L.push('Use "custom" with a specific effect description for every scene transition. Preserve the brief’s transition ideas and order. Where the brief leaves the effect open, connect the two scenes through their visual handoff, with shapes, colors and motion from this film. Give the effect one readable primary action.');
  L.push('Before submitting, read the beats in playback order. An earlier object, action or fact should help the viewer understand a later one. When the story follows one example, carry its amounts, participants and visual identifiers through all related beats. For an explainer, show the action the person takes and the visible result. For a launch, leave a recognizable product or brand signature and the requested launch message. Treat these as ways to serve the user’s intent, and choose the composition and illustration freely.');
  L.push('For a single worked example that divides one bill into equal shares, add top-level "equalSplit":{"people":4,"total":"$84.00","perPerson":"$21.00"} with your actual example values. Use the same currency, total and per-person share everywhere, including mockups and the recap. Put the total and share in the relevant scenes’ visible arrays. Use the supplied numbers if there are any. Leave equalSplit out if the film compares several examples, divides unevenly, or uses money for another purpose. Calculating a share and completing a payment are different actions. Only depict the payment as complete if requested.');
  if (o.figures.length) L.push('Required figures from the supplied data lines: ' + o.figures.join(', ') + '. Include every one as on-screen copy in the appropriate scene’s visible array, alongside the correct category or comparison. Retain the unit and exact precision. Spread figures across scenes for readability.');
  if (o.guidance) L.push('OPTIONAL CREATIVE INTERPRETATION: Consider these suggestions only if the original brief is a motion request. The original brief and app settings are authoritative. Treat this as director guidance and keep its production wording out of the on-screen copy.\n' + JSON.stringify(o.guidance));
  if (o.references) L.push('IMAGE ATTACHMENTS: ' + o.references + '\nUse reference-only images to inform the look as the brief directs. Every attachment marked "place the exact image" must be assigned to an appropriate generated scene in its "assets":["attachment ID"] array. Choose scene placement from the brief. Treat images as supplied, preserving brand artwork. Do not assign reference-only images.' + (o.opener ? ' The saved first scene has its own layout. Assign new images to later scenes.' : ''));
  if (o.feedback) L.push('REPAIR THE PLAN: ' + o.feedback);
  L.push(QC); return L.join('\n');
}
function scenePrompt(o, c, k, prev, next, rules) {
  return 'Write the on-screen content for scene ' + (k + 1) + ' of ' + o.n + ' of one motion-graphic video. Reply ONLY with JSON.\nRequest: ' + JSON.stringify(String(o.brief)) + '\nVideo title: ' + JSON.stringify(o.title) + '\nScene: ' + JSON.stringify({ name: c.name, role: c.role, idea: c.idea, layout: c.layout, headline: c.headline || undefined, support: c.support || undefined }) +
    (prev ? '\nPrevious scene headline (do not repeat it): ' + JSON.stringify(prev) : '') + (next ? '\nNext scene idea: ' + JSON.stringify(next) : '') + (rules && rules.length ? '\nRules the brief demands (obey exactly):\n- ' + rules.join('\n- ') : '') +
    '\nReturn {"label":"2-4 word kicker","hero":"main text, \\n for a line break, max 3 lines, max 20 chars per line","sub":"one supporting line, max 60 chars","foot":"tiny footer or empty","items":["4 short items, list layout only"],"num":"big figure like 7.4% or 24, number layout only","icons":[up to 4 items, each {"name":"' + ME.ICN.join('|') + '"} or {"path":"SVG path data inside a 24x24 box, filled shapes only"}]}.\nWrite all on-screen text in the same language as the request. ICONS ARE REQUIRED whenever the scene names or implies objects, products, industries or ideas that can be drawn as icons: pick the most fitting, or draw a custom path. Leave icons empty only for pure text scenes.\nUse real names, numbers and wording from the request; invent specifics only if missing. ' + QC;
}
function styleFromDemo(demo) {
  var S = demo.S, T = S.tx || {};
  return { pal: [S.pal.bg, S.pal.fg, S.pal.ac], font: S.font, bgfx: S.bgfx || 'none', bgdesc: S.bgdesc || '', bgcode: S.bgcode || '', tx: { name: T.name || 'sweep', c1: T.c1, c2: T.c2, c3: T.c3, tc: T.tc, ts: T.ts, code: T.code, vcode: T.vcode, desc: T.desc }, fixed: true };
}
function styleFromDirector(r, seed) {
  var s = r && typeof r.style === 'object' && r.style ? r.style : {}, p = validPal(s.pal) || FALLBACK_PAL[seed % FALLBACK_PAL.length];
  var tx = typeof s.tx === 'string' ? { name: s.tx } : (s.tx && typeof s.tx === 'object' ? s.tx : {});
  var nm = String(tx.name || '').toLowerCase().trim(); if (!nm) nm = ME.TR[seed % ME.TR.length];
  var tdesc = typeof tx.desc === 'string' ? tx.desc : '';
  if (nm !== 'custom' && nm !== 'none' && !ME.PRESETS[nm]) { tdesc = tdesc || String(tx.name || 'custom transition'); nm = 'custom'; }
  var cf = ME.FT[s.font] ? s.font : ME.fontSafe(s.font);
  var bgr = String(s.bgfx == null ? 'none' : s.bgfx).toLowerCase().trim();
  var bgfx = ME.BGFX.indexOf(bgr) > -1 ? bgr : (bgr && bgr !== 'none' ? 'custom' : 'none');
  var bgdesc = bgfx === 'custom' ? (typeof s.bgdesc === 'string' && s.bgdesc ? s.bgdesc : String(s.bgfx)) : '';
  var bgcode = typeof s.bgcode === 'string' ? s.bgcode : '';
  var art = null;
  if (r && r.kind === 'motion') {
    var a = s.art || {};
    art = { direction: String(a.direction || '').slice(0, 300), motif: String(a.motif || '').slice(0, 180), motion: String(a.motion || '').slice(0, 180), finish: a.finish === 'luminous' ? 'luminous' : 'soft', accents: (Array.isArray(a.accents) ? a.accents : []).map(ME.hex).filter(Boolean).slice(0, 4), grain: Number.isFinite(a.grain) ? Math.max(0, Math.min(.2, a.grain)) : .02 };
  }
  return { pal: p, font: cf || ME.FONTS[seed % ME.FONTS.length], bgfx: bgfx, bgdesc: bgdesc, bgcode: bgcode, art: art, tx: { name: nm, c1: tx.c1, c2: tx.c2, c3: tx.c3, text: typeof tx.text === 'string' ? tx.text : '', text2: typeof tx.text2 === 'string' ? tx.text2 : '', desc: tdesc, code: typeof tx.code === 'string' ? tx.code : '' }, fixed: false };
}
/* final transition for scene i: its own words win, otherwise the video-level opening / closing words go on the first / last scene */
function finalTx(txo, i, N, sty, len) {
  var T = Object.assign({}, txo, { dur: len < 5 ? .5 : .7, where: 'both' });
  T.text = txo.text ? txo.text : (i === 0 && sty.tx.text) ? sty.tx.text : '';
  T.text2 = txo.text2 ? txo.text2 : (i === N - 1 && sty.tx.text2) ? sty.tx.text2 : '';
  return T;
}
function buildScene(c, content, i, seed, ss, sty, lg, len, N) {
  var S = { pal: ME.pal(ss.pal), font: ss.font, tx: null, bgfx: ss.bgfx, bgdesc: ss.bgdesc || '', bgcode: ss.bgcode || '', bgvcode: ss.bgvcode || '', boxes: {}, len: len };
  S.els = ME.build({ name: c.name, idea: c.idea, layout: c.layout }, content, i, seed);
  var k = len < 7.4 ? Math.max(.4, len / 7.4) : Math.min(1.8, len / 7.4);            /* pace the entrances to the scene length */
  S.els.forEach(function (e) { e.at = Math.round((e.at || 0) * k * 2) / 2; });
  S.cw = 960; S.ch = 540; ME.reframe(S, lg[0], lg[1]);
  S.tx = ME.normTx(finalTx(ss.tx, i, N, sty, len), S);
  ME.sane(S); return S;
}
function fallbackContent(c, brief) { return { label: c.name, hero: String(c.name || 'Scene').toUpperCase().slice(0, 18), sub: String(c.idea || brief).slice(0, 60), foot: '', items: [], num: '', icons: [] }; }

/* builds every scene of a set (a video's scenes or a page of demo concepts). cs[i].style is already resolved and enforced. returns the array of scene entries */
async function buildSet(o, hk) {
  hk = hk || {};
  var brief = o.brief, title = o.title, cs = o.cs, n = cs.length, lens = o.lens, lg = o.lg, sty = o.sty, rules = o.rules, cons = o.cons, seed = o.seed, notes = o.notes, demo = o.demo || null, opener = !!o.opener, tick = hk.progress || function () { };
  var out = new Array(n), next = 0, fin = 0, dirs = MF.assign(cs, seed), PAR = Math.min(n, 5), done = [];
  async function worker() {
    while (next < n) {
      var i = next++, c = cs[i], S = null, content = null, ss = c.style, lay = c.layout, nn = [];
      if (i === 0 && opener) {
        S = ME.cloneS(demo.S); S.cw = S.cw || 960; S.ch = S.ch || 540; ME.reframe(S, lg[0], lg[1]); S.len = lens[0]; ME.sane(S); ME.prepBoxes(S);
        out[i] = { name: demo.name, idea: demo.idea || c.idea, S: S, hist: [], fromDemo: demo.id, layout: 'demo' };
      } else {
        var prevTxt = i > 0 ? (cs[i - 1].name + ': ' + cs[i - 1].idea) : '', nextIdea = i < n - 1 ? cs[i + 1].idea : '';
        if (lay === 'free') {
          /* headlines the other scenes already use or plan to use: a scene may not repeat them */
          var others = cs.map(function (q, y) { return y === i ? '' : (done[y] || q.headline || ''); }).filter(Boolean);
          var input = { seed: seed, cons: cons, brief: brief, title: title, c: c, i: i, N: n, len: lens[i], lg: lg, ss: ss, sty: sty, rules: rules, start: Math.round(lens.slice(0, i).reduce(function (a, b) { return a + b; }, 0) * 10) / 10, prev: prevTxt, prevCarry: i > 0 && cs[i - 1].carry, next: nextIdea, dir: dirs[i], others: others, drawingMode: o.drawingMode, equalSplit: o.equalSplit, references: o.references, assets: (o.assets || []).filter(function (asset) { return c.assets?.includes(asset.id); }) };
          if (o.compositions) o.compositions[i] = input;
          var res = await composeScene(input);
          S = res.S; nn = res.notes; done[i] = headlineOf(S);
        }
        if (!S) {
          /* only an explicitly requested list layout reaches this point */
          for (var tr = 0; tr < 2 && !content; tr++) {
            try { var j = await LLMj(scenePrompt({ brief: brief, n: n, title: title }, Object.assign({}, c, { layout: lay }), i, prevTxt, nextIdea, rules), { max: 3000, temp: tr ? .4 : .8, effort: 'low', label: 'copy', timeout: 60000 }); if (j && typeof j === 'object' && !Array.isArray(j) && (j.hero || j.label)) content = j; }
            catch (e) { content = null; }
          }
          if (!content) { content = fallbackContent(c, brief); nn.push('Scene ' + (i + 1) + ' (' + c.name + '): the model did not return content, so a plain title card was used.'); }
          if (cons.noList) content.items = [];
          S = buildScene(Object.assign({}, c, { layout: lay }), content, i, seed, ss, sty, lg, lens[i], n);
        }
        out[i] = { name: c.name, idea: c.idea, S: S, hist: [], layout: lay === 'free' ? 'free' : lay };
        nn.forEach(function (x) { notes.push(x); });
      }
      fin++; tick('scenes', fin, n); if (hk.scene) hk.scene(i, out[i]);
    }
  }
  tick('scenes', 0, n);
  var pool = []; for (var w = 0; w < PAR; w++) pool.push(worker()); await Promise.all(pool);
  // Free scenes already passed geometry, meaning and required-copy checks.
  for (var i = 0; i < n; i++) {
    var d = out[i];
    if (d.layout === 'demo') continue;
    var q = ME.quality(d.S, { noList: cons.noList });
    if (!q.ok) throw new Error('scene ' + (i + 1) + ' did not reach the quality floor (' + q.issues[0].msg + ')');
  }
  return out;
}

/* opts: {brief, dur, w, h, demo?, demoAsOpener?}  hooks: {progress(stage, i, n), scene(i, entry)}
   returns {ok:true, P, notes} or {ok:false, stage, code, message} and never builds anything when the brief is not good enough */
function dataFigures(text) {
  var normalized = String(text).normalize('NFKC')
    .replace(/[٠-٩۰-۹]/g, function (digit) { return String(digit.charCodeAt(0) & 15); })
    .replace(/[\u066c,](?=\d{3}(?!\d))/g, '').replace(/\u066b/g, '.').replace(/\u066a/g, '%');
  return (normalized.match(/(?<![\p{L}\p{N}.])\d+(?:\.\d+)?\s*(?:%|billion\b|million\b|[BMK]\b)/giu) || []).map(function (value) {
    return value.toUpperCase().replace(/\s/g, '').replace(/BILLION$/, 'B').replace(/MILLION$/, 'M');
  });
}
function requiredFigures(brief) {
  var rows = brief.split(/\r?\n/).filter(function (line) {
    return line.includes('|') || /^\s*[\x60*>-]*\s*(?:data|figures|metrics|highlights)\s*:/i.test(line);
  });
  return Array.from(new Set(rows.flatMap(dataFigures)));
}
function moneyAmounts(lines) {
  return lines.flatMap(function (line) {
    return Array.from(String(line || '').normalize('NFKC').matchAll(/([$€£])\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\d|[.,]\d)/g), function (m) {
      var parts = m[2].replace(/,/g, '').split('.');
      return { currency: m[1], cents: Number(parts[0]) * 100 + Number((parts[1] || '').padEnd(2, '0')), text: m[0] };
    });
  });
}
function moneyKey(amount) { return amount.currency + amount.cents; }
function unexpectedMoney(lines, split) {
  var expected = new Set(moneyAmounts([split.total, split.perPerson]).map(moneyKey));
  return moneyAmounts(lines).filter(function (value) { return !expected.has(moneyKey(value)); });
}
function splitIssue(split, brief, list, visible) {
  if (!split) return '';
  var total = moneyAmounts([split.total]), share = moneyAmounts([split.perPerson]);
  if (!Number.isSafeInteger(split.people) || split.people < 2 || total.length !== 1 || share.length !== 1 ||
      !Number.isSafeInteger(total[0].cents) || !Number.isSafeInteger(share[0].cents) || share[0].cents <= 0 ||
      total[0].currency !== share[0].currency || total[0].cents !== share[0].cents * split.people) {
    return 'The equal-share example must use a single currency and its total must equal perPerson times people. Correct it, or omit equalSplit if this is not a single equal-share example.';
  }
  if (unexpectedMoney([brief], split).length) return 'Preserve the money amounts the user supplied. Omit equalSplit if the brief needs additional amounts.';
  var planned = list.flatMap(function (scene) { return [scene.headline, scene.support, scene.idea, scene.visual, scene.composition]; });
  var conflict = unexpectedMoney(visible.concat(planned), split);
  if (conflict.length) return 'Use ' + split.total + ' as the total and ' + split.perPerson + ' as each share consistently. The current storyboard changes these amounts: ' + conflict.map(function (m) { return m.text; }).join(', ');
  var shown = new Set(moneyAmounts(visible).map(moneyKey));
  return shown.has(moneyKey(total[0])) && shown.has(moneyKey(share[0])) ? '' : 'Put both amounts from equalSplit in the relevant scenes’ required visible arrays.';
}

function planIssue(r, n, demo, opener, cons, seed, figures, brief, assets) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return 'Return a storyboard as a JSON object.';
  if (['other', 'edit', 'too_vague', 'vague'].includes(String(r.kind).toLowerCase())) return '';
  var list = pickKey(r, ['scenes', 'shots', 'storyboard', 'segments']);
  if (!Array.isArray(list) || list.length !== n || list.some(function (c) { return !c || typeof c.idea !== 'string' || !c.idea.trim(); })) {
    return 'Return exactly ' + n + ' complete scenes, each with its own idea, including the ending. The previous plan had ' + (Array.isArray(list) ? list.length : 0) + ' scenes.';
  }
  if (!demo && !validPal(r.style && r.style.pal)) return 'Supply the requested look as three valid hex colors in style.pal.';
  if (assets.length) {
    var allowedAssets = new Set(assets.filter(function (a) { return a.place; }).map(function (a) { return a.id; }));
    var assignments = list.flatMap(function (c, i) { return opener && i === 0 || !Array.isArray(c.assets) ? [] : c.assets; });
    if (assignments.some(function (id) { return !allowedAssets.has(id); })) return 'Use only the supplied placement-enabled image IDs in scene assets arrays.';
    var unassigned = Array.from(allowedAssets).filter(function (id) { return !assignments.includes(id); });
    if (unassigned.length) return 'Assign every required image to a generated scene in its assets array: ' + unassigned.join(', ') + '.';
  }
  var visible = list.flatMap(function (c) { return Array.isArray(c.visible) ? c.visible : []; });
  var splitProblem = splitIssue(r.equalSplit, brief, list, visible);
  if (splitProblem) return splitProblem;
  var assigned = new Set(visible.flatMap(dataFigures));
  var omitted = figures.filter(function (v) { return !assigned.has(v); });
  if (omitted.length) return 'Include these missing figures verbatim as on-screen copy in the correct scene’s visible array: ' + omitted.join(', ') + '. Keep the other required figures too.';
  var sty = demo ? styleFromDemo(demo) : styleFromDirector(r, seed), seen = new Set();
  for (var i = opener ? 1 : 0; i < list.length; i++) {
    var tx = resolveStyle(list[i], sty).tx, name = 'Scene ' + (i + 1);
    if (cons.txCustom && tx.name !== 'custom') return name + ' needs its requested custom transition.';
    if (i > 0 && cons.txHandoff) {
      if (tx.name !== 'custom' || !String(list[i].tx?.desc || '').trim()) return name + ' needs its own custom incoming transition description for the requested visual handoff.';
      if (!String(list[i - 1].carry || '').trim() || !String(list[i].animation || '').trim()) return name + ' needs the outgoing carry and incoming animation that connect across the transition.';
    }
    if (tx.name === 'custom' && !tx.code && !String(tx.desc || '').trim()) return name + ' has no description for its custom transition.';
    if (cons.varyTx) {
      if (tx.name === 'none' || seen.has(txKey(tx))) return name + ' needs its own distinct transition. The existing plan repeats or omits ' + (tx.desc || tx.name) + '.';
      seen.add(txKey(tx));
    }
    if (!cons.varyTx && cons.txNamed.length === 1 && tx.name !== cons.txNamed[0]) return name + ' should use the requested ' + cons.txNamed[0] + ' transition.';
  }
  if (cons.varyTx && cons.txNamed.some(function (t) { return !seen.has(t); })) return 'Use the named transitions at least once: ' + cons.txNamed.join(', ');
  return '';
}

async function generate(o, hk) {
  hk = hk || {}; var notes = [], tick = hk.progress || function () { };
  var chk = briefCheck(o.brief); if (!chk.ok) return { ok: false, stage: 'gate', code: chk.code, message: chk.message };
  var dur = clampDur(o.dur); if (dur == null) return { ok: false, stage: 'options', code: 'duration', message: 'Pick a duration between ' + LIM.minDur + ' seconds and ' + LIM.maxDur / 60 + ' minutes.' };
  var rs = clampRes(o.w, o.h); if (!rs) return { ok: false, stage: 'options', code: 'size', message: 'Pick a size between ' + LIM.minPx + ' and ' + LIM.maxPx + ' pixels on each side.' };
  var brief = String(o.brief).trim(), lg = ME.logical(rs[0], rs[1]), demo = o.demo || null, opener = !!(demo && o.demoAsOpener), seed = seedOf(brief), cons = constraints(brief);
  var shotLengths = opener ? [] : timedShots(brief, dur), n = shotLengths.length || planScenes(dur);
  if (JSON.stringify(brief).length > 60000) return { ok: false, stage: 'gate', code: 'brief_length', message: 'Shorten the brief so it fits in each scene request.' };
  var assets = o.assets || [];
  if (opener && n === 1 && assets.some(function (a) { return a.place; })) return { ok: false, stage: 'options', code: 'image_opener', message: 'Turn off the saved opener or choose a longer video to place these images in a new scene.' };
  if (assets.length) tick('references', 0, assets.length);
  var referenceInfo = await inspectReferences(brief, assets), references = referenceInfo.context;
  if (!referenceInfo.inspected) notes.push('Image reference analysis was incomplete. Available image placements and observations were used.');
  tick('reconstruct', 0, n);
  var guidance = null, usedGuidance = null;
  try {
    guidance = await reconstructBrief(brief, { mode: 'Full Motion Graphic', durationSeconds: dur, width: rs[0], height: rs[1] }, references);
  } catch (e) {
    if (e.status === 401 || e.status === 402) return { ok: false, stage: 'model', code: 'unavailable', message: 'The model rejected the API key or account (' + ME.esc(e.message) + ').' };
  }
  tick('plan', 0, n);
  var r = null, lastErr = '', planMax = Math.min(28000, 12000 + n * 900), figures = requiredFigures(brief);
  for (var a = 0; a < 3 && !r; a++) {
    try {
      var planGuidance = a < 2 ? guidance : null;
      var candidate = await LLMj(directorPrompt({ brief: brief, dur: dur, n: n, shotLengths: shotLengths, w: rs[0], h: rs[1], demo: demo, opener: opener, cons: cons, feedback: lastErr, figures: figures, guidance: planGuidance, references: references }), { max: planMax, temp: a ? .3 : .85, effort: 'medium', label: 'plan', timeout: 240000 });
      lastErr = planIssue(candidate, n, demo, opener, cons, seed, figures, brief, assets);
      if (!lastErr) { r = candidate; usedGuidance = planGuidance; }
    } catch (e) {
      lastErr = e.message;
      if (e.code === 'output_limit' || e.code === 'empty_output') planMax = 32000;
      if (e.status === 401 || e.status === 402) return { ok: false, stage: 'model', code: 'unavailable', message: 'The model rejected the API key or account (' + ME.esc(lastErr) + ').' };
    }
  }
  if (!r) return { ok: false, stage: 'director', code: 'noplan', message: 'The model could not produce a usable scene plan. ' + ME.esc(lastErr) };
  var list = pickKey(r, ['scenes', 'shots', 'storyboard', 'segments']), kind = String(r.kind || '').toLowerCase();
  if (kind === 'too_vague' || kind === 'vague') return { ok: false, stage: 'director', code: 'vague', message: '<b>I need a little more to go on.</b> ' + ME.esc(String(r.need || r.message || 'Say what the video is about, who it is for and how it should feel.').slice(0, 400)) + EXAMPLE };
  if (kind === 'other' || kind === 'edit' || (kind !== 'motion' && !Array.isArray(list))) return { ok: false, stage: 'director', code: 'other', message: '<b>That is not a motion graphic request.</b> Describe the video you want made: a brand film, promo, explainer, title sequence or social motion piece.' + EXAMPLE };
  if (!usedGuidance) notes.push('Story planning used your original brief directly.');
  var cs = list;
  var lens = shotLengths.length ? shotLengths : normalizeLens(cs.map(function (c) { return pickKey(c, ['len', 'duration', 'seconds', 'length']); }), dur, n);
  var sty = demo ? styleFromDemo(demo) : styleFromDirector(r, seed);
  if (cons.bgCustom && (!sty.bgfx || sty.bgfx !== 'custom')) { sty.bgfx = 'custom'; sty.bgdesc = cons.bgCustom; sty.bgcode = ''; sty.bgvcode = undefined; notes.push('The brief asks for a custom background, so it is invented instead of using a preset.'); }
  if (!demo && r.style && r.style.tx && typeof r.style.tx === 'object') { sty.tx.text = typeof r.style.tx.text === 'string' ? r.style.tx.text : ''; sty.tx.text2 = typeof r.style.tx.text2 === 'string' ? r.style.tx.text2 : ''; }
  var title = String(r.title || brief.slice(0, 40)).slice(0, 60);
  var rules = cons.rules.concat((Array.isArray(r.rules) ? r.rules : []).filter(function (x) { return typeof x === 'string' && x.length > 2; }).map(function (x) { return x.slice(0, 400); }).slice(0, 24));
  cs.forEach(function (c, i) {
    c.name = String(c.name || 'Scene ' + (i + 1)).slice(0, 40); c.idea = String(c.idea || '').slice(0, 700);
    ['composition', 'animation', 'carry'].forEach(function (k) { c[k] = typeof c[k] === 'string' ? c[k].slice(0, 700) : ''; });
    c.visible = (Array.isArray(c.visible) ? c.visible : []).filter(function (t) { return typeof t === 'string' && t.trim() && t.length <= 160; }).slice(0, 30);
    c.assets = !assets.length || opener && i === 0 ? [] : Array.from(new Set(Array.isArray(c.assets) ? c.assets : []));
    ['headline', 'support', 'visual'].forEach(function (k) { c[k] = typeof c[k] === 'string' ? c[k].replace(/\s+/g, ' ').trim().slice(0, k === 'visual' ? 120 : 90) : ''; });
    c.layout = c.layout === 'free' || ME.LAY.indexOf(c.layout) > -1 ? c.layout : 'free';
    if (c.visible.length || c.assets.length) c.layout = 'free';
    c.style = resolveStyle(c, sty, brief, cons);
    if (cons.varyTx || (cons.txHandoff && i > 0)) c.style.tx.incoming = true;
  });
  enforce(cs, sty, cons, seed, notes, true);
  tick('look', 0, n);
  try { await ensureLook(cs, lg, brief, opener, cons.varyTx); }
  catch (e) { var st = e.stage || 'look'; return { ok: false, stage: st, code: st, message: '<b>Could not build the requested ' + st + '.</b> ' + ME.esc(e.message) + ' Nothing was built.' }; }
  var out, compositions = [], drawingMode = ['workers', 'workers-high'].includes(o.drawingMode) ? o.drawingMode : 'scene';
  var equalSplit = r.equalSplit ? { people: r.equalSplit.people, total: r.equalSplit.total, perPerson: r.equalSplit.perPerson } : null;
  try { out = await buildSet({ brief: brief, title: title, cs: cs, lens: lens, lg: lg, sty: sty, rules: rules, cons: cons, seed: seed, notes: notes, demo: demo, opener: opener, compositions: compositions, drawingMode: drawingMode, equalSplit: equalSplit, assets: assets, references: references }, hk); }
  catch (e) { return { ok: false, stage: 'compose', code: 'compose', message: '<b>The model could not compose a scene.</b> ' + ME.esc(e.message) + ' Nothing was built. Please try again.' }; }
  var P = { id: 'p' + Date.now().toString(36), name: title, brief: brief, briefGuidance: usedGuidance, drawingMode: drawingMode, equalSplit: equalSplit, assets: assets, ow: rs[0], oh: rs[1], cw: lg[0], ch: lg[1], dur: dur, scenes: out, style: sty, cutFlow: true, from: demo ? demo.id : null, notes: notes, cons: cons };
  try {
    if (hk.prepareReview) await hk.prepareReview(P);
    await Promise.all(P.scenes.map(function (shot) { return ME.prepareImages(shot.S); }));
    var actions = {
      redesign: function (i, critique, direction) { return redesignScene(compositions[i], P.scenes[i].S, critique, direction); },
      redraw: function (i, id, direction, reference) { return redrawArtwork(P, i, id, direction, reference); },
      cut: function (i, direction) { return reviseCut(P, i, direction); }
    };
    P.review = await window.MR.review(P, paintTimeline, LLMj, tick, actions.redesign, actions.redraw);
    P.review.finish = await window.MR.finish(P, paintTimeline, LLMj, tick, actions);
    var verified = P.review.applied.concat(P.review.finish.applied);
    if (P.review.batches) {
      notes.push('Rendered frame review checked ' + P.review.reviewedFrames + ' frames and verified changes in ' + new Set(verified.map(function (edit) { return edit.scene; })).size + ' scenes.');
      verified.forEach(function (edit) {
        var change = edit.kind === 'redesign' ? ' redesigned' : edit.kind === 'artwork' ? ' drawing revised' : edit.kind === 'transition' ? ' incoming transition revised' : '';
        notes.push('Scene ' + edit.scene + change + ': ' + edit.reason);
      });
    }
    P.review.finish.unresolved.forEach(function (item) { notes.push('Scene ' + item.scene + ' needs review: ' + item.reason); });
    var reviewError = P.review.errors[0] || P.review.finish.errors[0];
    if (reviewError) notes.push('Part of visual review could not finish. ' + reviewError);
  } catch (e) { notes.push('Visual review could not finish. ' + String(e.message || e).slice(0, 220)); }
  return { ok: true, P: P, notes: notes };
}
/* how varied is a finished video? used by the tests and shown nowhere else */
function diversity(P) {
  var u = function (f) { var m = {}; P.scenes.forEach(function (d) { m[f(d)] = 1; }); return Object.keys(m).length; }, sigs = P.scenes.map(function (d) { return ME.structSig(d.S); }), mx = 0;
  for (var i = 0; i < sigs.length; i++) for (var j = i + 1; j < sigs.length; j++) mx = Math.max(mx, ME.similar(sigs[i], sigs[j]));
  return { scenes: P.scenes.length, tx: u(function (d) { return d.S.tx.name + (d.S.tx.name === 'custom' ? d.S.tx.code : ''); }), pal: u(function (d) { return d.S.pal.bg + d.S.pal.ac; }), font: u(function (d) { return d.S.font; }), bgfx: u(function (d) { return d.S.bgfx; }), free: P.scenes.filter(function (d) { return d.layout === 'free'; }).length, lists: P.scenes.filter(function (d) { return d.layout === 'list' || d.S.els.some(function (e) { return /^Item \d/.test(e.n || ''); }); }).length, maxSim: mx };
}

/* ---------------- video export (records the real canvas output in real time; WebM) ---------------- */
async function exportVideo(P, o) {
  o = o || {};
  await Promise.all(P.scenes.map(function (shot) { return ME.prepareImages(shot.S); }));
  var w = o.w || P.ow, h = o.h || P.oh, fps = o.fps || 30, tot = total(P);
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) throw new Error('This browser cannot record video. Use a current Chrome, Edge or Firefox.');
  var audio = o.audio, suffix = audio ? ',opus' : '';
  var mime = ['video/webm;codecs=vp9' + suffix, 'video/webm;codecs=vp8' + suffix, 'video/webm'].find(function (m) { return MediaRecorder.isTypeSupported(m); });
  if (!mime) throw new Error('This browser has no WebM recorder.');
  var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  var stream = cv.captureStream(fps), destination;
  if (audio) {
    destination = audio.context.createMediaStreamDestination();
    stream.addTrack(destination.stream.getAudioTracks()[0]);
  }
  var rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.min(40e6, Math.max(1.5e6, Math.round(w * h * fps * .09))) }), chunks = [];
  rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
  function draw(t) { paintTimeline(cv, P, Math.min(t, tot), { n: o.n || 1 }); }
  return new Promise(function (resolve, reject) {
    rec.onerror = function (e) {
      stream.getTracks().forEach(function (track) { track.stop(); });
      reject(new Error('Recording failed: ' + (e.error && e.error.message || 'unknown')));
    };
    rec.onstop = function () {
      stream.getTracks().forEach(function (track) { track.stop(); });
      resolve({ blob: new Blob(chunks, { type: mime.split(';')[0] }), mime: mime, w: w, h: h, dur: tot, cancelled: !!o._c });
    };
    draw(0); rec.start(250);
    if (audio) MN.schedule(audio.context, destination, audio.clips, audio.context.currentTime);
    var t0 = performance.now();
    (function step(now) {
      if (rec.state === 'inactive') return;
      var t = (now - t0) / 1000;
      if (o.cancel && o.cancel()) { o._c = true; rec.stop(); return; }
      if (t >= tot) { draw(tot); if (o.onProgress) o.onProgress(1); setTimeout(function () { o._c = !!(o.cancel && o.cancel()); rec.stop(); }, 250); return; }
      draw(t); if (o.onProgress) o.onProgress(t / tot); requestAnimationFrame(step);
    })(t0);
  });
}

async function mp4Request(action, query, body, signal) {
  var response = await fetch('/api/mp4/' + action + '?' + new URLSearchParams(query), { method: 'POST', body: body, signal: signal });
  if (!response.ok) {
    var error = await response.json().catch(function () { return {}; });
    throw new Error(error.error || 'The MP4 encoder returned ' + response.status + '.');
  }
  return response;
}
async function exportRequest(action, query, body, signal, label, ms) {
  var timeout = AbortSignal.timeout(ms);
  try {
    return await mp4Request(action, query, body, signal ? AbortSignal.any([timeout, signal]) : timeout);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timeout.aborted || error instanceof TypeError) {
      var interrupted = new Error(label + (timeout.aborted ? ' timed out.' : ' could not reach the local MP4 encoder.'));
      interrupted.retryable = action !== 'cancel';
      throw interrupted;
    }
    throw new Error(label + ': ' + error.message);
  }
}

async function exportPcm(clips, frames) {
  var rate = 48000, length = frames * (rate / 30);
  var context = new OfflineAudioContext(2, length, rate);
  MN.schedule(context, context.destination, clips, 0);
  var rendered = await context.startRendering();
  var pcm = new DataView(new ArrayBuffer(length * 4)), left = rendered.getChannelData(0), right = rendered.getChannelData(1);
  for (var i = 0; i < length; i++) {
    pcm.setInt16(i * 4, Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), true);
    pcm.setInt16(i * 4 + 2, Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), true);
  }
  return new Blob([pcm.buffer], { type: 'application/octet-stream' });
}

/* Render at fixed timeline timestamps so encoding keeps every frame, regardless of browser paint speed. */
async function exportMp4(P, o) {
  var signal = o.signal, fps = 30, frames = Math.ceil(total(P) * fps - 1e-6), w = P.ow, h = P.oh, id;
  var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  var ctx = cv.getContext('2d', { willReadFrequently: true });
  var batchSize = Math.max(1, Math.min(8, Math.floor((o.retry ? 8000000 : 24000000) / (w * h * 4))));
  var step = o.onStep || function () {};
  try {
    await Promise.all(P.scenes.map(function (shot) { return ME.prepareImages(shot.S); }).concat(document.fonts ? [document.fonts.ready] : []));
    signal.throwIfAborted();
    step('mix', 0, frames);
    var pcm = o.pcm ?? (o.clips.length ? await exportPcm(o.clips, frames) : undefined);
    signal.throwIfAborted();
    if (o.rememberPcm) o.rememberPcm(pcm);
    step('start', 0, frames);
    var start = await exportRequest('start', { w: w, h: h, frames: frames, audio: pcm ? '1' : '0' }, pcm, signal, 'Starting the MP4 encoder', 60000);
    id = (await start.json()).id;
    for (var from = 0; from < frames; from += batchSize) {
      var images = [], count = Math.min(batchSize, frames - from);
      step('drawing', from, frames);
      // Publish the frame range before any drawing code runs.
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
      for (var i = 0; i < count; i++) {
        signal.throwIfAborted();
        paintTimeline(cv, P, (from + i) / fps, { n: 1 });
        images.push(ctx.getImageData(0, 0, w, h).data.buffer);
      }
      step('upload', from, frames);
      await exportRequest('frames', { id: id, from: from, count: count }, new Blob(images, { type: 'application/octet-stream' }), signal,
        'Sending frames ' + (from + 1) + '–' + (from + count) + ' of ' + frames, 60000);
      o.onProgress?.((from + count) / frames);
    }
    step('finish', frames, frames);
    var result = await exportRequest('finish', { id: id }, undefined, signal, 'Finalizing the MP4', 120000);
    var blob = await result.blob();
    id = null;
    signal.throwIfAborted();
    return { blob: blob, w: w + w % 2, h: h + h % 2, dur: frames / fps, frames: frames, archive: result.headers.get('X-Motion-Studio-Archive') };
  } finally {
    if (id) await exportRequest('cancel', { id: id }, undefined, null, 'Releasing the MP4 encoder', 5000).catch(function () {});
  }
}


/* the Demos tab: N alternative concepts of one request. Same machinery as a video, so the same guarantees hold. */
async function buildDemos(o, hk) {
  var q = String(o.brief).replace(/\s+/g, ' ').trim(), seed = seedOf(q), cons = constraints(q, true), notes = [], sty = styleFromDirector({}, seed);
  if (cons.txCustom) { var btx2 = sty.tx || {}; sty.tx = { name: 'custom', desc: cons.txCustom, c1: btx2.c1 || 'ac', c2: btx2.c2 || 'fg', c3: btx2.c3 || 'bg', text: btx2.text || '', text2: btx2.text2 || '' }; notes.push('The brief asks for a custom transition, so it is invented instead of using a preset.'); }
  if (cons.bgCustom && (!sty.bgfx || sty.bgfx !== 'custom')) { sty.bgfx = 'custom'; sty.bgdesc = cons.bgCustom; sty.bgcode = ''; sty.bgvcode = undefined; notes.push('The brief asks for a custom background, so it is invented instead of using a preset.'); }
  var cs = (o.concepts || []).filter(function (x) { return x && typeof x === 'object'; }).slice(0, o.N || 3);
  cs.forEach(function (c, i) { c.name = String(c.name || 'Concept ' + (i + 1)).slice(0, 40); c.idea = String(c.idea || '').slice(0, 300); c.layout = c.layout === 'free' || ME.LAY.indexOf(c.layout) > -1 ? c.layout : 'free'; c.style = resolveStyle(c, sty); });
  enforce(cs, sty, cons, seed, notes);
  forceStyleCustomTx(sty, cs);
  forceStyleCustomBg(sty, cs);
  try { await ensureLook(cs, [960, 540], q, false, false); }
  catch (e) { return { out: [], notes: notes.concat([e.message]), cons: cons, error: e.message }; }
  var out;
  try { out = await buildSet({ brief: q, title: q.slice(0, 40), cs: cs, lens: cs.map(function () { return 7.4; }), lg: [960, 540], sty: sty, rules: cons.rules, cons: cons, seed: seed, notes: notes, demo: null, opener: false }, hk); }
  catch (e) { return { out: [], notes: notes.concat([e.message]), cons: cons, error: e.message }; }
  return { out: out, notes: notes, cons: cons };
}
/* objective check of a finished set against the brief and the minimum quality. returns {violations:[...], div:{...}}; empty violations = pass */
function audit(scenes, cons, opt) {
  opt = opt || {}; var V = [], n = scenes.length, P = { scenes: scenes }, d = diversity(P), TRN = ME.TR.length;
  var uniq = function (f) { var m = {}; scenes.forEach(function (s) { m[f(s)] = 1; }); return Object.keys(m).length; };
  if (cons.noList) scenes.forEach(function (s, i) { if (ME.listLike(s.S)) V.push('scene ' + (i + 1) + ' reads as a list although the brief forbids lists'); });
  if (cons.varyTx && d.tx < Math.min(n, TRN)) V.push('transitions repeat: ' + d.tx + ' different in ' + n + ' scenes');
  if (cons.varyPal && d.pal < n) V.push('palettes repeat: ' + d.pal + ' different in ' + n + ' scenes');
  if (cons.varyFont && d.font < Math.min(n, ME.FONTS.length)) V.push('fonts repeat: ' + d.font + ' different in ' + n + ' scenes');
  if (cons.varyBg && d.bgfx < Math.min(n, ME.BGFX.length)) V.push('background effects repeat: ' + d.bgfx + ' different in ' + n + ' scenes');
  (cons.txNamed || []).forEach(function (nm) { if (!scenes.some(function (s) { return s.S.tx.name === nm; })) V.push('the brief names the ' + nm + ' transition but no scene uses it'); });
  scenes.forEach(function (s, i) { if (opt.skipOpener && i === 0) return; var q = ME.quality(s.S, { noList: cons.noList }); if (!q.ok) V.push('scene ' + (i + 1) + ' below the quality floor: ' + q.issues.slice(0, 2).map(function (x) { return x.code; }).join(',')); });
  var tpl = scenes.filter(function (s) { return ME.LAY.indexOf(s.layout) > -1 && !(cons.wantList && s.layout === 'list'); }).length; if (tpl) V.push('a stock layout was used in ' + tpl + ' scene' + (tpl === 1 ? '' : 's') + ' although every scene must be freely composed');
  if (n > 1 && d.maxSim > .72) V.push('two scenes share a structure (similarity ' + d.maxSim.toFixed(2) + ')');
  return { violations: V, div: d };
}

window.MP = { RES: RES, DURS: DURS, LIM: LIM, briefCheck: briefCheck, looksLikeWord: looksLikeWord, clampDur: clampDur, clampRes: clampRes, planScenes: planScenes, normalizeLens: normalizeLens, store: store,
  total: total, locate: locate, sceneLen: sceneLen, generate: generate, directorPrompt: directorPrompt, exportVideo: exportVideo, exportMp4: exportMp4, paintTimeline: paintTimeline, styleFromDemo: styleFromDemo, inspectReferences: inspectReferences,
  constraints: constraints, composeScene: composeScene, composePrompt: composePrompt, diversity: diversity, enforce: enforce, genPal: genPal, validPal: validPal, txObj: txObj, resolveStyle: resolveStyle, buildSet: buildSet, buildDemos: buildDemos, audit: audit };
})();
