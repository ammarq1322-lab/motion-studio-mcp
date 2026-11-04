/* Motion Studio engine: rendering, transitions, quality floor, edit operations, code sandbox.
   No UI and no network in here. Everything the LLM produces passes through apply/sane/validate. */
(function (g) {
'use strict';
var W = 960, H = 540;

/* ---------- vocab ---------- */
var FT = {
  serif: '700 {s}px Lora,Georgia,serif',
  sans: '800 {s}px Inter,system-ui,sans-serif',
  mono: '700 {s}px ui-monospace,Menlo,Consolas,monospace',
  display: '700 {s}px Poppins,Inter,sans-serif',
  condensed: '400 {s}px "Bebas Neue",Impact,"Arial Narrow",sans-serif',
  script: '400 {s}px Pacifico,"Brush Script MT",cursive',
  elegant: '700 {s}px "Playfair Display",Georgia,serif',
  tech: '700 {s}px "Space Grotesk",Inter,sans-serif'
};
var FONTS = Object.keys(FT);
var EN = ['rise', 'fade', 'pop', 'type', 'draw', 'left', 'right', 'drop', 'zoom', 'spin', 'blur', 'flip', 'count', 'custom'];
var LP = ['none', 'float', 'pulse', 'spin', 'shake', 'sway', 'custom'];
var SHAPES = ['disc', 'ring', 'rect', 'rrect', 'line', 'tri', 'path'];
var LAY = ['stack', 'center', 'third', 'number', 'list'];
var BGFX = ['none', 'gradient', 'grid', 'dots', 'stripes', 'vignette', 'glow'];
var TOKENS = ['fg', 'ac', 'mu', 'bg'];

var cl = function (x) { return Math.max(0, Math.min(1, x)); };
var eo = function (u) { return u >= 1 ? 1 : 1 - Math.pow(2, -10 * u); };
var io = function (u) { return u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
var ob = function (u) { return 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2); };
function bnc(u) { var n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + .75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + .9375; return n * (u -= 2.625 / d) * u + .984375; }
function hs(a, b) { var x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); }
function rnd(i) { return hs(i, 1.7); }

/* ---------- colour ---------- */
var NAMED = { red: '#e63946', orange: '#ff7a1a', yellow: '#ffd400', gold: '#d4a017', green: '#2ecc71', lime: '#a7e22e', teal: '#14b8a6', cyan: '#22d3ee', blue: '#3b82f6', navy: '#0d1b4c', purple: '#7c3aed', violet: '#8b5cf6', pink: '#ec4899', magenta: '#d946ef', white: '#ffffff', black: '#000000', gray: '#808080', grey: '#808080', silver: '#c0c0c0', brown: '#8b5a2b', crimson: '#dc143c', maroon: '#800000', coral: '#ff6f61', mint: '#7fe5b3', beige: '#f5e9d0', cream: '#fff3dc', indigo: '#4338ca', turquoise: '#2dd4bf', salmon: '#fa8072', olive: '#708238', peach: '#ffb88c', lavender: '#b7a6ff', rose: '#f43f5e', amber: '#ffbf00' };
function hex(v) {
  if (typeof v !== 'string') return null; v = v.trim().toLowerCase();
  if (NAMED[v]) return NAMED[v];
  var m = v.match(/^#([0-9a-f]{3})$/); if (m) return '#' + m[1].split('').map(function (c) { return c + c; }).join('');
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  m = v.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (m) return '#' + [m[1], m[2], m[3]].map(function (n) { return ('0' + Math.min(255, +n).toString(16)).slice(-2); }).join('');
  /* any CSS colour (name, hsl, lab, ...) is accepted: let the browser normalise it */
  try {
    if (typeof document !== 'undefined') {
      var g = scratch(), old = g.fillStyle, sentinel = '#010203';
      g.fillStyle = sentinel; g.fillStyle = v; var out = String(g.fillStyle); g.fillStyle = old;
      if (out !== sentinel) {
        var q = out.match(/^#([0-9a-f]{6})$/i); if (q) return '#' + q[1].toLowerCase();
        var r2 = out.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+))?/i);
        if (r2 && (r2[4] == null || +r2[4] > .01)) return rgb2hex(+r2[1], +r2[2], +r2[3]);
      }
    }
  } catch (e) { }
  return null;
}
function ctok(v) { if (typeof v === 'string' && TOKENS.indexOf(v.trim().toLowerCase()) > -1) return v.trim().toLowerCase(); return hex(v); }
function tok(c, P, d) { if (c === 'fg') return P.fg; if (c === 'ac') return P.ac; if (c === 'mu') return P.mu; if (c === 'bg') return P.bg; return hex(c) || d; }
function lum(h) { var n = parseInt(h.slice(1), 16), r = [n >> 16 & 255, n >> 8 & 255, n & 255].map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * r[0] + .7152 * r[1] + .0722 * r[2]; }
function cr(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
function mix(a, b, k) { var p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), o = '#';[16, 8, 0].forEach(function (s) { o += ('0' + Math.round((p >> s & 255) * (1 - k) + (q >> s & 255) * k).toString(16)).slice(-2); }); return o; }
function rgb2hex(r, g, b) { return '#' + [r, g, b].map(function (n) { return ('0' + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2); }).join(''); }
/* push colour c toward black/white until it has contrast >= min against bg. returns [colour, changed] */
function fixContrast(c, bg, min) {
  if (cr(bg, c) >= min) return [c, false];
  var target = lum(bg) > .35 ? '#000000' : '#ffffff';
  for (var k = .1; k <= 1.001; k += .1) { var m = mix(c, target, k); if (cr(bg, m) >= min) return [m, true]; }
  return [target, true];
}
function pal(p) {
  var bg = hex(p && p[0]) || '#14111c', fg = hex(p && p[1]) || '#f3efe7', ac = hex(p && p[2]) || '#ff5a1f';
  if (cr(bg, fg) < 7) fg = lum(bg) > .4 ? '#111111' : '#f3efe7';
  if (cr(bg, ac) < 2.5) ac = fg;
  return { bg: bg, fg: fg, ac: ac, mu: mix(bg, fg, .55) };
}
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function fontSafe(f) { return String(f == null ? '' : f).replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60); }
function ft(f, s) { var fam = fontSafe(f); var css = FT[f] || (fam ? '700 {s}px "' + fam + '", Inter, sans-serif' : FT.sans); return css.replace('{s}', s.toFixed(1)); }

/* noise texture */
var NZ = null;
function noise() { if (NZ) return NZ; NZ = document.createElement('canvas'); NZ.width = NZ.height = 128; var c = NZ.getContext('2d'), d = c.createImageData(128, 128); for (var i = 0; i < d.data.length; i += 4) { var v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } c.putImageData(d, 0, 0); return NZ; }

/* ---------- icons ---------- */
var IC = {
  bank: 'M12 2L2 8V10H22V8Z M4 11H6V18H4Z M9 11H11V18H9Z M13 11H15V18H13Z M18 11H20V18H18Z M2 20H22V22H2Z',
  coin: 'M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20ZM12 5a7 7 0 1 1 0 14a7 7 0 0 1 0-14ZM11 8H13V16H11Z',
  card: 'M2 5H22V19H2Z M2 9H22V12H2Z',
  chart: 'M3 20H21V22H3Z M4 12H8V20H4Z M10 6H14V20H10Z M16 10H20V20H16Z',
  shield: 'M12 2L4 5V11C4 16 7.5 20 12 22C16.5 20 20 16 20 11V5Z',
  lock: 'M6 10V8a6 6 0 0 1 12 0v2h2v12H4V10Z M8 10H16V8a4 4 0 0 0-8 0Z',
  phone: 'M7 2H17A2 2 0 0 1 19 4V20A2 2 0 0 1 17 22H7A2 2 0 0 1 5 20V4A2 2 0 0 1 7 2Z M7 5H17V18H7Z',
  cloud: 'M7 19a5 5 0 0 1-.5-9.97A6 6 0 0 1 18 9a5 5 0 0 1 0 10Z',
  heart: 'M12 21L3.5 12.5A5 5 0 0 1 12 6A5 5 0 0 1 20.5 12.5Z',
  star: 'M12 2L15 9H22L16.5 13.5L18.5 21L12 16.5L5.5 21L7.5 13.5L2 9H9Z',
  cup: 'M3 6H17V14A5 5 0 0 1 12 19H8A5 5 0 0 1 3 14Z M17 8H19A3 3 0 0 1 19 14H17V12H19A1 1 0 0 0 19 10H17Z M5 21H15V22.5H5Z',
  rocket: 'M12 2C16 5 17 10 15 15H9C7 10 8 5 12 2Z M9 15L6 19L10 17Z M15 15L18 19L14 17Z',
  globe: 'M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20ZM12 4c-2 2-3 5-3 8s1 6 3 8c2-2 3-5 3-8s-1-6-3-8ZM3 11H21V13H3Z',
  bolt: 'M13 2L4 14H11L10 22L20 9H13Z',
  house: 'M12 3L2 12H5V21H10V15H14V21H19V12H22Z',
  person: 'M12 12a5 5 0 1 0 0-10a5 5 0 0 0 0 10ZM3 22c0-5 4-8 9-8s9 3 9 8Z',
  check: 'M9 16.2L4.8 12L3.4 13.4L9 19L21 7L19.6 5.6Z',
  play: 'M8 5V19L19 12Z',
  mail: 'M3 5H21V19H3Z M5 7.5V17H19V7.5L12 12.5Z',
  sun: 'M12 7a5 5 0 1 0 0 10a5 5 0 0 0 0-10Z M11 1H13V4H11Z M11 20H13V23H11Z M1 11H4V13H1Z M20 11H23V13H20Z M4.9 3.5L7 5.6L5.6 7L3.5 4.9Z M17 18.4L19.1 20.5L20.5 19.1L18.4 17Z M19.1 3.5L20.5 4.9L18.4 7L17 5.6Z M3.5 19.1L5.6 17L7 18.4L4.9 20.5Z',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3A7 7 0 0 0 21 12.8Z',
  bell: 'M12 22a2.2 2.2 0 0 0 2.2-2.2H9.8A2.2 2.2 0 0 0 12 22ZM18 16V11a6 6 0 0 0-4.5-5.8V4.5a1.5 1.5 0 0 0-3 0v.7A6 6 0 0 0 6 11v5l-2 2v1h16v-1Z',
  camera: 'M9 3L7.2 5H4A2 2 0 0 0 2 7V19A2 2 0 0 0 4 21H20A2 2 0 0 0 22 19V7A2 2 0 0 0 20 5H16.8L15 3Z M12 8a4.5 4.5 0 1 1 0 9a4.5 4.5 0 0 1 0-9Z M12 10a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5Z',
  music: 'M9 3V15.3A3.5 3.5 0 1 0 11 18.5V8L19 6.5V13.3A3.5 3.5 0 1 0 21 16.5V3Z',
  diamond: 'M12 22L2 9L6 3H18L22 9Z',
  crown: 'M3 8L8 12L12 5L16 12L21 8L19 19H5Z',
  flag: 'M5 2H7V22H5Z M7 3H19L16 8L19 13H7Z',
  bulb: 'M12 2a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2Z M9 19.5H15V21H9Z M10 22H14V23H10Z',
  arrow: 'M4 11H16L12 7L13.4 5.6L20 12L13.4 18.4L12 17L16 13H4Z',
  plus: 'M10 3H14V10H21V14H14V21H10V14H3V10H10Z',
  pin: 'M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7Z M12 6.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5Z',
  fire: 'M12 2C13 6 17 8 17 13a5 5 0 0 1-10 0C7 10 9 8.5 9.5 6C11 7 11.5 5 12 2Z',
  drop: 'M12 2C12 2 5 10 5 15a7 7 0 0 0 14 0C19 10 12 2 12 2Z',
  mountain: 'M2 20L9 7L13 14L16 10L22 20Z'
};
var ICN = Object.keys(IC);
var PRE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s-]{4,700}$/;
var P2 = {};
function p2(e) { var k = e.path || IC[e.ic] || IC.star; return P2[k] || (P2[k] = new Path2D(k)); }

