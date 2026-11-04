(function () {
'use strict';

var cache = new WeakMap(), soundCache = new WeakMap();

async function request(path, data) {
  var response = await fetch('/api/narration/' + path, {
    method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, MotionMCP.headers()), body: JSON.stringify(data)
  });
  if (!response.ok) {
    var error = await response.json().catch(function () { return {}; });
    throw new Error(error.error || 'The narration service returned ' + response.status + '.');
  }
  return response;
}

function describe(P) {
  return { brief: P.brief || P.name, scenes: P.scenes.map(function (shot) {
    var length = MP.sceneLen(shot), edge = Math.min(.25, length * .075);
    var copy = shot.S.els.filter(function (layer) { return layer.k === 'text' && layer.o !== 0; }).map(function (layer) { return String(layer.t || '').trim(); });
    return { length: length, seconds: +Math.max(.5, length - edge * 2).toFixed(2), copy: Array.from(new Set(copy.concat(shot.S.tx?.text || '', shot.S.tx?.text2 || '').filter(Boolean))) };
  }) };
}

function speechBounds(buffer) {
  var samples = buffer.getChannelData(0), peak = 0;
  for (var i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak < .001) throw new Error('VoiceStudio returned a silent clip.');
  var threshold = Math.max(.0005, peak * .015), first = 0, last = samples.length - 1;
  while (first < last && Math.abs(samples[first]) < threshold) first++;
  while (last > first && Math.abs(samples[last]) < threshold) last--;
  return [Math.max(0, first / buffer.sampleRate - .07), Math.min(buffer.duration, last / buffer.sampleRate + .09)];
}

async function generate(spec, update) {
  update('Writing narration for the finished scenes…');
  var plan = await (await request('plan', spec)).json();
  if (!plan.lines.some(Boolean)) return [];
  var decoder = new OfflineAudioContext(1, 1, 24000), clips = [], start = 0;
  for (var i = 0; i < spec.scenes.length; i++) {
    var len = spec.scenes[i].length, seconds = spec.scenes[i].seconds, line = plan.lines[i];
    if (line) {
      update('VoiceStudio is recording scene ' + (i + 1) + '/' + spec.scenes.length + '…');
      var wav = await (await request('speech', { line: line, seconds: seconds })).arrayBuffer();
      var buffer = await decoder.decodeAudioData(wav), bounds = speechBounds(buffer);
      var duration = bounds[1] - bounds[0], rate = Math.max(1, duration / seconds);
      if (rate > 1.12) throw new Error('VoiceStudio’s narration for scene ' + (i + 1) + ' exceeded its speaking window. Retry the export to regenerate it.');
      clips.push({ buffer: buffer, at: start + (len - seconds) / 2, offset: bounds[0], duration: duration, rate: rate });
    }
    start += len;
  }
  return clips;
}

function cached(caches, spec, signature, key, progress, build, retain) {
  var entry = caches.get(key);
  if (entry?.signature === signature) {
    if (retain) entry.retain = true;
    if (progress && entry.status) progress(entry.status);
    if (progress && !entry.complete) entry.listeners.add(progress);
    return entry.promise;
  }
  if (entry && !entry.retain) entry.controller.abort();
  entry = { signature: signature, status: '', listeners: new Set(progress ? [progress] : []), controller: new AbortController(), retain: retain };
  caches.set(key, entry);
  entry.promise = build(spec, function (status) {
    entry.status = status;
    entry.listeners.forEach(function (listener) { listener(status); });
  }, entry.controller.signal).then(function (clips) {
    entry.complete = true;
    entry.status = '';
    return clips;
  }).catch(function (error) {
    if (caches.get(key) === entry) caches.delete(key);
    throw error;
  }).finally(function () { entry.listeners.clear(); });
  return entry.promise;
}

function prepare(P, key, progress) {
  var spec = describe(P);
  return cached(cache, spec, MotionMCP.identity() + JSON.stringify(spec), key, progress, generate);
}

function describeSounds(P) {
  var motion = [];
  var scenes = P.scenes.map(function (shot, i) {
    var S = shot.S, length = MP.sceneLen(shot), previous = P.scenes[i - 1], tx = S.tx || {};
    motion.push([tx.code, S.bgcode, S.els.map(function (e) { return [e.code, e.ecode, e.lpcode, e.x, e.y, e.rot, e.sh, e.s]; })]);
    return {
      title: String(shot.name || '').slice(0, 100), idea: String(shot.idea || '').slice(0, 250), length: length,
      palette: S.pal && [S.pal.bg, S.pal.fg, S.pal.ac],
      transition: { name: tx.name || 'none', description: String(tx.desc || '').slice(0, 280),
        window: Math.min(ME.txWindow(S) || 0, length * .35, P.cutFlow && previous ? MP.sceneLen(previous) * .35 : Infinity) },
      objects: S.els.filter(function (e) { return e.o !== 0; }).slice(0, 18).map(function (e) {
        return { name: String(e.n || e.k).slice(0, 75), text: e.k === 'text' ? String(e.t || '').slice(0, 140) : undefined,
          entrance: e.en, motion: e.lp,
          begins: Math.round((.6 + (Number(e.at) || 0) * .5) * 10) / 10 };
      })
    };
  });
  var spec = { brief: P.brief || P.name, scenes: scenes };
  return { spec: spec, signature: JSON.stringify([spec, motion]) };
}

async function soundRequest(path, data, signal) {
  var response = await fetch('/api/sound-design/' + path, {
    method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, MotionMCP.headers()), body: JSON.stringify(data), signal: signal
  });
  if (!response.ok) {
    var error = await response.json().catch(function () { return {}; });
    throw new Error(error.error || 'TinyAudio returned ' + response.status + '.');
  }
  return response;
}

