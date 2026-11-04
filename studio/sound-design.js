const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

let worker, current, queued = 0;
let tail = Promise.resolve();

function runtime() {
  const home = path.resolve(process.env.TINYAUDIO_HOME || path.join(__dirname, '.tinyaudio'));
  const python = process.env.TINYAUDIO_PYTHON || path.join(home, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const files = [python, path.join(home, 'source/cpu/tinyaudio_onnx.py'), ...['pipeline.json', 'text_encoder.onnx', 'meanflow_step.onnx', 'vae_decode.onnx', 'tokenizer/tokenizer.json'].map(name => path.join(home, 'weights', name))];
  return files.every(file => fs.existsSync(file)) ? { home, python } : null;
}

function startWorker(config) {
  const { DEEPSEEK_API_KEY, VOICESTUDIO_API_KEY, ...environment } = process.env;
  const child = spawn(config.python, ['-u', path.join(__dirname, 'tinyaudio-worker.py'), config.home], {
    cwd: config.home, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...environment, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', PYTHONIOENCODING: 'utf-8' }
  });
  worker = child;
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    if (worker !== child || !current) return;
    try {
      const response = JSON.parse(line);
      if (response.error) throw new Error(response.error);
      const wav = Buffer.from(response.wav, 'base64');
      if (wav.length <= 44 || wav.length > 1200000 || wav.toString('ascii', 0, 4) !== 'RIFF') throw new Error('TinyAudio returned an invalid WAV recording.');
      current.resolve(wav);
    } catch (error) { current.reject(error); }
  });
  const failed = () => {
    if (worker !== child) return;
    worker = null;
    current?.reject(new Error('The local TinyAudio process stopped. Retry to start it again.'));
  };
  child.on('error', failed);
  child.on('close', failed);
  child.stdin.on('error', failed);
  return child;
}

function synthesize(config, job, signal) {
  if (queued >= 16) return Promise.reject(new Error('TinyAudio is busy. Try again in a moment.'));
  queued++;
  const work = tail.then(() => {
    if (signal.aborted) throw new Error('Sound generation cancelled.');
    const child = worker || startWorker(config);
    let timer;
    return new Promise((resolve, reject) => {
      current = { resolve, reject };
      timer = setTimeout(() => {
        worker = null;
        child.kill();
        reject(new Error('TinyAudio took too long to generate the sound.'));
      }, 180000);
      child.stdin.write(JSON.stringify(job) + '\n');
    }).finally(() => { clearTimeout(timer); current = null; });
  }).finally(() => { queued--; });
  tail = work.catch(() => {});
  return work;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round = value => Math.round(value * 1000) / 1000;

function normalizePlan(plan, scenes, duration) {
  if (!Array.isArray(plan?.effects) || plan.effects.length > scenes.length || !Object.hasOwn(plan, 'bed')) throw new Error('The sound plan did not match the finished scenes.');
  const used = new Set();
  const effects = plan.effects.map(effect => {
    const scene = scenes[effect?.scene - 1];
    if (!scene || !Number.isInteger(effect.scene) || used.has(effect.scene) || !['transition', 'action'].includes(effect.anchor) ||
        !Number.isFinite(effect.offset) || !Number.isFinite(effect.seconds) || !Number.isFinite(effect.level)) {
      throw new Error('A sound cue did not fit its scene.');
    }
    used.add(effect.scene);
    const incoming = effect.anchor === 'transition' && scene.transition.window > 0;
    const min = incoming && effect.scene > 1 ? -scene.transition.window : 0;
    const max = incoming ? scene.transition.window : scene.length - .2;
    const offset = clamp(effect.offset, min, Math.max(min, max - .12));
    const at = round(clamp(scene.start + offset, 0, duration - .2));
    const seconds = round(clamp(effect.seconds, .2, Math.min(2.4, duration - at, scene.length - offset)));
    return { kind: 'effect', scene: effect.scene, at, seconds, level: clamp(effect.level, .08, .42), prompt: soundPrompt(effect.prompt) };
  }).sort((a, b) => a.at - b.at);
  // Keep separate action cues from covering each other at adjacent cuts.
  const cues = effects.map((effect, i) => ({ ...effect,
    seconds: round(Math.min(effect.seconds, (effects[i + 1]?.at ?? duration) - effect.at))
  })).filter(effect => effect.seconds >= .2);
  if (plan.bed !== null) {
    if (!Number.isFinite(plan.bed?.level)) throw new Error('The background sound level was missing.');
    cues.unshift({ kind: 'bed', at: 0, seconds: duration, level: clamp(plan.bed.level, .035, .16), prompt: soundPrompt(plan.bed.prompt) });
  }
  return { cues };
}

function soundPrompt(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 440) throw new Error('A TinyAudio cue needs a short description.');
  return value.trim();
}