/* ---------- transition presets: fn(ctx,W,H,u,d,C)  u=cover 0..1 (0 nothing, 1 fully opaque), d=+1 covering / -1 revealing ---------- */
var PRESETS = {}, PDESC = {};
function def(n, desc, f) { PRESETS[n] = f; PDESC[n] = desc; }
function lay(u, k, n, gap) { return cl((u - k * gap) / (1 - gap * (n - 1))); }
function fillAll(ctx, c) { ctx.fillStyle = c; ctx.fillRect(0, 0, W, H); }
def('sweep', 'layered colour bands wipe across the frame', function (ctx, W, H, u, d, C) { var cs = [C.c, C.b, C.a]; for (var k = 0; k < 3; k++) { var gg = lay(u, k, 3, .14); if (gg <= 0) continue; ctx.fillStyle = cs[k]; ctx.fillRect((d > 0 ? 0 : W * (1 - gg)) - .5, 0, W * gg + 1, H); } });
def('shutters', 'vertical slats roll up like roller shutters', function (ctx, W, H, u, d, C) { var n = 8, cw = W / n; for (var k = 0; k < n; k++) { var gg = lay(u, k, n, .035); if (gg <= 0) continue;[[C.b, 1.25], [C.a, 1]].forEach(function (z) { var hh = H * cl(gg * z[1]); if (hh <= 0) return; ctx.fillStyle = z[0]; ctx.fillRect(k * cw - .5, d > 0 ? H - hh : 0, cw + 1, hh); }); } });
def('venetian', 'horizontal blinds open out from the centre', function (ctx, W, H, u, d, C) { var n = 10, bh = H / n; for (var j = 0; j < n; j++) { var dist = Math.abs(j - 4.5), gg = cl((u - .05 * dist) / (1 - .225)); if (gg <= 0) continue; var th = bh * gg; ctx.fillStyle = j % 2 ? C.b : C.a; ctx.fillRect(-.5, j * bh + (bh - th) / 2 - .5, W + 1, th + 1); } });
def('doors', 'two panels slide shut from both sides', function (ctx, W, H, u, d, C) { [[C.b, 1.18], [C.a, 1]].forEach(function (z) { var gg = cl(u * z[1]); if (gg <= 0) return; ctx.fillStyle = z[0]; var w = W / 2 * gg; ctx.fillRect(-.5, 0, w + .5, H); ctx.fillRect(W - w, 0, w + .5, H); }); if (u >= .999) fillAll(ctx, C.a); });
def('blocks', 'checkerboard blocks pop in diagonally', function (ctx, W, H, u, d, C) { var cx = 12, cy = 7, bw = W / cx, bh = H / cy; for (var j = 0; j < cy; j++)for (var k = 0; k < cx; k++) { var gg = cl((u - (d > 0 ? k + j : (cx - 1 - k) + (cy - 1 - j)) * .025) / (1 - 17 * .025)); if (gg <= 0) continue; ctx.fillStyle = (j + k) % 2 ? C.b : C.a; ctx.fillRect(k * bw + bw * (1 - gg) / 2 - .5, j * bh + bh * (1 - gg) / 2 - .5, bw * gg + 1, bh * gg + 1); } if (u >= .999) fillAll(ctx, C.a); });
def('iris', 'a circular iris closes then opens', function (ctx, W, H, u, d, C) { var R = Math.hypot(W, H) / 2 * 1.01 * (1 - u); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(W / 2, H / 2, Math.max(R, 0), 0, 6.2832, true); ctx.fillStyle = C.a; ctx.fill('evenodd'); if (R > 2 && u > .02) { ctx.strokeStyle = C.b; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(W / 2, H / 2, R, 0, 6.2832); ctx.stroke(); } });
def('diamond', 'a diamond shrinks shut then opens', function (ctx, W, H, u, d, C) { var s = 1.02 * (1 - u), a = W * s, b = H * s; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.moveTo(W / 2, H / 2 - b); ctx.lineTo(W / 2 + a, H / 2); ctx.lineTo(W / 2, H / 2 + b); ctx.lineTo(W / 2 - a, H / 2); ctx.closePath(); ctx.fillStyle = C.a; ctx.fill('evenodd'); if (u > .02 && u < .98) { ctx.strokeStyle = C.b; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(W / 2, H / 2 - b); ctx.lineTo(W / 2 + a, H / 2); ctx.lineTo(W / 2, H / 2 + b); ctx.lineTo(W / 2 - a, H / 2); ctx.closePath(); ctx.stroke(); } });
def('radial', 'a clock-hand wedge sweeps round the frame', function (ctx, W, H, u, d, C) { var R = Math.hypot(W, H), a0 = -Math.PI / 2;[[C.b, 1.1], [C.a, 1]].forEach(function (z) { var gg = cl(u * z[1]); if (gg <= 0) return; var s = d > 0 ? a0 : a0 + 6.2832 * (1 - gg), e = d > 0 ? a0 + 6.2832 * gg : a0 + 6.2832; ctx.beginPath(); ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, R, s, e); ctx.closePath(); ctx.fillStyle = z[0]; ctx.fill(); }); });
def('slash', 'slanted bands slice across the frame', function (ctx, W, H, u, d, C) { var sl = H * .55, cs = [C.c, C.b, C.a]; for (var k = 0; k < 3; k++) { var gg = lay(u, k, 3, .16); if (gg <= 0) continue; var e = (W + sl) * gg; ctx.fillStyle = cs[k]; ctx.beginPath(); if (d > 0) { ctx.moveTo(-1, -1); ctx.lineTo(e, -1); ctx.lineTo(e - sl, H + 1); ctx.lineTo(-1, H + 1); } else { ctx.moveTo(W + 1, -1); ctx.lineTo(W - e, -1); ctx.lineTo(W - e + sl, H + 1); ctx.lineTo(W + 1, H + 1); } ctx.closePath(); ctx.fill(); } });
def('pixels', 'square pixels dissolve in at random', function (ctx, W, H, u, d, C) { var cx = 24, cy = 14, bw = W / cx, bh = H / cy; for (var j = 0; j < cy; j++)for (var k = 0; k < cx; k++) { var h = hs(k, j), gg = cl((u - h * .8) / .2); if (gg <= 0) continue; ctx.fillStyle = h > .5 ? C.a : C.b; ctx.fillRect(k * bw + bw * (1 - gg) / 2 - .5, j * bh + bh * (1 - gg) / 2 - .5, bw * gg + 1, bh * gg + 1); } if (u >= .999) fillAll(ctx, C.a); });
def('stripes', 'diagonal candy stripes slide in from opposite ends', function (ctx, W, H, u, d, C) { var R = Math.hypot(W, H) / 2 + 20, n = 14, sw = 2 * R / n; ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-.5236); for (var k = 0; k < n; k++) { var gg = cl((u - (k % 2) * .14) / .86); if (gg <= 0) continue; ctx.fillStyle = k % 2 ? C.b : C.a; var y0 = ((k % 2 === 0) === (d > 0)) ? -R : R - 2 * R * gg; ctx.fillRect(-R + k * sw - .5, y0, sw + 1, 2 * R * gg); } ctx.restore(); if (u >= .999) fillAll(ctx, C.a); });
def('curtain', 'a wavy curtain drops over the frame', function (ctx, W, H, u, d, C) { [[C.b, 1.15, 0], [C.a, 1, 2]].forEach(function (z) { var gg = cl(u * z[1]); if (gg <= 0) return; var yy = function (x) { return (H + 90) * gg + Math.sin(x * .022 + u * 9 + z[2]) * 30 - 45; }; ctx.fillStyle = z[0]; ctx.beginPath(); if (d > 0) { ctx.moveTo(-1, -1); for (var x = -1; x <= W + 1; x += 12) ctx.lineTo(x, yy(x)); ctx.lineTo(W + 1, -1); } else { ctx.moveTo(-1, H + 1); for (var x2 = -1; x2 <= W + 1; x2 += 12) ctx.lineTo(x2, H - yy(x2)); ctx.lineTo(W + 1, H + 1); } ctx.closePath(); ctx.fill(); }); });
def('tunnel', 'concentric rings rush out from the centre', function (ctx, W, H, u, d, C) { var n = 9, Rm = Math.hypot(W, H) / 2 + 6; for (var k = 0; k < n; k++) { var gg = lay(u, k, n, .06); if (gg <= 0) continue; ctx.fillStyle = (n - 1 - k) % 2 ? C.b : C.a; ctx.beginPath(); ctx.arc(W / 2, H / 2, Rm * gg, 0, 6.2832); ctx.fill(); } if (u >= .999) fillAll(ctx, C.a); });
def('glitch', 'digital tear bars flicker across the frame', function (ctx, W, H, u, d, C) { var n = 18, bh = H / n, st = Math.floor(u * 24), cs = [C.a, C.b, C.c]; for (var j = 0; j < n; j++) { var h = hs(j, 3), gg = cl((u - h * .55) / .45); if (gg <= 0) continue; var sh = (1 - gg) * (hs(j, st) - .5) * 260, w = W * gg; ctx.fillStyle = cs[(j + st) % 2 === 0 ? 0 : (h > .6 ? 2 : 1)]; ctx.fillRect((d > 0 ? 0 : W - w) + sh - .5, j * bh - .5, w + 1, bh + 1); } if (u >= .999) fillAll(ctx, C.a); });
def('liquid', 'liquid blobs flood up the frame', function (ctx, W, H, u, d, C) { var n = 14, cw = W / n, r = cw * .8; ctx.save(); if (d < 0) { ctx.translate(0, H); ctx.scale(1, -1); } for (var i = 0; i < n; i++) { var gg = cl((u - hs(i, 7) * .3) / .7); if (gg <= 0) continue; var y = (1 - gg) * (H + 2 * r) - r, cx = (i + .5) * cw; ctx.fillStyle = i % 2 ? C.b : C.a; ctx.beginPath(); ctx.arc(cx, y, r, 0, 6.2832); ctx.fill(); if (H - y > 0) ctx.fillRect(cx - cw / 2 - 1, y, cw + 2, H - y + 1); } ctx.restore(); if (u >= .999) fillAll(ctx, C.a); });
def('corner', 'a circle bursts out of one corner', function (ctx, W, H, u, d, C) { var R = Math.hypot(W, H) * 1.02;[[C.b, 1.12], [C.a, 1]].forEach(function (z) { var gg = cl(u * z[1]); if (gg <= 0) return; ctx.fillStyle = z[0]; ctx.beginPath(); if (d > 0) { ctx.arc(0, H, R * gg, 0, 6.2832); ctx.fill(); } else { ctx.rect(0, 0, W, H); ctx.arc(W, 0, R * (1 - gg), 0, 6.2832, true); ctx.fill('evenodd'); } }); });
def('fade', 'a clean dip to colour', function (ctx, W, H, u, d, C) { ctx.globalAlpha = u; ctx.fillStyle = C.a; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; if (u > .3 && u < .97) { ctx.globalAlpha = Math.sin(u * Math.PI) * .35; ctx.fillStyle = C.b; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; } });
def('dots', 'halftone dots swell until they merge', function (ctx, W, H, u, d, C) { var cs = 30, nx = W / cs, ny = H / cs; for (var j = 0; j < ny; j++)for (var k = 0; k < nx; k++) { var o = (d > 0 ? (k + j) : (nx - 1 - k + ny - 1 - j)) / (nx + ny) * .5, gg = cl((u - o) / .5); if (gg <= 0) continue; ctx.fillStyle = (j + k) % 2 ? C.b : C.a; ctx.beginPath(); ctx.arc((k + .5) * cs, (j + .5) * cs, cs * .78 * gg, 0, 6.2832); ctx.fill(); } if (u >= .999) fillAll(ctx, C.a); });
var TR = Object.keys(PRESETS);