function loopBed(buffer, cue) {
  var clips = [], blend = Math.min(.45, buffer.duration / 5), start = 0;
  while (start < cue.seconds) {
    var duration = Math.min(buffer.duration, cue.seconds - start);
    clips.push({ kind: 'bed', buffer: buffer, at: start, offset: 0, duration: duration, rate: 1, level: cue.level,
      fadeIn: start ? blend : .35, fadeOut: start + duration >= cue.seconds ? .5 : blend });
    if (start + duration >= cue.seconds) break;
    start += duration - blend;
  }
  return clips;
}

async function generateSounds(spec, update, signal) {
  update(MotionMCP.label() + ' is planning sound for the finished video…');
  var plan = await (await soundRequest('plan', spec, signal)).json(), clips = [], failures = [];
  if (!plan.cues.length) return { clips: clips, failures: failures };
  var decoder = new OfflineAudioContext(1, 1, 44100);
  for (var i = 0; i < plan.cues.length; i++) {
    var cue = plan.cues[i];
    update('TinyAudio is generating sound ' + (i + 1) + '/' + plan.cues.length + '…');
    try {
      var response = await soundRequest('clip', Object.assign({}, cue, { seed: 11003 + i * 173 }), signal);
      var buffer = await decoder.decodeAudioData(await response.arrayBuffer());
      if (cue.kind === 'bed') clips.push.apply(clips, loopBed(buffer, cue));
      else clips.push({ kind: 'effect', buffer: buffer, at: cue.at, offset: 0,
        duration: Math.min(buffer.duration, cue.seconds), rate: 1, level: cue.level, fadeIn: .025, fadeOut: .10 });
    } catch (error) {
      if (signal.aborted) throw error;
      failures.push(cue.kind === 'bed' ? 'background sound' : 'scene ' + cue.scene);
      if (!clips.length && i === plan.cues.length - 1) throw error;
    }
  }
  return { clips: clips, failures: failures };
}

function prepareSounds(P, key, progress, retain) {
  var data = describeSounds(P);
  return cached(soundCache, data.spec, MotionMCP.identity() + data.signature, key, progress, generateSounds, retain);
}

function mix(narration, effects) {
  if (!narration.length) return effects;
  if (!effects.length) return narration;
  return narration.map(function (clip) { return Object.assign({}, clip, { level: .72 }); }).concat(effects.map(function (clip) {
    return Object.assign({}, clip, { level: Math.min(clip.level, clip.kind === 'bed' ? .075 : .23) });
  }));
}

function schedule(context, destination, clips, start) {
  clips.forEach(function (clip) {
    var source = context.createBufferSource(), gain = context.createGain();
    var on = start + clip.at, off = on + clip.duration / clip.rate;
    var fadeIn = Math.min(clip.fadeIn ?? .025, (off - on) / 2);
    var fadeOut = Math.min(clip.fadeOut ?? .025, (off - on) / 2);
    var level = clip.level ?? 1;
    gain.gain.setValueAtTime(0, on);
    gain.gain.linearRampToValueAtTime(level, on + fadeIn);
    gain.gain.setValueAtTime(level, off - fadeOut);
    gain.gain.linearRampToValueAtTime(0, off);
    source.buffer = clip.buffer;
    source.playbackRate.value = clip.rate;
    source.connect(gain).connect(destination);
    source.start(on, clip.offset, clip.duration);
  });
}

window.MN = { prepare: prepare, prepareSounds: prepareSounds, mix: mix, schedule: schedule };
})();
