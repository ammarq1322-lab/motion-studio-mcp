const { createReadStream, createWriteStream } = require('node:fs');
const fs = require('node:fs/promises');
const { createHash, randomUUID } = require('node:crypto');
const { join, resolve } = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const jsonLimit = 96 * 1024 * 1024;
const stemLimit = 96 * 1024 * 1024;
const hashes = new Map(), edits = new Set();
const exportsRoot = () => resolve(process.env.MOTION_CHAT_OUTPUT || join(__dirname, '..', 'library'));
const bundlesRoot = () => join(exportsRoot(), '.studio-projects');
const problem = (status, message) => Object.assign(new Error(message), { status });
const isInteger = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const finite = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const audioFile = index => `audio-${index}.f32`;
const draftFile = id => join(bundlesRoot(), `draft-${id}.json`);

async function readJSON(file) { return JSON.parse(await fs.readFile(file, 'utf8')); }
async function optionalJSON(file) {
  try { return await readJSON(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

async function hashVideo(file, size) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return { key: hash.digest('hex'), size };
}

async function videoFingerprint(file, stat) {
  const stamp = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  if (hashes.get(file)?.stamp === stamp) return hashes.get(file).key;
  const key = hashVideo(file, stat.size).then(result => result.key);
  hashes.set(file, { stamp, key });
  try { return await key; }
  catch (error) { if (hashes.get(file)?.key === key) hashes.delete(file); throw error; }
}

async function jsonBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw problem(415, 'Expected project JSON.');
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > jsonLimit) throw problem(413, 'This project is too large to save.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks, total)); }
  catch { throw problem(400, 'Invalid project data.'); }
}

function validate(project, clips, sources) {
  if (!project || typeof project.name !== 'string' || !isInteger(project.ow, 160, 7680) || !isInteger(project.oh, 160, 7680) ||
    !Array.isArray(project.scenes) || !isInteger(project.scenes.length, 1, 80) || project.scenes.some(shot =>
      !shot?.S?.pal || !Array.isArray(shot.S.els) || !finite(shot.S.len, 0.5, 35))) {
    throw problem(400, 'The saved project has invalid scenes or dimensions.');
  }
  if (!Array.isArray(sources) || sources.length > 96 || sources.some(source => !source ||
    !isInteger(source.channels, 1, 8) || !isInteger(source.rate, 8000, 192000) || !isInteger(source.frames, 1, 24000000) ||
    source.frames * source.channels * 4 > stemLimit)) throw problem(400, 'The saved audio sources are invalid.');
  if (!Array.isArray(clips) || clips.length > 1500 || clips.some(clip => {
    if (!clip || !isInteger(clip.source, 0, sources.length - 1) || !['narration', 'effect', 'bed'].includes(clip.kind)) return true;
    const source = sources[clip.source];
    return !finite(clip.at, 0, 3000) || !finite(clip.offset, 0, source.frames / source.rate) ||
      !finite(clip.duration, 0.001, source.frames / source.rate + 0.001 - clip.offset) ||
      !finite(clip.rate, 0.25, 4) || !finite(clip.level, 0, 2) || !finite(clip.fadeIn, 0, 600) || !finite(clip.fadeOut, 0, 600);
  })) throw problem(400, 'One of the saved audio clips has invalid timing or volume.');
}

function captureSession() {
  const captures = new Map();
  async function fingerprint(file, size) {
    const { key } = await hashVideo(file, size);
    captures.set(key, { size });
    return key;
  }
  async function cleanup(entry) {
    const dir = await entry.directory;
    if (!dir) return;
    const files = await fs.readdir(dir).catch(() => []);
    await Promise.allSettled(files.map(name => fs.unlink(join(dir, name))));
    await fs.rmdir(dir).catch(() => {});
  }
  async function prepare() {
    await fs.mkdir(bundlesRoot(), { recursive: true });
    return fs.mkdtemp(join(bundlesRoot(), '.capture-'));
  }
  async function handle(req, res, url, send) {
    const match = /^\/api\/studio-capture\/([a-f0-9]{64})(?:\/audio\/(\d{1,2}))?$/.exec(url);
    const entry = match && captures.get(match[1]);
    if (!entry) throw problem(404, 'The original video export is unavailable.');
    const key = match[1];
    if (req.method === 'DELETE' && match[2] === undefined) {
      captures.delete(key);
      await cleanup(entry);
      return send(res, 200, { cancelled: true });
    }
    if (req.method !== 'PUT') throw problem(405, 'Expected a project upload.');
    entry.directory ||= prepare();
    const dir = await entry.directory;
    if (match[2] !== undefined) {
      const index = Number(match[2]);
      if (!isInteger(index, 0, 95) || req.headers['content-type'] !== 'application/octet-stream') throw problem(400, 'Invalid audio upload.');
      let bytes = 0;
      const check = new Transform({ transform(chunk, encoding, done) {
        bytes += chunk.length;
        done(bytes > stemLimit ? problem(413, 'Audio source is too large.') : null, chunk);
      } });
      await pipeline(req, check, createWriteStream(join(dir, audioFile(index)), { flags: 'wx' }));
      return send(res, 200, { bytes });
    }
    const data = await jsonBody(req);
    const { project, clips, sources } = data || {};
    validate(project, clips, sources);
    for (const [index, source] of sources.entries()) {
      const file = await fs.stat(join(dir, audioFile(index)));
      if (file.size !== source.frames * source.channels * 4) throw problem(400, 'An audio source is incomplete.');
    }
    await fs.writeFile(join(dir, 'project.json'), JSON.stringify({ version: 1, key, videoBytes: entry.size, project, clips, sources }), { flag: 'wx' });
    try { await fs.rename(dir, join(bundlesRoot(), key)); }
    catch (error) {
      // Identical finished videos may be exported twice. Keep the first complete project.
      if (!await optionalJSON(join(bundlesRoot(), key, 'project.json'))) throw error;
      await cleanup(entry);
    }
    captures.delete(key);
    return send(res, 200, { saved: true });
  }
  return { fingerprint, handle, close: () => { for (const entry of captures.values()) void cleanup(entry).catch(() => {}); captures.clear(); } };
}

function local(req) {
  const host = req.headers.host || '';
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) && req.headers['sec-fetch-site'] !== 'cross-site' &&
    (!req.headers.origin || req.headers.origin === 'http://' + host);
}

