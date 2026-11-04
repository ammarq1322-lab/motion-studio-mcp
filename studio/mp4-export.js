const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { pipeline } = require('node:stream/promises');

const jobs = new Map();
const fps = 30, rate = 48000, channels = 2;
const idleMs = 300000;

async function discard(job) {
  if (jobs.get(job.id) !== job) return;
  jobs.delete(job.id);
  clearTimeout(job.timer);
  if (job.child && job.child.exitCode === null && !job.child.killed) job.child.kill();
  if (job.upload) await job.upload.catch(() => {});
  if (job.closed) await job.closed;
  await Promise.all([job.audioFile, job.outputFile].map(file => fs.promises.unlink(file).catch(() => {})));
  await fs.promises.rmdir(job.directory).catch(() => {});
}

function touch(job) {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => { void discard(job); }, idleMs);
  job.timer.unref();
}

async function writeAudio(req, job, expected) {
  const file = await fs.promises.open(job.audioFile, 'wx');
  let count = 0;
  try {
    for await (const chunk of req) {
      count += chunk.length;
      if (count > expected) throw new Error('The audio track exceeded the video duration.');
      await file.writeFile(chunk);
    }
  } finally { await file.close(); }
  if (count !== expected) throw new Error('The audio track was incomplete.');
}

function startEncoder(job, withAudio) {
  const args = ['-hide_banner', '-loglevel', 'error', '-xerror', '-nostats', '-progress', 'pipe:1',
    '-filter_threads', '2', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${job.w}x${job.h}`,
    '-framerate', String(fps), '-i', 'pipe:0'];
  if (withAudio) args.push('-f', 's16le', '-ar', String(rate), '-ac', String(channels), '-i', job.audioFile);
  args.push('-map', '0:v:0');
  if (withAudio) args.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k');
  args.push('-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-c:v', 'libx264', '-threads:v', '4', '-preset', 'veryfast', '-crf', '17', '-colorspace', 'bt709',
    '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', '-f', 'mp4', job.outputFile);
  const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  job.child = child;
  child.stdin.on('error', () => {});
  child.stderr.setEncoding('utf8').on('data', chunk => { job.error = (job.error + chunk).slice(-1200); });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => { if (/^frame=\d+$/.test(line)) job.encoded = Number(line.slice(6)); });
  job.closed = new Promise(resolve => child.once('close', resolve));
  return new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', error => reject(new Error(error.code === 'ENOENT' ? 'FFmpeg is required for MP4 export.' : 'FFmpeg could not start.')));
  });
}

function integer(query, name) { return /^\d+$/.test(query.get(name) || '') ? Number(query.get(name)) : NaN; }

async function start(req, res, query, send) {
  const w = integer(query, 'w'), h = integer(query, 'h'), frames = integer(query, 'frames'), audio = query.get('audio');
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 160 || h < 160 || w > 7680 || h > 7680 ||
      !Number.isInteger(frames) || frames < 1 || frames > 80 * 30 * fps || !['0', '1'].includes(audio)) {
    return send(res, 400, { error: 'Invalid MP4 export settings.' });
  }
  if (jobs.size >= 2) return send(res, 409, { error: 'Two MP4 exports are already running. Try again when one finishes.' });
  const id = randomUUID(), directory = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-mp4-'));
  const job = { id, directory, w, h, frames, received: 0, encoded: 0, busy: true, error: '',
    audioFile: path.join(directory, 'audio.pcm'), outputFile: path.join(directory, 'video.mp4') };
  jobs.set(id, job);
  touch(job);
  res.on('close', () => { if (!res.writableFinished) void discard(job); });
  try {
    if (audio === '1') {
      job.upload = writeAudio(req, job, frames * rate / fps * channels * 2);
      await job.upload;
    }
    if (jobs.get(id) !== job) return;
    await startEncoder(job, audio === '1');
    if (jobs.get(id) !== job) { job.child.kill(); return; }
    job.busy = false;
    touch(job);
    return send(res, 200, { id });
  } catch (error) {
    await discard(job);
    if (!res.destroyed) return send(res, 500, { error: error.message });
  }
}

async function receiveFrames(req, res, job, query, send) {
  const from = integer(query, 'from'), count = integer(query, 'count');
  if (from !== job.received || !Number.isInteger(count) || count < 1 || count > 8 || from + count > job.frames) {
    return send(res, 400, { error: 'MP4 frames arrived out of order.' });
  }
  job.busy = true;
  touch(job);
  res.on('close', () => { if (!res.writableFinished) void discard(job); });
  try {
    const expected = count * job.w * job.h * 4;
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > expected) throw new Error('A frame batch exceeded the expected size.');
      await new Promise((resolve, reject) => job.child.stdin.write(chunk, error => error ? reject(error) : resolve()));
    }
    if (bytes !== expected) throw new Error('A video frame was incomplete.');
    job.received += count;
    job.busy = false;
    touch(job);
    return send(res, 200, { frames: job.received });
  } catch (error) {
    await discard(job);
    if (!res.destroyed) return send(res, 500, { error: job.error.trim() || error.message });
  }
}

async function finish(res, job, send, fingerprint) {
  if (job.received !== job.frames) return send(res, 409, { error: 'Some video frames are still missing.' });
  job.busy = true;
  touch(job);
  res.on('close', () => { if (!res.writableFinished) void discard(job); });
  try {
    job.child.stdin.end();
    const code = await job.closed;
    if (code !== 0) throw new Error(job.error.trim() || 'FFmpeg could not finish the MP4.');
    if (job.encoded !== job.frames) throw new Error(`MP4 export encoded ${job.encoded} of ${job.frames} frames.`);
    const { size } = await fs.promises.stat(job.outputFile);
    const headers = { 'Content-Type': 'video/mp4', 'Content-Length': size, 'Cache-Control': 'no-store' };
    if (fingerprint) {
      try { headers['X-Motion-Studio-Archive'] = await fingerprint(job.outputFile, size); }
      catch { headers['X-Motion-Studio-Archive'] = 'unavailable'; }
    }
    res.writeHead(200, headers);
    await pipeline(fs.createReadStream(job.outputFile), res);
  } catch (error) {
    if (!res.destroyed) send(res, 500, { error: error.message });
  } finally { await discard(job); }
}

async function handle(req, res, route, send, fingerprint) {
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) || !local.test(req.headers.host || '') ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
    return send(res, 403, { error: 'MP4 export is available from Motion Studio on this computer.' });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'MP4 export requires a POST request.' });
  const query = new URL(req.url, 'http://localhost').searchParams;
  if (route === '/api/mp4/start') return start(req, res, query, send);
  const job = jobs.get(query.get('id'));
  if (!job) return send(res, 404, { error: 'This MP4 export is no longer active.' });
  if (route === '/api/mp4/cancel') { await discard(job); return send(res, 200, { cancelled: true }); }
  if (job.busy) return send(res, 409, { error: 'The MP4 encoder is still processing the previous request.' });
  if (route === '/api/mp4/frames') return receiveFrames(req, res, job, query, send);
  if (route === '/api/mp4/finish') return finish(res, job, send, fingerprint);
  return send(res, 404, { error: 'Unknown MP4 export request.' });
}

module.exports = { handle };