/* ---------- code sandbox (best-effort guard, validated in a Worker with a time limit) ---------- */
function mkfn(kind, code) {
  var BAD = /\b(import|eval|Function|constructor|prototype|__proto__|Reflect|Proxy|WebAssembly|Atomics|SharedArrayBuffer|ownerDocument|defaultView|canvas|Object|this|while|Date|performance)\b|\bdo\s*\{|for\s*\(\s*;|\[\s*['"`]/;
  if (typeof code !== 'string' || !code.trim()) throw new Error('no code given');
  if (code.length > 6000) throw new Error('code longer than 6000 characters');
  var c = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  var m = c.match(BAD); if (m) throw new Error('forbidden token "' + m[0].trim() + '"');
  var shadow = 'window,document,self,globalThis,top,parent,frames,location,navigator,fetch,XMLHttpRequest,localStorage,sessionStorage,indexedDB,WebSocket,Worker,postMessage,importScripts,setTimeout,setInterval,requestAnimationFrame,require,process';
  var args = kind === 'tx' ? 'ctx,W,H,u,d,C,rnd' : kind === 'bg' ? 'ctx,W,H,t,C,rnd' : kind === 'en' ? 'ctx,p,t,e,C,rnd' : kind === 'lp' ? 'ctx,t,e,C,rnd' : 'ctx,p,t,C,rnd';
  var draw = new Function(args + ',' + shadow, '"use strict";' + code), randomAt = args.split(',').length - 1;
  var usesStateStack = /\.\s*(?:save|restore)\b/.test(c);
  return function (...frameArgs) {
    var indexed = frameArgs[randomAt] || rnd, index = 0;
    // Start the implicit sequence over for each frame so previews, checks and exports agree.
    frameArgs[randomAt] = function (i) { return indexed(i === undefined ? index++ : i); };
    if (!usesStateStack) return draw.apply(null, frameArgs);
    // A custom drawing owns its saves. Keep unbalanced state out of the next layer.
    var ctx = frameArgs[0], save = ctx.save, restore = ctx.restore, depth = 0;
    var ownSave = Object.prototype.hasOwnProperty.call(ctx, 'save'), ownRestore = Object.prototype.hasOwnProperty.call(ctx, 'restore');
    ctx.save = function () { save.call(ctx); depth++; };
    ctx.restore = function () {
      if (!depth) return;
      restore.call(ctx);
      depth--;
    };
    try { return draw.apply(null, frameArgs); }
    finally {
      while (depth > 0) { restore.call(ctx); depth--; }
      if (ownSave) ctx.save = save; else delete ctx.save;
      if (ownRestore) ctx.restore = restore; else delete ctx.restore;
    }
  };
}
function valCore(kind, code, C, mk, W0, H0) {
  W0 = W0 || 960; H0 = H0 || 540; var fn = mkfn(kind, code), rn = rnd;
  var res = [], i;
  if (kind === 'en' || kind === 'lp') {
    [0, .25, .5, .75, 1].forEach(function (p) {
      var ctx = mk(16, 16).getContext('2d');
      if (kind === 'en') fn(ctx, p, p * .75, C.layer, C.colors, rn);
      else fn(ctx, p * 4, C.layer, C.colors, rn);
    });
    return { kind: kind };
  }
  if (kind === 'tx') {
    var VW = 192, VH = Math.max(8, Math.round(192 * H0 / W0)), cv = mk(VW, VH), ctx, n = VW * VH;
    var samples = [0, .05, .1, .15, .2, .25, .35, .5, .65, .75, .85, .9, .95, .975, 1];
    samples.flatMap(function (u) { return [[u, 1], [u, -1]]; }).forEach(function (tt) {
      cv.width = VW; ctx = cv.getContext('2d'); ctx.setTransform(VW / W0, 0, 0, VW / W0, 0, 0);
      fn(ctx, W0, H0, tt[0], tt[1], C, rn);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      var dd = ctx.getImageData(0, 0, VW, VH).data, any = 0, op = 0, r = 0, g = 0, b = 0, asum = 0;
      for (i = 0; i < n; i++) { var a = dd[i * 4 + 3]; asum += a; if (a > 8) any++; if (a >= 180) { op++; r += dd[i * 4]; g += dd[i * 4 + 1]; b += dd[i * 4 + 2]; } }
      res.push({ u: tt[0], d: tt[1], any: any / n, op: op / n, am: asum / (n * 255), avg: op ? [r / op, g / op, b / op] : null });
    });
    return { kind: 'tx', res: res };
  }
  if (kind === 'bg') {
    var VW = 192, VH = Math.max(8, Math.round(192 * H0 / W0)), cvb = mk(VW, VH), ctxb, out = [];
    [0, 1, 2.5, 4].forEach(function (tt) {
      cvb.width = VW; ctxb = cvb.getContext('2d'); ctxb.setTransform(VW / W0, 0, 0, VW / W0, 0, 0);
      fn(ctxb, W0, H0, tt, C, rn); ctxb.setTransform(1, 0, 0, 1, 0, 0);
      var dd = ctxb.getImageData(0, 0, VW, VH).data, n = VW * VH, any = 0;
      for (i = 0; i < n; i++) if (dd[i * 4 + 3] > 8) any++;
      out.push({ t: tt, any: any / n });
    });
    return { kind: 'bg', res: out };
  }
  var cv2 = mk(200, 200), bb = null, ctx2;
  [[0, 0], [.3, .2], [.6, .8], [1, 1.5], [1, 3.2]].forEach(function (tt) {
    cv2.width = 200; ctx2 = cv2.getContext('2d'); ctx2.translate(100, 100); ctx2.scale(2, 2);
    fn(ctx2, tt[0], tt[1], C, rn);
    ctx2.setTransform(1, 0, 0, 1, 0, 0);
    var dd = ctx2.getImageData(0, 0, 200, 200).data, any = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (i = 0; i < 40000; i++) { if (dd[i * 4 + 3] > 8) { any++; var px = i % 200, py = (i / 200) | 0; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; } }
    res.push({ p: tt[0], t: tt[1], any: any / 40000 });
    if (tt[0] === 1 && any && (!bb || any > bb.n)) bb = { n: any, x0: (x0 - 100) / 2, y0: (y0 - 100) / 2, x1: (x1 + 1 - 100) / 2, y1: (y1 + 1 - 100) / 2 };
  });
  return { kind: 'el', res: res, bb: bb };
}
var WSRC = hs.toString() + '\n' + rnd.toString() + '\nvar mkfn=' + mkfn.toString() + ';var valCore=' + valCore.toString() + ';onmessage=function(ev){var m=ev.data;try{postMessage({ok:true,out:valCore(m.kind,m.code,m.C,function(w,h){return new OffscreenCanvas(w,h)},m.W,m.H)})}catch(e){postMessage({ok:false,err:String(e&&e.message||e)})}};postMessage({ready:true})';
var validationQueue = Promise.resolve();
function runValidation(kind, code, C, size) {
  var work = validationQueue.then(async function () {
    var result = await validateInWorker(kind, code, C, size);
    return result.reason === 'worker' ? validateInWorker(kind, code, C, size) : result;
  });
  validationQueue = work.catch(function () {});
  return work;
}
function validateInWorker(kind, code, C, size) {
  var W0 = size && size[0] || 960, H0 = size && size[1] || 540;
  return new Promise(function (resolve) {
    var done = false;
    function fin(r) { if (done) return; done = true; resolve(r); }
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      try { fin({ ok: true, out: valCore(kind, code, C, function (w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, W0, H0) }); } catch (e) { fin({ ok: false, err: String(e.message || e) }); } return;
    }
    var url = URL.createObjectURL(new Blob([WSRC], { type: 'text/javascript' })), w, timer;
    function stop(result) {
      clearTimeout(timer);
      if (w) w.terminate();
      URL.revokeObjectURL(url);
      fin(result);
    }
    function unavailable() { stop({ ok: false, reason: 'worker', err: 'The renderer validation worker did not start or disconnected.' }); }
    try { w = new Worker(url); } catch (e) { unavailable(); return; }
    timer = setTimeout(unavailable, 20000);
    w.onmessage = function (ev) {
      if (!ev.data.ready) { stop(ev.data); return; }
      clearTimeout(timer);
      timer = setTimeout(function () {
        stop({ ok: false, reason: 'timeout', err: 'The validation worker started but did not finish drawing and checking this code in time.' });
      }, 8000);
      try { w.postMessage({ kind: kind, code: code, C: C, W: W0, H: H0 }); }
      catch (e) { unavailable(); }
    };
    w.onerror = unavailable;
    w.onmessageerror = unavailable;
  });
}
/* returns {ok, err, avg, bb} */
async function validateCode(kind, code, C, size) {
  var r = await runValidation(kind, code, C, size);
  if (!r.ok) return { ok: false, err: r.err, reason: r.reason };
  var o = r.out, i;
  if (kind === 'en' || kind === 'lp') return { ok: true };
  if (kind === 'bg') {
    if (Math.max.apply(null, o.res.map(function (x) { return x.any; })) < .002) return { ok: false, err: 'draws nothing visible; the background must show at least something' };
    return { ok: true };
  }
  if (kind === 'tx') {
    var zero = o.res.filter(function (x) { return x.u === 0; }), one = o.res.filter(function (x) { return x.u === 1; }), mid = o.res.filter(function (x) { return x.u > 0 && x.u < 1; });
    for (i = 0; i < zero.length; i++) if (zero[i].any > .01) return { ok: false, err: 'draws visible pixels when u=0 (it must draw nothing at u=0)' };
    for (i = 0; i < one.length; i++) if (one[i].op < .97 || one[i].am < .94) return { ok: false, reason: 'cover', direction: one[i].d, err: 'does not cover the whole canvas at u=1 (covers ' + Math.round(Math.min(one[i].op, one[i].am) * 100) + '%; it must be fully opaque everywhere at u=1, d=' + one[i].d + ')' };
    var blank = [1, -1].filter(function (d) { return !mid.some(function (x) { return x.d === d && x.any >= .004; }); });
    if (blank.length) {
      var phase = blank.length === 2 ? 'opening and closing' : blank[0] === -1 ? 'opening (d=-1)' : 'closing (d=+1)';
      return { ok: false, reason: 'motion', reverse: blank.length === 1 ? -blank[0] : 0, err: 'draws no visible artwork between u=0 and u=1 during ' + phase };
    }
    var a = one[0].avg || [0, 0, 0];
    return { ok: true, avg: rgb2hex(a[0], a[1], a[2]) };
  }
  var full = o.res.filter(function (x) { return x.p === 1; });
  if (Math.max.apply(null, full.map(function (x) { return x.any; })) < .002 || !o.bb) return { ok: false, err: 'draws nothing visible at p=1 inside the 100x100 box around the origin' };
  return { ok: true, bb: o.bb };
}
/* Keep the authored motion. Repair an incomplete last frame or play a working direction in reverse. */
var TXFILL = 'if(u>=1){ctx.globalAlpha=1;ctx.fillStyle=C.a;ctx.fillRect(0,0,W,H);return;}\n';
async function validateTx(code, C, size) {
  var v = await validateCode('tx', code, C, size);
  var tries = [];
  if (v.reason === 'cover') {
    tries = [TXFILL + code];
    [-v.direction, v.direction].forEach(function (d) {
      var direction = 'd=' + d + ';\n';
      tries.push(direction + code, TXFILL + direction + code);
    });
  } else if (v.reason === 'motion' && v.reverse) {
    tries = ['d=' + v.reverse + ';\n' + code];
  }
  for (var i = 0; i < tries.length; i++) {
    if (tries[i].length > 6000) continue;
    var v2 = await validateCode('tx', tries[i], C, size);
    if (v2.ok) return Object.assign({ code: tries[i], fixed: true }, v2);
  }
  return Object.assign({ code: code }, v);
}
function colorsFor(S) { var P = S.pal, T = S.tx || {}; return { a: tok(T.c1, P, P.ac), b: tok(T.c2, P, P.fg), c: tok(T.c3, P, P.bg), bg: P.bg, fg: P.fg, ac: P.ac, mu: P.mu }; }

function layerColors(S, e) { var P = S.pal; return { c: tok(e.c, P, P.fg), fg: P.fg, ac: P.ac, bg: P.bg, mu: P.mu }; }

/* ---------- transitions ---------- */
function txValid(T) { return T && T.name === 'custom' && T.code && T.vcode === T.code; }
function txFn(S) {
  var T = S.tx;
  if (T.name === 'custom') {
    if (txValid(T) && !T._bad) { if (T._fc !== T.code) { T._fn = mkfn('tx', T.code); T._fc = T.code; } return T._fn; }
    return function () {};
  }
  return PRESETS[T.name] || PRESETS.sweep;
}
function txAvg(S) {
  var T = S.tx, P = S.pal, key = [T.name, T.c1, T.c2, T.c3, T.code, P.bg, P.ac, P.fg].join('|');
  if (T._ak === key) return T._avg;
  var avg = P.bg;
  try {
    var cv = document.createElement('canvas'); cv.width = 48; cv.height = 27; var c = cv.getContext('2d'); c.setTransform(.05, 0, 0, .05, 0, 0);
    txFn(S)(c, W, H, 1, 1, colorsFor(S), rnd); c.setTransform(1, 0, 0, 1, 0, 0);
    var d = c.getImageData(0, 0, 48, 27).data, n = 0, r = 0, gg = 0, b = 0;
    for (var i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { n++; r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    if (n) avg = rgb2hex(r / n, gg / n, b / n);
  } catch (e) { }
  T._ak = key; T._avg = avg; return avg;
}
function txTextColor(T, S) {
  var P = S.pal, avg = txAvg(S), c = [];
  if (T.tc) c.push(tok(T.tc, P, null)); c.push(P.fg, P.bg, '#ffffff', '#0b0b0b');
  for (var i = 0; i < c.length; i++) if (c[i] && cr(avg, c[i]) >= 4.5) return c[i];
  return cr(avg, '#ffffff') > cr(avg, '#000000') ? '#ffffff' : '#000000';
}
function txWindow(S) { return S.tx && S.tx.name !== 'none' ? S.tx.dur : 0; }
function trans(ctx, S, t) {
  var T = S.tx, black = function () { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); };
  var LN = S.len || 7.4;
  if (!T || T.name === 'none') { if (t >= LN) black(); return; }
  var dur = T.dur, inn = t < dur, out = t >= LN - dur && t < LN, hold = t >= LN;
  if (T.incoming && !inn && !(T.text2 && (out || hold))) return;
  if (!inn && !out && !hold) return;
  var holdText = T.where !== 'open' && (T.text2 || T.text);
  if (hold && !holdText) { black(); return; }
  var u, d;
  if (inn) { u = 1 - io(cl(t / dur)); d = -1; } else if (out) { u = io(cl((t - (LN - dur)) / dur)); d = 1; } else { u = 1; d = 1; }
  var txt = inn ? T.text : (T.text2 || T.text);
  if ((T.where === 'open' && !inn) || (T.where === 'close' && inn)) txt = '';
  transitionOverlay(ctx, S, u, d, txt);
}
function transitionOverlay(ctx, S, u, d, txt) {
  var T = S.tx;
  ctx.save(); ctx.globalAlpha = 1;
  try { txFn(S)(ctx, W, H, u, d, colorsFor(S), rnd); } catch (e) { T._bad = true; }
  ctx.restore();
  if (!txt) return;
  var a = cl((u - .55) / .3); if (a <= 0) return;
  var lines = String(txt).split('\n').slice(0, 3), sz = T.ts || (lines.length > 1 ? 60 : 84), wd = 0;
  var setF = function () { ctx.font = ft(S.font, sz); if ('letterSpacing' in ctx) ctx.letterSpacing = (sz > 40 ? 2 : 4) + 'px'; };
  ctx.save(); setF(); lines.forEach(function (l) { wd = Math.max(wd, ctx.measureText(l).width); }); if (wd > W * .9) { sz = sz * W * .9 / wd; setF(); }
  var k = .92 + .08 * eo(a); ctx.translate(W / 2, H / 2); ctx.scale(k, k); ctx.globalAlpha = a; ctx.fillStyle = txTextColor(T, S); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  lines.forEach(function (l, i) { ctx.fillText(l, 0, sz * .35 + (i - (lines.length - 1) / 2) * sz * 1.12); });
  ctx.restore();
}

/* ---------- drawing ---------- */
function scaleAbout(ctx, cx, cy, k) { ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy); }
function rotAbout(ctx, cx, cy, a) { ctx.translate(cx, cy); ctx.rotate(a); ctx.translate(-cx, -cy); }
function customEnter(ctx, e, p, t, S) {
  if (e.en !== 'custom' || !e.encode) return;
  try { if (e._efc !== e.encode) { e._efn = mkfn('en', e.encode); e._efc = e.encode; } e._efn(ctx, p, t, e, layerColors(S, e), rnd); } catch (x) { }
}
/* entrance transform; returns alpha multiplier */
function enter(ctx, en, p, cx, cy, w, h) {
  switch (en) {
    case 'pop': scaleAbout(ctx, cx, cy, ob(p)); return cl(p * 3);
    case 'rise': ctx.translate(0, (1 - eo(p)) * h * .4); return eo(p);
    case 'left': ctx.translate(-(1 - eo(p)) * 260, 0); return eo(p);
    case 'right': ctx.translate((1 - eo(p)) * 260, 0); return eo(p);
    case 'drop': ctx.translate(0, -(1 - bnc(p)) * 320); return cl(p * 4);
    case 'zoom': scaleAbout(ctx, cx, cy, 1 + (1 - eo(p)) * 1.4); return eo(p);
    case 'spin': rotAbout(ctx, cx, cy, (1 - eo(p)) * -6.283); scaleAbout(ctx, cx, cy, .2 + .8 * eo(p)); return cl(p * 2.5);
    case 'blur': if ('filter' in ctx) ctx.filter = 'blur(' + ((1 - eo(p)) * 16).toFixed(1) + 'px)'; return eo(p);
    case 'flip': ctx.translate(cx, cy); ctx.scale(Math.max(.001, eo(p)), 1); ctx.translate(-cx, -cy); return cl(p * 2);
    case 'draw': ctx.beginPath(); ctx.rect(cx - w / 2 - 4, cy - h / 2 - 4, (w + 8) * io(p), h + 8); ctx.clip(); return 1;
    default: return eo(p);
  }
}
function loopAnim(ctx, e, t, ts, p, cx, cy, S) {
  var lp = e.lp || (e.k === 'icon' ? 'float' : 'none'), tt = t - ts;
  if (lp === 'custom' && e.lpcode) { try { if (e._lfc !== e.lpcode) { e._lfn = mkfn('lp', e.lpcode); e._lfc = e.lpcode; } e._lfn(ctx, t, e, layerColors(S, e), rnd); } catch (x) { } return; }
  if (lp === 'float' && p >= 1) ctx.translate(0, Math.sin(t * 1.6 + e.x) * (e.lp ? 7 : 3));
  else if (lp === 'pulse' && p >= 1) scaleAbout(ctx, cx, cy, 1 + .06 * Math.sin(t * 3.2));
  else if (lp === 'spin' && tt > 0) rotAbout(ctx, cx, cy, tt * .9);
  else if (lp === 'sway' && p >= 1) rotAbout(ctx, cx, cy, Math.sin(t * 1.6) * .1);
  else if (lp === 'shake' && p >= 1) ctx.translate(Math.sin(t * 46) * 2.2, Math.cos(t * 37) * 1.4);
}
function rotBox(b, deg) { if (!deg) return b; var a = deg * Math.PI / 180, cx = b.x + b.w / 2, cy = b.y + b.h / 2, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), w = b.w * c + b.h * s, h = b.w * s + b.h * c; return { x: cx - w / 2, y: cy - h / 2, w: w, h: h }; }
function grad(ctx, col, col2, x, y, w, h) { if (!col2) return col; var gr = ctx.createLinearGradient(x, y, x + w, y + h * .6); gr.addColorStop(0, col); gr.addColorStop(1, col2); return gr; }
function codeEnsure(e) {
  if (e.vcode !== e.code || e._bad) return null;
  if (e._fc !== e.code) { try { e._fn = mkfn('el', e.code); e._fc = e.code; } catch (x) { e._bad = true; return null; } }
  return e._fn;
}
var imageCache = new Map();
function imageSource(src) {
  return typeof src === 'string' && src.length <= 1100000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(src);
}
function sceneImage(src) {
  var found = imageCache.get(src);
  if (found) return found;
  if (!imageSource(src)) return null;
  var img = new Image(); img.src = src;
  found = { img: img, loaded: img.decode().catch(function () { return null; }) };
  if (imageCache.size >= 48) imageCache.delete(imageCache.keys().next().value);
  imageCache.set(src, found); return found;
}
function prepareImages(S) {
  return Promise.all(S.els.filter(function (e) { return e.k === 'image' && imageSource(e.src); }).map(function (e) { return sceneImage(e.src).loaded; }));
}
function imageBox(e) {
  var scale = Math.min(e.w / e.iw, e.h / e.ih);
  return [e.iw * scale, e.ih * scale];
}
function entranceScale(len) { return Math.min(1, (len || 7.4) / 3); }
function drawEl(ctx, e, t, S) {
  // Retain the entrance rhythm in very short shots, including per-layer offsets.
  t /= entranceScale(S.len);
  var P = S.pal, ts = .6 + e.at * .5, col = tok(e.c, P, P.fg), col2 = e.c2 ? tok(e.c2, P, null) : null, oo = e.o == null ? 1 : e.o, k = e.k, p, a;
  if (k === 'rule') { ctx.save(); ctx.globalAlpha = oo; ctx.fillStyle = col; ctx.fillRect(e.x, e.y, e.w * io(cl((t - ts) / .8)), e.h); ctx.restore(); S.boxes[e.id] = { x: e.x, y: e.y - 9, w: e.w, h: e.h + 18 }; return; }
  if (k === 'dot') { p = cl((t - ts) / .6); S.boxes[e.id] = { x: e.x - e.r - 6, y: e.y - e.r - 6, w: e.r * 2 + 12, h: e.r * 2 + 12 }; if (p <= 0) return; ctx.save(); ctx.globalAlpha = oo; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * ob(p), 0, 6.283); ctx.fill();
    if (t > ts + .6) { var q = ((t - ts - .6) % 2.2) / 2.2; ctx.globalAlpha = .45 * (1 - q) * oo; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (1 + q * 2.4), 0, 6.283); ctx.stroke(); } ctx.restore(); return; }
  if (k === 'text') return drawText(ctx, e, t, S, col, col2, oo, ts);
  var w, h, bb = null;
  if (k === 'icon') { w = h = e.s; } else if (k === 'code') { w = h = e.s; bb = e._bb; if (bb) { w = (bb.x1 - bb.x0) * e.s / 100; h = (bb.y1 - bb.y0) * e.s / 100; } } else { w = e.w; h = e.h; }
  if (k === 'image') { if (!e.iw || !e.ih || !e.src) return; [w, h] = imageBox(e); }
  var cx = e.x, cy = e.y; if (bb) { cx = e.x + (bb.x0 + bb.x1) / 2 * e.s / 100; cy = e.y + (bb.y0 + bb.y1) / 2 * e.s / 100; }
  S.boxes[e.id] = rotBox({ x: cx - w / 2, y: cy - h / 2, w: w, h: h }, e.rot);
  p = cl((t - ts) / .7); if (p <= 0) return;
  var fn = null; if (k === 'code') { fn = codeEnsure(e); if (!fn) return; }
  ctx.save();
  loopAnim(ctx, e, t, ts, p, e.x, e.y, S);
  if (e.rot) rotAbout(ctx, e.x, e.y, e.rot * Math.PI / 180);
  if (e.en === 'custom') { ctx.globalAlpha = oo; customEnter(ctx, e, p, t, S); }
  else { a = enter(ctx, e.en, p, cx, cy, w, h); ctx.globalAlpha = oo * a; }
  ctx.fillStyle = ctx.strokeStyle = col;
  if (e.glow) { ctx.shadowColor = col; ctx.shadowBlur = e.glow; }
  if (k === 'icon') { ctx.translate(e.x - w / 2, e.y - h / 2); ctx.scale(w / 24, h / 24); ctx.fillStyle = grad(ctx, col, col2, 0, 0, 24, 24); ctx.fill(p2(e), 'evenodd'); }
  else if (k === 'code') { ctx.translate(e.x, e.y); ctx.scale(e.s / 100, e.s / 100); try { fn(ctx, p, Math.max(0, t - ts), { c: col, fg: P.fg, ac: P.ac, bg: P.bg, mu: P.mu }, rnd); } catch (x) { e._bad = true; } }
  else if (k === 'image') {
    var img = sceneImage(e.src)?.img;
    if (img?.complete && img.naturalWidth) ctx.drawImage(img, e.x - w / 2, e.y - h / 2, w, h);
  } else {
    var f = grad(ctx, col, col2, e.x - w / 2, e.y - h / 2, w, h); ctx.fillStyle = f;
    if (e.sh === 'ring') { ctx.strokeStyle = f; ctx.lineWidth = e.lw || 6; ctx.beginPath(); ctx.arc(e.x, e.y, w / 2, 0, 6.283); ctx.stroke(); }
    else if (e.sh === 'disc') { ctx.beginPath(); ctx.arc(e.x, e.y, w / 2, 0, 6.283); ctx.fill(); }
    else if (e.sh === 'path') { if (e.path && PRE.test(String(e.path))) { ctx.translate(e.x - w / 2, e.y - h / 2); ctx.scale(w / 24, h / 24); ctx.fillStyle = f; ctx.fill(p2(e), 'evenodd'); } }
    else if (e.sh === 'tri') { ctx.beginPath(); ctx.moveTo(e.x, e.y - h / 2); ctx.lineTo(e.x + w / 2, e.y + h / 2); ctx.lineTo(e.x - w / 2, e.y + h / 2); ctx.closePath(); ctx.fill(); }
    else if (e.sh === 'rrect') { var rd = Math.min(e.rad == null ? 24 : e.rad, w / 2, h / 2), x0 = e.x - w / 2, y0 = e.y - h / 2; ctx.beginPath(); ctx.moveTo(x0 + rd, y0); ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, rd); ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, rd); ctx.arcTo(x0, y0 + h, x0, y0, rd); ctx.arcTo(x0, y0, x0 + w, y0, rd); ctx.closePath(); ctx.fill(); }
    else ctx.fillRect(e.x - w / 2, e.y - h / 2, w, h);
  }
  ctx.restore();
}
function textMetrics(ctx, e, fnt, s0) {
  var s = s0, ls = String(e.t).split('\n'), wd = 0, lsp = e.ls != null ? e.ls : (s <= 16 ? 2 : 0);
  var setF = function () { ctx.font = ft(fnt, s); if ('letterSpacing' in ctx) ctx.letterSpacing = lsp + 'px'; };
  setF(); ls.forEach(function (l) { wd = Math.max(wd, ctx.measureText(l).width); });
  var al = e.al || 'l', avail = al === 'l' ? W - 20 - e.x : al === 'r' ? e.x - 20 : 2 * Math.min(e.x - 20, W - 20 - e.x);
  var mw = Math.min(e.mw || 900, Math.max(80, avail)); if (wd > mw) { s = s * mw / wd; wd = mw; setF(); }
  return { s: s, ls: ls, wd: wd };
}
function countText(line, p) {
  if (p >= 1) return line;
  return line.replace(/-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/, function (target) {
    var digits = (target.split('.')[1] || '').length, value = (+target.replace(/,/g, '') * eo(p)).toFixed(digits);
    return target.indexOf(',') >= 0 ? value.replace(/\B(?=(\d{3})+(?:\.|$))/g, ',') : value;
  });
}
function drawText(ctx, e, t, S, col, col2, oo, ts) {
  var fnt = e.f || S.font, m = textMetrics(ctx, e, fnt, e.s), s = m.s, ls = m.ls, wd = m.wd, al = e.al || 'l';
  ctx.textAlign = al === 'c' ? 'center' : al === 'r' ? 'right' : 'left';
  var x0 = al === 'c' ? e.x - wd / 2 : al === 'r' ? e.x - wd : e.x, hh = s * 1.08 * ls.length;
  var cx = x0 + wd / 2, cy = e.y - s * .35 + (ls.length - 1) * s * .54;
  S.boxes[e.id] = rotBox({ x: x0 - 6, y: e.y - s, w: wd + 12, h: hh + 8 }, e.rot);
  var fillS = grad(ctx, col, col2, x0, e.y - s, wd, s);
  ls.forEach(function (l, i) {
    var p = cl((t - ts - (e.en === 'count' ? 0 : .09 * i)) / (e.en === 'type' ? Math.min(1.4, .04 * l.length + .2) : e.en === 'count' ? .7 : .75)), y = e.y + i * s * 1.08; if (p <= 0) return;
    ctx.save(); ctx.globalAlpha = oo;
    if (e.rot) rotAbout(ctx, cx, cy, e.rot * Math.PI / 180);
    if (e.lp === 'float' && p >= 1) ctx.translate(0, Math.sin(t * 1.6 + e.x) * 7); else if (e.lp && e.lp !== 'none' && e.lp !== 'float') loopAnim(ctx, e, t, ts, p, cx, cy, S);
    if (e.en === 'custom') customEnter(ctx, e, p, t, S);
    else if (e.en === 'rise' || e.en === 'draw') { ctx.beginPath(); ctx.rect(x0 - 12, y - s * 1.02, wd + 24, s * 1.3); ctx.clip(); ctx.translate(0, (1 - eo(p)) * s * 1.15); }
    else if (e.en === 'fade') { ctx.globalAlpha = oo * eo(p); ctx.translate((1 - eo(p)) * -26, 0); }
    else if (e.en === 'pop') { var kk = .72 + .28 * ob(p); ctx.globalAlpha = oo * cl(p * 3); scaleAbout(ctx, e.x, y - s * .3, kk); }
    else if (e.en !== 'type' && e.en !== 'count') { var aa = enter(ctx, e.en, p, cx, y - s * .3, wd, s); ctx.globalAlpha = oo * aa; }
    if (e.glow) { ctx.shadowColor = col; ctx.shadowBlur = e.glow; }
    var txt = e.en === 'type' ? l.slice(0, Math.ceil(l.length * p)) : e.en === 'count' ? countText(l, p) : l;
    if ('direction' in ctx) ctx.direction = /^\s*[\p{P}\p{N}\s]*\p{Script=Arabic}/u.test(txt) ? 'rtl' : 'ltr';
    if (e.ol || e.hollow) { ctx.lineJoin = 'round'; ctx.lineWidth = e.olw || 3; ctx.strokeStyle = e.hollow ? col : tok(e.ol, S.pal, col); ctx.strokeText(txt, e.x, y); }
    if (!e.hollow) { ctx.fillStyle = fillS; ctx.fillText(txt, e.x, y); }
    ctx.restore();
  });
}
function bgfx(ctx, S, t) {
  var P = S.pal, f = S.bgfx, i, j;
  if (!f || f === 'none') return;
  if (f === 'custom') {
    if (typeof S.bgcode === 'string' && S.bgcode.trim()) {
      try {
        if (S._bgfc !== S.bgcode) { S._bgfn = mkfn('bg', S.bgcode); S._bgfc = S.bgcode; }
        S._bgfn(ctx, W, H, t, { bg: P.bg, fg: P.fg, ac: P.ac, mu: P.mu }, rnd);
      } catch (e) { }
    }
    return;
  }
  ctx.save();
  if (f === 'gradient') { var gr = ctx.createRadialGradient(W * .3, H * .35, 20, W * .5, H * .5, W * .75); gr.addColorStop(0, mix(P.bg, P.ac, .28)); gr.addColorStop(1, P.bg); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); }
  else if (f === 'glow') { var g2 = ctx.createRadialGradient(W / 2, H * 1.05, 10, W / 2, H * 1.05, W * .6); g2.addColorStop(0, mix(P.bg, P.ac, .55)); g2.addColorStop(1, P.bg); ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H); }
  else if (f === 'vignette') { var g3 = ctx.createRadialGradient(W / 2, H / 2, H * .3, W / 2, H / 2, W * .65); g3.addColorStop(0, 'rgba(0,0,0,0)'); g3.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = g3; ctx.fillRect(0, 0, W, H); }
  else if (f === 'grid') { ctx.strokeStyle = P.fg; ctx.globalAlpha = .08; ctx.lineWidth = 1; var off = (t * 8) % 60; for (i = -60; i < W + 60; i += 60) { ctx.beginPath(); ctx.moveTo(i + off, 0); ctx.lineTo(i + off, H); ctx.stroke(); } for (j = -60; j < H + 60; j += 60) { ctx.beginPath(); ctx.moveTo(0, j + off); ctx.lineTo(W, j + off); ctx.stroke(); } }
  else if (f === 'dots') { ctx.fillStyle = P.fg; ctx.globalAlpha = .1; for (i = 20; i < W; i += 40)for (j = 20; j < H; j += 40) { ctx.beginPath(); ctx.arc(i, j, 2.2, 0, 6.283); ctx.fill(); } }
  else if (f === 'stripes') { ctx.fillStyle = P.fg; ctx.globalAlpha = .045; ctx.translate(W / 2, H / 2); ctx.rotate(-.5236); var so = (t * 10) % 80, RR = Math.ceil(Math.hypot(W, H) / 2 / 80) * 80 + 80; for (i = -RR; i < RR; i += 80) ctx.fillRect(i + so, -RR, 40, RR * 2); }
  ctx.restore();
}
function frame(ctx, S, t, o) {
  useScene(S); var P = S.pal; ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H); bgfx(ctx, S, t);
  var te = t * (S.speed || 1);
  ctx.save(); ctx.translate(Math.sin(t * .8) * 3, Math.cos(t * .6) * 2); if (!o.only) S.boxes = {};
  S.els.forEach(function (e) { if (!o.only || o.only === e.id) drawEl(ctx, e, te, S); }); ctx.restore();
  ctx.globalAlpha = S.grain == null ? .05 : S.grain; ctx.fillStyle = ctx._g || (ctx._g = ctx.createPattern(noise(), 'repeat')); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
  if (o.cut) transitionOverlay(ctx, o.cut.S, o.cut.u, o.cut.d, o.cut.txt);
  else if (!o.only && !o.noTransition) trans(ctx, S, t);
}
function paint(cv, S, t, o) {
  o = o || {}; useScene(S); var ctx = cv.getContext('2d'), sc = cv.width / W, n = o.n || 3;
  if (!cv._o || cv._o.width !== cv.width || cv._o.height !== cv.height) { cv._o = document.createElement('canvas'); cv._o.width = cv.width; cv._o.height = cv.height; }
  var ox = cv._o.getContext('2d');
  for (var i = 0; i < n; i++) { ox.setTransform(sc, 0, 0, sc, 0, 0); frame(ox, S, t - i * .012, o); ctx.globalAlpha = 1 / (i + 1); ctx.drawImage(cv._o, 0, 0); }
  ctx.globalAlpha = 1;
  if (o.sel && S.boxes[o.sel]) { var b = S.boxes[o.sel]; ctx.strokeStyle = '#ff3d71'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.strokeRect(b.x * sc, b.y * sc, b.w * sc, b.h * sc); ctx.setLineDash([]); }
  if (o.tag) { ctx.save(); ctx.strokeStyle = '#ff3d71'; ctx.lineWidth = 3; ctx.setLineDash([10, 6]); ctx.strokeRect(3, 3, cv.width - 6, cv.height - 6); ctx.setLineDash([]); ctx.fillStyle = '#ff3d71'; ctx.font = '700 ' + Math.round(13 * sc * 1.5) + 'px Inter,sans-serif'; var tw = ctx.measureText(o.tag).width + 16; ctx.fillRect(3, 3, tw, 24 * sc * 1.4); ctx.fillStyle = '#fff'; ctx.fillText(o.tag, 11, 3 + 17 * sc * 1.4); ctx.restore(); }
}

