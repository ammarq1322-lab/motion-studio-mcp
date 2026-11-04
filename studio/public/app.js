/* Motion Studio app: generation flow, universal edit pipeline, Studio. All drawing/validation lives in engine.js (window.ME). */
(function () {
'use strict';
var ME = window.ME, MP = window.MP, MCP = window.MotionMCP, esc = ME.esc, $ = function (s) { return document.querySelector(s); };
['700 20px Lora', '800 20px Inter', '700 20px Poppins', '400 20px "Bebas Neue"', '400 20px Pacifico', '700 20px "Playfair Display"', '700 20px "Space Grotesk"'].forEach(function (f) { try { document.fonts.load(f); } catch (e) { } });

/* ================= model access (through the local server; the key never reaches the browser) ================= */
var LLM = { json: async function (p, o) {
  o = o || {};
  var r = await fetch(o.images ? '/api/review' : '/api/llm', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, MCP.headers()), body: JSON.stringify({ prompt: p, images: o.images, max_tokens: o.max || 1500, temperature: o.temp == null ? 0.9 : o.temp, effort: o.effort, label: o.label, timeout: o.timeout }) }), d;
  try { d = await r.json(); } catch (e) { d = { error: 'Bad response from server' }; }
  if (!r.ok) throw Object.assign(new Error(d.error || 'LLM error'), { code: d.code, status: d.status || r.status });
  return d;
} };

var assetNumber = 0;
async function readAttachment(file) {
  if (file.size > 12 * 1024 * 1024) throw Error('Choose an image under 12 MB.');
  var vector = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
  var url = URL.createObjectURL(vector && file.type !== 'image/svg+xml' ? new Blob([file], { type: 'image/svg+xml' }) : file);
  try {
    var img = new Image(); img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw Error('This file has no visible image.');
    var canvas = document.createElement('canvas'), side = Math.max(img.naturalWidth, img.naturalHeight);
    var cap = vector ? 1600 : Math.min(2048, side), src;
    do {
      var scale = cap / side;
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      src = canvas.toDataURL(vector ? 'image/png' : 'image/webp', .92);
      cap = Math.floor(cap * .75);
    } while (src.length > 1000000 && cap > 80);
    if (src.length > 1000000) throw Error('This image could not be prepared for the canvas.');
    var preview = document.createElement('canvas'), pscale = Math.min(1, 600 / Math.max(canvas.width, canvas.height));
    preview.width = Math.max(1, Math.round(canvas.width * pscale)); preview.height = Math.max(1, Math.round(canvas.height * pscale));
    var ctx = preview.getContext('2d'); ctx.fillStyle = '#e8e8e8'; ctx.fillRect(0, 0, preview.width, preview.height);
    ctx.drawImage(canvas, 0, 0, preview.width, preview.height);
    return { id: 'image-' + (++assetNumber), name: file.name.slice(0, 120), width: canvas.width, height: canvas.height, src: src, preview: preview.toDataURL('image/jpeg', .85), place: false };
  } finally { URL.revokeObjectURL(url); }
}

function attachmentPanel(id, placeInScene) {
  var panel = $(id), button = panel.querySelector('button'), input = panel.querySelector('input');
  var grid = panel.querySelector('.asset-list'), status = panel.querySelector('.asset-status'), entries = [], loading = false;
  function draw() {
    grid.replaceChildren();
    entries.forEach(function (asset) {
      var row = document.createElement('div'); row.className = 'asset-row';
      var thumbnail = document.createElement('img'); thumbnail.src = asset.src; thumbnail.alt = '';
      var name = document.createElement('span'); name.textContent = asset.name;
      var usage = document.createElement('select'); usage.setAttribute('aria-label', 'Use ' + asset.name);
      usage.add(new Option('Reference only', 'reference'));
      usage.add(new Option(placeInScene ? 'Use as a layer in the edit' : 'Place in the video', 'place'));
      usage.value = asset.place ? 'place' : 'reference';
      usage.onchange = function () { asset.place = usage.value === 'place'; };
      row.append(thumbnail, name, usage);
      if (placeInScene) {
        var add = document.createElement('button'); add.type = 'button'; add.textContent = 'Add to scene';
        add.onclick = function () { placeInScene(asset); }; row.append(add);
      }
      var remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + asset.name); remove.onclick = function () { entries.splice(entries.indexOf(asset), 1); draw(); };
      row.append(remove); grid.append(row);
    });
  }
  button.onclick = function () { input.click(); };
  input.onchange = async function () {
    var files = Array.from(input.files || []), destination = entries, issues = [];
    input.value = ''; if (!files.length) return;
    loading = true; button.disabled = true; status.textContent = 'Preparing images…';
    try {
      for (var file of files) {
        if (destination.length >= 6) { issues.push('Up to six images can be attached.'); break; }
        try { destination.push(await readAttachment(file)); }
        catch (e) { issues.push('Could not open ' + file.name + '. ' + (file.size > 12 * 1024 * 1024 ? 'Choose an image under 12 MB.' : 'Choose a supported image or SVG.')); }
      }
      if (destination === entries) { draw(); status.textContent = issues.join(' '); }
    } finally { loading = false; button.disabled = false; }
  };
  return { list: function () { return entries.map(function (a) { return Object.assign({}, a); }); }, loading: function () { return loading; }, set: function (assets) { entries = assets.map(function (a) { return Object.assign({}, a); }); status.textContent = ''; draw(); } };
}

var projectImages = attachmentPanel('#project-assets');
var studioImages = attachmentPanel('#studio-assets', placeStudioImage), studioImageOwner = null;

/* ================= the universal edit pipeline ================= */
var EX_TX = 'var n=10;for(var i=0;i<n;i++){var g=Math.min(1,Math.max(0,(u-i*.04)/.6));ctx.fillStyle=i%2?C.a:C.b;ctx.fillRect(i*W/n,d>0?0:H*(1-g),W/n+1,H*g)}if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H)}';
var EX_EL = 'ctx.strokeStyle=C.c;ctx.lineWidth=4;ctx.beginPath();ctx.arc(0,0,30*p,0,6.3);ctx.stroke();ctx.fillStyle=C.c;for(var i=0;i<3;i++){ctx.beginPath();ctx.arc(30*Math.cos(t*2+i*2.1),30*Math.sin(t*2+i*2.1),7,0,6.3);ctx.fill()}';
var LKEYS = ['id', 'n', 'k', 'assetId', 't', 'x', 'y', 's', 'w', 'h', 'r', 'c', 'c2', 'o', 'rot', 'glow', 'en', 'lp', 'at', 'f', 'al', 'ls', 'mw', 'ol', 'olw', 'hollow', 'ic', 'sh', 'lw', 'rad'];
function layerJSON(e) { var o = {}; LKEYS.forEach(function (k) { if (e[k] != null) o[k] = typeof e[k] === 'number' ? Math.round(e[k] * 100) / 100 : e[k]; }); if (e.path) o.path = String(e.path).slice(0, 200); if (e.k === 'code') o.code = String(e.code || '').slice(0, 1500); return o; }
function stateJSON(S) {
  var T = S.tx || {}, t = { name: T.name, c1: T.c1, c2: T.c2, c3: T.c3, text: T.text || '', text2: T.text2 || '', tc: T.tc || '', ts: T.ts || 0, where: T.where, dur: T.dur };
  if (T.name === 'custom') { t.desc = T.desc || ''; t.code = String(T.code || '').slice(0, 2000); }
  return JSON.stringify({ scene: { size: (S.cw || 960) + 'x' + (S.ch || 540), len: S.len || 7.4, bg: S.pal.bg, fg: S.pal.fg, ac: S.pal.ac, mu: S.pal.mu, font: S.font, bgfx: S.bgfx || 'none', speed: S.speed || 1, grain: S.grain == null ? 0.05 : S.grain }, transition: t, layers: S.els.map(layerJSON) });
}
var SCHEMA = [
  'You are the edit engine of a motion-graphics studio. Turn the user\'s request into ONE JSON object that edits the scene below. Reply with JSON only.',
  'Canvas 960x540, origin top-left. The clip loops every 8 seconds: the transition opens the clip, layers animate in, then the transition closes it.',
  '',
  'REPLY SHAPE (every key optional, include only what the request needs):',
  '{"reply":"one short sentence saying what you changed","patch":[{"id":"<layer id>", ...props}],"add":[{"k":"text|icon|shape|code|rule|dot", ...props}],"remove":["<layer id>"],"order":["<layer ids, back to front>"],"scene":{...},"transition":{...}}',
  '',
  'LAYER props: t text ("\\n" = line break) | x,y position px (text: y is the baseline, x is the left/centre/right edge by al; icons, shapes and graphics are centred on x,y) | s size px | w,h shape size | c colour: "fg","ac","mu" or any #hex or plain colour name | c2 second colour (gradient) | o opacity .05-1 | rot degrees | glow 0-80 | en entrance: ' + ME.EN.join('|') + ' | lp loop: ' + ME.LP.join('|') + ' | at start beat 0-8 (1 beat = 0.5 s) | f font: ' + ME.FONTS.join('|') + ' or any font family name | al l|c|r | ls letter spacing | mw max text width | ol outline colour | olw outline width | hollow true|false | ic icon: ' + ME.ICN.join('|') + ' | path custom icon as SVG path data (24x24 box, filled shapes, commands M L H V C Q A Z only) | sh shape: ' + ME.SHAPES.join('|') + ' (path = custom SVG path data in a 24x24 box, filled) | lw ring/line width | rad corner radius | r dot radius | n layer name | code JS (k="code" layers) | encode: body of function(ctx,p,t,e) used when en="custom" | lpcode: body of function(ctx,t,e) used when lp="custom".',
  'CUSTOM MOTION: if the requested entrance or loop is not one of the listed names, use en:"custom" + encode, or lp:"custom" + lpcode, and build the motion in code (apply ctx transforms and globalAlpha; the layer itself is drawn after the code). Same forbidden list as custom graphics, max 6000 chars. Never replace a requested motion with a different preset.',
  'SCENE props: bg, fg, ac (#hex colours), font (' + ME.FONTS.join('|') + '), bgfx (' + ME.BGFX.join('|') + ' or custom with bgcode = body of function(ctx,W,H,t,C,rnd)), speed 0.5-2, grain 0-0.2, len 3-30 (how many seconds this scene lasts).',
  'TRANSITION props: name = a preset (' + ME.TR.map(function (n) { return n + ' (' + ME.PDESC[n] + ')'; }).join('; ') + ') or "none" or "custom" | c1,c2,c3 the three layer colours ("ac","fg","bg" or #hex) | text = words shown big in the middle while the screen is covered at the START ("\\n" = line break) | text2 = words shown at the END | tc text colour | ts text size 24-160 | where both|open|close | dur 0.4-2 seconds | desc one line description | code (with name "custom").',
  '',
  'CUSTOM TRANSITION: name "custom" plus code = the BODY of function(ctx,W,H,u,d,C,rnd). W=960,H=540. u = cover amount 0..1: at u=0 draw NOTHING, at u=1 paint EVERY pixel fully opaque (no gaps, no transparency), in between animate the cover. d=+1 while covering at the end, d=-1 while uncovering at the start, so flip direction with d. C.a, C.b, C.c are the transition\'s three colours (also C.bg C.fg C.ac C.mu). rnd(i) gives a stable random 0..1. Allowed: ctx drawing calls, Math, for-loops with a fixed bound (max 3000 iterations). FORBIDDEN: while, do, for(;;), eval, Function, constructor, this, canvas, Object, Date, performance, window, document, fetch, DOM, network, square-bracket string access like ctx["x"], text drawing (use the text field instead). Max 6000 characters. Always end with: if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H)}',
  'CUSTOM GRAPHIC LAYER: {"k":"code","x":480,"y":270,"s":140,"code":"..."} where code = BODY of function(ctx,p,t,C,rnd). It draws around the origin inside -50..50 (s=100 is natural size). p = entrance progress 0..1, t = seconds since it appeared, C.c = the layer colour (also C.fg C.ac C.bg C.mu). It must show something at p=1. Same forbidden list as above. Use it for anything the icon library and shapes cannot draw.',
  '',
  'RULES: Do exactly what the user asks, however unusual. If no property covers it, build it: layers, a custom graphic, or a custom transition. Never refuse and never answer with prose only. Words the user wants shown during the transition go in transition.text / text2. Requests about the transition, wipe, cut, intro or outro are about the transition object, not about layers. Change only what was asked, use the exact layer ids from the state, and keep everything legible (contrast, size and position limits are enforced for you). To send a layer to the back, list every other layer in "order".',
  '',
  'EXAMPLE 1  request "make the headline red and say WAKE UP"  ->  {"reply":"Headline is red and reads WAKE UP.","patch":[{"id":"e3","t":"WAKE UP","c":"#e63946"}]}',
  'EXAMPLE 2  request "put IGNITE in the transition in gold"  ->  {"reply":"The transition now says IGNITE in gold.","transition":{"text":"IGNITE","c1":"#d4a017","c2":"#14111c"}}',
  'EXAMPLE 3  request "a brand new transition with vertical bars"  ->  ' + JSON.stringify({ reply: 'New bar transition.', transition: { name: 'custom', desc: 'vertical bars', code: EX_TX } }),
  'EXAMPLE 4  request "add an orbiting graphic"  ->  ' + JSON.stringify({ reply: 'Added an orbiting graphic.', add: [{ k: 'code', n: 'Orbit', x: 480, y: 270, s: 140, c: 'ac', code: EX_EL }] })
].join('\n');

