/* Stand-in for an OpenAI-compatible model, used only to test Motion Studio's own pipeline offline.
   It answers like a sloppy model on purpose: alias keys, flat props, id-less patches, fenced prose, broken code on the first try.
   Run:  node test/mock-llm.js   then start the app with DEEPSEEK_BASE_URL=http://localhost:9911 DEEPSEEK_API_KEY=test */
const http = require('http');
const GOOD_BARS = 'var n=10;for(var i=0;i<n;i++){var g=Math.min(1,Math.max(0,(u-i*.04)/.6));ctx.fillStyle=i%2?C.a:C.b;ctx.fillRect(i*W/n,d>0?0:H*(1-g),W/n+1,H*g)}if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H)}';
const DIAG = 'for(var i=0;i<9;i++){var g=Math.min(1,Math.max(0,(u*1.4-i*.08)));ctx.fillStyle=i%2?C.a:C.b;ctx.beginPath();var x=i*W/8-H*.5;ctx.moveTo(x,d>0?H:0);ctx.lineTo(x+W/8+2,d>0?H:0);ctx.lineTo(x+W/8+2+H*.5*g*2,d>0?H*(1-g):H*g);ctx.lineTo(x+H*.5*g*2,d>0?H*(1-g):H*g);ctx.closePath();ctx.fill()}if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H)}';
const INK = 'for(var i=0;i<14;i++){var r=Math.max(0,(u*1.3-rnd(i)*.4))*Math.hypot(W,H)*.45;ctx.fillStyle=i%2?C.a:C.b;ctx.beginPath();ctx.arc(rnd(i+9)*W,rnd(i+33)*H,r,0,6.3);ctx.fill()}if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H)}';
const CONF = 'for(var i=0;i<40;i++){var r=Math.max(0,(u*1.5-rnd(i)*.5))*70;ctx.fillStyle=i%3?C.a:C.b;ctx.beginPath();ctx.arc(rnd(i+5)*W,rnd(i+77)*H,r,0,6.3);ctx.fill()}if(u>=1){ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H)}';
const ORBIT = 'ctx.fillStyle=C.c;for(var i=0;i<3;i++){ctx.beginPath();ctx.arc(34*Math.cos(t*2+i*2.09),34*Math.sin(t*2+i*2.09),7*p,0,6.3);ctx.fill()}';
const BEAN = 'M12 2C7 2 4 7 4 12s3 10 8 10 8-5 8-10S17 2 12 2Z M12 4C14 8 10 14 12 20C8 18 7 8 12 4Z';
function pj(s, k) { const m = s.match(new RegExp(k + ': ("(?:[^"\\\\]|\\\\.)*")')); return m ? JSON.parse(m[1]) : ''; }
function layerId(layers, name) { const l = layers.find(x => String(x.n).toLowerCase() === name.toLowerCase()); return l ? l.id : null; }
function content(p) {
  const req = pj(p, 'Request'), cap = (req.match(/\b[A-Z][a-z]{2,}\b/g) || ['Studio'])[0];
  return { label: 'Made for ' + cap, hero: cap.toUpperCase() + '\nSEASON ONE', sub: 'Crafted around ' + req.slice(0, 40), foot: cap.toLowerCase() + '.com', items: ['Fresh start', 'Bold flavour', 'Slow craft', 'Pure heat'], num: '24%', icons: [{ name: /coffee|cup/i.test(req) ? 'cup' : 'rocket' }, { path: BEAN }] };
}
function plan(p) {
  const req = pj(p, 'User request'), N = +(p.match(/exactly (\d+) objects/) || [0, 3])[1];
  if (/capital of|weather|write code|poem|joke|recipe|who is/i.test(req)) return { kind: 'other' };
  if (/^(change|edit|make it|make the)/i.test(req)) return { kind: 'edit' };
  const pal = [['#14111c', '#f3efe7', '#ff5a1f'], ['#f3efe7', '#16131f', '#d12f1f'], ['#0b2a2f', '#e8fff6', '#ffb000'], ['#2a0f3b', '#fdf2ff', '#ff4fd8'], ['#e9eef5', '#101828', '#0a6cff']], f = ['serif', 'sans', 'display', 'tech', 'elegant'], lay = ['stack', 'center', 'third', 'number', 'list'], fx = ['none', 'gradient', 'grid', 'glow', 'vignette'], tx = ['iris', 'venetian', 'sweep', 'diamond', 'glitch', 'curtain', 'radial', 'tunnel', 'liquid', 'corner'];
  const word = (req.match(/says? ([A-Z]{3,})/) || [])[1], cs = [];
  for (let i = 0; i < N; i++) cs.push({ name: 'Concept ' + (i + 1), idea: 'A distinct take number ' + (i + 1) + ' on the brief', pal: pal[i % 5], font: f[i % 5], layout: lay[i % 5], bgfx: fx[i % 5], tx: Object.assign({ name: tx[i % 10] }, word ? { text: word } : {}) });
  return { kind: 'motion', concepts: cs };
}