/* ---------- layouts: first draft of every demo ---------- */
function build(c, s, i, seed) {
  setSize(960, 540); s = s || {}; var L = c.layout, en = EN[i % 4], els = [], n = 0, v = (i + seed) % 4, mir = (L === 'stack' || L === 'number') && (i + seed) % 3 === 1, ctr = L === 'center', X = ctr ? 480 : mir ? 900 : 60, al = ctr ? 'c' : mir ? 'r' : 'l', hero = String(s.hero || c.name), ln = hero.split('\n').length, S = ln > 2 ? 52 : ln > 1 ? 64 : 76, hy = ctr ? 290 : 262, by = hy + (ln - 1) * S * 1.08, hl = hero.replace(/\n/g, ' ');
  var ics = (s.icons || []).filter(function (o) { return o && (IC[o.name] || (o.path && PRE.test(String(o.path)))); }).slice(0, 4), U = function (t) { return String(t || '').toUpperCase(); };
  function a(o) { o.id = 'e' + n++; o.at = o.at || 0; els.push(o); }
  function T(nm, t, x, y, sz, col, e, at, al2) { a({ n: nm, k: 'text', t: String(t || ''), x: x, y: y, s: sz, c: col, al: al2 || al, en: e, at: at }); }
  function R(x, y, w, h, col, at) { a({ n: 'Rule', k: 'rule', x: x, y: y, w: w, h: h, c: col, at: at }); }
  function Dt(x, y, r, at) { if (!ics.length) a({ n: 'Dot', k: 'dot', x: x, y: y, r: r, c: 'ac', at: at }); }
  function I(o, x, y, sz, at, nm) { var e = { n: nm, k: 'icon', x: x, y: y, s: sz, c: 'ac', en: 'pop', at: at }; if (o.path) e.path = String(o.path); else e.ic = o.name; a(e); }
  function SH(sh, x, y, w, o, at) { a({ n: sh === 'ring' ? 'Ring' : 'Disc', k: 'shape', sh: sh, x: x, y: y, w: w, h: w, c: 'ac', o: o, en: 'pop', at: at }); }
  var hp = { stack: [mir ? 250 : 710, 270, 230], center: [480, 108, 76], third: [730, 190, 220], number: [mir ? 200 : 770, 250, 190] }[L];
  if (ics[0] && hp) { if (v === 1) SH('disc', hp[0], hp[1], hp[2] * 1.55, .14, 0); if (v === 2) SH('ring', hp[0], hp[1], hp[2] * 1.5, .6, 0); if (v === 3) SH('disc', hp[0] + hp[2] * .25, hp[1] + hp[2] * .2, hp[2] * 1.9, .1, 0); I(ics[0], hp[0], hp[1], hp[2], .6, 'Hero icon'); ics.slice(1).forEach(function (o, k) { I(o, 900 - k * 60, 70, 34, 3 + k * .4, 'Icon ' + (k + 2)); }); }
  if (L === 'stack' || L === 'center') { Dt(480, 112, 9, 0); T('Label', U(s.label), X, ctr ? 190 : 150, 15, 'mu', 'fade', 0); R(ctr ? 420 : mir ? 804 : 60, ctr ? 206 : 172, ctr ? 120 : 96, 3, 'ac', 1); T('Hero', hero, X, hy, S, 'fg', en, 1.5); T('Subline', s.sub, X, by + 56, 22, 'mu', 'fade', 3.5); T('Footer', s.foot, X, 502, 14, 'mu', 'fade', 4.5); if (!ctr) Dt(900, 90, 10, 4); }
  else if (L === 'third') { Dt(60, 64, 8, 0); T('Label', U(s.label), 60, 372, 14, 'ac', 'fade', .5); R(60, 388, 280, 3, 'ac', .5); T('Hero', hl, 60, 448, 48, 'fg', en, 1.2); T('Subline', s.sub, 60, 486, 18, 'mu', 'fade', 3); T('Footer', s.foot, 900, 500, 13, 'mu', 'fade', 4, 'r'); }
  else if (L === 'number') { T('Label', U(s.label), X, 110, 15, 'mu', 'fade', 0); T('Number', s.num || '7.4%', X, 330, 210, 'fg', en === 'type' ? 'rise' : en, 1); R(60, 372, 840, 2, 'mu', 2); T('Subline', s.sub, X, 414, 22, 'mu', 'fade', 3); T('Hero', hl, X, 462, 30, 'fg', 'rise', 3.6); Dt(900, 110, 10, 4); }
  else { T('Label', U(s.label), 60, 70, 15, 'ac', 'fade', 0); R(60, 92, 840, 3, 'ac', .5); var it = (s.items || []).slice(0, 4); while (it.length < 4) it.push('Item ' + (it.length + 1)); it.forEach(function (t, k) { var y = 190 + k * 74, at = 1 + k * .7; if (ics.length) I(ics[k % ics.length], 84, y - 12, 40, at, 'Item icon ' + (k + 1)); else T('Index ' + (k + 1), '0' + (k + 1), 60, y, 16, 'mu', 'fade', at); T('Item ' + (k + 1), t, ics.length ? 150 : 130, y, 36, 'fg', en === 'type' ? 'rise' : en, at); R(60, y + 26, 840, 1, 'mu', at + .3); }); T('Footer', s.sub, 60, 502, 14, 'mu', 'fade', 4.5); }
  return els.filter(function (e) { return e.k !== 'text' || e.t; });
}

/* ---------- transition spec normalisation ---------- */
function normTx(T, S, notes) {
  var o = (T && typeof T === 'object') ? T : {}, d = {};
  d.name = (o.name === 'none' || o.name === 'custom' || PRESETS[o.name]) ? o.name : 'sweep';
  if (d.name === 'sweep' && o.name && o.name !== 'sweep' && o.name !== 'none' && notes) notes.push('__fallback__ transition ' + o.name + ' is not a supported preset');
  if (d.name === 'custom' && !(o.code && o.vcode === o.code)) { if (notes) notes.push('__fallback__ custom transition has no verified code'); d.name = 'sweep'; }
  d.c1 = ctok(o.c1) || 'ac'; d.c2 = ctok(o.c2) || 'fg'; d.c3 = ctok(o.c3) || 'bg';
  d.text = typeof o.text === 'string' ? o.text.slice(0, 80) : ''; d.text2 = typeof o.text2 === 'string' ? o.text2.slice(0, 80) : '';
  d.tc = o.tc ? (ctok(o.tc) || '') : ''; d.ts = o.ts ? Math.max(24, Math.min(160, +o.ts || 0)) : 0;
  d.where = ['both', 'open', 'close'].indexOf(o.where) > -1 ? o.where : 'both';
  if (o.incoming) d.incoming = true;
  d.dur = Math.max(.4, Math.min(2, +o.dur || 1));
  if (d.name === 'custom') { d.code = o.code; d.vcode = o.vcode; d.desc = typeof o.desc === 'string' ? o.desc.slice(0, 160) : ''; }
  else if (o.code) { d.code = o.code; d.vcode = o.vcode; d.desc = o.desc; if (o.name && o.name !== 'custom') { /* keep code for undo, unused */ } }
  if (o.desc && !d.desc) d.desc = String(o.desc).slice(0, 160);
  /* legible text colour check is applied at draw time; guarantee distinct colours so layers are visible */
  if (S && d.c1 === d.c2 && d.c2 === d.c3) d.c2 = d.c1 === 'fg' ? 'ac' : 'fg';
  return d;
}