function schemaFor(S) {
  var w = S.cw || 960, h = S.ch || 540, len = S.len || 7.4, mx = Math.max(8, Math.round(len * 2) - 7);
  return SCHEMA.replace('Canvas 960x540, origin top-left. The clip loops every 8 seconds: the transition opens the clip, layers animate in, then the transition closes it.', 'Canvas ' + w + 'x' + h + ', origin top-left. The scene lasts ' + len + ' seconds: the transition opens it, layers animate in, then the transition closes it.')
    .replace('W=960,H=540.', 'W=' + w + ',H=' + h + '.').replace('at start beat 0-8 (1 beat = 0.5 s)', 'at start beat 0-' + mx + ' (1 beat = 0.5 s)');
}
function editPrompt(S, q, o, extra) {
  var sel = o.selId, el = sel && sel[0] !== '@' ? ME.findEl(S, sel) : null, L = [schemaFor(S), '', 'CURRENT STATE: ' + stateJSON(S)];
  if (el) L.push('SELECTED LAYER: id ' + el.id + ' ("' + (el.n || el.k) + '"). Target it by its exact id. While a layer is selected, changes to any other layer are ignored; scene and transition changes are still allowed.');
  else if (sel === '@tx') L.push('SELECTED: the TRANSITION. Unless the request clearly names something else, it is about the transition.');
  else if (sel === '@scene') L.push('SELECTED: the SCENE (background, colours, fonts, effects). Unless the request clearly names something else, it is about the scene.');
  if (o.region) L.push('The user drew a box at x=' + Math.round(o.region.x) + ' y=' + Math.round(o.region.y) + ' w=' + Math.round(o.region.w) + ' h=' + Math.round(o.region.h) + '. Put every new layer inside it.');
  if (S.els.some(function (layer) { return layer.k === 'image'; })) L.push('Existing image layers use x and y for the centre and w and h for the box. Use w and h to resize while preserving the source proportions. Image layers accept the same opacity and motion controls as other graphics.');
  if (o.references) L.push('ATTACHED IMAGES: ' + o.references + '\nUse reference-only images for guidance. To place an attachment enabled for placement, add {"k":"image","asset":"attachment ID","x":centreX,"y":centreY,"w":width,"h":height,"en":"fade"}. Use the exact supplied image. Image layers can be moved, resized by their w and h, and animated like other layers. To replace an image with an attachment, remove its old layer ID and add the attachment at the same placement.');
  if (extra) L.push('', extra);
  L.push('', 'Request: ' + JSON.stringify(String(q).slice(0, 1200)));
  return L.join('\n');
}
function repairNote(prev, fails) {
  return 'REPAIR: your previous reply was applied, but these parts could not be applied:\n- ' + fails.join('\n- ') + '\nYour previous reply was: ' + JSON.stringify(prev).slice(0, 2500) + '\nReturn ONLY a JSON object with corrected versions of the failed parts, in the same shape. Fix custom code against the rules above (read the error). If a part is genuinely impossible, leave it out. Do not repeat parts that already worked.';
}
var KNOWN = ['reply', 'message', 'scene', 'global', 'theme', 'transition', 'tx', 'trans', 'patch', 'patches', 'modify', 'update', 'updates', 'elements', 'edit_elements', 'add', 'new', 'create', 'additions', 'remove', 'delete', 'deletes', 'removals', 'order', 'z_order', 'layers', 'edit', 'result', 'ops', 'operations', 'changes'];
/* Models often reply with a flat set of properties, or a patch without an id. Route those to the selected target. */
function coerceEdit(r, o) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return r;
  var keys = Object.keys(r), sel = o.selId;
  if (keys.length && !keys.some(function (k) { return KNOWN.indexOf(k) > -1; })) {
    var flat = {}; keys.forEach(function (k) { if (k !== 'reply' && k !== 'message') flat[k] = r[k]; });
    if (sel === '@tx') return { reply: r.reply, transition: flat };
    if (sel === '@scene') return { reply: r.reply, scene: flat };
    if (sel) return { reply: r.reply, patch: [Object.assign({ id: sel }, flat)] };
    return r;
  }
  ['patch', 'patches', 'modify', 'update', 'updates'].forEach(function (k) {
    var p = r[k]; if (p && typeof p === 'object' && !Array.isArray(p)) {
      var vals = Object.keys(p).map(function (x) { return p[x]; });
      if (vals.length && vals.every(function (v) { return v === null || typeof v !== 'object'; }) && sel && sel[0] !== '@') r[k] = [Object.assign({ id: sel }, p)];
    }
  });
  return r;
}
function sig(S) { return JSON.stringify(S, function (k, v) { return (k === 'boxes' || k[0] === '_') ? undefined : v; }); }
/* Apply an edit request: ask the model, apply on a copy, verify code, repair failed parts, commit only if something real changed. */
async function runEdit(S, q, o) {
  o = o || {};
  var referenceInfo = await MP.inspectReferences(q, o.assets);
  o = Object.assign({}, o, { references: referenceInfo.context });
  var work = ME.cloneS(S), before = ME.cloneS(S), done = [], fix = [], skip = [], reply = '', attempts = 0, prev = null, extra = '', lastErr = '', i;
  if (!referenceInfo.inspected) fix.push('Image reference analysis was incomplete. Available image placements and observations were used.');
  for (i = 0; i < 3; i++) {
    var r;
    try { r = await LLM.json(editPrompt(work, q, o, extra), { max: 8000, temp: i ? 0.3 : 0.6 }); }
    catch (e) { lastErr = e.message; if (i === 0) skip = ['The model request failed: ' + e.message]; break; }
    attempts++; r = coerceEdit(r, o); prev = r;
    var rep = ME.applyEdit(work, r, { selId: o.selId && o.selId[0] !== '@' ? o.selId : null, region: o.region, onlySel: !!(o.selId && o.selId[0] !== '@'), assets: (o.assets || []).filter(function (a) { return a.place; }) });
    await ME.settleCode(work, rep);
    var notes = ME.sane(work, []);
    var empty = !rep.done.length && !rep.skip.length;
    if (empty && i === 0) rep.skip.push('the reply contained no concrete change (nothing was edited)');
    done = done.concat(rep.done); fix = fix.concat(rep.fix, notes.map(function (x) { return String(x).indexOf('__fallback__') === 0 ? String(x).slice(12).trim() : x; }));
    if (rep.reply && !reply) reply = rep.reply;
    if (empty && i > 0) break;                       /* a repair that proposes nothing keeps the earlier failure list */
    if (!rep.skip.length) { skip = []; break; }
    skip = rep.skip.slice();
    if (i === 2) break;
    extra = repairNote(r, rep.skip);
  }
  var committed = done.length > 0, ch = { tx: false, scene: false, els: false };
  if (committed) {
    ch.tx = sig({ t: work.tx }) !== sig({ t: before.tx }); ch.scene = sig([work.pal, work.font, work.bgfx, work.speed, work.grain]) !== sig([before.pal, before.font, before.bgfx, before.speed, before.grain]); ch.els = sig(work.els) !== sig(before.els);
    await ME.prepareImages(work);
    ME.replaceInto(S, work);
  }
  return { committed: committed, done: done, fix: fix, skip: skip, reply: reply, attempts: attempts, changed: ch, before: before, error: lastErr };
}