async function exportInfo(id) {
  const folder = join(exportsRoot(), id), file = join(folder, 'motion.mp4');
  const metadata = await optionalJSON(join(folder, 'result.json'));
  if (!metadata || typeof metadata.title !== 'string') return null;
  const stat = await fs.stat(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (!stat?.isFile() || metadata.video?.size !== stat.size) return null;
  return { file, stat, metadata };
}

async function list() {
  const [entries, archives] = await Promise.all([exportsRoot(), bundlesRoot()].map(async root => {
    try { return await fs.readdir(root, { withFileTypes: true }); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
  }));
  const committed = new Set();
  for (const entry of archives) {
    if (!entry.isDirectory() || !digest.test(entry.name)) continue;
    const info = await fs.stat(join(bundlesRoot(), entry.name, 'project.json')).catch(() => null);
    if (info) committed.add(entry.name);
  }
  const jobs = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !uuid.test(entry.name)) continue;
    const item = await exportInfo(entry.name).catch(error => error instanceof SyntaxError ? null : Promise.reject(error));
    if (!item) continue;
    const editable = committed.size > 0 && committed.has(await videoFingerprint(item.file, item.stat));
    const { title, scenes, video } = item.metadata;
    jobs.push({ id: entry.name, title, scenes, video, completedAt: item.stat.mtime.toISOString(), editable });
  }
  return jobs.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
}

async function sendFile(req, res, file, type) {
  const stat = await fs.stat(file);
  let start = 0, end = stat.size - 1;
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (match?.[1]) { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])); }
    else if (match?.[2]) start = Math.max(0, stat.size - Number(match[2]));
    else start = stat.size;
    if (start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end();
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  }
  res.writeHead(req.headers.range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(file, { start, end }), res);
}

async function library(req, res, url, send) {
  if (!local(req)) throw problem(403, 'The Studio library is available on this computer.');
  if (url === '/api/studio-library' && req.method === 'GET') return send(res, 200, { jobs: await list() });
  const match = /^\/api\/studio-library\/([a-f0-9-]{36})\/(video|project|audio\/(\d{1,2}))$/.exec(url);
  if (!match || !uuid.test(match[1])) throw problem(404, 'That saved video was not found.');
  const [, id, action, index] = match;
  const item = await exportInfo(id);
  if (!item) throw problem(404, 'That saved video was not found.');
  if (action === 'video' && ['GET', 'HEAD'].includes(req.method)) return sendFile(req, res, item.file, 'video/mp4');
  const dir = join(bundlesRoot(), await videoFingerprint(item.file, item.stat));
  const bundle = await optionalJSON(join(dir, 'project.json'));
  if (!bundle) throw problem(404, 'This export only has its finished video.');
  if (index !== undefined && req.method === 'GET' && bundle.sources[Number(index)]) return sendFile(req, res, join(dir, audioFile(Number(index))), 'application/octet-stream');
  if (action === 'project' && req.method === 'GET') {
    const draft = await optionalJSON(draftFile(id));
    return send(res, 200, { ...bundle, ...draft, revision: draft?.revision || 0 });
  }
  if (action !== 'project' || req.method !== 'PUT') throw problem(405, 'Unsupported library request.');
  const data = await jsonBody(req);
  const { project, clips, revision } = data || {};
  validate(project, clips, bundle.sources);
  if (edits.has(id)) throw problem(409, 'A save is already running. Try again in a moment.');
  edits.add(id);
  const draft = draftFile(id), temp = `${draft}.${randomUUID()}.tmp`;
  try {
    const current = await optionalJSON(draft);
    if (revision !== (current?.revision || 0)) throw problem(409, 'This project changed in another tab. Reopen it before saving.');
    await fs.writeFile(temp, JSON.stringify({ project, clips, revision: revision + 1 }), { flag: 'wx' });
    await fs.rename(temp, draft);
    return send(res, 200, { revision: revision + 1 });
  } finally {
    edits.delete(id);
    await fs.unlink(temp).catch(() => {});
  }
}

module.exports = { captureSession, library, local };