async function planSounds(body, llm) {
  if (!Array.isArray(body.scenes) || !body.scenes.length || body.scenes.length > 80) throw new Error('Sound design needs the finished scenes.');
  let elapsed = 0;
  const scenes = body.scenes.map(scene => {
    if (!scene || !Number.isFinite(scene.length) || scene.length < .5 || scene.length > 35 || !Number.isFinite(scene.transition?.window)) throw new Error('Sound design needs valid scene timings.');
    const result = { ...scene, start: round(elapsed), transition: { ...scene.transition, window: clamp(scene.transition.window, 0, scene.length * .35) } };
    elapsed += scene.length;
    return result;
  });
  const duration = round(elapsed);
  const prompt = [
    'Design the final soundtrack for an already finished motion graphic. Use the original user brief and the actual scenes below. Visuals, transitions and timings are fixed.',
    'You are directing TinyAudio-MF, a text-to-audio model that generates sound from short English descriptions. Write each prompt as an audible, concrete sound with a material, action, texture and intensity. It cannot see the video. Do not send it visual directions, timing commands, script, dialogue or names without describing the sound.',
    'Choose only sound cues that serve the design. Use distinct effects that fit the mood, the object or reveal, and the motion at that exact moment. Leave intentional silence where it improves clarity. If the brief requests silence or no effects, honor it. At most one effect per scene. Prefer an isolated action with a clean beginning and decay, no background or speech in the effect.',
    'Optionally add one low, even instrumental or ambient texture if appropriate for the brief. Describe the instruments or texture and the mood. It must loop naturally from a short generated clip, with no singing, speech, strong downbeat or ending flourish. Use bed:null if a bed would distract, or if the brief excludes it. Voice-over is handled separately.',
    'Return {"effects":[{"scene":1,"anchor":"transition","offset":0,"seconds":0.9,"level":0.28,"prompt":"a soft paper flick with a short dry snap"}],"bed":null}. scene is one-based. offset is the start time in seconds relative to the scene start. For a transition, use the incoming transition window and a small negative offset only if the previous scene supplies that lead-in. For an on-screen action, use anchor:"action" and a nonnegative offset. Effect seconds should be 0.2–2.4. Level is a linear gain from 0.08–0.42. An optional bed is {"level":0.10,"prompt":"..."}. If silent, return effects:[] and bed:null.',
    'Original user brief: ' + JSON.stringify(String(body.brief || '').slice(0, 14000)),
    'Final timeline in seconds: ' + JSON.stringify(scenes)
  ].join('\n');
  if (prompt.length > 100000) throw new Error('The finished timeline is too large to plan sound.');
  let lastError;
  for (const max_tokens of [9000, 17000]) {
    try {
      const answer = await llm(prompt, { max_tokens, effort: 'low', temperature: .45, label: 'sound-design' });
      return normalizePlan(answer, scenes, duration);
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

async function handle(req, res, route, send, llm) {
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) || !local.test(req.headers.host || '') ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
    return send(res, 403, { error: 'TinyAudio is available from Motion Studio on this computer.' });
  }
  if (req.method !== 'POST' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Sound design requests require JSON.' });
  const config = runtime();
  if (!config) return send(res, 503, { error: 'The TinyAudio local runtime is unavailable.' });
  req.setEncoding('utf8');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 180000) return send(res, 413, { error: 'The sound-design request is too large.' });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'Invalid sound-design request.' }); }
  if (!body || typeof body !== 'object') return send(res, 400, { error: 'Invalid sound-design request.' });
  const connection = new AbortController();
  res.on('close', () => connection.abort());
  try {
    if (route.endsWith('/plan')) return send(res, 200, await planSounds(body, llm));
    if (!['effect', 'bed'].includes(body.kind) || !Number.isFinite(body.seconds) || !Number.isSafeInteger(body.seed)) return send(res, 400, { error: 'Invalid TinyAudio clip request.' });
    const job = { prompt: soundPrompt(body.prompt), kind: body.kind, seconds: clamp(body.seconds, .2, 2.4), seed: clamp(body.seed, 0, 4294967295) };
    const wav = await synthesize(config, job, connection.signal);
    if (connection.signal.aborted) return;
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length, 'Cache-Control': 'no-store' });
    res.end(wav);
  } catch (error) {
    if (!connection.signal.aborted) send(res, 502, { error: error.message });
  }
}

module.exports = { handle };