/* ================= service flow ================= */
var D = [], LST = D, PJ = null, projPlay = false, archiveClock = null, gT = 0, pjShown = 0, backTab = 'd', cards = [], vis = new Set(), busy = false, cur = -1, sel = null, playing = true, stT = 0, txClk = 0, minis = [], last = 0, mode = 'ptr', reg = null, drag = null;
var EX = ['A launch sting for a coffee brand called Ember, the transition says IGNITE', 'Quarterly results: revenue up 24%', 'Podcast intro for a true-crime show', 'Save-the-date title card for a beach wedding'];
$('#chips').innerHTML = EX.map(function (x) { return '<button data-x="' + esc(x) + '">' + esc(x) + '</button>'; }).join('');
$('#chips').onclick = function (e) { if (e.target.dataset.x) $('#q').value = e.target.dataset.x; };
$('#seg').onclick = function (e) { if (e.target.dataset.n) [].forEach.call($('#seg').children, function (b) { b.classList.toggle('on', b === e.target); }); };
function msg(h) { $('#msg').innerHTML = h; }
function steps(a) { $('#steps').innerHTML = a.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join(''); }
function st(i, c) { var l = $('#steps').children[i]; if (l) l.className = c; }
function bar(p) { $('#pg').style.width = Math.round(p * 100) + '%'; }
function done_() { busy = false; $('#go').disabled = false; }
function pick(v, arr, used) { if (arr.indexOf(v) < 0 || used.indexOf(v) > -1) { var r = arr.filter(function (a) { return used.indexOf(a) < 0; }); v = r.length ? r[0] : arr[used.length % arr.length]; } used.push(v); return v; }
var QC = 'Quality contract: premium, art-directed, specific to the request; never generic placeholder copy; a simple request still gets the full standard.';
var LAY = ME.LAY;
async function run() {
  if (busy) return; var q = $('#q').value.trim(); if (q.length < 4) { msg('Describe the motion graphic you want first.'); return; }
  busy = true; $('#go').disabled = true; $('#grid').innerHTML = ''; cards = []; D = []; msg('');
  var cons = MP.constraints(q, true), N = +$('#seg .on').dataset.n, seed = [].reduce.call(q, function (a, ch) { return a + ch.charCodeAt(0); }, 0) % 7;
  steps(['Checking the request', 'Directing ' + N + ' distinct concepts', 'Building demos']); st(0, 'on'); bar(.05);
  var plan;
  try {
    plan = await LLM.json('You are the creative director of a motion-graphics service. Reply ONLY with JSON.\nUser request: ' + JSON.stringify(q) + '\nClassify "kind": "motion" (asks to create a motion graphic: animated title, logo sting, lower third, explainer, kinetic type, animated stat, social motion post, intro or outro), "edit" (asks to change an already generated demo) or "other" (anything else: chat, questions, code, non-motion design).\nIf not motion reply {"kind":"edit"} or {"kind":"other"}.\nIf motion reply {"kind":"motion","concepts":[exactly ' + N + ' objects]} where each = {"name":"2-3 words","idea":"one sentence on how it expresses the request","pal":["#bg","#text","#accent"],"font":"' + ME.FONTS.join('|') + '","layout":"free|' + LAY.join('|') + '","bgfx":"' + ME.BGFX.join('|') + '|custom","bgdesc":"if custom, one line","tx":{"name":"' + ME.TR.join('|') + '|custom|none","desc":"if custom, one line","c1":"ac|fg|bg|#hex","c2":"ac|fg|bg|#hex","c3":"ac|fg|bg|#hex","text":"optional words shown big while the screen is covered at the start","text2":"optional words for the last frame"}}.\nRules: concepts differ clearly in palette hue, font, layout, background effect and transition style; all reflect the subject and mood of the request; no default blue or white palettes; for 5+ concepts mix dark and light backgrounds. If the request names a transition (words, colours, style) honour it exactly, unless it asks for different transitions. LAYOUT: "free" means the concept is composed layer by layer for exactly its idea. Use "free" for EVERY concept: a stock layout is never a fallback and is not used; never "list" unless the request explicitly asks for a list. If the request asks for a transition or background that is not in the lists, use tx.name "custom" with tx.desc, or bgfx "custom" with bgdesc; never replace it with a preset and do not write code in the plan. Do not flatten concepts to look alike. ' + (cons.rules.length ? '\nHARD RULES FROM THE REQUEST (verified by code afterwards; a result that breaks them is corrected):\n- ' + cons.rules.join('\n- ') + '\n' : '') + QC, { max: 8000 });
  } catch (e) { steps([]); bar(0); msg('The creative director is unavailable right now (' + esc(e.message) + '). Please try again.'); done_(); return; }
  if (!plan || plan.kind !== 'motion' || !plan.concepts || !plan.concepts.length) {
    steps([]); bar(0); done_();
    if (plan && plan.kind === 'edit') msg('Edits happen in the <b>Studio</b>. ' + (D.length ? '' : 'Generate demos first, then open one and click any element or the transition to change it.'));
    else msg('<b>Please enter a motion graphic task.</b> For example: a title card, logo sting, lower third, animated stat or intro. Try one of the examples below.'); return;
  }
  st(0, 'ok'); st(1, 'ok'); st(2, 'on'); bar(.15);
  var cs = plan.concepts.filter(function (x) { return x && typeof x === 'object'; }).slice(0, N);
  var slots = cs.map(function () { var d = document.createElement('div'); d.className = 'card'; d.innerHTML = '<div class="cv sk"></div><div class="meta"><b>&nbsp;</b><span>Building…</span></div>'; $('#grid').appendChild(d); return d; });
  var fin = 0, built = await MP.buildDemos({ brief: q, concepts: cs, N: N }, {
    scene: function (i, e) { D[i] = { name: e.name, idea: e.idea, S: e.S, hist: [] }; show(i, slots[i]); fin++; st(2, 'on'); bar(.15 + .85 * fin / cs.length); $('#steps').children[2].textContent = 'Building demos ' + fin + '/' + cs.length; },
    update: function (i, e) { D[i] = { name: e.name, idea: e.idea, S: e.S, hist: [] }; show(i, slots[i]); }
  });
  if (built.error) { steps([]); bar(0); msg('<b>Could not build the demos.</b> ' + esc(built.error) + ' Please try again.'); done_(); return; }
  if (built.notes.length) msg('<span class="sub" style="font-size:13px">' + built.notes.slice(0, 6).map(esc).join('<br>') + '</span>');
  st(2, 'ok'); $('#steps').children[2].textContent = 'Built ' + cs.length + ' demos'; bar(1); done_();
}
function show(i, d) {
  loadSceneFonts(D[i].S);
  var T = D[i].S.tx, tl = T.name === 'none' ? 'no transition' : 'transition: ' + T.name + (T.text ? ' · “' + T.text + '”' : '');
  d.innerHTML = '<div class="cv"><canvas width="640" height="360"></canvas></div><div class="meta"><b>' + esc(D[i].name) + '</b><span>' + esc(D[i].idea || '') + '</span><em>' + esc(tl) + '</em><span class="btns"><button>Open in Studio</button><button class="sv">Save demo</button></span></div>';
  var cv = d.querySelector('canvas'); ME.paint(cv, D[i].S, 5.5, { n: 1 }); cards.push({ cv: cv, S: D[i].S, t0: performance.now() }); vis.add(cv);
  new IntersectionObserver(function (es) { es.forEach(function (x) { x.isIntersecting ? vis.add(x.target) : vis.delete(x.target); }); }).observe(cv);
  d.querySelector('button').onclick = function () { openS(i, D, null); };
  var sv = d.querySelector('.sv'); sv.onclick = function () { var r = MP.store.save({ id: D[i].savedId, name: D[i].name, idea: D[i].idea, S: D[i].S }); if (r.ok) { D[i].savedId = r.id; sv.textContent = r.updated ? 'Saved ✓ (updated)' : 'Saved ✓'; renderSaved(); } else sv.textContent = 'Could not save'; };
}