/* ---------- quality floor ---------- */
var _sc = null;
function scratch() { return _sc || (_sc = document.createElement('canvas').getContext('2d')); }
var NUMP = { s: [8, 600], x: [-100, 1060], y: [-100, 640], w: [2, 960], h: [1, 540], r: [1, 60], rot: [-360, 360], o: [.05, 1], glow: [0, 80], ls: [-6, 60], mw: [60, 940], at: [0, 8], lw: [1, 60], rad: [0, 200], olw: [1, 16] };
function sane(S, notes) {
  useScene(S); notes = notes || [];
  var P0 = S.pal || {}; S.pal = pal([P0.bg, P0.fg, P0.ac]);
  if (!FT[S.font] && !fontSafe(S.font)) S.font = 'sans';
  if (S.bgfx !== 'custom' && BGFX.indexOf(S.bgfx) < 0) { if (S.bgfx && S.bgfx !== 'none') notes.push('__fallback__ background effect ' + S.bgfx + ' is not supported'); S.bgfx = 'none'; }
  if (S.bgfx === 'custom' && (typeof S.bgcode !== 'string' || !S.bgcode.trim())) { notes.push('__fallback__ custom background has no verified code'); S.bgfx = 'none'; }
  if (S.len != null) S.len = Math.max(1.5, Math.min(30, +S.len || 7.4));
  S.speed = Math.max(.5, Math.min(2, +S.speed || 1)); if (S.grain != null) S.grain = Math.max(0, Math.min(.2, +S.grain)); 
  S.tx = normTx(S.tx, S, notes);
  if (!S.boxes) S.boxes = {};
  S.els = S.els.slice(0, 40); ensureIds(S);
  S.els.forEach(function (e) {
    var nm = e.n || e.k;
    var cc = ctok(e.c); if (!cc && e.c != null) notes.push('__fallback__ ' + nm + ': colour ' + e.c + ' is not a CSS colour'); e.c = cc || 'fg';
    if (e.c2) { var cc2 = ctok(e.c2); if (!cc2 && e.c2 != null) notes.push('__fallback__ ' + nm + ': second colour ' + e.c2 + ' is not a CSS colour'); e.c2 = cc2 || undefined; }
    if (e.ol) { var col2 = ctok(e.ol); if (!col2) notes.push('__fallback__ ' + nm + ': outline colour ' + e.ol + ' is not a CSS colour'); e.ol = col2 || undefined; }
    if (e.k === 'text') {
      e.t = String(e.t == null ? '' : e.t).slice(0, 160);
      var ms = e.n === 'Hero' ? 28 : 12, os = +e.s || 24; e.s = Math.max(ms, Math.min(240, os)); if (e.s !== os) notes.push(nm + ': size ' + Math.round(os) + ' is outside ' + ms + '-240, set to ' + Math.round(e.s));
      e.ls = e.ls == null ? undefined : Math.max(-6, Math.min(60, +e.ls || 0));
      if (e.f != null) { var snf = fontSafe(e.f); if (snf) { if (snf !== String(e.f)) notes.push('__fallback__ ' + nm + ': font ' + e.f + ' was sanitised to ' + snf); e.f = snf; } else { notes.push('__fallback__ ' + nm + ': empty font'); delete e.f; } }
      if (['l', 'c', 'r'].indexOf(e.al) < 0) e.al = 'l';
    }
    if (e.k === 'icon') { e.s = Math.max(20, Math.min(420, +e.s || 80)); if (e.path && !PRE.test(String(e.path))) { notes.push('__fallback__ ' + nm + ': invalid icon path'); delete e.path; } if (!e.path && !IC[e.ic]) { notes.push('__fallback__ ' + nm + ': unknown icon ' + e.ic + ' (use a path)'); e.ic = 'star'; } }
    if (e.k === 'shape') { e.w = Math.max(8, Math.min(W - 60, +e.w || 100)); e.h = Math.max(2, Math.min(H, +e.h || e.w)); if (e.sh === 'path' && !(e.path && PRE.test(String(e.path)))) { notes.push('__fallback__ ' + nm + ': shape path is invalid'); e.sh = 'disc'; } else if (SHAPES.indexOf(e.sh) < 0) { if (e.path && PRE.test(String(e.path))) e.sh = 'path'; else { notes.push('__fallback__ ' + nm + ': unknown shape, use sh path + path'); e.sh = 'disc'; } } }
    if (e.k === 'code') { e.s = Math.max(20, Math.min(600, +e.s || 100)); }
    if (e.k === 'rule') { e.w = Math.max(2, Math.min(W, +e.w || 100)); e.h = Math.max(1, Math.min(40, +e.h || 4)); }
    if (e.k === 'dot') { e.r = Math.max(1, Math.min(60, +e.r || 8)); }
    if (EN.indexOf(e.en) < 0 || (e.en === 'type' && e.k !== 'text')) { if (EN.indexOf(e.en) < 0 && e.encode) e.en = 'custom'; else { if (EN.indexOf(e.en) < 0) notes.push('__fallback__ ' + nm + ': unknown entrance, use en custom + encode'); e.en = e.k === 'text' ? 'fade' : 'pop'; } }
    if (e.lp && LP.indexOf(e.lp) < 0) { if (e.lpcode) e.lp = 'custom'; else { notes.push('__fallback__ ' + nm + ': unknown loop, use lp custom + lpcode'); delete e.lp; } }
    if (e.encode != null) e.encode = String(e.encode).slice(0, 6000);
    if (e.lpcode != null) e.lpcode = String(e.lpcode).slice(0, 6000);
    e.at = Math.max(0, Math.min(8, +e.at || 0));
    e.x = Math.max(-100, Math.min(W + 100, +e.x || W / 2)); e.y = Math.max(-100, Math.min(H + 100, +e.y || H / 2));
    if (e.k !== 'dot' && e.k !== 'rule') { e.x = Math.max(20, Math.min(W - 20, e.x)); e.y = Math.max(20, Math.min(H - 20, e.y)); }
    if (e.rot != null) e.rot = Math.max(-360, Math.min(360, +e.rot || 0));
    if (e.o != null) e.o = Math.max(.05, Math.min(1, +e.o || 1));
    if (e.glow != null) e.glow = Math.max(0, Math.min(80, +e.glow || 0));
    if (e.mw != null) e.mw = Math.max(60, Math.min(W - 20, +e.mw || W - 120));
    if ((e.k === 'text' || e.k === 'icon') && e.c[0] === '#') { var fx = fixContrast(e.c, S.pal.bg, 3); if (fx[1]) { notes.push(nm + ': colour ' + e.c + ' was too hard to read on this background, adjusted to ' + fx[0]); e.c = fx[0]; } }
    if (e.k === 'text' && e.c2 && e.c2[0] === '#') { var f2 = fixContrast(e.c2, S.pal.bg, 2.2); if (f2[1]) e.c2 = f2[0]; }
    if (e.k === 'text') { var oldS = e.s, m = textMetrics(scratch(), e, e.f || S.font, e.s); if (m.s < oldS * .97) notes.push(nm + ': at size ' + Math.round(oldS) + ' it is wider than the frame, so it is drawn fitted at ' + Math.round(m.s)); }
  });
  return notes;
}

/* ---------- edit operations ---------- */
var AL = { text: 't', content: 't', label: 't', color: 'c', colour: 'c', fill: 'c', size: 's', fontsize: 's', font_size: 's', rotation: 'rot', rotate: 'rot', angle: 'rot', opacity: 'o', alpha: 'o', delay: 'at', start: 'at', entrance: 'en', animation: 'en', anim: 'en', intro: 'en', loop: 'lp', font: 'f', fontfamily: 'f', width: 'w', height: 'h', icon: 'ic', svg: 'path', d: 'path', shape: 'sh', align: 'al', alignment: 'al', letterspacing: 'ls', spacing: 'ls', outline: 'ol', outlinecolor: 'ol', stroke: 'ol', strokewidth: 'olw', outlinewidth: 'olw', maxwidth: 'mw', gradient: 'c2', color2: 'c2', colour2: 'c2', secondcolor: 'c2', radius: 'rad', name: 'n', kind: 'k', type: 'k', blur: 'glow', shadow: 'glow', linewidth: 'lw', thickness: 'lw', glowradius: 'glow' };
var TEXTP = ['t', 'ls', 'f', 'al', 'mw', 'ol', 'olw', 'hollow'], ICONP = ['ic', 'path'], SHAPEP = ['sh', 'lw', 'rad', 'w', 'h'];
var TXAL = { preset: 'name', style: 'name', type: 'name', kind: 'name', duration: 'dur', length: 'dur', textcolor: 'tc', textcolour: 'tc', textsize: 'ts', fontsize: 'ts', closingtext: 'text2', endtext: 'text2', textclose: 'text2', description: 'desc', js: 'code', script: 'code', function: 'code', colour: 'color', colour1: 'c1', color1: 'c1', primary: 'c1', colour2: 'c2', color2: 'c2', secondary: 'c2', colour3: 'c3', color3: 'c3', tertiary: 'c3', background: 'bg', bgcolor: 'bg', foreground: 'fg', textcol: 'fg', accent: 'ac', accentcolor: 'ac', accentcolour: 'ac', backgroundeffect: 'bgfx', bgeffect: 'bgfx', background_effect: 'bgfx', fontfamily: 'font' };
function lk(o) { var r = {}; Object.keys(o).forEach(function (k) { var n = k.toLowerCase().replace(/[-\s]/g, ''); r[TXAL[n] || n] = o[k]; }); return r; }
function normKeys(o) { var r = {}; Object.keys(o).forEach(function (k) { var a = AL[k.toLowerCase().replace(/[-\s]/g, '')] || k; if (r[a] === undefined || a === k) r[a] = o[k]; }); return r; }
/* Layer identity is the layer id. Names are labels only. Never fall back to a name: two layers may share a label,
   and an edit must only ever touch the one element the user selected. */