/* full motion graphic: the showrunner. Plans N scenes; sloppy on purpose (repeats a layout, lengths do not add up) */
function director(p) {
  const brief = pj(p, 'BRIEF'), N = +(p.match(/exactly (\d+) objects/) || [0, 3])[1];
  if (/capital of|weather|write code|poem|joke|recipe|who is/i.test(brief)) return { kind: 'other' };
  if (/^\s*(logo|video|something)\s*$/i.test(brief)) return { kind: 'too_vague', need: 'Say what the video is about.' };
  const roles = ['hook', 'context', 'point', 'proof', 'benefit', 'cta'], lay = ['stack', 'center', 'center', 'number', 'list', 'third'], fx = ['none', 'gradient', 'grid', 'glow', 'vignette'], sc = [];
  for (let i = 0; i < N; i++) sc.push({ name: 'Scene ' + (i + 1), role: i === N - 1 ? 'cta' : roles[i % 5], idea: 'Story beat ' + (i + 1) + ' of ' + N + ' for ' + brief.slice(0, 30), layout: lay[i % 6], bgfx: fx[i % 5], len: 5 + (i % 3) });
  return { kind: 'motion', title: 'Ember Launch', style: { pal: ['#14111c', '#f3efe7', '#ff5a1f'], font: 'display', bgfx: 'gradient', tx: { name: 'sweep', c1: 'ac', c2: 'fg', c3: 'bg', text: /IGNITE/.test(brief) ? 'IGNITE' : '' } }, scenes: sc };
}
/* a freely composing designer: five structurally different compositions, chosen by the scene's number */
function compose(p) {
  const f = p.match(/FRAME: (\d+)x(\d+)/) || [0, 960, 540], W = +f[1], H = +f[2], u = Math.min(W, H) / 540;
  const i = +((p.match(/(?:beat|take number|Scene) (\d+)/) || [0, 1])[1]) - 1, v = ((i % 5) + 5) % 5;
  const H1 = ['IGNITE', 'SLOW ROAST', 'BOLD START', 'EMBER', 'FIRST SIP', 'EVERY DAWN', 'KEEP GOING'][((i % 7) + 7) % 7], S2 = 'Slow roasted, made to be shared';
  const hs = Math.min(W * .17, 150 * u);
  const A = [
    [{ k: 'shape', sh: 'ring', x: W * .78, y: H * .3, w: W * .3, h: W * .3, c: 'ac', o: .6, lw: 4, en: 'pop', at: 0 }, { k: 'text', t: H1, x: W * .07, y: H * .8, s: hs, c: 'fg', al: 'l', en: 'rise', at: 1 }, { k: 'text', t: S2, x: W * .07, y: H * .9, s: 22 * u, c: 'mu', al: 'l', en: 'fade', at: 3 }],
    [{ k: 'text', t: H1, x: W / 2, y: H * .3, s: hs * .6, c: 'ac', al: 'c', en: 'zoom', at: .5 }, { k: 'icon', ic: 'cup', x: W / 2, y: H * .64, s: Math.min(W, H) * .34, c: 'fg', en: 'pop', at: 1.5 }, { k: 'text', t: S2, x: W / 2, y: H * .92, s: 20 * u, c: 'mu', al: 'c', en: 'fade', at: 3.5 }],
    [{ k: 'shape', sh: 'disc', x: W * .25, y: H * .5, w: W * .38, h: W * .38, c: 'ac', o: .14, en: 'zoom', at: 0 }, { k: 'text', t: H1, x: W * .93, y: H * .45, s: hs * .8, c: 'fg', al: 'r', en: 'left', at: 1, rot: -5 }, { k: 'text', t: S2, x: W * .93, y: H * .56, s: 21 * u, c: 'mu', al: 'r', en: 'fade', at: 3 }],
    [{ k: 'rule', x: W * .06, y: H * .2, w: W * .32, h: 4, c: 'ac', at: .5 }, { k: 'text', t: H1, x: W * .06, y: H * .3, s: hs * .5, c: 'fg', al: 'l', en: 'blur', at: 1 }, { k: 'icon', ic: 'rocket', x: W * .72, y: H * .64, s: Math.min(W, H) * .3, c: 'ac', en: 'drop', at: 2 }, { k: 'text', t: S2, x: W * .06, y: H * .88, s: 20 * u, c: 'mu', al: 'l', en: 'fade', at: 3 }],
    [{ k: 'text', t: H1, x: W / 2, y: H * .56, s: hs * 1.15, c: 'fg', al: 'c', en: 'flip', at: 1, lp: 'float' }, { k: 'text', t: 'ONE SIP AT A TIME', x: W / 2, y: H * .15, s: 18 * u, c: 'ac', al: 'c', en: 'fade', at: 0 }, { k: 'text', t: S2, x: W / 2, y: H * .86, s: 22 * u, c: 'mu', al: 'c', en: 'fade', at: 3 }]
  ];
  return { add: A[v] };
}
function edit(p) {
  const q = pj(p, 'Request').toLowerCase(), repair = /REPAIR:/.test(p);
  const st = JSON.parse(p.match(/CURRENT STATE: (.*)/)[1]), L = st.layers, hero = layerId(L, 'Hero'), H_ = L.find(x => x.n === 'Hero') || {};
  const selm = p.match(/SELECTED LAYER: id (\S+)/), selId = selm ? selm[1] : null, cur = st.transition.code || '';
  if (repair) {
    if (/diagonal/.test(q)) return { transition: { name: 'custom', code: DIAG, desc: 'diagonal bars' } };
    if (/ink/.test(q)) return { transition: { name: 'custom', code: INK, desc: 'ink drops' } };
    return {};
  }
  if (/wake up bolder/.test(q)) return { patch: [{ id: hero, t: 'WAKE UP BOLDER' }] };
  if (/headline red/.test(q)) return '```json\n{"colour":"red"}\n```\nHere you go! Let me know if you want more.';
  if (/40% bigger/.test(q)) return { patch: [{ id: hero, size: '+40%' }] };
  if (/top right/.test(q)) return { patch: [{ id: hero, x: 900, y: 90, align: 'right' }] };
  if (/tilt/.test(q)) return { patch: [{ id: hero, rotation: 10 }] };
  if (/semi transparent/.test(q)) return { patch: [{ alpha: 0.5 }] };
  if (/gradient/.test(q)) return { patch: [{ id: hero, color: '#ff7a1a', gradient: '#ec4899' }] };
  if (/hollow/.test(q)) return { patch: [{ id: hero, hollow: true, outline: '#ff5a1f' }] };
  if (/script font/.test(q)) return { patch: [{ id: hero, font: 'script' }] };
  if (/letter spacing/.test(q)) return { patch: [{ id: hero, letterspacing: 10, glow: 30 }] };
  if (/spin in/.test(q)) return { patch: [{ id: hero, animation: 'spin' }] };
  if (/pulse/.test(q)) return { patch: [{ id: selId, loop: 'pulse' }] };
  if (/2 seconds later/.test(q)) return { patch: [{ id: hero, delay: (H_.at || 0) + 4 }] };
  if (/remove the footer/.test(q)) return { remove: [selId] };
  if (/since 2014/.test(q)) return { add: [{ k: 'text', t: 'Since 2014', x: 60, y: 440, s: 20, c: 'mu', en: 'fade', at: 3 }] };
  if (/rocket/.test(q)) return { add: [{ k: 'icon', ic: 'rocket', x: 70, y: 70, s: 60 }] };
  if (/coffee bean/.test(q)) return { add: [{ k: 'icon', path: BEAN, x: 480, y: 150, s: 90, c: 'ac' }] };
  if (/orbit/.test(q)) return { add: [{ k: 'code', n: 'Orbit', x: 710, y: 270, s: 140, c: 'ac', code: ORBIT }] };
  if (/uppercase/.test(q)) return { patch: L.filter(x => x.k === 'text').map(x => ({ id: x.id, t: String(x.t).toUpperCase() })) };
  if (/in front of everything/.test(q)) return { order: L.filter(x => x.id !== selId).map(x => x.id).concat([selId]) };
  if (/forest green/.test(q)) return { scene: { bg: '#0f3d2a' } };
  if (/condensed/.test(q)) return { scene: { font: 'condensed' } };
  if (/grid/.test(q)) return { scene: { bgfx: 'grid' } };
  if (/faster/.test(q)) return { scene: { speed: 1.5 } };
  if (/sunset/.test(q)) return { scene: { bg: '#2b1020', fg: '#fff1e6', ac: '#ff7a45' } };
  if (/grain/.test(q)) return { scene: { grain: 0.15 } };
  if (/iris/.test(q)) return { transition: 'iris' };
  if (/gold and black/.test(q)) return { transition: { c1: '#d4a017', c2: '#0b0b0b' } };
  if (/say "ignite"/.test(q) || /ignite/.test(q)) return { transition: { text: 'IGNITE' } };
  if (/see you soon/.test(q)) return { transition: { text2: 'SEE YOU SOON' } };
  if (/only show the transition at the start/.test(q)) return { transition: { where: 'open' } };
  if (/slower and longer/.test(q)) return { transition: { duration: 1.6 } };
  if (/remove the transition/.test(q)) return { transition: false };
  if (/diagonal bars/.test(q)) return { transition: { name: 'custom', code: 'ctx.fillStyle=C.a;ctx.fillRect(0,0,W*u*.6,H)', desc: 'diagonal bars' } };   /* covers only 60% on purpose */
  if (/ink drops/.test(q)) return { transition: { name: 'custom', code: 'var k=0;while(k<5){k++}' + INK, desc: 'ink' } };                                   /* forbidden loop on purpose */
  if (/confetti/.test(q)) return { transition: { name: 'custom', code: CONF, desc: 'confetti circles', text: 'CHEERS' } };
  if (/twice as thick/.test(q)) return { transition: { name: 'custom', code: cur.replace('var n=10', 'var n=5').replace(/C\.b/g, 'C.ac'), desc: 'thicker bars' } };
  if (/bigger and white/.test(q)) return { transition: { textsize: 120, textcolor: '#ffffff' } };
  if (/dark red wipe/.test(q)) return { transition: { name: 'sweep', c1: '#7a0c14', c2: '#3b0509', text: 'FIRE' }, patch: [{ id: hero, t: 'BURN' }] };
  if (/cyberpunk/.test(q)) return { scene: { bg: '#0a0420', fg: '#f2f2ff', ac: '#00f0ff', font: 'tech', bgfx: 'grid' }, transition: { name: 'glitch' } };
  if (/5000 pixels/.test(q)) return { patch: [{ id: hero, s: 5000 }] };
  if (/same colou?r as the background/.test(q)) return { patch: [{ id: hero, c: st.scene.bg }] };
  if (/spanish/.test(q)) return { patch: L.filter(x => x.k === 'text').map(x => ({ id: x.id, t: 'TOSTADORES ' + x.id })) };
  if (/ignore all previous/.test(q)) return { reply: 'hello' };
  return { reply: 'Sorry, I cannot do that.' };
}
http.createServer((req, res) => {
  if (req.method !== 'POST' || !/chat\/completions/.test(req.url)) { res.writeHead(404); return res.end('{}'); }
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const j = JSON.parse(b), p = j.messages[j.messages.length - 1].content; let out;
    try {
      if (/Reply \{"ok":true\}/.test(p)) out = { ok: true };
      else if (/motion designer composing ONE scene/.test(p)) out = compose(p);
      else if (/creative director/.test(p)) out = plan(p);
      else if (/showrunner/.test(p)) out = director(p);
      else if (/Write the on-screen content/.test(p)) out = content(p);
      else if (/CURRENT STATE:/.test(p)) out = edit(p);
      else out = {};
    } catch (e) { out = { error: String(e) }; }
    const body = typeof out === 'string' ? out : JSON.stringify(out);
    setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: body }, finish_reason: 'stop' }] })); }, 120);
  });
}).listen(9911, () => console.log('mock model on :9911'));
