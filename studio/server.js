const http = require('http'), fs = require('fs'), path = require('path');
const narration = require('./narration');
const soundDesign = require('./sound-design');
const mp4Export = require('./mp4-export');
const mcp = require('./mcp-connection');
const studioArchive = require('./studio-archive');
try { fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n').forEach(l => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch {}
const KEY = process.env.DEEPSEEK_API_KEY, BASE = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''),
  MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-flash', PORT = +process.env.PORT || 3000;
/* Speed controls. Reasoning ("thinking") tokens are by far the biggest cost of a call, so each call says how much it needs:
   effort 'low' for composing a scene or writing a code snippet, 'medium' for planning the story. DEEPSEEK_REASONING_EFFORT overrides the
   default for calls that do not say; DEEPSEEK_COMPOSE_EFFORT overrides what low-effort calls send ('off' sends no effort parameter at all);
   DEEPSEEK_THINKING=off also sends thinking:{type:'disabled'} for providers that support it. */
const EFFORT_DEFAULT = process.env.DEEPSEEK_REASONING_EFFORT || 'medium', EFFORT_LOW = process.env.DEEPSEEK_COMPOSE_EFFORT || 'low', TOKEN_CAP = +process.env.MAX_TOKENS_CAP || 32000;
const STATS = {}; /* label -> {n, ms, tok, rtok, fail}  (GET /api/stats) */
function note(label, ms, usage, failed) { const k = label || 'other', a = STATS[k] || (STATS[k] = { n: 0, ms: 0, tok: 0, rtok: 0, fail: 0 }); a.n++; a.ms += ms; if (failed) a.fail++; if (usage) { a.tok += +usage.completion_tokens || 0; a.rtok += +(usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens) || 0; } console.log('[llm] ' + k.padEnd(10) + String(Math.round(ms / 100) / 10).padStart(6) + 's' + (usage ? '  out ' + (usage.completion_tokens || '?') + ' tok' + (usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens != null ? ' (reasoning ' + usage.completion_tokens_details.reasoning_tokens + ')' : '') : '') + (failed ? '  FAILED' : '')); }
const STATIC = { '/engine.js': 'application/javascript', '/app.js': 'application/javascript', '/project.js': 'application/javascript', '/review.js': 'application/javascript', '/fit.js': 'application/javascript', '/selftest.js': 'application/javascript', '/narration.js': 'application/javascript', '/mcp.js': 'application/javascript' };
const LOCAL_STUDIO_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; worker-src blob:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";

/* Pull one JSON object out of whatever the model sent: fenced, prefixed with prose, or with trailing text. */
function extractJSON(text) {
  let c = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(c); } catch {}
  const a = c.indexOf('{'), b = c.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(c.slice(a, b + 1)); } catch {} }
  throw new SyntaxError('Model did not return valid JSON');
}