function findEl(S, id) {
  if (id == null) return null; var sid = String(id).toLowerCase();
  for (var i = 0; i < S.els.length; i++) if (String(S.els[i].id).toLowerCase() === sid) return S.els[i];
  return null;
}
function descr(v) { return typeof v === 'string' ? '"' + (v.length > 28 ? v.slice(0, 26) + '…' : v) + '"' : String(typeof v === 'number' ? Math.round(v * 100) / 100 : v); }
function setProp(e, k, v, rep, S) {
  var nm = e.n || e.k, kind = e.k;
  if (k === 'id' || k === 'k') return;
  if ((kind === 'icon' || kind === 'code') && (k === 'w' || k === 'h')) { k = 's'; }
  if (TEXTP.indexOf(k) > -1 && kind !== 'text') { rep.skip.push(nm + ': "' + k + '" only applies to text layers'); return; }
  if (ICONP.indexOf(k) > -1 && !(kind === 'icon' || (k === 'path' && kind === 'shape'))) { rep.skip.push(nm + ': "' + k + '" only applies to icons'); return; }
  if (SHAPEP.indexOf(k) > -1 && kind !== 'shape' && !(k === 'w' || k === 'h') ) { rep.skip.push(nm + ': "' + k + '" only applies to shapes'); return; }
  if ((k === 'w' || k === 'h') && kind !== 'shape' && kind !== 'rule' && kind !== 'image') { rep.skip.push(nm + ': "' + k + '" only applies to shapes and images'); return; }
  if (k === 'code') { if (kind !== 'code') { rep.skip.push(nm + ': "code" only applies to custom-code layers'); return; } rep.pending.push({ kind: 'el', label: nm, code: String(v), target: e, prev: { code: e.code, vcode: e.vcode } }); e.code = String(v); return; }
  var old = e[k];
  if (NUMP[k]) { var n = +v; if (typeof v === 'string' && /%$/.test(v.trim())) { var pc = parseFloat(v) / 100; if (isFinite(pc) && old != null && /^[+-]/.test(v.trim())) n = old * (1 + pc); else if (isFinite(pc) && old != null) n = old * pc; } if (!isFinite(n)) { rep.skip.push(nm + ': "' + k + '" needs a number, got ' + descr(v)); return; } var lo = NUMP[k][0], hi = NUMP[k][1], c = Math.max(lo, Math.min(hi, n)); if (c !== n) rep.fix.push(nm + ': ' + k + ' ' + Math.round(n) + ' limited to ' + Math.round(c)); e[k] = c; }
  else if (k === 'c' || k === 'c2' || k === 'ol') { var cc = ctok(v); if (!cc) { rep.skip.push(nm + ': "' + descr(v) + '" is not a colour I can use (use #hex)'); return; } e[k] = cc; }
  else if (k === 'en') { var en = String(v).toLowerCase(); if (EN.indexOf(en) < 0) { rep.skip.push(nm + ': unknown entrance ' + descr(v) + ' (valid: ' + EN.join(', ') + ')'); return; } e.en = en; }
  else if (k === 'lp') { var lp = String(v).toLowerCase(); if (LP.indexOf(lp) < 0) { rep.skip.push(nm + ': unknown loop ' + descr(v) + ' (valid: ' + LP.join(', ') + ')'); return; } e.lp = lp; }
  else if (k === 'f') { var f = fontSafe(String(v).toLowerCase()); if (!f) { rep.skip.push(nm + ': empty font'); return; } e.f = f; }
  else if (k === 'al') { var al = { left: 'l', center: 'c', centre: 'c', right: 'r', l: 'l', c: 'c', r: 'r' }[String(v).toLowerCase()]; if (!al) { rep.skip.push(nm + ': bad alignment ' + descr(v)); return; } e.al = al; }
  else if (k === 'sh') { var sh = String(v).toLowerCase(); if (SHAPES.indexOf(sh) < 0) { if (e.path && PRE.test(String(e.path))) sh = 'path'; else { rep.skip.push(nm + ': unknown shape ' + descr(v) + ' (valid: ' + SHAPES.join(', ') + ')'); return; } } e.sh = sh; }
  else if (k === 'ic') { var ic = String(v).toLowerCase(); if (!IC[ic]) { if (e.path && PRE.test(String(e.path))) return; rep.skip.push(nm + ': no icon called ' + descr(v) + ' in the library (give "path" instead)'); return; } e.ic = ic; delete e.path; }
  else if (k === 'path') { if (!PRE.test(String(v))) { rep.skip.push(nm + ': that icon path is not valid SVG path data'); return; } e.path = String(v); }
  else if (k === 't') e.t = String(v).slice(0, 160);
  else if (k === 'n') e.n = String(v).slice(0, 40);
  else if (k === 'encode' || k === 'lpcode') e[k] = String(v).slice(0, 6000);
  else if (k === 'hollow') e.hollow = v === true || v === 'true';
  else { rep.skip.push(nm + ': unknown property "' + k + '"'); return; }
  rep.done.push(nm + ' → ' + k + ' ' + (old === undefined ? 'set' : descr(old) + ' → ') + (old === undefined ? ' ' : '') + descr(e[k]));
}
var _idc = 0;
function newId() { _idc = (_idc + 1) % 1e9; return 'e' + _idc.toString(36) + Date.now().toString(36).slice(-6) + Math.floor(Math.random() * 46656).toString(36); }
/* every layer gets a unique id and a unique visible label, so selecting one can never hit another */
function ensureIds(S) {
  var seen = {}, names = {};
  S.els.forEach(function (e) {
    var raw = e.id == null ? '' : String(e.id).trim(), key = raw.toLowerCase(), id = raw;
    if (!raw || seen[key]) { do { id = newId(); key = id.toLowerCase(); } while (seen[key]); }
    e.id = id; seen[key] = 1;
    var base = String(e.n || e.k || 'Layer').slice(0, 34), nm = base, k = 2;
    while (names[nm.toLowerCase()]) nm = base + ' ' + (k++);
    e.n = nm; names[nm.toLowerCase()] = 1;
  });
  return S;
}
function addEl(S, raw, rep, region, assets) {
  useScene(S);
  var o = normKeys(raw), kind = String(o.k || '').toLowerCase();
  if (!kind) kind = o.code ? 'code' : (o.ic || o.path) ? 'icon' : o.sh ? 'shape' : o.t != null ? 'text' : '';
  if (['text', 'icon', 'shape', 'code', 'rule', 'dot', 'image'].indexOf(kind) < 0) { rep.skip.push('add: unknown layer type ' + descr(raw && raw.k) + ' (use text, icon, shape, code, rule, dot or image)'); return null; }
  if (S.els.length >= 40) { rep.skip.push('add: the scene already has 40 layers'); return null; }
  var asset = kind === 'image' && (assets || []).find(function (entry) { return entry.id === o.asset; });
  if (kind === 'image' && (!asset || !imageSource(asset.src) || !(asset.width > 0 && asset.height > 0))) {
    rep.skip.push('add image: choose the ID of an attachment enabled for placement'); return null;
  }
  var cx = region ? region.x + region.w / 2 : W / 2, cy = region ? region.y + region.h / 2 : H / 2;
  var e = { id: newId(), n: kind === 'text' ? 'Text' : kind === 'icon' ? 'Icon' : kind === 'code' ? 'Graphic' : kind === 'rule' ? 'Rule' : kind === 'dot' ? 'Dot' : 'Shape', k: kind, x: cx, y: cy, c: kind === 'text' ? 'fg' : 'ac', en: kind === 'text' ? 'rise' : 'pop', at: 0 };
  if (kind === 'text') { e.t = ''; e.s = 40; e.al = 'l'; e.x = region ? region.x : cx - 150; e.y = region ? region.y + 40 : cy; }
  if (kind === 'icon') { e.s = 100; e.ic = 'star'; }
  if (kind === 'shape') { e.sh = 'disc'; e.w = 120; e.h = 120; }
  if (kind === 'code') { e.s = 140; e.code = ''; }
  if (kind === 'image') {
    e.n = asset.name; e.assetId = asset.id; e.src = asset.src; e.iw = asset.width; e.ih = asset.height;
    e.w = W * .4; e.h = H * .4; e.en = 'fade'; delete o.asset;
  }
  if (kind === 'rule') { e.w = 120; e.h = 4; e.en = 'fade'; }
  if (kind === 'dot') { e.r = 8; e.en = 'pop'; }
  if (kind === 'icon') {
    var wantedPath = o.path && PRE.test(String(o.path));
    if (wantedPath) { e.path = String(o.path); delete o.path; delete o.ic; }
    else if (o.ic && !IC[String(o.ic).toLowerCase()]) { rep.skip.push('add icon: unknown icon ' + descr(o.ic) + ' (give a path instead)'); return null; }
  }
  var sub = { done: [], skip: [], fix: [], pending: [] };
  Object.keys(o).forEach(function (k) { if (k === 'k') return; if (k === 'code') { if (kind !== 'code') return; e.code = String(o.code); return; } setProp(e, k, o[k], sub, S); });
  if (kind === 'text' && !String(e.t).trim()) { rep.skip.push('add text: no text given'); return null; }
  if (kind === 'code' && !e.code) { rep.skip.push('add graphic: no code given'); return null; }
  if (kind === 'code') sub.pending.push({ kind: 'el', label: e.n, code: e.code, target: e, prev: { code: '', vcode: undefined } }); /* new code must be verified before it can draw */
  if (region) {
    if (kind === 'text') { e.mw = Math.min(e.mw || region.w, region.w); e.x = Math.max(region.x, Math.min(region.x + region.w, e.x)); e.y = Math.max(region.y + 10, Math.min(region.y + region.h + 10, e.y)); var mm = textMetrics(scratch(), e, e.f || S.font, e.s); if (mm.ls.length * mm.s * 1.08 > region.h + 20 && region.h > 20) e.s = Math.max(12, e.s * Math.max(.4, (region.h) / (mm.ls.length * mm.s * 1.08))); }
    else if (kind === 'image') {
      e.w = Math.min(e.w, region.w); e.h = Math.min(e.h, region.h);
      var fitted = imageBox(e); e.x = Math.max(region.x + fitted[0] / 2, Math.min(region.x + region.w - fitted[0] / 2, e.x));
      e.y = Math.max(region.y + fitted[1] / 2, Math.min(region.y + region.h - fitted[1] / 2, e.y));
    } else { var sz = kind === 'shape' ? Math.min(e.w, region.w) : Math.min(e.s, Math.min(region.w, region.h)); if (kind === 'shape') { e.w = sz; e.h = Math.min(e.h, region.h); } else e.s = sz; var hw = (kind === 'shape' ? e.w : e.s) / 2, hh = (kind === 'shape' ? e.h : e.s) / 2; e.x = Math.max(region.x + hw, Math.min(region.x + region.w - hw, e.x)); e.y = Math.max(region.y + hh, Math.min(region.y + region.h - hh, e.y)); }
  }
  S.els.push(e);
  sub.skip.forEach(function (s) { rep.skip.push('new ' + e.n + ': ' + s.replace(/^[^:]*: /, '')); });
  sub.fix.forEach(function (s) { rep.fix.push(s); });
  sub.pending.forEach(function (p) { p.added = true; rep.pending.push(p); });
  rep.done.push('added ' + e.n + (e.t ? ' “' + (e.t.length > 24 ? e.t.slice(0, 22) + '…' : e.t) + '”' : e.ic ? ' (' + e.ic + ')' : e.k === 'code' ? ' (custom graphic)' : ''));
  return e;
}
function pickKey(r, names) { for (var i = 0; i < names.length; i++) if (r[names[i]] != null) return r[names[i]]; return null; }
/* applies the model's JSON to S (mutates S). returns report. Code is queued in rep.pending, verified by settleCode(). */
function applyEdit(S, r, o) {
  useScene(S); o = o || {};
  var rep = { done: [], skip: [], fix: [], pending: [], reply: '' };
  if (!r || typeof r !== 'object' || Array.isArray(r)) { rep.skip.push('the model did not return an edit object'); return rep; }
  ['edit', 'result', 'ops', 'operations', 'changes'].forEach(function (w) { if (r[w] && typeof r[w] === 'object' && !Array.isArray(r[w]) && !r.patch && !r.add && !r.scene && !r.transition) r = r[w]; });
  rep.reply = typeof r.reply === 'string' ? r.reply.slice(0, 300) : (typeof r.message === 'string' ? r.message.slice(0, 300) : '');
  var sc = pickKey(r, ['scene', 'global', 'theme']), tx = pickKey(r, ['transition', 'tx', 'trans']);
  var pt = pickKey(r, ['patch', 'patches', 'modify', 'update', 'updates', 'elements', 'edit_elements']), ad = pickKey(r, ['add', 'new', 'create', 'additions']), rm = pickKey(r, ['remove', 'delete', 'deletes', 'removals']), od = pickKey(r, ['order', 'z_order', 'layers']);
  if (sc && typeof sc === 'object') {
    var s2 = lk(sc), P0 = S.pal, np = [P0.bg, P0.fg, P0.ac], names = ['bg', 'fg', 'ac'], changedPal = false;
    ['bg', 'fg', 'ac'].forEach(function (k, i) { var alias = { bg: ['bg'], fg: ['fg', 'text'], ac: ['ac'] }[k], v = null; alias.forEach(function (a) { if (v == null && s2[a] != null) v = s2[a]; }); if (v != null) { var h = hex(v); if (!h) rep.skip.push('scene: "' + descr(v) + '" is not a colour I can use for ' + k); else { np[i] = h; changedPal = true; } } });
    if (Array.isArray(sc.pal) && sc.pal.length >= 3) { np = sc.pal.map(function (v, i) { return hex(v) || np[i]; }); changedPal = true; }
    if (changedPal) { var before = [P0.bg, P0.fg, P0.ac], P1 = pal(np); S.pal = P1; rep.done.push('scene colours → bg ' + P1.bg + ', text ' + P1.fg + ', accent ' + P1.ac); if (np[1] !== P1.fg && hex(np[1])) rep.fix.push('text colour ' + np[1] + ' did not contrast enough with the background, using ' + P1.fg); if (np[2] !== P1.ac) rep.fix.push('accent ' + np[2] + ' was too close to the background, using ' + P1.ac); }
    if (s2.font != null) { var f = fontSafe(String(s2.font).toLowerCase()); if (f) { S.font = f; rep.done.push('scene font → ' + f); } else rep.skip.push('scene: empty font'); }
    if (s2.bgfx != null) { var bf = String(s2.bgfx).toLowerCase().trim(); if (bf === 'custom' || (BGFX.indexOf(bf) < 0 && s2.bgcode)) { var bgc = String(s2.bgcode || '').trim(); if (!bgc) { rep.skip.push('scene: background "custom" needs bgcode (body of function(ctx,W,H,t,C,rnd))'); } else { rep.pending.push({ kind: 'bg', label: 'Background', code: bgc, target: S, prev: { bgfx: S.bgfx, bgcode: S.bgcode, bgvcode: S.bgvcode } }); S.bgfx = 'custom'; S.bgdesc = String(s2.bgdesc || s2.bgfx || '').slice(0, 160); S.bgcode = bgc; S.bgvcode = undefined; rep.done.push('background effect → custom'); } } else if (BGFX.indexOf(bf) > -1) { S.bgfx = bf; S.bgcode = undefined; S.bgvcode = undefined; rep.done.push('background effect → ' + bf); } else rep.skip.push('scene: unknown background effect ' + descr(bf) + ' (valid: ' + BGFX.join(', ') + ', custom)'); }
    if (s2.speed != null) { var sp = +s2.speed; if (isFinite(sp)) { S.speed = Math.max(.5, Math.min(2, sp)); rep.done.push('animation speed → ×' + S.speed.toFixed(2)); if (S.speed !== sp) rep.fix.push('speed limited to 0.5–2'); } else rep.skip.push('scene: speed needs a number'); }
    if (s2.grain != null) { var gr = +s2.grain; if (isFinite(gr)) { S.grain = Math.max(0, Math.min(.2, gr)); rep.done.push('film grain → ' + S.grain.toFixed(2)); } }
    var lnv = s2.len != null ? s2.len : s2.length != null ? s2.length : s2.seconds != null ? s2.seconds : s2.duration;
    if (lnv != null) { var ln = parseFloat(lnv); if (isFinite(ln)) { S.len = Math.max(1.5, Math.min(30, Math.round(ln * 10) / 10)); rep.done.push('scene length → ' + S.len + ' s'); if (S.len !== ln) rep.fix.push('scene length limited to 1.5–30 seconds'); useScene(S); } else rep.skip.push('scene: length needs a number of seconds'); }
  } else if (sc != null) rep.skip.push('scene: expected an object');
  if (tx != null) {
    if (typeof tx === 'string') tx = { name: tx };
    if (tx === false) tx = { name: 'none' };
    if (typeof tx === 'object') {
      var t2 = lk(tx), T = S.tx || normTx({}, S), prev = JSON.parse(JSON.stringify(T, function (k, v) { return k[0] === '_' ? undefined : v; })), ch = [];
            if (t2.none === true) t2.name = 'none';
      if (t2.name != null) { var nm = String(t2.name).toLowerCase().trim(); if (nm === 'off' || nm === 'no' || nm === 'remove') nm = 'none'; if (nm === 'none' || nm === 'custom' || PRESETS[nm]) { T.name = nm; ch.push('type ' + nm); } else { rep.skip.push('transition: no preset called ' + descr(t2.name) + ' (valid: ' + TR.join(', ') + ', custom)'); } }
      if (t2.code != null && String(t2.code).trim()) { T.name = 'custom'; T.code = String(t2.code); T.vcode = undefined; if (t2.desc) T.desc = String(t2.desc).slice(0, 160); rep.pending.push({ kind: 'tx', label: 'Transition', code: T.code, target: T, prev: prev }); ch.push('custom code'); }
      else if (T.name === 'custom' && !(T.code && T.vcode === T.code)) { rep.skip.push('transition: "custom" needs "code" (JS body) and none was given'); T.name = prev.name === 'custom' && prev.vcode === prev.code ? 'custom' : (prev.name === 'custom' ? 'sweep' : prev.name); T.code = prev.code; T.vcode = prev.vcode; }
      ['c1', 'c2', 'c3', 'tc'].forEach(function (k) { if (t2[k] != null) { var cc = ctok(t2[k]); if (cc) { T[k] = cc; ch.push(k === 'tc' ? 'text colour ' + cc : k + ' ' + cc); } else rep.skip.push('transition: "' + descr(t2[k]) + '" is not a colour I can use'); } });
      if (Array.isArray(t2.colors) || Array.isArray(t2.c)) { (t2.colors || t2.c).slice(0, 3).forEach(function (v, i) { var cc = ctok(v); if (cc) { T['c' + (i + 1)] = cc; ch.push('c' + (i + 1) + ' ' + cc); } }); }
      if (t2.color != null && t2.c1 == null) { var cc1 = ctok(t2.color); if (cc1) { T.c1 = cc1; ch.push('colour ' + cc1); } }
      if (t2.text != null) { T.text = String(t2.text).slice(0, 80); ch.push(T.text ? 'text “' + T.text + '”' : 'text removed'); }
      if (t2.text2 != null) { T.text2 = String(t2.text2).slice(0, 80); ch.push('closing text “' + T.text2 + '”'); }
      if (t2.where != null) { var w = String(t2.where).toLowerCase(); if (['both', 'open', 'close'].indexOf(w) > -1) { T.where = w; ch.push('shown on ' + w); } else rep.skip.push('transition: "where" must be both, open or close'); }
      if (t2.dur != null) { var du = +t2.dur; if (isFinite(du)) { T.dur = Math.max(.4, Math.min(2, du)); ch.push('duration ' + T.dur.toFixed(1) + 's'); if (T.dur !== du) rep.fix.push('transition duration limited to 0.4–2 s'); } else rep.skip.push('transition: duration needs a number'); }
      if (t2.ts != null) { var tsz = +t2.ts; if (isFinite(tsz)) { T.ts = Math.max(24, Math.min(160, tsz)); ch.push('text size ' + Math.round(T.ts)); } }
      if (t2.desc != null && !t2.code) T.desc = String(t2.desc).slice(0, 160);
      S.tx = T; if (ch.length) rep.done.push('Transition → ' + ch.join(', '));
    } else rep.skip.push('transition: expected an object');
  }
  if (pt != null) {
    if (!Array.isArray(pt)) pt = (pt && typeof pt === 'object') ? Object.keys(pt).map(function (id) { var v = pt[id]; return typeof v === 'object' ? Object.assign({ id: id }, v) : null; }).filter(Boolean) : [];
    pt.slice(0, 60).forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return; var p = normKeys(raw), tid = p.id != null ? p.id : o.selId, e = findEl(S, tid);
      if (!e) { rep.skip.push('patch: no layer with id ' + descr(p.id != null ? p.id : raw.name)); return; }
      if (o.onlySel && String(e.id).toLowerCase() !== String(o.selId).toLowerCase()) { rep.skip.push('patch: ' + (e.n || e.k) + ' is not the selected layer, so it was left unchanged'); return; }
      Object.keys(p).forEach(function (k) { if (k === 'id') return; if (k === 'n' && p.id == null) return; setProp(e, k, p[k], rep, S); });
    });
  }
  if (Array.isArray(rm)) rm.forEach(function (id) { var e = findEl(S, id && typeof id === 'object' ? id.id : id); if (!e) { rep.skip.push('remove: no layer ' + descr(id)); return; } if (o.onlySel && String(e.id).toLowerCase() !== String(o.selId).toLowerCase()) { rep.skip.push('remove: ' + (e.n || e.k) + ' is not the selected layer, so it was left in place'); return; } S.els = S.els.filter(function (x) { return x !== e; }); rep.done.push('removed ' + (e.n || e.k)); });
  if (Array.isArray(ad)) ad.slice(0, o.addLimit || 12).forEach(function (raw) { if (raw && typeof raw === 'object') addEl(S, raw, rep, o.region, o.assets); });
  if (Array.isArray(od)) { if (o.onlySel) { rep.skip.push('order: changing the stacking order affects every layer, so it was skipped while one layer is selected'); return rep; } var ord = od.map(function (id) { return findEl(S, id && typeof id === 'object' ? id.id : id); }).filter(Boolean); if (ord.length > 1) { var rest = S.els.filter(function (e) { return ord.indexOf(e) < 0; }); S.els = rest.concat(ord); rep.done.push('layer order changed'); } }
  return rep;
}
/* verifies queued code; failed pieces are rolled back and reported */
async function settleCode(S, rep) {
  for (var i = 0; i < rep.pending.length; i++) {
    var p = rep.pending[i], C = p.kind === 'tx' ? colorsFor(S) : p.kind === 'bg' ? { bg: S.pal.bg, fg: S.pal.fg, ac: S.pal.ac, mu: S.pal.mu } : { c: S.pal.ac, fg: S.pal.fg, ac: S.pal.ac, bg: S.pal.bg, mu: S.pal.mu };
    var v = p.kind === 'tx' ? await validateTx(p.code, C, [S.cw || 960, S.ch || 540]) : await validateCode(p.kind, p.code, C, [S.cw || 960, S.ch || 540]);
    if (v.ok) {
      if (p.kind === 'tx') { if (v.fixed) p.target.code = v.code; p.target.vcode = v.code || p.code; p.target._bad = false; p.target._fc = null; rep.done.push('Transition → custom code verified (covers the whole frame, draws nothing at rest)'); }
      else if (p.kind === 'bg') { p.target.bgvcode = p.code; p.target._bad = false; p.target._bfc = null; rep.done.push('Background → custom code verified'); }
      else { p.target.vcode = p.code; p.target._bad = false; p.target._fc = null; p.target._bb = v.bb; rep.done.push((p.target.n || 'Graphic') + ' → custom code verified'); }
    } else {
      if (v.reason === 'worker') rep.workerUnavailable = v.err;
      rep.skip.push(v.reason === 'worker' ? v.err : (p.kind === 'tx' ? 'Transition code rejected: ' : (p.label || 'Graphic') + ' code rejected: ') + v.err);
      rep.codeError = true;
      if (p.kind === 'tx') { rep.done = rep.done.map(function (d) { if (d.indexOf('Transition → ') !== 0) return d; var ps = d.slice(13).split(', ').filter(function (x) { return x !== 'type custom' && x !== 'custom code'; }); return ps.length ? 'Transition → ' + ps.join(', ') : null; }).filter(Boolean); }
      if (p.kind === 'tx') { var T = p.target; T.name = p.prev.name === 'custom' && p.prev.vcode === p.prev.code ? 'custom' : (p.prev.name === 'custom' ? 'sweep' : p.prev.name); T.code = p.prev.code; T.vcode = p.prev.vcode; }
      else if (p.kind === 'bg') { p.target.bgfx = p.prev.bgfx; p.target.bgcode = p.prev.bgcode; p.target.bgvcode = p.prev.bgvcode; }
      else if (p.added) { S.els = S.els.filter(function (x) { return x !== p.target; }); rep.done = rep.done.filter(function (s) { return s.indexOf('added ' + (p.target.n)) !== 0 || s.indexOf('custom graphic') < 0; }); }
      else { p.target.code = p.prev.code; p.target.vcode = p.prev.vcode; }
    }
  }
  rep.pending = [];
  return rep;
}
/* a code element loaded from a snapshot keeps vcode; recompute its box lazily */
function prepBoxes(S) {
  S.els.forEach(function (e) {
    if (e.k === 'code' && e.vcode === e.code && !e._bb) {
      try { var cv = document.createElement('canvas'); cv.width = cv.height = 200; var c = cv.getContext('2d'); c.translate(100, 100); c.scale(2, 2); mkfn('el', e.code)(c, 1, 1.5, { c: S.pal.ac, fg: S.pal.fg, ac: S.pal.ac, bg: S.pal.bg, mu: S.pal.mu }, rnd); c.setTransform(1, 0, 0, 1, 0, 0); var d = c.getImageData(0, 0, 200, 200).data, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (var i = 0; i < 40000; i++) if (d[i * 4 + 3] > 8) { var px = i % 200, py = (i / 200) | 0; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } if (x1 > x0) e._bb = { x0: (x0 - 100) / 2, y0: (y0 - 100) / 2, x1: (x1 + 1 - 100) / 2, y1: (y1 + 1 - 100) / 2 }; } catch (x) { e._bad = true; }
    }
  });
}
function cloneS(S) { var c = JSON.parse(JSON.stringify(S, function (k, v) { return (k === 'boxes' || (k[0] === '_' && k !== '_')) ? undefined : v; })); c.boxes = {}; return c; }
function replaceInto(S, c) { Object.keys(S).forEach(function (k) { delete S[k]; }); Object.keys(c).forEach(function (k) { S[k] = c[k]; }); S.boxes = {}; prepBoxes(S); }