/* load any font family the model asked for (Google Fonts if available; the browser's installed fonts always work) */
function loadFont(name) {
  name = ME.fontSafe(name); if (!name || ME.FT[name]) return;
  var id = 'gf-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (document.getElementById(id)) return;
  var l = document.createElement('link'); l.id = id; l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name).replace(/%20/g, '+') + ':wght@400;700&display=swap';
  document.head.appendChild(l);
  try { document.fonts.load('700 20px "' + name + '"'); } catch (e) { }
}
function loadSceneFonts(S) { if (!S) return; loadFont(S.font); (S.els || []).forEach(function (e) { if (e.f) loadFont(e.f); }); }
/* ================= studio ================= */
function SS() { return LST[cur].S; }
function el_() { return sel && sel[0] !== '@' ? ME.findEl(SS(), sel) : null; }
function tmid(S) { return S.tx && S.tx.name !== 'none' ? S.tx.dur * .5 : 5; }
function txMap(S, c) { var d = S.tx.dur || 1, LN = S.len || 7.4, cyc = d + .7 + d + 1.1; c = c % cyc; if (c < d) return c; if (c < d + .7) return Math.min(5, LN / 2); if (c < d + .7 + d) return LN - d + (c - d - .7); return LN + .05; }
function inTx(S, t) { var T = S.tx; if (!T || T.name === 'none') return false; var LN = S.len || 7.4; return t < T.dur || (t >= LN - T.dur && t < LN) || (t >= LN && !!(T.text2 || T.text)); }
function setPlay(p) { playing = p; $('#pl').textContent = p ? 'Pause' : 'Play'; }
function replay(e) { stT = Math.max(0, .6 + (e ? e.at : 0) * .5 - .3); txClk = 0; setPlay(true); }
function openS(i, list, proj) {
  LST = list || D; PJ = proj || null; projPlay = false; gT = 0; backTab = PJ ? 'p' : (list && list !== D ? tabsOn : 'd');
  if (studioImageOwner !== (PJ || LST)) { studioImageOwner = PJ || LST; studioImages.set(PJ?.assets || []); }
  $('#make').hidden = true; $('#studio').hidden = false; window.scrollTo(0, 0);
  $('#back').textContent = window.MotionArchive?.isSaved(PJ) ? 'Back to library' : PJ ? 'Back to project' : 'Back'; projUI(); gotoScene(i);
}
function gotoScene(i) {
  if (!LST[i]) return; stopArchivePlayback(); projPlay = false; $('#pall').textContent = 'Play all'; cur = i; var S = SS(); ME.ensureIds(S); loadSceneFonts(S);
  $('#stt').textContent = (PJ ? (i + 1) + ' / ' + LST.length + ' · ' : '') + LST[i].name; stT = 0; txClk = 0; setPlay(true); reg = null; $('#rp').hidden = true; $('#rep').innerHTML = ''; $('#ist').textContent = ''; $('#eq').value = ''; hKey = '';
  var h = S.els.filter(function (e) { return e.n === 'Hero' || e.n === 'Number'; })[0] || S.els[0]; sel = h ? h.id : '@scene'; fitStage(); layers(); pickTarget(sel); setMode('ptr'); undoBtn(); hiTab(); saveUI(); pjInfo();
}
function cvSize(S, mw, mh) { var a = (S.cw || 960) / (S.ch || 540), w = a >= mw / mh ? mw : Math.round(mh * a), h = a >= mw / mh ? Math.round(mw / a) : mh; return [Math.max(2, w), Math.max(2, h)]; }
function miniAttr(S, mw, mh) { var z = cvSize(S, mw, mh); return 'width="' + z[0] + '" height="' + z[1] + '" style="aspect-ratio:' + z[0] + '/' + z[1] + ';width:' + Math.min(100, Math.round(100 * (z[0] / z[1]) / (mw / mh))) + '%;margin:0 auto 4px;display:block"'; }
function fitStage() {
  var S = SS(), cv = $('#sc'), w = S.cw || 960, h = S.ch || 540, k = w > 1280 ? 1280 / w : 1, pw = Math.round(w * k), ph = Math.round(h * k);
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  cv.style.aspectRatio = pw + '/' + ph; cv.style.width = 'min(100%, ' + (78 * pw / ph).toFixed(1) + 'vh)'; cv.style.margin = '0 auto'; lenUI();
}
function lenUI() { if (cur < 0 || !LST[cur]) return; var S = SS(); $('#sl').max = ME.loopLen(S); if (stT > ME.loopLen(S)) stT = 0; $('#slen').value = S.len || 7.4; $('#slenv').textContent = (S.len || 7.4) + ' s'; pjInfo(); }
function layers() {
  var S = SS(); $('#lay').innerHTML = ''; minis = [];
  function add(id, label, kind, e, cls) { var b = document.createElement('button'); b.innerHTML = '<canvas ' + miniAttr(S, 320, 180) + '></canvas>' + esc(label); b.dataset.id = id; if (cls) b.className = cls; b.onclick = function () { pickTarget(id); }; $('#lay').appendChild(b); minis.push({ cv: b.querySelector('canvas'), kind: kind, e: e }); }
  add('@tx', 'Transition', 'tx', null, 'sp'); add('@scene', 'Scene', 'scene', null, 'sp');
  S.els.forEach(function (e) { add(e.id, e.n || e.k, 'el', e); });
  [].forEach.call($('#lay').children, function (b) { b.setAttribute('aria-pressed', b.dataset.id === sel); });
}
var CHIPS = {
  el: ['Make it larger', 'Use the accent color', 'Slower, softer entrance', 'Make it glow and pulse'],
  '@tx': ['Say IGNITE in the transition', 'Create a completely different transition', 'Make the transition gold and black', 'Slower, with the text bigger'],
  '@scene': ['Warm sunset colour palette', 'Add a subtle grid background', 'Use a condensed poster font', 'Make everything faster', 'Make this scene 10 seconds long']
};
var PH = { el: 'e.g. make it red and say WAKE UP', '@tx': 'e.g. say IGNITE in the middle, or invent a new transition like ink drops spreading', '@scene': 'e.g. deep green background with a neon accent' };
function pickTarget(id) {
  stopAll(); sel = id; txClk = 0; var S = SS(), isEl = id[0] !== '@', k = isEl ? 'el' : id;
  [].forEach.call($('#lay').children, function (b) { b.setAttribute('aria-pressed', b.dataset.id === id); });
  $('#ctrl').hidden = !isEl; $('#txp').hidden = id !== '@tx';
  var e = el_(); $('#tg').textContent = id === '@tx' ? 'Transition' : id === '@scene' ? 'Scene' : (e ? e.n || e.k : '');
  $('#ec').innerHTML = CHIPS[k].map(function (x) { return '<button data-x="' + esc(x) + '">' + esc(x) + '</button>'; }).join(''); $('#eq').placeholder = PH[k];
  sync(); if (id === '@tx') setPlay(true);
}
$('#back').onclick = function () { stopAll(); if (window.MotionArchive?.isSaved(PJ)) { location.assign('/library'); return; } $('#studio').hidden = true; $('#make').hidden = false; if (PJ) renderProject(PJ); renderSaved(); setTab(backTab); };
$('#ec').onclick = function (e) { if (e.target.dataset.x) $('#eq').value = e.target.dataset.x; };
$('#pl').onclick = function () { if (projPlay) stopAll(); else setPlay(!playing); };
$('#sl').oninput = function () { setPlay(false); stT = +this.value; };
/* controls */
function fill(sel_, arr) { $(sel_).innerHTML = arr.map(function (n) { return '<option>' + n + '</option>'; }).join(''); }
fill('#aic', ME.ICN); fill('#een', ME.EN); fill('#elp', ME.LP); fill('#fnt', ME.FONTS); fill('#bfx', ME.BGFX); fill('#txn', ME.TR.concat(['none', 'custom']));
function sync() {
  var S = SS(), e = el_(), T = S.tx, P = S.pal;
  if (e) { $('#esz').max = e.k === 'image' ? Math.max(S.cw, S.ch) : 320; $('#esz').value = e.k === 'image' ? Math.max(e.w, e.h) : e.k === 'shape' ? e.w : e.s || e.w || 40; $('#een').value = e.en; $('#elp').value = e.lp || 'none'; $('#eat').value = e.at; $('#ecol').value = ME.tok(e.c, P, P.fg); }
  lenUI(); $('#pbg').value = P.bg; $('#pfg').value = P.fg; $('#pac').value = P.ac; $('#fnt').value = S.font; $('#bfx').value = S.bgfx || 'none'; $('#spd').value = S.speed || 1;
  $('#txn').value = T.name; $('#tc1').value = ME.tok(T.c1, P, P.ac); $('#tc2').value = ME.tok(T.c2, P, P.fg); $('#tc3').value = ME.tok(T.c3, P, P.bg);
  $('#ttx').value = T.text || ''; $('#ttx2').value = T.text2 || ''; $('#twh').value = T.where || 'both'; $('#tdu').value = T.dur || 1;
  [].forEach.call($('#txn').options, function (o) { if (o.value === 'custom') o.disabled = T.name !== 'custom'; });
}
var hLast = 0, hKey = '';
function history(key) { var now = Date.now(), d = LST[cur]; if (key === hKey && now - hLast < 1500) { hLast = now; return; } hKey = key; hLast = now; d.hist.push(ME.cloneS(d.S)); if (d.hist.length > 30) d.hist.shift(); undoBtn(); }
function undoBtn() { $('#undo').disabled = !(cur >= 0 && LST[cur] && LST[cur].hist.length); }
$('#undo').onclick = function () {
  var d = LST[cur], snap = d.hist.pop(); if (!snap) return; ME.replaceInto(d.S, snap); hKey = ''; layers(); if (sel[0] !== '@' && !el_()) sel = '@scene'; pickTarget(sel); undoBtn(); $('#ist').textContent = 'Undone.'; $('#rep').innerHTML = '';
};
function direct(obj, key, play) { stopAll(); var S = SS(); history(key); var rep = ME.applyEdit(S, obj, { selId: sel[0] !== '@' ? sel : null, onlySel: sel[0] !== '@' }); ME.sane(S); sync(); if (play) play(); return rep; }
$('#ecol').oninput = function () { direct({ patch: [{ id: sel, c: this.value }] }, 'ecol'); };
$('#esz').oninput = function () {
  var e = el_(), v = +this.value; if (!e) return;
  var patch = { id: sel, s: v };
  if (e.k === 'shape') patch = { id: sel, w: v, h: (e.sh === 'rect' || e.sh === 'rrect' || e.sh === 'line') ? e.h : v };
  if (e.k === 'image') { var k = v / Math.max(e.w, e.h); patch = { id: sel, w: e.w * k, h: e.h * k }; }
  direct({ patch: [patch] }, 'esz');
};
$('#een').onchange = function () { direct({ patch: [{ id: sel, en: this.value }] }, 'een', function () { replay(el_()); }); };
$('#elp').onchange = function () { var e = el_(); if (this.value === 'none') { history('elp'); delete e.lp; sync(); } else direct({ patch: [{ id: sel, lp: this.value }] }, 'elp'); replay(e); };
$('#eat').oninput = function () { direct({ patch: [{ id: sel, at: +this.value }] }, 'eat', function () { replay(el_()); }); };
$('#edel').onclick = function () { var S = SS(); history('del' + Date.now()); S.els = S.els.filter(function (x) { return x.id !== sel; }); sel = S.els[0] ? S.els[0].id : '@scene'; layers(); pickTarget(sel); };
['pbg', 'pfg', 'pac'].forEach(function (id) { $('#' + id).oninput = function () { direct({ scene: { bg: $('#pbg').value, fg: $('#pfg').value, ac: $('#pac').value } }, 'pal'); }; });
$('#fnt').onchange = function () { direct({ scene: { font: this.value } }, 'fnt' + Date.now()); };
$('#bfx').onchange = function () { direct({ scene: { bgfx: this.value } }, 'bfx' + Date.now()); };
$('#spd').oninput = function () { direct({ scene: { speed: +this.value } }, 'spd'); };
function tx(o, key) { direct({ transition: o }, key); txClk = 0; setPlay(true); }
$('#txn').onchange = function () { tx({ name: this.value }, 'txn' + Date.now()); };
['tc1', 'tc2', 'tc3'].forEach(function (id) { $('#' + id).oninput = function () { var o = {}; o['c' + id.slice(2)] = this.value; direct({ transition: o }, id); }; });
$('#ttx').oninput = function () { direct({ transition: { text: this.value } }, 'ttx'); };
$('#ttx2').oninput = function () { direct({ transition: { text2: this.value } }, 'ttx2'); };
$('#twh').onchange = function () { tx({ where: this.value }, 'twh' + Date.now()); };
$('#tdu').oninput = function () { direct({ transition: { dur: +this.value } }, 'tdu'); };
$('#tpo').onclick = function () { pickTarget('@tx'); txClk = 0; setPlay(true); };
$('#tpc').onclick = function () { pickTarget('@tx'); txClk = (SS().tx.dur || 1) + .7; setPlay(true); };
$('#aadd').onclick = function () {
  var S = SS(), t = $('#aty').value, rep = { done: [], skip: [], fix: [], pending: [] }; history('add' + Date.now());
  var raw = t === 'Text' ? { k: 'text', t: 'New text', s: 40 } : t === 'Icon' ? { k: 'icon', ic: $('#aic').value, s: 100 } : t === 'Line' ? { k: 'shape', sh: 'rect', w: 300, h: 4, en: 'draw' } : { k: 'shape', sh: t.toLowerCase(), w: 120, h: 120 };
  var e = ME.addEl(S, raw, rep, reg); ME.sane(S); if (e) { sel = e.id; layers(); pickTarget(e.id); replay(e); }
};
function placeStudioImage(asset) {
  if (cur < 0 || $('#ap').disabled) return;
  stopAll(); var S = SS(), rep = { done: [], skip: [], fix: [], pending: [] };
  if (S.els.length >= 40) { $('#ist').textContent = 'This scene already has 40 layers.'; return; }
  history('image-' + Date.now());
  var e = ME.addEl(S, { k: 'image', asset: asset.id }, rep, reg, [asset]);
  if (e) { ME.sane(S); layers(); pickTarget(e.id); replay(e); $('#ist').textContent = 'Image added to the scene.'; }
  else $('#ist').textContent = rep.skip.join(' ');
}
/* stage interaction */
function setMode(m) { mode = m; $('#m1').setAttribute('aria-pressed', m === 'ptr'); $('#m2').setAttribute('aria-pressed', m === 'reg'); $('#sc').style.cursor = m === 'reg' ? 'crosshair' : 'move'; if (m === 'reg') { stT = Math.min(5.6, (SS().len || 7.4) * .75); setPlay(false); if (sel === '@tx') { sel = '@scene'; pickTarget(sel); } } }
$('#m1').onclick = function () { setMode('ptr'); }; $('#m2').onclick = function () { setMode('reg'); };
function lp(ev) { ME.useScene(SS()); var r = $('#sc').getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * ME.W, (ev.clientY - r.top) / r.height * ME.H]; }
function hit(x, y) { var best = null, ba = 1e12, B = SS().boxes; for (var id in B) { var b = B[id]; if (x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6 && b.w * b.h < ba) { ba = b.w * b.h; best = id; } } return best; }
$('#sc').style.touchAction = 'none';
$('#sc').onpointerdown = function (ev) {
  stopAll(); var p = lp(ev), S = SS(); this.setPointerCapture(ev.pointerId);
  if (mode === 'reg') { drag = { t: 'r', x: p[0], y: p[1] }; reg = { x: p[0], y: p[1], w: 0, h: 0 }; $('#rp').hidden = true; return; }
  if (inTx(S, stT)) { pickTarget('@tx'); return; }
  var id = hit(p[0], p[1]); if (id) { pickTarget(id); var e = el_(); history('mv' + Date.now()); drag = { t: 'm', px: p[0], py: p[1], ex: e.x, ey: e.y }; }
};
$('#sc').onpointermove = function (ev) { if (!drag) return; var p = lp(ev); if (drag.t === 'r') reg = { x: Math.min(drag.x, p[0]), y: Math.min(drag.y, p[1]), w: Math.abs(p[0] - drag.x), h: Math.abs(p[1] - drag.y) }; else { var e = el_(); e.x = drag.ex + p[0] - drag.px; e.y = drag.ey + p[1] - drag.py; } };
$('#sc').onpointerup = function () { if (drag && drag.t === 'r') { if (reg.w < 24 || reg.h < 18) reg = null; else { $('#rp').hidden = false; $('#rq').focus(); } } if (drag && drag.t === 'm') ME.sane(SS()); drag = null; };
function regDraw() { ME.useScene(SS()); var c = $('#sc').getContext('2d'), k = $('#sc').width / ME.W; c.save(); c.fillStyle = 'rgba(106,61,255,.2)'; c.strokeStyle = '#8a63ff'; c.lineWidth = 2; c.setLineDash([8, 5]); c.fillRect(reg.x * k, reg.y * k, reg.w * k, reg.h * k); c.strokeRect(reg.x * k, reg.y * k, reg.w * k, reg.h * k); c.restore(); }
$('#rx').onclick = function () { reg = null; $('#rp').hidden = true; };
$('#rtxt').onclick = function () {
  var t = $('#rq').value.trim(), S = SS(); if (!t || !reg) return; history('rt' + Date.now()); var ln = t.split('\n').length, sz = Math.max(14, Math.min(120, reg.h * .72 / ln)), rep = { done: [], skip: [], fix: [], pending: [] };
  var e = ME.addEl(S, { k: 'text', t: t, s: sz, mw: reg.w }, rep, reg); ME.sane(S); if (e) { sel = e.id; layers(); pickTarget(e.id); replay(e); $('#ist').textContent = 'Text placed in your box.'; }
};
/* the prompt edit box (any target) */
function showRep(res) {
  var h = '';
  if (res.reply) h += '<div class="rp">' + esc(res.reply) + '</div>';
  res.done.forEach(function (x) { h += '<div class="l ok">' + esc(x) + '</div>'; });
  res.fix.forEach(function (x) { h += '<div class="l fx">Adjusted: ' + esc(x) + '</div>'; });
  res.skip.forEach(function (x) { h += '<div class="l no">Could not apply: ' + esc(x) + '</div>'; });
  $('#rep').innerHTML = h;
}
async function applyPrompt(q, region) {
  if (studioImages.loading()) { $('#ist').textContent = 'Wait for the images to finish loading.'; return; }
  stopAll(); var S = SS(), d = LST[cur];
  $('#ist').textContent = 'Working… the model edits, then every change is checked' + (region ? ' inside your box' : '') + '.'; $('#ap').disabled = true; $('#rai').disabled = true; $('#rep').innerHTML = '';
  var res; try { res = await runEdit(S, q, { selId: sel, region: region, assets: studioImages.list() }); } catch (e) { res = { committed: false, done: [], fix: [], skip: ['Unexpected error: ' + e.message], reply: '', attempts: 0, changed: {} }; }
  if (res.committed) { d.hist.push(res.before); if (d.hist.length > 30) d.hist.shift(); hKey = ''; undoBtn(); layers(); if (sel[0] !== '@' && !el_()) sel = '@scene'; if (res.changed.tx) pickTarget('@tx'); else { pickTarget(sel); replay(el_()); }
    $('#ist').textContent = res.skip.length ? 'Applied most of it; some parts could not be done (see below).' : (res.attempts > 1 ? 'Applied after an automatic correction.' : 'Applied.'); }
  else $('#ist').textContent = 'Nothing was changed. See why below, then rephrase or try again.';
  showRep(res); $('#ap').disabled = false; $('#rai').disabled = false; return res;
}
$('#ap').onclick = function () { var q = $('#eq').value.trim(); if (q.length < 3) { $('#ist').textContent = 'Describe the change you want first.'; return; } applyPrompt(q, null); };
$('#eq').onkeydown = function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#ap').click(); };
$('#rai').onclick = function () { var q = $('#rq').value.trim(); if (!q || !reg) return; applyPrompt(q, reg); };