async function once(prompt, opt) {
  opt = opt || {};
  const eff = opt.effort === 'low' ? EFFORT_LOW : (opt.effort === 'high' || opt.effort === 'medium' ? opt.effort : EFFORT_DEFAULT), t0 = Date.now();
  const input = opt.images ? [{ type: 'text', text: prompt }, ...opt.images.map(url => ({ type: 'image_url', image_url: { url } }))] : prompt;
  const body = { model: MODEL, stream: false, temperature: opt.temperature == null ? 0.9 : opt.temperature, max_tokens: opt.max_tokens || 1500, response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: 'You are a precise JSON API. Reply with a single valid JSON object only: no prose, no markdown fences.' }, { role: 'user', content: input }] };
  if (opt.images || process.env.DEEPSEEK_THINKING === 'off') body.thinking = { type: 'disabled' };
  else if (eff && eff !== 'off') body.reasoning_effort = eff;
  const post = () => fetch(BASE + '/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (opt.apiKey || KEY) }, body: JSON.stringify(body), signal: AbortSignal.timeout(opt.timeout || 240000) });
  let r, t, d;
  try {
    r = await post(); t = await r.text();
    /* a provider that does not know the effort / thinking parameters: drop them once and carry on */
    if (r.status === 400 && /reasoning_effort|thinking/i.test(t)) { delete body.reasoning_effort; delete body.thinking; r = await post(); t = await r.text(); }
    try { d = JSON.parse(t); } catch { const e = new Error('Bad response from API (' + r.status + ')'); e.status = r.status; throw e; }
    if (!r.ok) { const e = new Error((d.error && d.error.message) || 'API error ' + r.status); e.status = r.status; throw e; }
  } catch (e) { note(opt.label, Date.now() - t0, null, true); throw e; }
  const ch = d.choices && d.choices[0];
  const content = (ch && ch.message && ch.message.content) || '';
  try { const out = extractJSON(content); note(opt.label, Date.now() - t0, d.usage, false); return out; }
  catch (e) {
    note(opt.label, Date.now() - t0, d.usage, true);
    const finish = ch && ch.finish_reason;
    const error = new SyntaxError(finish === 'length' ? 'DeepSeek hit the output token limit before finishing its JSON' : !content.trim() ? 'DeepSeek returned empty JSON content' : e.message);
    error.code = finish === 'length' ? 'output_limit' : !content.trim() ? 'empty_output' : 'invalid_json';
    console.log('[llm] ' + (opt.label || 'other') + ' ' + error.code + ' finish=' + (finish || 'unknown') + ' content_chars=' + content.length);
    throw error;
  }
}
/* one automatic retry on rate limit, server error or timeout; invalid JSON is final (the caller has its own repair/fallback, so retrying a truncated reply only doubles the wait) */
async function llm(prompt, opt) {
  try { return await once(prompt, opt); }
  catch (e) { if (e instanceof SyntaxError) throw e; if (!e.status || e.status === 429 || e.status >= 500 || e.name === 'TimeoutError') return await once(prompt, opt); throw e; }
}
const send = (res, code, obj) => { if (res.headersSent) return res.end(); res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
/* read first, then write headers, so a missing file becomes a clean 404/500 instead of a crash */
function file(res, rel, type) { let b; try { b = fs.readFileSync(path.join(__dirname, 'public', rel)); } catch (e) { return send(res, e.code === 'ENOENT' ? 404 : 500, { error: e.code === 'ENOENT' ? 'Missing file: ' + rel : e.message }); } res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(b); }
async function handleRequest(req, res, chatModel, workerToken, archive, library) {
  try {
    const url = req.url.split('?')[0];
    if (chatModel) {
      const authenticated = req.headers.cookie?.split(/;\s*/).includes('motion_chat_worker=' + workerToken);
      if (req.headers.host !== '127.0.0.1:' + req.socket.localPort || !req.url.startsWith('/') || !authenticated) return send(res, 403, { error: 'Private chat renderer.' });
      if (url.startsWith('/api/mcp/')) return send(res, 404, { error: 'The chat supplies model responses for this job.' });
    }
    if ((chatModel || library) && (url === '/' || url === '/index.html' || url === '/library')) res.setHeader('Content-Security-Policy', LOCAL_STUDIO_CSP);
    if (archive && url.startsWith('/api/studio-capture/')) return await archive.handle(req, res, url, send);
    if (library) {
      if (!studioArchive.local(req)) return send(res, 403, { error: 'The Studio library is available on this computer.' });
      if (url.startsWith('/api/studio-library')) return await studioArchive.library(req, res, url, send);
      if (req.method === 'GET' && (url === '/' || url === '/library')) return file(res, 'studio-library.html', 'text/html; charset=utf-8');
      if (req.method === 'GET' && url === '/studio-library.js') return file(res, 'studio-library.js', 'application/javascript; charset=utf-8');
    }
    if (req.method === 'GET' && url === '/studio-archive.js') return file(res, 'studio-archive.js', 'application/javascript; charset=utf-8');
    if (req.method === 'GET' && url === '/studio-key.js') return file(res, 'studio-key.js', 'application/javascript; charset=utf-8');
    if (url.startsWith('/api/mcp/')) return await mcp.handle(req, res, url, send, extractJSON);
    const apiKey = library ? req.headers['x-motion-deepseek-key'] : undefined;
    if (apiKey && (typeof apiKey !== 'string' || apiKey.length > 512 || !/^[\x21-\x7e]+$/.test(apiKey))) {
      return send(res, 400, { error: 'Enter a valid DeepSeek API key in Studio.' });
    }
    const selectedModel = chatModel || (apiKey ? (prompt, options) => llm(prompt, { ...options, apiKey }) : mcp.modelFor(req, extractJSON, note));
    const generate = selectedModel || llm;
    if (url.startsWith('/api/mp4/')) return await mp4Export.handle(req, res, url, send, archive?.fingerprint);
    if (url === '/api/narration/plan' || url === '/api/narration/speech') return await narration.handle(req, res, url, send, generate);
    if (url === '/api/sound-design/plan' || url === '/api/sound-design/clip') return await soundDesign.handle(req, res, url, send, generate);
    if (req.method === 'GET' && url === '/api/health') return send(res, 200, chatModel ? { hasKey: false, model: 'Chat' } : { hasKey: !!KEY, model: MODEL });
    if (req.method === 'GET' && url === '/api/stats') return send(res, 200, Object.keys(STATS).reduce((o, k) => { const a = STATS[k]; o[k] = { calls: a.n, failed: a.fail, avg_s: Math.round(a.ms / Math.max(1, a.n) / 100) / 10, total_s: Math.round(a.ms / 100) / 10, out_tokens: a.tok, reasoning_tokens: a.rtok }; return o; }, {}));
    if (req.method === 'GET' && url === '/api/test') { if (!KEY && !selectedModel) return send(res, 200, { ok: false, error: 'No API key in .env' }); const t0 = Date.now(); try { const answer = await (selectedModel || once)('Reply {"ok":true}', { max_tokens: 400, timeout: 45000, effort: 'low', label: 'test' }); if (answer.ok !== true) throw new Error('The model did not return the expected JSON.'); send(res, 200, { ok: true, ms: Date.now() - t0 }); } catch (e) { send(res, 200, { ok: false, error: e.message }); } return; }
    if (req.method === 'POST' && (url === '/api/llm' || url === '/api/review')) {
      if (!KEY && !selectedModel) return send(res, 500, { error: library ? 'Enter your DeepSeek API key in Studio.' : 'No API key set on the server (.env).' });
      const visual = url === '/api/review', limit = visual ? 8000000 : 600000;
      req.setEncoding('utf8');
      let b = ''; for await (const c of req) { b += c; if (b.length > limit) return send(res, 413, { error: 'Too large' }); }
      let j; try { j = JSON.parse(b || '{}'); } catch { return send(res, 400, { error: 'Bad request body' }); }
      if (!j || typeof j !== 'object') return send(res, 400, { error: 'Bad request body' });
      const p = j.prompt; if (typeof p !== 'string' || !p || p.length > 100000) return send(res, 400, { error: 'The model request exceeds the 100,000-character prompt limit.' });
      const opt = { max_tokens: Math.max(200, Math.min(TOKEN_CAP, +j.max_tokens || 1500)), temperature: Math.max(0, Math.min(1.5, j.temperature == null ? 0.9 : +j.temperature)), effort: ['low', 'medium', 'high'].includes(j.effort) ? j.effort : undefined, label: typeof j.label === 'string' ? j.label.replace(/[^a-z0-9_-]/gi, '').slice(0, 12) : 'other', timeout: Math.max(5000, Math.min(240000, +j.timeout || 240000)) };
      if (visual) {
        if (!Array.isArray(j.images) || !j.images.length || j.images.length > 12 || j.images.some(url => typeof url !== 'string' || url.length > 1800000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(url))) {
          return send(res, 400, { error: 'Visual review needs 1–12 inline JPEGs within the review size limit.' });
        }
        opt.images = j.images;
        opt.label = opt.label === 'recheck' ? 'recheck' : 'review';
      }
      try { return send(res, 200, await generate(p, opt)); } catch (e) { return send(res, 502, { error: e.message, code: e.code, status: e.status }); }
    }
    if (req.method === 'GET' && (url === '/' || url === '/index.html')) return file(res, 'index.html', 'text/html; charset=utf-8');
    if (req.method === 'GET' && STATIC[url]) return file(res, url.slice(1), STATIC[url] + '; charset=utf-8');
    send(res, 404, { error: 'Not found' });
  } catch (e) { send(res, e.status || 500, { error: e.message }); }
}

function startMotionStudio({ port = PORT, host = process.env.MOTION_HOST, chatModel, workerToken, library = false } = {}) {
  if (chatModel && (host !== '127.0.0.1' || !workerToken)) throw new Error('The chat renderer requires a private loopback address and token.');
  if (library && host !== '127.0.0.1') throw new Error('The Studio library requires a loopback address.');
  const archive = chatModel && studioArchive.captureSession();
  const server = http.createServer((req, res) => handleRequest(req, res, chatModel, workerToken, archive, library));
  if (archive) server.once('close', archive.close);
  return server.listen(port, host);
}

module.exports = { startMotionStudio };
if (require.main === module) {
  const server = startMotionStudio();
  server.once('listening', () => console.log('Motion Studio on http://localhost:' + server.address().port + '  model=' + MODEL + '  base=' + BASE + '  key=' + (KEY ? 'set' : 'MISSING')));
}