/* ---------- canvas size: scenes carry their own logical size (cw x ch); layouts are authored at 960x540 and mapped ---------- */
function setSize(w, h) {
  W = Math.max(160, Math.min(8000, Math.round(+w) || 960)); H = Math.max(160, Math.min(8000, Math.round(+h) || 540));
  NUMP.x = [-100, W + 100]; NUMP.y = [-100, H + 100]; NUMP.w = [2, W]; NUMP.h = [1, H]; NUMP.mw = [60, W - 20];
}
function useScene(S) { setSize(S && S.cw || 960, S && S.ch || 540); NUMP.at = [0, Math.max(8, Math.round(((S && S.len) || 7.4) * 2) - 7)]; }
function loopLen(S) { return ((S && S.len) || 7.4) + .6; }
/* any output size -> logical drawing size: width 960 for portrait/square/4:3, height 540 for wide */
function logical(w, h) { var a = w / h; return a >= 16 / 9 ? [Math.round(540 * a), 540] : [960, Math.round(960 / a)]; }
function reframe(S, w, h) {
  var w0 = S.cw || 960, h0 = S.ch || 540; w = Math.round(w); h = Math.round(h);
  if (w0 === w && h0 === h) { S.cw = w; S.ch = h; return S; }
  var kx = w / w0, kr = h / h0, ky = kr > 1 ? Math.min(kr, 1.7) : kr, ks = Math.min(kx > 1 ? 1 : kx, kr > 1 ? 1 + (ky - 1) * .45 : kr);
  S.els.forEach(function (e) {
    e.x = w / 2 + ((+e.x || 0) - w0 / 2) * kx; e.y = h / 2 + ((+e.y || 0) - h0 / 2) * ky;
    if (e.k === 'rule') e.w = (e.w || 100) * kx;
    else if (e.k === 'image') { e.w *= ks; e.h *= ks; }
    else if (e.k === 'shape') { var bar = e.sh === 'rect' || e.sh === 'rrect' || e.sh === 'line'; e.w = (e.w || 100) * (bar ? kx : ks); if (!bar) e.h = (e.h || e.w) * ks; }
    else if (e.k === 'dot') e.r = (e.r || 8) * ks;
    else if (e.s != null) e.s *= ks;
    if (e.mw != null) e.mw *= kx;
    delete e._bb; delete e._fc;
  });
  S.cw = w; S.ch = h; S.boxes = {}; return S;
}

/* ---------- minimum quality floor + novelty measure for freely composed scenes ---------- */
function measure(S) {
  useScene(S); var cv = document.createElement('canvas'); cv.width = 192; cv.height = Math.max(48, Math.round(192 * H / W));
  S.boxes = {}; paint(cv, S, Math.min(5, (S.len || 7.4) * .5), { n: 1 }); return S.boxes;
}
/* Check actual letterforms against rendered artwork, including custom graphics and glows. */
function readability(S) {
  useScene(S);
  var text = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); });
  if (!text.length) return [];
  var cv = document.createElement('canvas'), t = (S.len || 7.4) * .8, scale = 256 / W;
  cv.width = 256; cv.height = Math.max(1, Math.round(H * scale));
  var ctx = cv.getContext('2d', { willReadFrequently: true });
  function pixels() { return ctx.getImageData(0, 0, cv.width, cv.height).data; }
  function render(els) {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    frame(ctx, Object.assign({}, S, { els: els, boxes: {} }), t, { noTransition: true });
    return pixels();
  }
  var full = render(S.els), behind = render(S.els.filter(function (e) { return e.k !== 'text'; }));
  var linear = Array.from({ length: 256 }, function (_, i) { var v = i / 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
  function light(data, i) { return .2126 * linear[data[i]] + .7152 * linear[data[i + 1]] + .0722 * linear[data[i + 2]]; }
  return text.flatMap(function (e) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.translate(Math.sin(t * .8) * 3, Math.cos(t * .6) * 2);
    drawEl(ctx, Object.assign({}, e, { glow: 0, o: 1 }), t * (S.speed || 1), Object.assign({}, S, { boxes: {} }));
    var mask = pixels(), ink = 0, faint = 0, min = e.s >= Math.min(W, H) * .045 ? 3 : 4;
    for (var i = 0; i < mask.length; i += 4) {
      if (mask[i + 3] < 204) continue;
      ink++;
      var a = light(full, i), b = light(behind, i);
      if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < min) faint++;
    }
    return ink >= 8 && faint / ink > .35 ? ['“' + String(e.t).replace(/\s+/g, ' ').slice(0, 52) + '” has low contrast against the rendered artwork.'] : [];
  });
}
function inter(a, b) { var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h : 0; }
function area(b) { return Math.max(1, b.w * b.h); }
/* returns {ok, issues:[{code, ids, msg}]}. The bar: a real headline, nothing unreadable, nothing hidden, nothing off the frame, everything in on time */
function quality(S, opt) {
  opt = opt || {}; useScene(S); var B = measure(S), I = [], len = S.len || 7.4, F = { x: 0, y: 0, w: W, h: H };
  var T = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); });
  function nm(e) { return (e.k === 'text' ? '"' + String(e.t).replace(/\n/g, ' ').slice(0, 24) + '"' : '"' + (e.n || e.k) + '"') + ' (' + e.id + ')'; }
  if (!T.some(function (e) { return e.s >= 28; })) I.push({ code: 'no_headline', ids: [], msg: 'there is no headline: add a text layer of size 28 or more that carries the main message' });
  if (T.length > 12) I.push({ code: 'crowded', ids: [], msg: 'too many text layers (' + T.length + '), keep at most 12' });
  S.els.forEach(function (e) {
    var b = B[e.id]; if (!b) return;
    if (e.k === 'text') { if (b.x < -2 || b.y < -2 || b.x + b.w > W + 2 || b.y + b.h > H + 2) I.push({ code: 'offscreen', ids: [e.id], msg: nm(e) + ' runs outside the frame' }); }
    else if (inter(b, F) / area(b) < .35) I.push({ code: 'offscreen', ids: [e.id], msg: nm(e) + ' is mostly outside the frame' });
    if ((1.3 + (e.at || 0) * .5) * entranceScale(len) > len * .75) I.push({ code: 'late', ids: [e.id], msg: nm(e) + ' appears too late (beat ' + e.at + ' of a ' + len + ' s scene)' });
  });
  for (var i = 0; i < T.length; i++) for (var j = i + 1; j < T.length; j++) {
    var a = B[T[i].id], b = B[T[j].id]; if (a && b && inter(a, b) > .04 * Math.min(area(a), area(b))) I.push({ code: 'overlap', ids: [T[i].id, T[j].id], msg: nm(T[i]) + ' overlaps ' + nm(T[j]) });
  }
  S.els.forEach(function (e, ei) {
    var solid = e.k === 'icon' || (e.k === 'shape' && ['disc', 'rect', 'rrect', 'tri'].indexOf(e.sh) > -1); if (!solid || (e.o != null && e.o < .5) || !B[e.id]) return;
    T.forEach(function (t) { if (S.els.indexOf(t) < ei && B[t.id] && inter(B[e.id], B[t.id]) > .05 * area(B[t.id])) I.push({ code: 'covers', ids: [e.id, t.id], msg: nm(e) + ' sits on top of ' + nm(t) + ' and hides it: put it earlier in the list (behind the text) or move it' }); });
  });
  if (opt.noList && listLike(S)) I.push({ code: 'list_look', ids: [], msg: 'it reads as a list (three or more short parallel rows, bullets or numbered items): the brief forbids lists, so express the points with composition, scale, icons and motion instead' });
  return { ok: !I.length, issues: I };
}
/* deterministic repairs for the common faults, so the model is only bothered for what code cannot fix. returns notes */
function polish(S) {
  useScene(S); var notes = [], len = Math.max(3, S.len || 7.4), maxAt = Math.max(0, Math.min((len * .55 - .6) / .5, (len * .75 - 1.3) / .5));
  S.els.forEach(function (e) { if ((e.at || 0) > maxAt) { e.at = Math.floor(maxAt * 2) / 2; if (!notes.some(function (x) { return x.indexOf('entrance') > -1; })) notes.push('some entrances were moved earlier so everything is on screen in time'); } });
  var texts = function () { return S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); }); };
  while (texts().length > 12) { var sm = texts().sort(function (a, b) { return a.s - b.s; })[0]; S.els = S.els.filter(function (e) { return e !== sm; }); notes.push('removed the smallest text layer: more than 12 is too crowded'); }
  for (var pass = 0; pass < 12; pass++) {
    var B = measure(S), changed = false;
    texts().forEach(function (e) { var b = B[e.id]; if (!b) return; var dx = 0, dy = 0; if (b.x < 0) dx = -b.x + 4; else if (b.x + b.w > W) dx = W - b.x - b.w - 4; if (b.y < 0) dy = -b.y + 4; else if (b.y + b.h > H) dy = H - b.y - b.h - 4; if (dx || dy) { e.x += dx; e.y += dy; changed = true; if (notes.indexOf('moved text back inside the frame') < 0) notes.push('moved text back inside the frame'); } });
    if (changed) continue;
    var T = texts(), worst = null, wa = 0;
    for (var i = 0; i < T.length; i++) for (var j = i + 1; j < T.length; j++) { var a = B[T[i].id], b = B[T[j].id]; if (!a || !b) continue; var ar = inter(a, b); if (ar > .04 * Math.min(area(a), area(b)) && ar > wa) { wa = ar; worst = [T[i], T[j]]; } }
    if (!worst) break;
    var up = B[worst[0].id].y <= B[worst[1].id].y ? worst[0] : worst[1], lo = up === worst[0] ? worst[1] : worst[0], bu = B[up.id], bl = B[lo.id], dy = bu.y + bu.h - bl.y + 10;
    if (bl.y + bl.h + dy <= H - 8) lo.y += dy;
    else if (bu.y - dy >= 8) up.y -= dy;
    else { var sm2 = worst[0].s <= worst[1].s ? worst[0] : worst[1]; if (sm2.s * .85 >= 14) sm2.s *= .85; else { S.els = S.els.filter(function (e) { return e !== sm2; }); notes.push('removed overlapping text ' + String(sm2.t).slice(0, 20)); } }
    if (notes.indexOf('separated overlapping text') < 0) notes.push('separated overlapping text');
  }
  return notes;
}
/* Deterministic repair: keeps the composition the model/caller made and fixes quality-floor faults in place.
   The floor is a repair target, never a reason to replace the scene with a stock layout. Returns notes. */
function repairToFloor(S, opt, cfg) {
  opt = opt || {}; cfg = cfg || {}; useScene(S);
  var notes = [], maxPass = cfg.passes == null ? 12 : cfg.passes, lastKey = '';
  var texts = function () { return S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); }); };
  var byId = function (id) { for (var i = 0; i < S.els.length; i++) if (S.els[i].id === id) return S.els[i]; return null; };
  for (var pass = 0; pass < maxPass; pass++) {
    var q = quality(S, opt); if (q.ok) break;
    var codes = {}; q.issues.forEach(function (x) { codes[x.code] = 1; });
    /* entrances after the last readable beat */
    if (codes.late) { var len = S.len || 7.4, maxAt = Math.max(0, (len * .75 - 1.3) / .5); S.els.forEach(function (e) { if ((e.at || 0) > maxAt) e.at = Math.max(0, Math.floor(maxAt * 2) / 2); }); }
    /* too many text layers */
    if (codes.crowded) { var guard = 0; while (texts().length > 12 && guard++ < 40) { var sm = texts().sort(function (a, b) { return (a.s || 0) - (b.s || 0); })[0]; S.els = S.els.filter(function (e) { return e !== sm; }); } }
    /* no text large enough to read as the headline */
    if (codes.no_headline) {
      var ts = texts();
      if (!ts.length) S.els.push({ id: newId(), n: 'Hero', k: 'text', t: 'SCENE', x: Math.round(W * .08), y: Math.round(H * .52), s: Math.round(Math.min(W, H) * .1), c: 'fg', al: 'l', en: 'rise', at: .5 });
      else { var hd = ts.slice().sort(function (a, b) { return (b.s || 0) - (a.s || 0); })[0]; if ((hd.s || 0) < 28) hd.s = 28; }
    }
    /* a solid layer drawn on top of text: put it behind every text layer */
    if (codes.covers) q.issues.forEach(function (x) { if (x.code !== 'covers') return; var solid = byId(x.ids[0]); if (solid) S.els = [solid].concat(S.els.filter(function (e) { return e !== solid; })); });
    /* reads as a list although the brief forbids lists: strip the markers and break the shared grid */
    if (codes.list_look) {
      var rows = texts().filter(function (e) { return String(e.t).length <= 56 && String(e.t).indexOf('\n') < 0; }), k = 0;
      rows.forEach(function (e) { var before = String(e.t); e.t = before.replace(/^\s*(?:[\u2022\u00b7\u25aa\u2023\u25e6*\-\u2013\u2014]|\d{1,2}[.)]\s|\d{2}\s)\s*/, '').trim() || before.trim(); if (/^Item \d/.test(e.n || '')) e.n = 'Text'; });
      var hi = texts().sort(function (a, b) { return (b.s || 0) - (a.s || 0); })[0];
      rows.forEach(function (e) { if (e === hi) return; k++; e.x += (k % 2 ? 1 : -1) * (18 + 8 * (k % 4)); e.s = Math.max(14, Math.round((e.s || 20) * (k % 2 ? 1.16 : .86))); if (k % 3 === 0) e.al = e.al === 'l' ? 'r' : 'l'; });
    }
    /* anything outside the frame */
    if (codes.offscreen) {
      var B = measure(S);
      q.issues.forEach(function (x) {
        if (x.code !== 'offscreen') return; var e = byId(x.ids[0]); if (!e) return; var b = B[e.id]; if (!b) return;
        if (e.k === 'text') {
          if (b.w > W - 24) { e.s = Math.max(14, Math.round((e.s || 20) * Math.max(.5, (W - 24) / Math.max(1, b.w)))); e.mw = Math.min(e.mw || W - 24, W - 24); }
          if (b.x < 4) e.x += 4 - b.x; else if (b.x + b.w > W - 4) e.x -= b.x + b.w - (W - 4);
          if (b.y < 4) e.y += 4 - b.y; else if (b.y + b.h > H - 4) e.y -= b.y + b.h - (H - 4);
        } else if (e.k === 'rule') {
          if (e.w > W - 8) e.w = W - 8; if (e.h > H - 8) e.h = H - 8;
          e.x = Math.max(4, Math.min(W - 4 - e.w, e.x)); e.y = Math.max(4, Math.min(H - 4 - e.h, e.y));
        } else if (e.k === 'dot') {
          e.x = Math.max(e.r + 4, Math.min(W - e.r - 4, e.x)); e.y = Math.max(e.r + 4, Math.min(H - e.r - 4, e.y));
        } else {
          var hw = (e.k === 'icon' || e.k === 'code') ? (+e.s || 80) / 2 : (+e.w || 100) / 2, hh = (e.k === 'icon' || e.k === 'code') ? (+e.s || 80) / 2 : (+e.h || 100) / 2;
          if (hw * 2 > W - 8) { if (e.k === 'icon' || e.k === 'code') { e.s = W - 8; hw = e.s / 2; hh = e.s / 2; } else { e.w = W - 8; hw = e.w / 2; } }
          if (hh * 2 > H - 8) { if (e.k === 'icon' || e.k === 'code') { e.s = Math.min(e.s, H - 8); hw = e.s / 2; hh = e.s / 2; } else { e.h = H - 8; hh = e.h / 2; } }
          e.x = Math.max(hw + 4, Math.min(W - hw - 4, e.x)); e.y = Math.max(hh + 4, Math.min(H - hh - 4, e.y));
        }
      });
    }
    /* text on text */
    if (codes.overlap) {
      var B2 = measure(S), T2 = texts(), moved = 0;
      for (var i2 = 0; i2 < T2.length; i2++) for (var j2 = i2 + 1; j2 < T2.length; j2++) {
        var a = T2[i2], b2 = T2[j2], ba = B2[a.id], bb = B2[b2.id];
        if (!ba || !bb || inter(ba, bb) <= .04 * Math.min(area(ba), area(bb))) continue;
        var up = ba.y <= bb.y ? a : b2, lo = up === a ? b2 : a, bu = B2[up.id], bl = B2[lo.id], dy = bu.y + bu.h - bl.y + 10;
        if (bl.y + bl.h + dy <= H - 8) { lo.y += dy; moved++; }
        else if (bu.y - dy >= 8) { up.y -= dy; moved++; }
        else {
          var sm = (a.s || 0) <= (b2.s || 0) ? a : b2;
          if ((sm.s || 0) > 18) { sm.s = Math.max(16, Math.round(sm.s * .86)); sm.mw = Math.max(80, Math.round((sm.mw || W - 24) * .9)); moved++; }
          else { S.els = S.els.filter(function (e) { return e !== sm; }); T2 = texts(); j2 = T2.length; i2 = T2.length; moved++; }
        }
      }
      if (!moved) { var keep = texts().sort(function (a, b) { return (b.s || 0) - (a.s || 0); })[0]; if (keep) S.els = S.els.filter(function (e) { return e.k !== 'text' || !String(e.t).trim() || e === keep; }); }
    }
    var key = q.issues.map(function (x) { return x.code + ':' + x.ids.join(','); }).join('|');
    if (key === lastKey) break; lastKey = key;
  }
  return notes;
}
/* structural fingerprint: which kinds of layer sit in which cell of a 6x6 grid at which size. similar() = overlap of two fingerprints, 0..1 */
function structSig(S) {
  var cw = S.cw || 960, ch = S.ch || 540, a = {};
  S.els.forEach(function (e) { var z = e.k === 'rule' ? Math.max(e.w || 1, 1) / 10 : e.k === 'dot' ? (e.r || 8) * 2 : e.k === 'shape' ? Math.max(e.w || 1, e.h || 1) : (e.s || 20); a[e.k + '|' + Math.max(0, Math.min(5, Math.floor((+e.x || 0) / cw * 6))) + '|' + Math.max(0, Math.min(5, Math.floor((+e.y || 0) / ch * 6))) + '|' + Math.round(Math.log(Math.max(4, z)) / Math.LN2)] = 1; });
  var sig = Object.keys(a); sig.h = pixHash(S); return sig;
}
/* where is the content in the rendered frame? 16x9 map of "differs from the background", the same measure the variety test uses on real pixels */
function pixHash(S) {
  try {
    var cw = S.cw || 960, ch = S.ch || 540, w = 96, h = Math.max(24, Math.round(96 * ch / cw)), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var C = Object.assign({}, S, { tx: Object.assign({}, S.tx, { name: 'none' }), boxes: {} }); paint(cv, C, (S.len || 7.4) * .78, { n: 1 });
    var d = cv.getContext('2d').getImageData(0, 0, w, h).data, gw = 16, gh = 9, cells = [], gy, gx, x, y;
    for (gy = 0; gy < gh; gy++) for (gx = 0; gx < gw; gx++) { var sm = 0, c = 0; for (y = Math.floor(gy * h / gh); y < Math.floor((gy + 1) * h / gh); y++) for (x = Math.floor(gx * w / gw); x < Math.floor((gx + 1) * w / gw); x++) { var o = (y * w + x) * 4; sm += .3 * d[o] + .59 * d[o + 1] + .11 * d[o + 2]; c++; } cells.push(sm / Math.max(1, c)); }
    var med = cells.slice().sort(function (p, q) { return p - q; })[Math.floor(cells.length / 2)];
    return cells.map(function (v) { return Math.abs(v - med) > 7 ? 1 : 0; });
  } catch (e) { return null; }
}
/* 0..1 likeness of two compositions: the larger of layer-grid overlap and how alike the rendered frames are (36 differing cells = 0) */
function similar(A, B) {
  if (!A.length && !B.length) return 1; var m = {}, n = 0; A.forEach(function (k) { m[k] = 1; }); B.forEach(function (k) { if (m[k]) n++; });
  var st = n / (A.length + B.length - n);
  if (A.h && B.h && A.h.length === B.h.length) { var d = 0, i; for (i = 0; i < A.h.length; i++) if (A.h[i] !== B.h[i]) d++; st = Math.max(st, 1 - d / 36); }
  return st;
}