var lastTabs = 0;
function tick(now) {
  var dt = Math.min(.05, (now - last) / 1000); last = now;
  if (exporting?.painting) { requestAnimationFrame(tick); return; }
  [cards, pcards, scards].forEach(function (arr) { arr.forEach(function (c) { if (vis.has(c.cv)) ME.paint(c.cv, c.S, ((now - c.t0) / 1000) % ME.loopLen(c.S), { n: 2 }); }); });
  if (!$('#studio').hidden && cur >= 0) {
    var S = SS(), pt = stT, all = !!(PJ && projPlay), lc;
    if (all) {
      var tot = MP.total(PJ);
      gT = archiveClock ? archiveClock() : gT + dt;
      if (gT >= tot && archiveClock) { gT = Math.max(0, tot - .001); stopAll(); }
      else if (gT >= tot) gT = 0;
      lc = MP.locate(PJ, gT); if (lc.i !== pjShown) { pjShown = lc.i; hiTab(); } $('#pgl').value = gT;
    } else if (playing) { if (sel === '@tx') { txClk += dt; stT = txMap(S, txClk); } else stT = (stT + dt) % ME.loopLen(S); pt = stT; }
    if (!all) $('#sl').value = stT;
    if (all) MP.paintTimeline($('#sc'), PJ, gT, { n: 3 }, lc);
    else ME.paint($('#sc'), S, pt, { n: 3, sel: sel && sel[0] !== '@' ? sel : null, tag: sel === '@tx' && S.tx.name !== 'none' ? 'TRANSITION' : null });
    if (reg && !all) regDraw();
    if (PJ && now - lastTabs > 400) { lastTabs = now; scMinis.forEach(function (m) { ME.paint(m.cv, m.d.S, Math.min(5.5, MP.sceneLen(m.d) * .7), { n: 1 }); }); }
    ME.useScene(S);
    minis.forEach(function (m) {
      if (m.kind === 'el') ME.paint(m.cv, S, .6 + m.e.at * .5 - .2 + ((now / 1000) % 2.8), { only: m.e.id, n: 1 });
      else if (m.kind === 'tx') { var d = S.tx.dur || 1, ph = ((now / 1000) % 2.2) / 2.2; ME.paint(m.cv, S, S.tx.name === 'none' ? Math.min(5, (S.len || 7.4) / 2) : d * (ph < .5 ? ph * 1.6 : .8 + (ph - .5) * .4), { n: 1 }); }
      else ME.paint(m.cv, S, Math.min(5.5, (S.len || 7.4) * .7), { n: 1 });
    });
  }
  requestAnimationFrame(tick);
}

