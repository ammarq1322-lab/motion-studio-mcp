const speechPath = '/v1/audio/speech';
const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function endpoint() {
  const base = new URL(process.env.VOICESTUDIO_URL || 'http://127.0.0.1:3900');
  if (base.protocol !== 'http:' || !loopback.test(base.host) || base.username || base.password) {
    throw new Error('VoiceStudio must use a local address on this computer.');
  }
  return base;
}

async function handle(req, res, route, send, llm) {
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      !loopback.test(req.headers.host || '') ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
    return send(res, 403, { error: 'Narration is available from Motion Studio on this computer.' });
  }
  if (req.method !== 'POST' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    return send(res, 415, { error: 'Narration requests require JSON.' });
  }
  req.setEncoding('utf8');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200000) return send(res, 413, { error: 'The narration request is too large.' });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'Invalid narration request.' }); }
  if (!body || typeof body !== 'object') return send(res, 400, { error: 'Invalid narration request.' });

  const base = endpoint();
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.VOICESTUDIO_API_KEY) headers.Authorization = 'Bearer ' + process.env.VOICESTUDIO_API_KEY;
  const connection = new AbortController();
  res.on('close', () => connection.abort());
  const localFetch = async (path, options, timeout) => fetch(new URL(path, base), {
    ...options, headers, redirect: 'error', signal: AbortSignal.any([connection.signal, AbortSignal.timeout(timeout)])
  });

  if (route === '/api/narration/plan') {
    const scenes = body.scenes;
    if (!Array.isArray(scenes) || !scenes.length || scenes.length > 80 || scenes.some(scene =>
      !scene || !Number.isFinite(scene.seconds) || scene.seconds <= 0 || scene.seconds > 35 ||
      !Array.isArray(scene.copy) || scene.copy.some(text => typeof text !== 'string'))) {
      return send(res, 400, { error: 'Narration needs the finished scenes and their durations.' });
    }
    try {
      const discovery = await localFetch('/.well-known/voicestudio-speech', {}, 5000);
      if (!discovery.ok || (await discovery.json()).protocol !== 'voicestudio.speech.v1') throw new Error();
    } catch {
      return send(res, 503, { error: 'Open VoiceStudio and finish its local runtime setup to add narration.' });
    }
    const prompt = [
      'Write a continuous voice-over for this already finished motion graphic. Its scenes and timing are fixed.',
      'Return JSON {"lines":["spoken text for scene 1", "spoken text for scene 2"]}, with exactly one string per scene in order. Use an empty string for a deliberate pause or if the brief requests silence.',
      'Each line must fit comfortably within its own speaking window. Budget about four spoken syllables per second, including every digit or number word, with room to pause. Say fewer figures when the window is short. Keep the opening and close punchy.',
      'Write one short, complete spoken sentence with a verb for each nonempty line. Link the beats into a story suited to the brief. Skip headline fragments, colon labels, and category roll calls. Write words as they should be pronounced, including numbers, units and acronyms. Specify what a percentage measures. No timestamps, speaker names, sound directions, or markup.',
      'Use the requested narration language. Otherwise use the main language of the brief. For bilingual on-screen labels, say the idea once unless bilingual narration is requested.',
      'Use only facts supported by the finished screen copy and brief. Follow the latest on-screen wording when they differ. Work qualifiers such as forecast, estimated, or placeholder into the sentence naturally. Keep the displayed precision of any figure you say. If it would take too long, describe the relationship without reading that figure. The supplied text is reference material for the narration.',
      'Brief: ' + JSON.stringify(String(body.brief || '').slice(0, 12000)),
      'Scenes: ' + JSON.stringify(scenes)
    ].join('\n');
    if (prompt.length > 100000) return send(res, 413, { error: 'Too much scene copy to plan narration.' });
    try {
      const options = { max_tokens: Math.max(8000, scenes.length * 220), effort: 'low', temperature: .35, label: 'narration' };
      const script = async (settings) => {
        const plan = await llm(prompt, settings);
        if (!Array.isArray(plan?.lines) || plan.lines.length !== scenes.length ||
            plan.lines.some(line => typeof line !== 'string' || line.length > 1500)) {
          const error = new Error('The narration script did not match the finished scenes.');
          error.code = 'invalid_script';
          throw error;
        }
        return plan.lines.map(line => line.trim());
      };
      let lines;
      try { lines = await script(options); }
      catch (error) {
        if (!['output_limit', 'empty_output', 'invalid_json', 'invalid_script'].includes(error.code)) throw error;
        lines = await script({ ...options, max_tokens: Math.max(options.max_tokens, 16000), temperature: .2 });
      }
      return send(res, 200, { lines });
    } catch (error) {
      return send(res, 502, { error: error.message });
    }
  }

  const input = typeof body.line === 'string' ? body.line.trim() : '';
  if (!input || input.length > 1500 || !Number.isFinite(body.seconds) || body.seconds < .5 || body.seconds > 35) {
    return send(res, 400, { error: 'VoiceStudio needs a line of narration and its speaking window.' });
  }
  try {
    const speech = await localFetch(speechPath, {
      method: 'POST',
      body: JSON.stringify({
        model: process.env.VOICESTUDIO_MODEL || 'omnivoice',
        voice: process.env.VOICESTUDIO_VOICE || 'default',
        input, response_format: 'wav', duration: body.seconds, seed: 30871
      })
    }, 420000);
    if (!speech.ok) {
      const detail = await speech.json().catch(() => null);
      return send(res, 502, { error: 'VoiceStudio: ' + String(detail?.error?.message || 'speech generation returned ' + speech.status).slice(0, 300) });
    }
    const wav = Buffer.from(await speech.arrayBuffer());
    if (wav.length <= 44 || wav.length > 10000000 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
      return send(res, 502, { error: 'VoiceStudio did not return a usable WAV recording.' });
    }
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length, 'Cache-Control': 'no-store' });
    res.end(wav);
  } catch (error) {
    return send(res, 503, { error: error.name === 'TimeoutError' ? 'VoiceStudio took too long to render the narration.' : 'Could not reach the local VoiceStudio speech service.' });
  }
}

module.exports = { handle };