/* does the scene read as a list? numbered/bulleted text, template list items, or 3+ short rows of similar size, same alignment and even spacing */
function listLike(S) {
  var T = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); });
  if (S.els.some(function (e) { return /^Item \d/.test(e.n || ''); })) return true;
  if (T.filter(function (e) { return /^\s*([\u2022\u00b7\u25aa\u2023\u25e6*\-\u2013\u2014]|\d{1,2}[.)]\s|\d{2}\s)/.test(String(e.t)); }).length >= 2) return true;
  if (T.length < 3) return false;
  var mx = Math.max.apply(null, T.map(function (e) { return e.s; })), rows = T.filter(function (e) { return e.s < mx * .8 && String(e.t).length <= 48 && String(e.t).indexOf('\n') < 0; }), g = {};
  rows.forEach(function (e) { var k = (e.al || 'l') + '|' + Math.round(e.x / 16); (g[k] = g[k] || []).push(e); });
  return Object.keys(g).some(function (k) {
    var r = g[k].sort(function (a, b) { return a.y - b.y; }); if (r.length < 3) return false;
    var gaps = [], i; for (i = 1; i < r.length; i++) gaps.push(r[i].y - r[i - 1].y);
    var mean = gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length, mn = Math.min.apply(null, gaps), mxg = Math.max.apply(null, gaps);
    var sz = r.map(function (e) { return e.s; }), ratio = Math.max.apply(null, sz) / Math.min.apply(null, sz);
    return mean > 8 && mn > 0 && (mxg - mn) <= .35 * mean && ratio <= 1.25;
  });
}
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/* Re-places the copy and the hero graphic of a scene into a composition that differs from every composition in `avoid`.
   Six genuinely different archetypes (giant type, stacked words, big graphic + small type, split panel, diagonal, orbit), each sized for the frame
   shape, with mirroring, flipping and entrance choices drawn from a seed. The words are the model's own; only the geometry changes.
   Tries many parameterisations and keeps the least similar one that clears the quality floor. Returns {els, sim, ok, notes, sig} or null when there is no text. */
function recompose(S, avoid, seed, idx, opt) {
  opt = opt || {}; useScene(S);
  var T = S.els.filter(function (e) { return e.k === 'text' && String(e.t).trim(); }).sort(function (a, b) { return b.s - a.s; });
  if (!T.length) return null;
  var hero = T[0], rest = T.slice(1, opt.noList ? 3 : 4), gr = null, i;
  for (i = 0; i < S.els.length; i++) if (S.els[i].k === 'icon' || S.els[i].k === 'code') { gr = S.els[i]; break; }
  var cw = S.cw || 960, ch = S.ch || 540, u = Math.min(cw, ch), port = ch > cw * 1.15, m = Math.max(28, Math.round(cw * .06));
  var EN2 = ['rise', 'left', 'right', 'zoom', 'blur', 'drop', 'pop', 'flip', 'fade'], ARCH = ['giant', 'stack', 'corner', 'split', 'diag', 'orbit'];
  var words = String(hero.t).replace(/\s*\n\s*/g, ' ').trim().split(/\s+/), canStack = words.length > 1 && words.length <= 3;
  var subS = Math.max(18, Math.min(44, Math.round(u * .047))), footS = Math.max(13, Math.round(u * .026)), best = null;
  for (var k = 0; k < 36; k++) {
    var r = mulberry((seed + 3) * 7919 + (idx + 1) * 104729 + k * 15485863), arch = ARCH[((idx * 2 + seed + k) % ARCH.length + ARCH.length) % ARCH.length], mir = r() < .5, flip = r() < .5;
    var els = [], n = 0, add = function (o) { o.id = 'e' + n++; els.push(o); return o; };
    var al = mir ? 'r' : 'l', X = mir ? cw - m : m, stk = canStack && (port || arch === 'stack'), ht = stk ? words.join('\n') : words.join(' '), nl = stk ? words.length : 1;
    var en = function () { return EN2[Math.floor(r() * EN2.length)]; };
    var hs, Y, subY, subX = X, subAl = al, rot, hmw = cw - 2 * m;
    var G = function (x, y, sz) { if (!gr) return; var g2 = JSON.parse(JSON.stringify(gr)); g2.x = x; g2.y = y; g2.s = Math.max(40, sz); g2.rot = undefined; g2.en = 'pop'; g2.at = .5; g2.n = g2.n || 'Hero graphic'; add(g2); };
    var SH = function (sh, x, y, w, h, o, extra) { add(Object.assign({ n: sh === 'ring' ? 'Ring' : sh === 'rect' ? 'Panel' : 'Disc', k: 'shape', sh: sh, x: x, y: y, w: w, h: h, c: 'ac', o: o, en: sh === 'ring' ? 'pop' : 'zoom', at: 0 }, extra || {})); };
    var heroH = function (s) { return s * 1.08 * nl; };
    if (arch === 'giant') {
      hs = port ? Math.min(.4 * cw, ch * .2) : Math.min(.22 * cw, ch * .42);
      if (flip) { Y = ch * .9 - m - (nl - 1) * hs * 1.08; subY = m + subS * 1.2; } else { Y = m + hs * 1.02; subY = ch - m; }
      add({ n: 'Bar', k: 'rule', x: mir ? cw - m - cw * .22 : m, y: flip ? Y - hs * 1.15 - 18 : Y + (nl - 1) * hs * 1.08 + 18, w: cw * .22, h: 5, c: 'ac', at: .5 });
      if (gr) G(mir ? cw * .22 : cw * .78, flip ? ch * .3 : ch * .68, u * .3);
    } else if (arch === 'stack') {
      hs = port ? Math.min(.24 * cw, ch * .13) : Math.min(.13 * cw, ch * .2); var y0 = ch * .5 - heroH(hs) / 2 + hs * .85; Y = y0; subY = y0 + (nl - 1) * hs * 1.08 + subS * 2.3;
      SH('disc', mir ? cw * .27 : cw * .73, ch * (flip ? .38 : .6), u * .95, u * .95, .1); if (gr) G(mir ? cw * .27 : cw * .73, ch * (flip ? .38 : .6), u * .36);
    } else if (arch === 'corner') {
      hs = port ? Math.min(.1 * cw, ch * .06) : Math.min(.065 * cw, ch * .12); hmw = Math.round(cw * .55);
      if (flip) { Y = ch - m - subS * 2.6 - (nl - 1) * hs * 1.08; subY = ch - m; } else { Y = m + hs; subY = Y + (nl - 1) * hs * 1.08 + subS * 1.9; }
      SH('ring', cw / 2, ch / 2, u * .95, u * .95, .45, { lw: 5 }); if (gr) G(cw / 2, ch / 2, u * .5); else SH('disc', cw / 2, ch / 2, u * .5, u * .5, .2);
    } else if (arch === 'split') {
      hs = port ? Math.min(.14 * cw, ch * .09) : Math.min(.095 * cw, ch * .17);
      if (port) { var ph = ch * .42; SH('rect', cw / 2, flip ? ch - ph / 2 : ph / 2, cw, ph, .17); Y = flip ? ch * .16 + hs : ch * .56 + hs; if (gr) G(cw / 2, flip ? ch - ph / 2 : ph / 2, u * .42); al = 'l'; X = m; subAl = 'l'; subX = m; }
      else { var pw = cw * .42; SH('rect', mir ? cw - pw / 2 : pw / 2, ch / 2, pw, ch, .17); X = mir ? m : pw + m * .8; al = 'l'; subAl = 'l'; subX = X; hmw = Math.round(cw - pw - m * 1.8); Y = ch * .48; if (gr) G(mir ? cw - pw / 2 : pw / 2, ch / 2, u * .42); }
      subY = Y + (nl - 1) * hs * 1.08 + subS * 2;
    } else if (arch === 'diag') {
      hs = port ? Math.min(.2 * cw, ch * .12) : Math.min(.12 * cw, ch * .2); rot = (mir ? -1 : 1) * (6 + Math.round(r() * 5)); al = 'c'; X = cw / 2; subX = cw / 2; subAl = 'c'; Y = ch * .5 + hs * .3; subY = Y + (nl - 1) * hs * 1.08 + hs * .5 + subS * 1.6; hmw = Math.round(cw * .8);
      add({ n: 'Bar', k: 'rule', x: cw * .1, y: ch * (flip ? .2 : .8), w: cw * .8, h: 4, c: 'ac', at: .3 }); if (gr) G(cw * (mir ? .8 : .2), ch * (flip ? .75 : .25), u * .26);
    } else {
      hs = port ? Math.min(.13 * cw, ch * .07) : Math.min(.08 * cw, ch * .14); al = 'c'; X = cw / 2; subX = cw / 2; subAl = 'c'; hmw = Math.round(u * .85);
      SH('ring', cw / 2, ch / 2, u * .95, u * .95, .3, { lw: 3 }); SH('ring', cw / 2, ch / 2, u * .62, u * .62, .5, { lw: 5 });
      if (gr) { G(cw / 2, ch / 2 - hs * 1.5, u * .2); Y = ch / 2 + hs * .9; } else Y = ch / 2 + hs * .3; subY = Y + (nl - 1) * hs * 1.08 + subS * 1.9;
    }
    hs = Math.max(30, Math.round(hs));
    add({ n: 'Hero', k: 'text', t: ht, x: X, y: Y, s: hs, c: hero.c || 'fg', c2: hero.c2, al: al, en: en(), at: .5 + Math.floor(r() * 3) * .5, f: hero.f, rot: rot, mw: hmw, lp: r() < .2 ? 'float' : undefined, glow: hero.glow });
    var corners = [[m, ch - m, 'l'], [cw - m, ch - m, 'r'], [cw - m, m + footS, 'r'], [m, m + footS, 'l']], fc = corners[Math.floor(r() * 4)];
    rest.forEach(function (e, j) {
      if (j === 0) add({ n: 'Subline', k: 'text', t: e.t, x: subX, y: subY, s: subS, c: 'mu', al: subAl, en: 'fade', at: 2, f: e.f, mw: Math.round(cw * (arch === 'split' && !port ? .4 : .7)) });
      else add({ n: j === 1 ? 'Footer' : 'Label', k: 'text', t: e.t, x: fc[0] + (j === 2 ? 0 : 0), y: j === 1 ? fc[1] : (fc[1] > ch / 2 ? m + footS : ch - m), s: footS, c: 'mu', al: fc[2], en: 'fade', at: 3 + j * .5, f: e.f, mw: Math.round(cw * .4) });
    });
    var C = { els: els, pal: S.pal, font: S.font, bgfx: S.bgfx, tx: S.tx, len: S.len, cw: S.cw, ch: S.ch, boxes: {} };
    C.els.forEach(function (e) { if (e.k === 'code' && gr) { e.vcode = gr.vcode; e.code = gr.code; e._bb = gr._bb; } });
    var pn = polish(C); repairToFloor(C, opt, { passes: 8 });
    var q = quality(C, opt), sg = structSig(C), sim = 0;
    (avoid || []).forEach(function (x) { if (x) sim = Math.max(sim, similar(sg, x)); });
    var cand = { els: C.els, sim: sim, ok: q.ok, issues: q.issues.length, notes: pn, sig: sg };
    if (!best || (cand.ok && !best.ok) || (cand.ok === best.ok && (cand.ok ? cand.sim < best.sim : cand.issues < best.issues || (cand.issues === best.issues && cand.sim < best.sim)))) best = cand;
    if (cand.ok && sim <= .4) break;
  }
  return best;
}

g.ME = { W: W, H: H, FT: FT, FONTS: FONTS, EN: EN, LP: LP, SHAPES: SHAPES, LAY: LAY, BGFX: BGFX, IC: IC, ICN: ICN, PRE: PRE, PRESETS: PRESETS, PDESC: PDESC, TR: TR, cl: cl, io: io, eo: eo, hex: hex, ctok: ctok, tok: tok, cr: cr, lum: lum, mix: mix, pal: pal, esc: esc, fixContrast: fixContrast, fontSafe: fontSafe,
  listLike: listLike, recompose: recompose, measure: measure, quality: quality, readability: readability, polish: polish, repairToFloor: repairToFloor, ensureIds: ensureIds, structSig: structSig, similar: similar, pixHash: pixHash, setSize: setSize, useScene: useScene, loopLen: loopLen, logical: logical, reframe: reframe, size: function () { return { W: W, H: H }; }, mkfn: mkfn, validateCode: validateCode, validateTx: validateTx, colorsFor: colorsFor, layerColors: layerColors, rnd: rnd, trans: trans, txFn: txFn, txAvg: txAvg, txValid: txValid, txWindow: txWindow, frame: frame, paint: paint, build: build, sane: sane, normTx: normTx, applyEdit: applyEdit, settleCode: settleCode, cloneS: cloneS, replaceInto: replaceInto, prepBoxes: prepBoxes, findEl: findEl, addEl: addEl };
Object.defineProperty(g.ME, 'W', { get: function () { return W; } }); Object.defineProperty(g.ME, 'H', { get: function () { return H; } });
g.ME.prepareImages = prepareImages;
})(window);