/* ================= full motion graphic: studio extras (scene strip, play all, length, save, export) ================= */
var scMinis = [], exporting = null;
MCP.locked = function () { return busy || !!exporting; };
function stopArchivePlayback() { if (archiveClock) { window.MotionArchive.stopPlayback(); archiveClock = null; } }
function stopAll() {
  if (!projPlay) return; stopArchivePlayback(); projPlay = false; $('#pall').textContent = 'Play all';
  if (PJ) { var lc = MP.locate(PJ, gT); if (lc.i !== cur) gotoScene(lc.i); stT = lc.t; setPlay(false); }
}
function projUI() { var on = !!PJ; $('#pjbar').hidden = !on; $('#slenrow').hidden = false; if (on) renderTabs(); pjInfo(); }
function renderTabs() {
  $('#scs').innerHTML = ''; scMinis = [];
  LST.forEach(function (d, i) {
    var b = document.createElement('button'); b.dataset.i = i; b.innerHTML = '<canvas ' + miniAttr(d.S, 160, 90) + '></canvas><span>' + (i + 1) + '. ' + esc(d.name) + '</span>'; b.setAttribute('aria-pressed', i === cur);
    b.onclick = function () { if (i !== cur || projPlay) gotoScene(i); }; $('#scs').appendChild(b); scMinis.push({ cv: b.querySelector('canvas'), d: d });
  });
  hiTab();
}
function hiTab() {
  var at = projPlay ? pjShown : cur, box = $('#scs'); [].forEach.call(box.children, function (b, i) { b.setAttribute('aria-pressed', i === at); });
  var b = box.children[at]; if (b) box.scrollLeft = b.offsetLeft - box.clientWidth / 2 + b.clientWidth / 2;
}
function pjInfo() {
  if (!PJ || cur < 0) return; var tot = Math.round(MP.total(PJ) * 10) / 10;
  $('#pgt').textContent = LST.length + ' scene' + (LST.length > 1 ? 's' : '') + ' · ' + fmtDur(tot) + ' · ' + PJ.ow + '×' + PJ.oh;
  $('#pgl').max = MP.total(PJ); $('#sdel').disabled = LST.length < 2; $('#sml').disabled = cur === 0; $('#smr').disabled = cur === LST.length - 1;
}
function saveUI() { var d = LST[cur], b = $('#ssave'); if (!d) return; b.textContent = d.savedId ? 'Update saved demo' : (PJ ? 'Save scene as demo' : 'Save demo'); }
$('#ssave').onclick = function () {
  stopAll(); var d = LST[cur], b = this, r = MP.store.save({ id: d.savedId, name: d.name, idea: d.idea, S: d.S });
  if (r.ok) { d.savedId = r.id; b.textContent = 'Saved ✓'; renderSaved(); setTimeout(saveUI, 1800); } else $('#ist').textContent = r.error;
};
$('#pall').onclick = function () {
  if (projPlay) { stopAll(); return; }
  var acc = 0; for (var i = 0; i < cur; i++) acc += MP.sceneLen(LST[i]); gT = acc + Math.min(stT, MP.sceneLen(LST[cur])); pjShown = cur; projPlay = true; this.textContent = 'Pause all'; hiTab();
  if (window.MotionArchive?.isSaved(PJ)) {
    if (gT >= MP.total(PJ) - .01) gT = 0;
    try { archiveClock = window.MotionArchive.startPlayback(PJ, gT); }
    catch (error) { window.MotionArchive.stopPlayback(); $('#archive-status').textContent = error.message; }
  }
};
$('#pgl').oninput = function () { stopAll(); var lc = MP.locate(PJ, +this.value); if (lc.i !== cur) gotoScene(lc.i); stT = lc.t; setPlay(false); };
$('#slen').oninput = function () { stopAll(); var S = SS(); history('slen'); S.len = +this.value; ME.sane(S); lenUI(); };
$('#sdup').onclick = function () { stopAll(); var d = LST[cur], c = { name: d.name + ' copy', idea: d.idea, S: ME.cloneS(d.S), hist: [] }; ME.prepBoxes(c.S); LST.splice(cur + 1, 0, c); renderTabs(); gotoScene(cur + 1); };
$('#sdel').onclick = function () { stopAll(); if (LST.length < 2) return; LST.splice(cur, 1); var n = Math.min(cur, LST.length - 1); renderTabs(); gotoScene(n); };
function moveScene(dx) { stopAll(); var j = cur + dx; if (j < 0 || j >= LST.length) return; var t = LST[cur]; LST[cur] = LST[j]; LST[j] = t; renderTabs(); gotoScene(j); }
$('#sml').onclick = function () { moveScene(-1); }; $('#smr').onclick = function () { moveScene(1); };
$('#sexp').onclick = function () { doExport(PJ, $('#sxs'), this); };
function safeName(n) { return String(n || 'motion-graphic').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'motion-graphic'; }
async function doExport(P, out, btn) {
  if (exporting) { exporting.abort(); return; }
  var job = new AbortController(), label = btn.textContent, clips = [], audioIssues = [], narration = [], sounds = [];
  var savedAudio = window.MotionArchive?.audio(P);
  if (savedAudio) stopAll();
  exporting = job; btn.textContent = 'Cancel export';
  try {
    var current = Object.assign({}, P, { scenes: P.scenes.map(function (shot) {
      var S = shot.S;
      // Keep renderer state such as validated code bounds and disabled drawing code.
      return Object.assign({}, shot, { S: Object.assign({}, S, {
        boxes: {}, tx: Object.assign({}, S.tx), pal: Object.assign({}, S.pal),
        els: S.els.map(function (layer) { return Object.assign({}, layer); })
      }) });
    }) });
    if (savedAudio) {
      clips = savedAudio.map(function (clip) { return Object.assign({}, clip); });
      narration = clips.filter(function (clip) { return clip.kind === 'narration'; });
      sounds = clips.filter(function (clip) { return clip.kind !== 'narration'; });
    } else try {
      var cancelled = new Promise(function (resolve) { job.signal.addEventListener('abort', function () { resolve(null); }, { once: true }); });
      var update = function (status) { if (!job.signal.aborted) out.textContent = status; };
      var tracks = Promise.allSettled([MN.prepare(current, P, update), MN.prepareSounds(current, P, update, true)]);
      var results = await Promise.race([tracks, cancelled]);
      if (results) {
        if (results[0].status === 'fulfilled') narration = results[0].value;
        else audioIssues.push(results[0].reason.message);
        if (results[1].status === 'fulfilled') {
          sounds = results[1].value.clips;
          if (results[1].value.failures.length) audioIssues.push('TinyAudio could not finish ' + results[1].value.failures.join(', ') + '.');
        } else audioIssues.push(results[1].reason.message);
        clips = MN.mix(narration, sounds);
      }
    } catch (e) { audioIssues.push(e.message); }
    if (job.signal.aborted) { out.textContent = 'Export cancelled.'; return; }
    if (P === pLast) {
      if (narration.length && $('#pjnarration')) $('#pjnarration').textContent = 'VoiceStudio narration ready for export.';
      if (sounds.length && $('#pjsound')) $('#pjsound').textContent = 'TinyAudio sound ready for export.';
    }
    var tot = MP.total(current);
    var audioLabel = narration.length && sounds.length ? 'narration and sound design' : sounds.length ? 'TinyAudio sound design' : 'VoiceStudio narration';
    var rendering = 'Rendering MP4' + (clips.length ? ' with ' + audioLabel : '');
    out.textContent = rendering + ' (' + fmtDur(Math.round(tot * 10) / 10) + '), keep this tab open: 0%';
    job.painting = true;
    var pcm, r;
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        r = await MP.exportMp4(current, {
          clips: clips, signal: job.signal, retry: attempt > 0, pcm: pcm,
          rememberPcm: function (audio) { pcm = audio; },
          onStep: function (step, done, total) {
            var stepText = {
              mix: 'Preparing export audio',
              start: 'Starting the MP4 encoder',
              drawing: 'Drawing from frame ' + (done + 1) + '/' + total,
              upload: 'Sending frames from ' + (done + 1) + '/' + total + ' to the MP4 encoder',
              finish: 'Finishing MP4'
            }[step];
            out.textContent = (attempt ? 'Retrying export · ' : '') + stepText + '…';
          }
        });
        break;
      } catch (error) {
        if (!error.retryable || attempt || job.signal.aborted) throw error;
        out.textContent = error.message + ' Retrying with the same scenes and audio…';
      }
    }
    if (r.archive) {
      out.textContent = 'Saving editable project and audio…';
      try { await window.MotionArchive.capture(r.archive, current, clips, AbortSignal.any([job.signal, AbortSignal.timeout(120000)])); }
      catch (error) { audioIssues.push('Editable project could not be saved. ' + error.message); }
      job.signal.throwIfAborted();
    }
    var a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = safeName(current.name) + '-' + r.w + 'x' + r.h + '.mp4'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    out.textContent = 'Exported ' + a.download + (clips.length ? ' with ' + audioLabel + '.' : ' without audio.') + (audioIssues.length ? ' ' + audioIssues.join(' ') : '');
    window.__lastExport = { name: a.download, size: r.blob.size, type: r.blob.type, w: r.w, h: r.h, dur: r.dur, frames: r.frames,
      narration: !!narration.length, soundDesign: !!sounds.length, effects: sounds.filter(function (clip) { return clip.kind === 'effect'; }).length };
  } catch (e) {
    out.textContent = job.signal.aborted ? 'Export cancelled.' : 'Export failed: ' + e.message;
  } finally {
    exporting = null; btn.textContent = label;
  }
}

