/* Render-grounded review for Full Motion Graphic projects. Images and coordinates describe the same renderer. */
(function (g) {
'use strict';
var ME = g.ME, FPS = 30, BATCH = 5;
var EDITABLE = ['x', 'y', 's', 'w', 'h', 'mw', 'o', 'c', 'glow', 'at'];

function canvas(w, h) {
  var cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  return cv;
}
function sizeFor(S, w, h) {
  var scale = Math.min(w / S.cw, h / S.ch);
  return [Math.max(1, Math.round(S.cw * scale)), Math.max(1, Math.round(S.ch * scale))];
}
function caption(ctx, text, x, y) {
  ctx.fillStyle = '#fff';
  ctx.font = '13px sans-serif';
  ctx.fillText(text, x, y);
}
function round(n) { return Math.round(n * 100) / 100; }
function jpeg(cv) {
  var image = cv.toDataURL('image/jpeg', .76);
  while (image.length > 700000) {
    var smaller = canvas(Math.max(1, Math.floor(cv.width * .8)), Math.max(1, Math.floor(cv.height * .8)));
    smaller.getContext('2d').drawImage(cv, 0, 0, smaller.width, smaller.height);
    cv = smaller;
    image = cv.toDataURL('image/jpeg', .68);
  }
  return image;
}

/* Each output frame goes into the chronological strip. Sparse pixel reads also pick out sudden changes. */
async function scan(P, i, start, render, progress, keepStrip) {
  var S = P.scenes[i].S, first = Math.round(start * FPS), last = Math.round((start + S.len) * FPS), count = last - first;
  var size = sizeFor(S, 80, 100), cv = canvas(size[0], size[1]), ctx = cv.getContext('2d', { willReadFrequently: true });
  var columns = 16, gutter = 50, top = 25;
  var strip = keepStrip ? canvas(gutter + columns * cv.width, top + Math.ceil(count / columns) * cv.height) : null;
  var sheet = strip && strip.getContext('2d'), previous = null, peak = 0, peakTime = null, blank = 0, blankTime = null, slice = performance.now();
  if (sheet) {
    sheet.fillStyle = '#191a20'; sheet.fillRect(0, 0, strip.width, strip.height);
    caption(sheet, 'Scene ' + (i + 1) + ' · ' + count + ' frames at 30 fps · read left to right, then down', 7, 17);
  }
  for (var f = first; f < last; f++) {
    var t = f / FPS, k = f - first, local = t - start;
    render(cv, P, t, { n: 1 });
    if (sheet) {
      var row = Math.floor(k / columns), col = k % columns;
      if (!col) caption(sheet, t.toFixed(2) + 's', 3, top + row * cv.height + 16);
      sheet.drawImage(cv, gutter + col * cv.width, top + row * cv.height);
    }
    var data = ctx.getImageData(0, 0, cv.width, cv.height).data, range = 0, step = 0, samples = 0;
    for (var px = 0; px < data.length; px += 36) {
      range = Math.max(range, Math.abs(data[px] - data[0]) + Math.abs(data[px + 1] - data[1]) + Math.abs(data[px + 2] - data[2]));
      if (previous) step += Math.abs(data[px] - previous[px]) + Math.abs(data[px + 1] - previous[px + 1]) + Math.abs(data[px + 2] - previous[px + 2]);
      samples++;
    }
    if (local > Math.min(2, S.len * .42) && local < S.len - Math.max(.8, ME.txWindow(S))) {
      if (range < 15) { blank++; if (blankTime === null) blankTime = t; }
      if (step / samples > peak) { peak = step / samples; peakTime = t; }
    }
    previous = data;
    if (performance.now() - slice > 14) {
      if (progress) progress(f + 1);
      await new Promise(function (done) { setTimeout(done, 0); });
      slice = performance.now();
    }
  }
  if (progress) progress(last);
  return { frames: count, strip: strip && jpeg(strip), blank: blank, blankTime: blankTime, peakTime: peak > 35 ? peakTime : null };
}

function detail(P, i, times, render, alternative, requireChange, width, blind) {
  var S = P.scenes[i].S, size = sizeFor(S, width || 270, width ? width * 1.25 : 340), cv = canvas(size[0], size[1]);
  var w = cv.width, h = cv.height, bar = 22, sheet = canvas(w * times.length, (h + bar) * (alternative ? 2 : 1)), ctx = sheet.getContext('2d');
  var before = [], changed = false;
  ctx.fillStyle = '#191a20'; ctx.fillRect(0, 0, sheet.width, sheet.height);
  (alternative ? [P, alternative] : [P]).forEach(function (project, row) {
    times.forEach(function (t, col) {
      render(cv, project, t, { n: 1 });
      if (requireChange && !changed) {
        var pixels = cv.getContext('2d').getImageData(0, 0, w, h).data;
        if (!row) before[col] = pixels;
        else changed = pixels.some(function (value, index) { return value !== before[col][index]; });
      }
      var y = row * (h + bar);
      ctx.drawImage(cv, col * w, y + bar);
      caption(ctx, 'S' + (i + 1) + ' · ' + t.toFixed(2) + 's' + (alternative ? (blind ? (row ? ' · B' : ' · A') : (row ? ' · after' : ' · before')) : ''), col * w + 5, y + 16);
    });
  });
  return requireChange && !changed ? null : jpeg(sheet);
}

function detailsAt(S, start, scan) {
  return Array.from(new Set([start + Math.min(.55, S.len * .17), start + S.len * .43, start + S.len * .78, scan.blankTime ?? scan.peakTime ?? (start + S.len - .04)].map(round))).sort(function (a, b) { return a - b; });
}
function state(P, i, start, report) {
  var d = P.scenes[i], S = d.S, boxes = ME.measure(S), q = ME.quality(S, { noList: !!(P.cons && P.cons.noList) });
  return { scene: i + 1, idea: d.idea, start: round(start), length: S.len, logicalSize: [S.cw, S.ch], palette: S.pal, frames: report.frames,
    blankFramesAfterEntrance: report.blank, inspectAt: report.blankTime ?? report.peakTime,
    geometry: q.issues.map(function (x) { return { code: x.code, layers: x.ids, detail: x.msg }; }), readability: ME.readability(S),
    layers: S.els.map(function (e) {
      var entry = { id: e.id, name: e.n, type: e.k, role: e._m && e._m.role, why: e._m && e._m.why, t: e.t, bounds: boxes[e.id], authoredBox: e._m && e._m.box, motion: e.en };
      if (e.k === 'text' && !e.rot && entry.bounds) entry.renderedSize = round((entry.bounds.h - 8) / (1.08 * String(e.t).split('\n').length));
      EDITABLE.forEach(function (key) { if (e[key] != null) entry[key] = e[key]; });
      return entry;
    }) };
}

function authoredBounds(e, S) {
  var b = e._m && e._m.box;
  return Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1]
    ? { x: b[0] * S.cw / 100, y: b[1] * S.ch / 100, w: (b[2] - b[0]) * S.cw / 100, h: (b[3] - b[1]) * S.ch / 100 } : null;
}
function containsCentre(outer, inner) {
  var x = inner.x + inner.w / 2, y = inner.y + inner.h / 2;
  return x >= outer.x && x <= outer.x + outer.w && y >= outer.y && y <= outer.y + outer.h;
}
function fitInside(e, bounds, guide, inset, centre) {
  if (!bounds || !guide || bounds.w + 2 * inset > guide.w || bounds.h + 2 * inset > guide.h) return false;
  var x = centre ? guide.x + (guide.w - bounds.w) / 2 : Math.max(guide.x + inset, Math.min(guide.x + guide.w - inset - bounds.w, bounds.x));
  var y = centre ? guide.y + (guide.h - bounds.h) / 2 : Math.max(guide.y + inset, Math.min(guide.y + guide.h - inset - bounds.h, bounds.y));
  e.x += x - bounds.x; e.y += y - bounds.y;
  return Math.abs(x - bounds.x) + Math.abs(y - bounds.y) > .01;
}
function patchScene(S, changes, previous) {
  var copy = ME.cloneS(S), originals = new Map(S.els.map(function (e) { return [e.id, e]; }));
  copy.els.forEach(function (e) { e._m = originals.get(e.id)._m; });
  var used = new Set(), patches = [], alignment = [];
  changes.slice(0, 4).forEach(function (entry) {
    var e = entry && originals.get(entry.id);
    if (!e || used.has(e.id)) return;
    var p = { id: e.id };
    EDITABLE.forEach(function (key) {
      var v = entry[key];
      if (key === 'c') { if (typeof v === 'string' && ME.ctok(v)) p.c = v; return; }
      if (!Number.isFinite(v)) return;
      if (key === 'x' && (v < 0 || v > S.cw)) return;
      if (key === 'y' && (v < 0 || v > S.ch)) return;
      if (key === 's' && !(e.k === 'text' || e.k === 'icon' || e.k === 'code')) return;
      if (key === 's' && e.k === 'text' && v < Math.min(e.s, Math.min(S.cw, S.ch) * .023)) return;
      if (key === 'o' && e.k === 'text' && v < (e.o ?? 1)) return;
      if ((key === 'w' || key === 'h') && !(e.k === 'shape' || e.k === 'rule')) return;
      if (key === 'mw' && e.k !== 'text') return;
      if (key === 'glow' && (v < 0 || v > (e.glow || 0))) return;
      if (v !== e[key]) p[key] = v;
    });
    var holder = originals.get(entry.within);
    var inside = e.k === 'text' && holder && holder !== e && (holder.k === 'shape' || holder.k === 'code') ? holder.id : null;
    if (Object.keys(p).length > 1 || inside) {
      used.add(e.id);
      if (Object.keys(p).length > 1) patches.push(p);
      if (e.k === 'text' && (inside || p.x != null || p.y != null)) alignment.push({ id: e.id, inside: inside, centre: !!inside && entry.align === 'center' });
    }
  });
  if (!used.size) return null;
  var applied = ME.applyEdit(copy, { patch: patches }, {});
  if (applied.skip.length) return null;
  ME.prepBoxes(copy);
  var changed = new Set(patches.map(function (p) { return p.id; }));
  if (alignment.length) {
    var bounds = ME.measure(copy), before = new Map(previous.map(function (e) { return [e.id, e.bounds]; }));
    alignment.forEach(function (item) {
      var e = ME.findEl(copy, item.id), guide = bounds[item.inside], old = before.get(item.id);
      if (!guide) {
        var author = authoredBounds(e, S);
        if (author && old && !containsCentre(author, old)) guide = author;
      }
      var inset = Math.min(S.cw, S.ch) * .008, text = bounds[item.id];
      if (item.centre && text && guide) {
        inset = Math.max(inset, Math.min(guide.w, guide.h) * .065);
        var scale = Math.min((guide.w - 2 * inset - 3) / text.w, (guide.h - 2 * inset - 3) / text.h);
        if (scale < 1 && scale >= .8 && e.s * scale >= Math.min(S.cw, S.ch) * .023) {
          var size = e.s;
          e.s = Math.floor(e.s * scale * 10) / 10;
          var measured = ME.measure(copy)[item.id];
          if (measured && measured.w + 2 * inset <= guide.w && measured.h + 2 * inset <= guide.h) {
            text = measured; changed.add(item.id);
          } else e.s = size;
        }
      }
      if (fitInside(e, text, guide, inset, item.centre)) changed.add(item.id);
    });
  }
  return changed.size ? { S: copy, ids: Array.from(changed) } : null;
}

function withScene(P, i, S) {
  var scenes = P.scenes.slice();
  scenes[i] = Object.assign({}, scenes[i], { S: S });
  return Object.assign({}, P, { scenes: scenes });
}
function introduced(before, after) {
  var key = function (issue) { return issue.code + ':' + issue.layers.slice().sort().join(','); };
  var previous = new Set(before.geometry.map(key));
  return after.geometry.some(function (x) { return !previous.has(key(x)); }) ||
    after.readability.some(function (issue) { return !before.readability.includes(issue); });
}

async function review(P, render, request, tick, redesign, redraw) {
  var total = Math.round(P.scenes.reduce(function (n, d) { return n + d.S.len; }, 0) * FPS), start = 0;
  var report = { frames: 0, reviewedFrames: 0, batches: 0, applied: [], errors: [] }, canReview = true, redesigns = 0;
  tick('scan', 0, total);
  for (var offset = 0; offset < P.scenes.length; offset += BATCH) {
    var observed = [], images = [];
    for (var i = offset; i < Math.min(offset + BATCH, P.scenes.length); i++) {
      var S = P.scenes[i].S;
      var scanResult = await scan(P, i, start, render, function (n) { tick('scan', n, total); }, canReview);
      report.frames += scanResult.frames;
      if (!canReview) { start += S.len; continue; }
      var times = detailsAt(S, start, scanResult);
      observed.push({ i: i, start: start, scan: scanResult, state: state(P, i, start, scanResult), times: times });
      images.push(scanResult.strip, detail(P, i, times, render));
      start += S.len;
    }
    if (!canReview) continue;
    try {
      tick('review', report.frames, total);
      var reply = await request([
        'You are the visual quality reviewer for this editable motion graphic. Inspect the actual images for misplaced or clipped layers, difficult-to-read copy, awkward entrances, distracting decoration, and elements detached from their labels. Preserve the brief and existing visual identity. Transitions intentionally cover the frame and animated entrances are not defects.',
        'Images arrive in pairs, one pair per scene in the order below. The first image in a pair contains every 30 fps frame in time order, left to right then down. The second shows larger frames with scene numbers and absolute seconds. Use the visible artwork and layer bounds together. Identify the layer ID that actually causes the problem.',
        'For each scene, check whether its visible elements support what the viewer should understand. Check recognizable objects and actions, which label belongs to which graphic, and whether background shapes or ornaments steal attention from the main idea. Intentional abstraction, atmosphere and visual motifs can serve a clear role. A layer name or stated purpose is a clue to verify in the pixels.',
        'When artwork interferes with a label, make the artwork quieter or place the whole label group in visibly clear space. Preserve readable type size and the relationship between labels and their marks. When a short text label belongs in the middle of an existing shape or graphic, set within to that layer ID and align:"center" in its patch. This centers the measured text within the painted bounds. Use this only for a single centered label per holder.',
        'Return JSON {"edits":[{"scene":1,"time":3.2,"reason":"concrete problem visible in the frame","patch":[{"id":"existing layer id","x":420,"y":300}]}]}. time is seconds into the whole video. Position units are logical pixels, with a top-left origin. Text y is its baseline and x uses the layer alignment. Icons and graphics use centre positions. authoredBox is the intended region in percent coordinates. If text belongs inside a visible panel or button, add "within":"existing ID of that shape or graphic" to the text patch. The renderer will fit the measured text bounds inside it. You may adjust x, y, s, w, h, mw, o, c, glow or at (entrance delay in half-second beats). Use only existing IDs, up to four layers per scene. Keep copy, graphics, code, transitions and palette identity intact. Return {"edits":[]} where no material change is needed.',
        redesign && redesigns < 2 ? 'Also judge how the scenes work as a film. Use a patch for a local placement or contrast issue. If the main drawing is unrecognizable, ornamental graphics overpower the subject, or the problem is baked into the drawing itself, moving the whole layer is insufficient. Use {"scene":2,"time":7.5,"reason":"specific observed visual problem and why it hurts this story","redesign":"concrete new composition and motion direction that fits this scene and connects to its neighbors"}. Reserve redesign for the most consequential cases (up to two, most important first). Preserve the planned story beat, intentional abstraction, existing copy, palette and transitions. If the scene works, keep it.' : '',
        redraw && redesigns < 2 ? 'When one custom drawing is responsible, prefer {"scene":2,"time":7.5,"reason":"visible problem and why it matters","art":{"id":"existing code layer ID","direction":"concrete local drawing fix"}}. Use this for an unclear silhouette, an incorrect visual relationship, or distracting detail inside the drawing. For a separate decorative layer, a patch to reduce its visual weight can be enough. Keep useful features and adjoining motion. Use a full redesign only when the issue spans the composition.' : '',
        'BRIEF: ' + JSON.stringify(P.brief).slice(0, 14000),
        'ART DIRECTION: ' + JSON.stringify(P.style && P.style.art || {}),
        'SCENES: ' + JSON.stringify(observed.map(function (item) { return item.state; }))
      ].join('\n'), { images: images, label: 'review', max: 4000, temp: .3, timeout: 150000 });
      if (!reply || !Array.isArray(reply.edits)) throw new Error('The model did not return a visual review.');
      report.batches++;
      report.reviewedFrames += observed.reduce(function (n, item) { return n + item.scan.frames; }, 0);
      var candidates = [], selected = new Set();
      for (var proposal of reply.edits) {
        if ((!redesign && !redraw) || redesigns >= 2) break;
        if (!proposal || typeof proposal.reason !== 'string' || !proposal.reason.trim()) continue;
        var art = redraw && proposal.art && typeof proposal.art.id === 'string' && typeof proposal.art.direction === 'string' && proposal.art.direction.trim();
        var design = redesign && typeof proposal.redesign === 'string' && proposal.redesign.trim();
        if (!art && !design) continue;
        var target = observed.find(function (entry) { return entry.i + 1 === proposal.scene; });
        if (!target || selected.has(target.i) || P.scenes[target.i].layout !== 'free') continue;
        var S = P.scenes[target.i].S, layer = art && ME.findEl(S, proposal.art.id);
        if (art && (!layer || layer.k !== 'code')) continue;
        selected.add(target.i);
        redesigns++;
        if (art) tick('review', report.frames, total);
        else tick('redesign', target.i + 1, P.scenes.length);
        var newScene, reason = proposal.reason.slice(0, 240), kind = art ? 'artwork' : 'redesign';
        var moment = Number.isFinite(proposal.time) && proposal.time >= target.start && proposal.time < target.start + S.len
          ? proposal.time : target.start + S.len * .74;
        try {
          if (art) {
            var isolated = withScene(P, target.i, Object.assign({}, S, { els: [layer], boxes: {} }));
            var proof = await request([
              'Top row shows the actual scene. Bottom shows just the nominated drawing over the same scene background. Verify that the isolated drawing is the visible cause of the stated problem. If the picture is unchanged or this drawing is unrelated, reply {"confirmed":false}. If confirmed, reply {"confirmed":true,"direction":"concrete repair to this drawing that preserves its meaning and role"}.',
              'SHOT: ' + JSON.stringify(P.scenes[target.i].idea), 'ISSUE: ' + reason,
              'NOMINATED LAYER: ' + JSON.stringify({ name: layer.n, why: layer._m?.why, direction: proposal.art.direction.slice(0, 900) })
            ].join('\n'), { images: [detail(P, target.i, [moment], render, isolated)], label: 'review', max: 1000, temp: .2, timeout: 120000 });
            if (proof?.confirmed !== true || typeof proof.direction !== 'string' || !proof.direction.trim()) continue;
            newScene = await redraw(target.i, layer.id, reason + ' ' + proof.direction.slice(0, 900));
          } else {
            newScene = await redesign(target.i, reason, proposal.redesign.slice(0, 1200));
          }
        } catch (e) { report.errors.push('Scene ' + proposal.scene + ' ' + kind + ': ' + String(e.message || e).slice(0, 180)); continue; }
        if (!newScene) continue;
        if (art && !preservesMeasuredRing(P.brief, S, newScene, layer.id)) continue;
        var revised = withScene(P, target.i, newScene), revisedScan = await scan(revised, target.i, target.start, render, null, false);
        if (revisedScan.blank > target.scan.blank || introduced(target.state, state(revised, target.i, target.start, revisedScan))) continue;
        var sequence = art ? [moment, target.start + newScene.len * .78] : [target.start + newScene.len * .25, target.start + newScene.len * .75];
        sequence = Array.from(new Set(sequence.map(round))).sort(function (a, b) { return a - b; });
        if (target.i > 0) sequence.unshift(target.start - ME.txWindow(newScene) - .05);
        if (target.i + 1 < P.scenes.length) sequence.push(target.start + newScene.len + ME.txWindow(P.scenes[target.i + 1].S) + .3);
        var comparison = detail(P, target.i, sequence, render, revised, true);
        if (!comparison) continue;
        candidates.push({ i: target.i, reason: reason, kind: kind, repaired: { S: newScene, ids: art ? [layer.id] : newScene.els.map(function (e) { return e.id; }) }, image: comparison });
      }
      for (var item of observed) {
        var edit = reply.edits.find(function (e) { return e && e.scene === item.i + 1 && typeof e.reason === 'string' && e.reason.trim() && Array.isArray(e.patch); });
        if (!edit || P.scenes[item.i].layout === 'demo' || candidates.some(function (c) { return c.i === item.i; })) continue;
        var repaired = patchScene(P.scenes[item.i].S, edit.patch, item.state.layers);
        if (!repaired) continue;
        var alternative = withScene(P, item.i, repaired.S), nextScan = await scan(alternative, item.i, item.start, render, null, false);
        if (nextScan.blank > item.scan.blank || introduced(item.state, state(alternative, item.i, item.start, nextScan))) continue;
        var moment = Number.isFinite(edit.time) ? Math.max(item.start, Math.min(item.start + repaired.S.len - .01, edit.time)) : item.start + repaired.S.len * .76;
        var compareAt = Array.from(new Set([moment, item.start + repaired.S.len * .76].map(round)));
        var image = detail(P, item.i, compareAt, render, alternative, true);
        if (image) candidates.push({ i: item.i, reason: edit.reason.slice(0, 240), repaired: repaired, image: image });
      }
      if (!candidates.length) continue;
      tick('recheck', report.frames, total);
      var checked = await request([
        'Verify these proposed repairs against the rendered frames. BEFORE is the top row and AFTER is the bottom row, at the same times. Artwork repairs may show neighboring scenes in the outer columns for context. Keep a scene only if the after row visibly fixes the stated problem, the intended objects and label relationships read more clearly, and the edit preserves the art direction, legibility and motion into neighboring shots. If the problem was obscured copy, verify that the relevant words or values are visibly clear of competing strokes in the after frames. Prefer the original when there is no clear improvement. Reply JSON {"keep":[scene numbers]}.',
        'PROPOSED REPAIRS: ' + JSON.stringify(candidates.map(function (c) { return { scene: c.i + 1, reason: c.reason, kind: c.kind || 'patch' }; }))
      ].join('\n'), { images: candidates.map(function (c) { return c.image; }), label: 'recheck', max: 1200, temp: .2, timeout: 120000 });
      if (!checked || !Array.isArray(checked.keep)) throw new Error('The model did not confirm the visual repairs.');
      candidates.forEach(function (c) {
        if (!checked.keep.includes(c.i + 1)) return;
        P.scenes[c.i].S = c.repaired.S;
        report.applied.push({ scene: c.i + 1, layers: c.repaired.ids, reason: c.reason, kind: c.kind || 'patch' });
      });
    } catch (e) {
      report.errors.push(String(e.message || e).slice(0, 220));
      // An unavailable vision endpoint should not discard an already valid build.
      if (e.status === 400 || e.status === 401 || e.status === 402 || e.status === 404) canReview = false;
    }
  }
  return report;
}

function isolatedDrawing(S, layer) {
  return Object.assign({}, S, { els: [layer], boxes: {}, grain: 0, bgfx: 'none' });
}

/* Read the silhouettes of horizontal data bars, independently of the layer's description. */
function barRows(S, layer, time) {
  var size = sizeFor(S, 360, 450), cv = canvas(size[0], size[1]), scale = cv.width / S.cw;
  ME.paint(cv, isolatedDrawing(S, layer), time, { noTransition: true, n: 1 });
  var pixels = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  var bg = ME.hex(S.pal.bg).slice(1).match(/../g).map(function (value) { return parseInt(value, 16); });
  var bands = [], band = null;
  for (var y = 0; y < cv.height; y++) {
    var first = -1, best = [0, 0];
    for (var x = 0; x <= cv.width; x++) {
      var i = (y * cv.width + x) * 4;
      var ink = x < cv.width && bg.reduce(function (d, value, channel) { return d + Math.abs(value - pixels[i + channel]); }, 0) > 38;
      if (ink) { if (first < 0) first = x; }
      else if (first >= 0) {
        if (x - first > best[1] - best[0]) best = [first, x];
        first = -1;
      }
    }
    if (best[1] - best[0] >= cv.width * .075) {
      if (!band) { band = []; bands.push(band); }
      band.push({ y: y, x: best[0], end: best[1] });
    } else band = null;
  }
  var dx = Math.sin(time * .8) * 3, dy = Math.cos(time * .6) * 2;
  return bands.filter(function (rows) { return rows.length >= 2 && rows.length < cv.height * .09; }).map(function (rows) {
    var middle = rows[Math.floor(rows.length / 2)];
    return { x: middle.x / scale - dx, end: middle.end / scale - dx, y: middle.y / scale - dy, h: rows.length / scale };
  });
}

function chartEvidence(S, layers) {
  var amounts = layers.flatMap(function (layer) {
    if (layer.type !== 'text' || !layer.bounds || !layer.t || layer.motion === 'count') return [];
    var txt = layer.t.normalize('NFKC').replace(/[٠-٩۰-۹]/g, function (c) { return String(c.charCodeAt(0) & 15); })
      .replace(/[,٬](?=\d{3}(?!\d))/g, '').replace(/٫/g, '.').replace(/٪/g, '%');
    var percent = txt.match(/(\d+(?:\.\d+)?)\s*%/);
    var amount = percent || txt.match(/(\d+(?:\.\d+)?)\s*([BMK])\b/i);
    return amount ? [{ layer: layer, value: Number(amount[1]), unit: percent ? '%' : amount[2].toUpperCase() }] : [];
  });
  var result = [];
  if (amounts.length < 3) return result;
  S.els.filter(function (e) { return e.k === 'code'; }).forEach(function (layer) {
    var time = S.len * .8, bars = barRows(S, layer, time);
    if (bars.length < 3 || bars.length > 12) return;
    var left = bars.map(function (b) { return b.x; }), right = bars.map(function (b) { return b.end; });
    var spread = function (xs) { return Math.max.apply(null, xs) - Math.min.apply(null, xs); };
    if (Math.min(spread(left), spread(right)) > S.cw * .026) return;
    var longest = Math.max.apply(null, bars.map(function (b) { return b.end - b.x; }));
    ['%', 'B', 'M', 'K'].some(function (unit) {
      var labels = amounts.filter(function (entry) { return entry.unit === unit; }).sort(function (a, b) { return a.layer.bounds.y - b.layer.bounds.y; });
      if (labels.length !== bars.length) return false;
      var max = Math.max.apply(null, labels.map(function (entry) { return entry.value; }));
      if (!max || spread(labels.map(function (entry) { return entry.value; })) < max * .14) return false;
      var errors = bars.map(function (bar, i) { return Math.abs((bar.end - bar.x) / longest - labels[i].value / max); });
      if (Math.max.apply(null, errors) > .085 || errors.reduce(function (n, e) { return n + e; }, 0) / errors.length > .045) return false;
      var rows = labels.map(function (entry, i) {
        var b = entry.layer.bounds, bar = bars[i];
        var beside = b.x >= bar.end + 4 || b.x + b.w <= bar.x - 4;
        var next = labels[i + 1]?.layer.bounds;
        var height = beside || !next ? bar.h : Math.min(bar.h, Math.max(4, next.y - b.y - b.h - 10));
        var target = beside ? b.y + b.h / 2 : b.y + b.h + height / 2 + 5;
        var bad = beside ? Math.abs(bar.y - target) > Math.max(9, b.h * .6) :
          bar.y - bar.h / 2 < b.y + b.h - 2 || (next ? bar.y + bar.h / 2 > next.y - 2 : Math.abs(bar.y - target) > Math.max(15, b.h));
        return { label: entry.layer.t, value: entry.value, unit: unit, currentY: round(bar.y), markY: round(target),
          localY: round((target - layer.y) * 100 / layer.s), localHeight: round(height * 100 / layer.s), bad: bad };
      });
      result.push({ id: layer.id, name: layer.n, rows: rows, bad: rows.filter(function (r) { return r.bad; }).length });
      return true;
    });
  });
  return result;
}

function ringSegments(S, layer) {
  if (layer?.k !== 'code' || !/\.arc\s*\(/.test(layer.code)) return [];
  var ctx = canvas(96, 96).getContext('2d'), arc = ctx.arc, groups = [], turn = Math.PI * 2;
  ctx.arc = function (x, y, r, a, b, anticlockwise) {
    arc.apply(ctx, arguments);
    var span = (anticlockwise ? a - b : b - a) / turn;
    if (span < .035 || span > .75 || r < 10) return;
    var group = groups.find(function (g) { return Math.hypot(x - g.x, y - g.y) < 2 && Math.abs(r - g.r) < 2; });
    if (!group) { group = { x: x, y: y, r: r, arcs: [] }; groups.push(group); }
    group.arcs.push({ start: (a / turn % 1 + 1) % 1, span: span, colour: ctx.strokeStyle });
  };
  ctx.scale(96 / S.cw, 96 / S.cw);
  ME.frame(ctx, isolatedDrawing(S, layer), S.len * .8, { noTransition: true });
  var ring = groups.find(function (g) {
    var sum = g.arcs.reduce(function (n, entry) { return n + entry.span; }, 0);
    return g.arcs.length >= 3 && sum > .9 && sum <= 1.01;
  });
  return ring ? ring.arcs.sort(function (a, b) { return a.start - b.start; }) : [];
}

function verifiedRing(brief, S, layer) {
  var expected = Array.from(String(brief).matchAll(/(\d+(?:\.\d+)?)\s*%/g), function (m) { return +m[1] / 100; });
  if (expected.length < 3) return [];
  var arcs = ringSegments(S, layer), available = expected.slice();
  return arcs.every(function (arc) {
    var i = available.findIndex(function (value) { return Math.abs(value - arc.span) < .009; });
    if (i < 0) return false;
    available.splice(i, 1); return true;
  }) ? arcs : [];
}

function preservesMeasuredRing(brief, before, after, id) {
  var original = verifiedRing(brief, before, ME.findEl(before, id));
  if (!original.length) return true;
  var revised = ringSegments(after, ME.findEl(after, id));
  return original.length === revised.length && original.every(function (arc, i) {
    return Math.abs(arc.start - revised[i].start) < .015 && Math.abs(arc.span - revised[i].span) < .009 && arc.colour === revised[i].colour;
  });
}

function cutFrames(P, i, start) {
  var S = P.scenes[i].S, previous = P.scenes[i - 1]?.S;
  var w = Math.min(ME.txWindow(S), S.len * .35, previous ? previous.len * .35 : Infinity);
  if (!previous) return [start + w * .25, start + w * .72, start + w + .22];
  return [start - w - .12, start - w * .58, start - w * .18, start + w * .26, start + w + .18];
}

function compressedLabel(S, item) {
  var limit = Math.min(S.cw, S.ch) * .032;
  var thin = item.state.layers.filter(function (layer) {
    return layer.type === 'text' && layer.renderedSize > 0 && layer.renderedSize < Math.min(layer.s, limit) * .8 &&
      /(?:[$€£]\s*\d|\d+(?:\.\d+)?\s*(?:%|[BMK]\b))/i.test(layer.t);
  }).sort(function (a, b) { return a.renderedSize - b.renderedSize; })[0];
  if (!thin) return null;
  var layer = ME.findEl(S, thin.id), minimum = Math.min(layer.s, limit);
  var width = (thin.bounds.w - 12) * minimum / thin.renderedSize + 4;
  if (width > S.cw - 40) return null;
  var x = layer.al === 'r' ? Math.max(layer.x, 20 + width) : layer.al === 'c' ?
    Math.min(S.cw - 20 - width / 2, Math.max(layer.x, 20 + width / 2)) : Math.min(layer.x, S.cw - 20 - width);
  return { scene: item.i + 1, textSize: { id: layer.id, minimum: minimum },
    reason: 'The frame shrinks the numeric label “' + String(layer.t).replace(/\s+/g, ' ').slice(0, 100) + '” to ' + thin.renderedSize + ' px. It needs more room to stay readable.',
    patch: [{ id: layer.id, x: x, mw: Math.max(layer.mw || 0, Math.ceil(width)) }] };
}

/* Review the finished film at readable scale, then test any alternative against the actual cut. */
async function finish(P, render, request, tick, actions) {
  var report = { batches: 0, applied: [], unresolved: [], errors: [], followup: null }, start = 0;
  for (var offset = 0; offset < P.scenes.length; offset += BATCH) {
    var items = P.scenes.slice(offset, offset + BATCH).map(function (shot, j) {
      var i = offset + j, S = shot.S, at = start;
      start += S.len;
      var snapshot = state(P, i, at, {});
      var rings = S.els.flatMap(function (layer) {
        var arcs = verifiedRing(P.brief, S, layer);
        return arcs.length ? [{ id: layer.id, name: layer.n, measuredShares: arcs.map(function (arc) { return round(arc.span * 100); }) }] : [];
      });
      return { i: i, start: at, state: snapshot, cuts: cutFrames(P, i, at), charts: chartEvidence(S, snapshot.layers), rings: rings,
        held: [at + S.len * .54, at + S.len * .8] };
    });
    tick('finish', offset, P.scenes.length);
    var proposals = items.flatMap(function (item) {
      var measuredCharts = item.charts.filter(function (chart) { return chart.bad > 0; }).map(function (chart) {
        return { scene: item.i + 1, chart: chart, reason: 'The plotted bars do not align with their own labels.',
          art: { id: chart.id, direction: 'Keep the horizontal bars, values, order, colors and growth. Align every row to these measured label positions. localY is the required center of each bar in your drawing coordinates. Use localHeight for bar thickness. Include every row. Change the baseline length to reach all rows. Use these local y coordinates directly, without an additional y translation. ' + JSON.stringify(chart.rows) } };
      });
      var text = compressedLabel(P.scenes[item.i].S, item);
      return text ? measuredCharts.concat(text) : measuredCharts;
    });
    try {
      var images = items.map(function (item) { return detail(P, item.i, [item.held[1]], render, null, false, 440); });
      var cutSheet = items.map(function (item) { return detail(P, item.i, item.cuts, render, null, false, 150); });
      var reply = await request([
        'Review the finished motion graphic as a viewer. Judge it against the actual user brief. Look across the shots in order. First images are large held frames, one per scene. The next group shows five moments around each cut into the labeled scene (the opening has three). Read copy at the larger size. Check what a viewer can understand from the artwork without production notes.',
        'Find up to two material problems you can point to in the pixels, most consequential first. Check whether the film shows the product or action that explains the message, maintains the same example or facts across cuts, ends with the requested takeaway, and whether a transition actually carries a subject or visual cue into the next shot. An intermediate value during an intentional count-up is expected. Judge the settled number for accuracy. Look for unmotivated changes, disconnected ornament, temporary empty beats that break flow, near-identical transition movement, and label-to-mark mismatches. A deliberate full cover or abstract style can be appropriate. Keep distinctive work when it serves the brief. A minor detail is fine if the film reads.',
        'Return {"edits":[{"scene":2,"time":9.5,"reason":"specific visible problem","art":{"id":"existing code layer ID","direction":"specific drawing change"}}]}. Use art for one custom layer, redesign:"new composition and action" for a scene, cut:"specific change to the incoming custom transition" for a cut, or patch:[{"id":"layer ID","x":100,"y":200}] for position, contrast or timing. If a depicted object should match its appearance in another shot, include art.reference:{"scene":1,"id":"the reference drawing layer ID"}. Patch fields: x,y,s,w,h,mw,o,c,glow,at. If a value or CTA label sits across the edge of its own visible shape, keep the shape and patch the text with {"id":"text ID","within":"shape or graphic ID","align":"center"}. Confirm against the listed bounds whether a mark is actually near the frame edge before calling it clipped. Preserve requested words, supplied facts, palettes, style and custom transition concepts. Return edits:[] if the film reads clearly. Use measured chart evidence below. Verified ring shares exclude tiny gaps and already match the brief. Judge their labeling and presentation, and preserve their order, colours and arc lengths.',
        'BRIEF: ' + JSON.stringify(P.brief).slice(0, 14000),
        P.equalSplit ? 'WORKED EXAMPLE: ' + JSON.stringify(P.equalSplit) + '. Check that the same total and shares are visible throughout, including numbers drawn inside the illustrations.' : '',
        'SCENES: ' + JSON.stringify(items.map(function (item) {
          var shot = P.scenes[item.i], t = shot.S.tx;
          return { scene: item.i + 1, idea: shot.idea, start: item.start, transition: t?.desc || t?.name, layers: item.state.layers.map(function (e) {
            return { id: e.id, name: e.name, text: e.t, bounds: e.bounds, renderedSize: e.renderedSize, why: e.why, type: e.type };
          }), measuredCharts: item.charts.map(function (c) { return { name: c.name, misalignedRows: c.bad }; }), verifiedRings: item.rings };
        }))
      ].join('\n'), { images: images.concat(cutSheet), label: 'review', max: 2100, temp: .2, timeout: 150000 });
      if (!Array.isArray(reply?.edits)) throw new Error('The model did not return a film review.');
      report.batches++;
      proposals.push.apply(proposals, reply.edits.slice(0, 2));
    } catch (e) { report.errors.push(String(e.message || e).slice(0, 180)); }

    var attempted = new Set();
    for (var proposal of proposals) {
      var item = proposal && items.find(function (entry) { return entry.i + 1 === proposal.scene; });
      if (!item || typeof proposal.reason !== 'string' || !proposal.reason.trim()) continue;
      var i = item.i, S = P.scenes[i].S, reason = proposal.reason.slice(0, 240);
      if (attempted.has(i) || P.scenes[i].layout !== 'free') continue;
      var kind, result, ids = [], direction, reference, accepted = false;
      try {
        if (Array.isArray(proposal.patch) && proposal.patch.length) {
          kind = 'patch'; attempted.add(i);
          var patch = patchScene(S, proposal.patch, item.state.layers);
          if (patch && await verifyFilmRepair(P, item, proposal, patch.S, kind, render, request)) {
            result = patch.S; ids = patch.ids; accepted = true;
          }
        }
        if (!accepted && proposal.art && actions.redraw && typeof proposal.art.direction === 'string' && ME.findEl(S, proposal.art.id)?.k === 'code') {
          kind = 'artwork'; ids = [proposal.art.id]; direction = reason + ' ' + proposal.art.direction.slice(0, 5000);
          if (item.rings.some(function (ring) { return ring.id === ids[0]; })) direction += ' The original arc proportions match the brief. Preserve their angular positions, lengths, and colours exactly.';
          var proposedReference = proposal.art.reference;
          reference = proposedReference && items.find(function (entry) { return entry.i !== i && entry.i + 1 === proposedReference.scene && entry.state.layers.some(function (layer) { return layer.id === proposedReference.id && layer.type !== 'text'; }); });
          attempted.add(i); result = await actions.redraw(i, ids[0], direction, reference ? proposedReference : null);
        } else if (!accepted && actions.cut && typeof proposal.cut === 'string' && S.tx?.name === 'custom') {
          kind = 'transition'; attempted.add(i); result = await actions.cut(i, reason + ' ' + proposal.cut.slice(0, 1000));
        } else if (!accepted && actions.redesign && typeof proposal.redesign === 'string') {
          kind = 'redesign'; attempted.add(i); result = await actions.redesign(i, reason, proposal.redesign.slice(0, 1200));
          ids = result ? result.els.map(function (e) { return e.id; }) : [];
        }
        accepted = accepted || !!result && await verifyFilmRepair(P, item, proposal, result, kind, render, request, reference);
      } catch (e) { report.errors.push('Scene ' + (i + 1) + ': ' + String(e.message || e).slice(0, 180)); }
      if (!accepted && !report.followup && kind !== 'transition' && !proposal.chart) {
        report.followup = { scene: i + 1, applied: false };
        try {
          var further = await retryFilmIssue(P, item, proposal, render, request, tick, actions);
          if (further) { result = further.S; ids = further.ids; kind = further.kind; accepted = true; report.followup.applied = true; }
        } catch (e) { report.errors.push('Scene ' + (i + 1) + ' follow-up: ' + String(e.message || e).slice(0, 170)); }
      }
      if (accepted) {
        P.scenes[i].S = result;
        report.applied.push({ scene: i + 1, layers: ids, reason: reason, kind: kind });
        continue;
      }
      report.unresolved.push({ scene: i + 1, reason: reason, kind: kind });
    }
  }
  return report;
}

async function retryFilmIssue(P, item, proposal, render, request, tick, actions) {
  var i = item.i, S = P.scenes[i].S;
  var times = item.held.slice();
  if (Number.isFinite(proposal.time) && proposal.time >= item.start && proposal.time < item.start + S.len) times.unshift(proposal.time);
  tick('repair', i + 1, P.scenes.length);
  var draft = await request([
    'Resolve one flagged issue on this actual render. A previous correction failed verification. Read the visible pixels before deciding what to change. Use the measured scene coordinates to identify the cause. Prefer a placement, scale, timing, opacity, or contrast adjustment when one or more existing layers can resolve it. For a decoration crossing letters, reduce the decoration rather than crowding the words. For a caption inside a drawn holder, fit the text to the holder or move the pair together. If the visual cannot be fixed by moving its parts, give a specific new scene composition with room for the exact text and the existing look.',
    'If one decorative drawing crosses the text, return {"ornament":"existing layer ID"} to test a quieter version of that drawing. Use ornament only for an element that can be dimmed without losing a mark, label, explanatory illustration or required effect. Otherwise return {"patch":[{"id":"existing ID","x":0,"y":0}]} or {"redesign":"specific new placement and motion direction"}, or {} if no useful correction is visible. Allowed patch fields: x,y,s,w,h,mw,o,c,glow,at and optional within with align:"center" for one text layer in one holder. x is the anchor and y the baseline for text. Other positions use logical frame pixels. Maintain the brief, copy, figures and existing custom transition. Do not repeat the rejected solution.',
    'ISSUE: ' + proposal.reason.slice(0, 240),
    'PREVIOUS SUGGESTION: ' + JSON.stringify({ patch: proposal.patch, art: proposal.art, redesign: proposal.redesign }).slice(0, 1900),
    'BRIEF: ' + JSON.stringify(P.brief).slice(0, 14000),
    'LAYERS: ' + JSON.stringify({ size: [S.cw, S.ch], palette: S.pal, layers: item.state.layers })
  ].join('\n'), { images: [detail(P, i, times, render, null, false, 440)], label: 'review', max: 1600, temp: .15, timeout: 120000 });
  var candidate, kind, ornament = ME.findEl(S, draft?.ornament);
  var protectedChart = ornament && item.charts.concat(item.rings).some(function (chart) { return chart.id === ornament.id; });
  if (ornament && ornament.k !== 'text' && !protectedChart && (ornament.o ?? 1) > .2) {
    var colour = ME.mix(S.pal.bg, ME.tok(ornament.c, S.pal, S.pal.ac), .22);
    kind = 'patch'; candidate = patchScene(S, [{ id: ornament.id, o: .2, c: colour, glow: 0 }], item.state.layers);
  } else if (Array.isArray(draft?.patch) && draft.patch.length) {
    kind = 'patch'; candidate = patchScene(S, draft.patch, item.state.layers);
  } else if (typeof draft?.redesign === 'string' && draft.redesign.trim() && actions.redesign && !item.rings.length) {
    kind = 'redesign';
    var revised = await actions.redesign(i, proposal.reason.slice(0, 240), draft.redesign.slice(0, 1200));
    if (revised) candidate = { S: revised, ids: revised.els.map(function (e) { return e.id; }) };
  }
  if (!candidate || !await verifyFilmRepair(P, item, proposal, candidate.S, kind, render, request)) return null;
  return Object.assign(candidate, { kind: kind });
}

async function verifyFilmRepair(P, item, proposal, result, kind, render, request, reference) {
  var i = item.i, S = P.scenes[i].S, revised = withScene(P, i, result);
  var after = state(revised, i, item.start, {});
  if (result.len !== S.len || introduced(item.state, after)) return false;
  if (proposal.textSize) {
    var text = after.layers.find(function (layer) { return layer.id === proposal.textSize.id; });
    if (!(text?.renderedSize >= proposal.textSize.minimum * .95)) return false;
  }
  if (kind === 'redesign' && item.rings.length) return false;
  if (kind === 'artwork' && !preservesMeasuredRing(P.brief, S, result, proposal.art.id)) return false;
  var scans = await Promise.all([scan(P, i, item.start, render, null, false), scan(revised, i, item.start, render, null, false)]);
  if (scans[1].blank > scans[0].blank) return false;
  if (proposal.chart) {
    var corrected = chartEvidence(result, after.layers).find(function (chart) { return chart.id === proposal.chart.id; });
    if (!corrected || corrected.bad || corrected.rows.length !== proposal.chart.rows.length) return false;
  }
  var times = kind === 'transition' ? item.cuts : item.held.slice();
  if (Number.isFinite(proposal.time) && proposal.time >= item.start && proposal.time < item.start + S.len && kind !== 'transition') times.unshift(proposal.time);
  var swap = i % 2 === 0, pair = swap ? [revised, P] : [P, revised];
  var comparison = detail(pair[0], i, times, render, pair[1], true, kind === 'transition' ? 200 : 340, true);
  if (!comparison) return false;
  var images = [comparison];
  if (reference) images.push(detail(P, reference.i, [reference.held[1]], render, null, false, 440));
  var checked = await request([
    'Two versions of the same moment are shown in rows. Compare the actual rendered pixels. The top row is A, the bottom row is B. One may resolve the issue below. Choose A or B only if it clearly resolves that issue, preserves the requested words and data, and does not make the framing or handoff worse. For data, confirm that each label belongs to its own mark. For a cut, look for the depicted movement and its link across the cut. Return {"preferred":"A|B|tie","reason":"visible evidence"}.',
    reference ? 'The second image is a held frame of scene ' + (reference.i + 1) + '. Use that artwork to check continuity with both candidate versions.' : '',
    'ISSUE: ' + proposal.reason.slice(0, 240), 'SCENE: ' + JSON.stringify(P.scenes[i].idea),
    'BRIEF: ' + JSON.stringify(P.brief).slice(0, 14000)
  ].join('\n'), { images: images, label: 'recheck', max: 900, temp: .15, timeout: 120000 });
  return checked?.preferred === (swap ? 'A' : 'B');
}

g.MR = { review: review, finish: finish };
})(window);