/* ================= full motion graphic: make view ================= */
var pOpt = { dur: 30, res: 'fhd', w: 1920, h: 1080, style: 'fresh', demoId: '', opener: true }, pcards = [], scards = [], pLast = null, tabsOn = 'd';
function fmtDur(s) { return s >= 60 && Math.abs(s % 60) < .05 ? (Math.round(s / 6) / 10) + ' min' : (Math.round(s * 10) / 10) + ' s'; }
function aspectName(w, h) { var a = w / h; return Math.abs(a - 16 / 9) < .02 ? '16:9' : Math.abs(a - 9 / 16) < .02 ? '9:16' : Math.abs(a - 1) < .02 ? '1:1' : Math.abs(a - .8) < .02 ? '4:5' : Math.abs(a - 21 / 9) < .1 ? '21:9' : a.toFixed(2) + ':1'; }
function setTab(t) {
  tabsOn = t; $('#pd').hidden = t !== 'd'; $('#pjp').hidden = t !== 'p'; $('#grid').hidden = t !== 'd'; $('#pout').hidden = t !== 'p';
  [].forEach.call($('#tabs').children, function (b) { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t); });
  if (!busy) { $('#msg').innerHTML = ''; steps([]); bar(0); }
}
$('#tabs').onclick = function (e) { var b = e.target.closest('button'); if (b && b.dataset.t) setTab(b.dataset.t); };
function readOpts() { return { dur: MP.clampDur(pOpt.dur), wh: MP.clampRes(pOpt.w, pOpt.h) }; }
function renderOpts() {
  $('#pdur').innerHTML = MP.DURS.map(function (d) { return '<button data-d="' + d + '"' + (pOpt.dur === d ? ' class="on"' : '') + '>' + fmtDur(d) + '</button>'; }).join('');
  if (document.activeElement !== $('#pdc')) $('#pdc').value = isFinite(pOpt.dur) ? pOpt.dur : '';
  $('#pres').innerHTML = MP.RES.map(function (r) { return '<button data-r="' + r.id + '"' + (pOpt.res === r.id ? ' class="on"' : '') + '><b>' + r.label + '</b> ' + r.w + '×' + r.h + '<small>' + esc(r.note) + '</small></button>'; }).join('') + '<button data-r="custom"' + (pOpt.res === 'custom' ? ' class="on"' : '') + '><b>Custom</b> any size<small>type width and height</small></button>';
  $('#pcus').hidden = pOpt.res !== 'custom';
  if (document.activeElement !== $('#pw')) $('#pw').value = isFinite(pOpt.w) ? pOpt.w : ''; if (document.activeElement !== $('#ph')) $('#ph').value = isFinite(pOpt.h) ? pOpt.h : '';
  var sv = MP.store.list(), none = !sv.length;
  $('#pstyle').children[1].disabled = none; if (none && pOpt.style === 'demo') pOpt.style = 'fresh';
  if (pOpt.style === 'demo' && !sv.some(function (e) { return e.id === pOpt.demoId; })) pOpt.demoId = sv[0] ? sv[0].id : '';
  [].forEach.call($('#pstyle').children, function (b) { b.classList.toggle('on', b.dataset.s === pOpt.style); });
  $('#pdemobox').hidden = pOpt.style !== 'demo';
  $('#pdemo').innerHTML = sv.map(function (e) { return '<option value="' + esc(e.id) + '"' + (e.id === pOpt.demoId ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('');
  $('#pnote').textContent = none ? 'No saved demos yet. In the Demos tab press “Save demo” on any card and it will be offered here.' : '';
  $('#pop').checked = !!pOpt.opener; psum();
}
function psum() {
  var o = readOpts(), el = $('#psum'), err = '', n = o.dur == null ? 0 : MP.planScenes(o.dur);
  if (o.dur == null) err = 'Duration must be between ' + MP.LIM.minDur + ' seconds and ' + MP.LIM.maxDur / 60 + ' minutes.'; else if (!o.wh) err = 'Size must be between ' + MP.LIM.minPx + ' and ' + MP.LIM.maxPx + ' pixels on each side.';
  el.classList.toggle('bad', !!err);
  el.textContent = err || fmtDur(o.dur) + ' · ' + o.wh[0] + '×' + o.wh[1] + ' (' + aspectName(o.wh[0], o.wh[1]) + ') · about ' + n + ' scene' + (n > 1 ? 's' : '') + (o.wh[0] * o.wh[1] > 3840 * 2160 ? ' · very large, export will be slow' : '');
  $('#pgo').disabled = busy || !!err;
}
$('#pdur').onclick = function (e) { var b = e.target.closest('button'); if (b) { pOpt.dur = +b.dataset.d; renderOpts(); } };
$('#pdc').oninput = function () { pOpt.dur = this.value === '' ? NaN : +this.value; renderOpts(); };
$('#pres').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; var id = b.dataset.r; pOpt.res = id; MP.RES.forEach(function (r) { if (r.id === id) { pOpt.w = r.w; pOpt.h = r.h; } }); renderOpts(); };
$('#pw').oninput = function () { pOpt.res = 'custom'; pOpt.w = this.value === '' ? NaN : +this.value; renderOpts(); };
$('#ph').oninput = function () { pOpt.res = 'custom'; pOpt.h = this.value === '' ? NaN : +this.value; renderOpts(); };
$('#pstyle').onclick = function (e) { var b = e.target.closest('button'); if (b && !b.disabled) { pOpt.style = b.dataset.s; renderOpts(); } };
$('#pdemo').onchange = function () { pOpt.demoId = this.value; };
$('#pop').onchange = function () { pOpt.opener = this.checked; };
$('#pchips').innerHTML = ['A 30-second launch video for a coffee brand called Ember: warm, bold, with the words Slow roasted', 'Explainer for a fintech app that splits bills between friends, friendly and fast, ends with a download call to action', 'Opening titles for a true-crime podcast, dark and tense, with the tagline Every case has a cover'].map(function (x) { return '<button data-x="' + esc(x) + '">' + esc(x.length > 62 ? x.slice(0, 60) + '…' : x) + '</button>'; }).join('');
$('#pchips').onclick = function (e) { var b = e.target.closest('button'); if (b) { $('#pq').value = b.dataset.x; $('#pq').removeAttribute('aria-invalid'); } };

function cardMeta(i, d) { return '<div class="meta"><b>' + (i + 1) + '. ' + esc(d.name) + '</b><span>' + esc(d.idea || '') + '</span><em>' + MP.sceneLen(d) + ' s' + (d.fromDemo ? ' · from your saved demo' : '') + '</em><span class="btns"><button class="op">Open in Studio</button><button class="sv">Save as demo</button></span></div>'; }
function pcardFill(div, P, i) {
  var d = P.scenes[i], z = cvSize(d.S, 640, 360), ar = z[0] / z[1];
  div.className = 'card'; div.innerHTML = '<div class="cv" style="aspect-ratio:' + z[0] + '/' + z[1] + ';width:min(100%,' + Math.round(360 * ar) + 'px);margin:0 auto"><canvas width="' + z[0] + '" height="' + z[1] + '"></canvas></div>' + cardMeta(i, d);
  var cv = div.querySelector('canvas'); ME.paint(cv, d.S, Math.min(5.5, MP.sceneLen(d) * .7), { n: 1 }); pcards.push({ cv: cv, S: d.S, t0: performance.now() }); vis.add(cv);
  new IntersectionObserver(function (es) { es.forEach(function (x) { x.isIntersecting ? vis.add(x.target) : vis.delete(x.target); }); }).observe(cv);
  div.querySelector('.op').onclick = function () { openS(i, P.scenes, P); };
  var sv = div.querySelector('.sv'); sv.onclick = function () { var r = MP.store.save({ id: d.savedId, name: d.name, idea: d.idea, S: d.S }); if (r.ok) { d.savedId = r.id; sv.textContent = 'Saved ✓'; renderSaved(); } else sv.textContent = 'Could not save'; };
}
function renderProject(P) {
  pLast = P; pcards = []; var tot = Math.round(MP.total(P) * 10) / 10;
  (P.scenes || []).forEach(function (d) { loadSceneFonts(d.S); });
  var drawing = P.drawingMode === 'workers-high' ? ' · element workers with higher reasoning' : P.drawingMode === 'workers' ? ' · element workers with higher reasoning on retry' : '';
  var h = '<div class="box pjhead"><h3>' + esc(P.name) + '</h3><p class="sub" style="margin:0 0 10px">' + P.scenes.length + ' scene' + (P.scenes.length > 1 ? 's' : '') + ' · ' + fmtDur(tot) + ' · ' + P.ow + '×' + P.oh + ' (' + aspectName(P.ow, P.oh) + ')' + drawing + (P.from ? ' · look taken from your saved demo' : '') + '</p><div class="row" style="margin-top:0"><span><button id="pjopen" class="pri">Open in Studio</button> <button id="pjexp">Export MP4</button></span><span id="pjxs" class="sub" style="margin:0;font-size:13px"></span></div>';
  var unresolved = P.review?.finish?.unresolved || [];
  if (unresolved.length) h += '<p><strong>Needs visual review</strong> · ' + esc(unresolved.map(function (issue) { return 'Scene ' + issue.scene; }).join(', ')) + '</p>';
  if (P.notes && P.notes.length) h += '<div id="pjn">' + P.notes.map(function (n) { return '<div class="l fx">' + esc(n) + '</div>'; }).join('') + '</div>';
  if (P.briefGuidance) {
    var guide = P.briefGuidance;
    h += '<details id="pjbrief" class="sub"><summary>Brief reconstruction</summary><p>' + esc(guide.goal) + '</p><ol>' + guide.beats.map(function (beat) {
      return '<li><strong>' + esc(beat.see) + '</strong><br>' + esc(beat.change) + '<br>' + esc(beat.meaning) + '</li>';
    }).join('') + '</ol>' + [guide.handoff, guide.readability].filter(Boolean).map(function (text) { return '<p>' + esc(text) + '</p>'; }).join('') + '</details>';
  }
  $('#pout').innerHTML = h + '<p class="sub" id="pjsound" role="status" style="margin:8px 0 0"></p><p class="sub" id="pjnarration" role="status" style="margin:8px 0 0"></p></div><div id="pjgrid"></div>';
  P.scenes.forEach(function (d, i) { var div = document.createElement('div'); $('#pjgrid').appendChild(div); pcardFill(div, P, i); });
  $('#pjopen').onclick = function () { openS(0, P.scenes, P); }; $('#pjexp').onclick = function () { doExport(P, $('#pjxs'), this); };
  var narrationStatus = $('#pjnarration');
  MN.prepare(P, P, function (status) { narrationStatus.textContent = status; }).then(function (clips) {
    narrationStatus.textContent = clips.length ? 'VoiceStudio narration ready for export.' : 'This video has no narration.';
  }).catch(function (error) { narrationStatus.textContent = error.message; });
  var soundStatus = $('#pjsound');
  MN.prepareSounds(P, P, function (status) { soundStatus.textContent = status; }).then(function (sound) {
    var count = sound.clips.filter(function (clip) { return clip.kind === 'effect'; }).length;
    var bed = sound.clips.some(function (clip) { return clip.kind === 'bed'; });
    soundStatus.textContent = count || bed ? 'TinyAudio ready · ' + count + ' timed effect' + (count === 1 ? '' : 's') + (bed ? ' and background sound' : '') + '.' : 'The sound plan calls for silence.';
    if (sound.failures.length) soundStatus.textContent += ' Could not finish ' + sound.failures.join(', ') + '.';
  }).catch(function (error) { soundStatus.textContent = error.message; });
}
async function finishWithStudio(P) {
  var prompt = ' imropve teh design to fix the overlaps and make easy to underrsatnd'.trim();
  var edited = 0;
  for (var i = 0; i < P.scenes.length; i++) {
    var shot = P.scenes[i];
    var plannedLength = shot.S.len;
    $('#steps').children[2].textContent = 'Applying final Studio edit to scene ' + (i + 1) + '/' + P.scenes.length;
    bar(.98 + .02 * i / P.scenes.length);
    try {
      var result = await runEdit(shot.S, prompt, { selId: '@scene', region: null, assets: P.assets || [] });
      if (result.committed) {
        shot.hist.push(result.before);
        if (shot.hist.length > 30) shot.hist.shift();
        if (result.changed.els || result.changed.scene || result.changed.tx) edited++;
      }
      if (result.skip.length) P.notes.push('Scene ' + (i + 1) + ' final Studio edit: ' + result.skip[0]);
    } catch (e) {
      P.notes.push('Scene ' + (i + 1) + ' final Studio edit could not finish. ' + String(e.message || e).slice(0, 180));
    } finally {
      shot.S.len = plannedLength;
    }
  }
  P.notes.push('Final Studio edit changed ' + edited + ' of ' + P.scenes.length + ' scenes.');
}
async function runProject() {
  if (busy) return;
  if (projectImages.loading()) { msg('Wait for the images to finish loading.'); return; }
  var brief = $('#pq').value, chk = MP.briefCheck(brief);
  if (!chk.ok) { msg(chk.message); steps([]); bar(0); $('#pq').setAttribute('aria-invalid', 'true'); $('#pq').focus(); return; }
  $('#pq').removeAttribute('aria-invalid');
  var o = readOpts(); if (o.dur == null || !o.wh) { psum(); return; }
  var demo = pOpt.style === 'demo' ? MP.store.get(pOpt.demoId) : null;
  if (pOpt.style === 'demo' && !demo) { msg('That saved demo could not be found. Pick another one or choose a new look.'); renderOpts(); return; }
  busy = true; $('#pgo').disabled = true; $('#pout').innerHTML = ''; pcards = []; pLast = null; msg('');
  steps(['Checking the brief', 'Planning the story', 'Building scenes']); st(0, 'on'); bar(.05);
  var slots = [], drawingMode = $('#pdraw').value;
  var res = await MP.generate({ brief: brief, dur: o.dur, w: o.wh[0], h: o.wh[1], demo: demo, demoAsOpener: !!(demo && pOpt.opener), drawingMode: drawingMode, assets: projectImages.list() }, {
    prepareReview: async function (P) {
      P.scenes.forEach(function (d) { loadSceneFonts(d.S); });
      if (document.fonts) await Promise.race([document.fonts.ready, new Promise(function (done) { setTimeout(done, 1500); })]);
    },
    progress: function (stage, i, n) {
      if (stage === 'references') { $('#steps').children[0].textContent = 'Looking at the attached images'; bar(.07); return; }
      if (stage === 'reconstruct') { $('#steps').children[0].textContent = 'Reconstructing the brief'; bar(.08); return; }
      if (stage === 'plan') { $('#steps').children[0].textContent = 'Brief checked'; st(0, 'ok'); st(1, 'on'); bar(.12); return; }
      if (stage === 'look') { st(1, 'ok'); st(2, 'on'); $('#steps').children[2].textContent = 'Building transitions and backgrounds'; bar(.2); return; }
      if (stage === 'finish') { $('#steps').children[2].textContent = 'Checking story flow and transitions'; bar(.97); return; }
      if (stage === 'repair') { $('#steps').children[2].textContent = 'Rechecking a flagged issue in scene ' + i; bar(.98); return; }
      if (stage === 'scan' || stage === 'review' || stage === 'redesign' || stage === 'recheck') {
        $('#steps').children[2].textContent = stage === 'scan' ? 'Checking frames ' + i + '/' + n : stage === 'review' ? MCP.label() + ' is reviewing the rendered scenes' : stage === 'redesign' ? 'Trying a new composition for scene ' + i : 'Verifying changes on the rendered scenes';
        bar(stage === 'scan' ? .7 + .15 * i / n : stage === 'review' ? .87 : stage === 'redesign' ? .92 : .96); return;
      }
      st(0, 'ok'); st(1, 'ok'); st(2, 'on'); $('#steps').children[2].textContent = (drawingMode === 'scene' ? 'Building scenes ' : 'Building scenes with element workers ') + i + '/' + n; bar(.2 + .5 * i / n);
      if (!slots.length) { $('#pout').innerHTML = '<div id="pjgrid"></div>'; for (var k = 0; k < n; k++) { var d = document.createElement('div'); d.className = 'card'; d.innerHTML = '<div class="cv sk" style="aspect-ratio:' + o.wh[0] + '/' + o.wh[1] + ';max-height:360px;margin:0 auto"></div><div class="meta"><b>&nbsp;</b><span>Building…</span></div>'; $('#pjgrid').appendChild(d); slots.push(d); } }
    },
    scene: function (i, entry) { if (slots[i]) pcardFill(slots[i], { scenes: new Array(i).concat([entry]) }, i); }
  });
  if (!res.ok) { steps([]); bar(0); $('#pout').innerHTML = ''; pcards = []; msg(res.message); busy = false; psum(); return; }
  await finishWithStudio(res.P);
  st(2, 'ok'); $('#steps').children[2].textContent = 'Built ' + res.P.scenes.length + ' scenes'; bar(1);
  renderProject(res.P); busy = false; psum();
}
$('#pgo').onclick = runProject;

/* saved demos library */
function renderSaved() {
  var a = MP.store.list(), box = $('#saved'); scards = []; $('#sgrid').innerHTML = ''; box.hidden = !a.length; $('#scount').textContent = a.length + ' saved' + (MP.store.isPersistent() ? '' : ' (this session only: browser storage is blocked)');
  a.forEach(function (e) {
    var div = document.createElement('div'), z = cvSize(e.S, 640, 360); div.className = 'card';
    div.innerHTML = '<div class="cv" style="aspect-ratio:' + z[0] + '/' + z[1] + ';width:min(100%,' + Math.round(360 * z[0] / z[1]) + 'px);margin:0 auto"><canvas width="' + z[0] + '" height="' + z[1] + '"></canvas></div><div class="meta"><b>' + esc(e.name) + '</b><span>' + esc(e.idea || '') + '</span><em>' + (e.S.cw || 960) + '×' + (e.S.ch || 540) + ' · saved ' + new Date(e.at).toLocaleDateString() + '</em><span class="btns"><button class="op">Open in Studio</button><button class="us">Use for a full motion graphic</button><button class="rm">Delete</button></span></div>';
    var cv = div.querySelector('canvas'), S = ME.cloneS(e.S); ME.prepBoxes(S); loadSceneFonts(S); ME.paint(cv, S, Math.min(5.5, (S.len || 7.4) * .7), { n: 1 }); scards.push({ cv: cv, S: S, t0: performance.now() }); vis.add(cv);
    new IntersectionObserver(function (es) { es.forEach(function (x) { x.isIntersecting ? vis.add(x.target) : vis.delete(x.target); }); }).observe(cv);
    div.querySelector('.op').onclick = function () { var S2 = ME.cloneS(e.S); ME.prepBoxes(S2); openS(0, [{ name: e.name, idea: e.idea, S: S2, hist: [], savedId: e.id }], null); };
    div.querySelector('.us').onclick = function () { pOpt.style = 'demo'; pOpt.demoId = e.id; renderOpts(); setTab('p'); window.scrollTo(0, 0); };
    var rm = div.querySelector('.rm'); rm.onclick = function () { if (rm.dataset.sure) { MP.store.remove(e.id); renderSaved(); return; } rm.dataset.sure = 1; rm.textContent = 'Sure? Click again'; setTimeout(function () { if (rm.isConnected) { delete rm.dataset.sure; rm.textContent = 'Delete'; } }, 3000); };
    $('#sgrid').appendChild(div);
  });
  renderOpts();
}
renderSaved(); setTab('d');

requestAnimationFrame(tick); $('#go').onclick = run;
function modelStatus(h) {
  var model = MCP.active();
  $('#hl').innerHTML = model || h.hasKey ? 'Model: <b>' + esc(model ? model.server + ' / ' + model.tool : h.model) + '</b> &middot; <a href="#" id="tc">test connection</a> &middot; <a href="#" id="stl">run edit self-test</a>' : 'Connect a model through MCP or set the API key in .env.';
  var t = $('#tc'); if (t) t.onclick = function (e) { e.preventDefault(); $('#hl').textContent = 'Testing...'; fetch('/api/test', { headers: MCP.headers() }).then(function (r) { return r.json(); }).then(function (d) { $('#hl').textContent = d.ok ? 'Connection OK (' + d.ms + ' ms)' : 'Failed: ' + d.error; }); };
  var s = $('#stl'); if (s) s.onclick = function (e) { e.preventDefault(); $('#stp').hidden = false; $('#stp').scrollIntoView({ behavior: 'smooth' }); };
}
fetch('/api/health').then(function (r) { return r.json(); }).then(function (h) {
  modelStatus(h);
  document.addEventListener('motion-model-change', function () { modelStatus(h); });
}).catch(function () { $('#hl').textContent = 'Server not reachable.'; });

/* a demo scene used by the self-test */
function fixture() {
  var c = { name: 'Ember', layout: 'stack', idea: 'test' }, s = { label: 'Coffee roasters', hero: 'EMBER\nROASTERS', sub: 'Slow-roasted in small batches', foot: 'ember.coffee', icons: [{ name: 'cup' }] };
  var S = { pal: ME.pal(['#14111c', '#f3efe7', '#ff5a1f']), font: 'sans', bgfx: 'none', tx: null, boxes: {} }; S.els = ME.build(c, s, 0, 0); S.tx = ME.normTx({ name: 'shutters' }, S); ME.sane(S); return S;
}
window.MS = { schemaFor: schemaFor, runEdit: runEdit, LLM: LLM, fixture: fixture, editPrompt: editPrompt, coerceEdit: coerceEdit, stateJSON: stateJSON, sig: sig, openStudio: function (S, name) { D = [{ name: name || 'Test', idea: '', S: S, hist: [] }]; openS(0, D, null); }, openProject: function (P, i) { pLast = P; openS(i || 0, P.scenes, P); }, renderProject: renderProject, runProject: runProject, renderSaved: renderSaved, state: function () { return { D: D, P: pLast, cur: cur, sel: sel, PJ: PJ, projPlay: projPlay, gT: gT, LST: LST }; } };
})();
