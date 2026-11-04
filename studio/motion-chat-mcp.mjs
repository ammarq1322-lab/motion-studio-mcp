import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { once, EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { chromium } from 'playwright-core';
import * as z from 'zod/v4';
import motionStudio from './server.js';

const stdio = process.argv.includes('--stdio');
const outputDir = resolve(process.env.MOTION_CHAT_OUTPUT || fileURLToPath(new URL('../library/', import.meta.url)));
const port = Number(process.env.MOTION_CHAT_PORT || 3113);
const id = z.uuid();
const jobs = new Map();
const staleMs = 60 * 60 * 1000;
const imageLimit = 12 * 1024 * 1024;
const imageMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'];
const highReasoningStages = new Set(['reconstruct', 'plan', 'layout', 'compose', 'tx', 'bg', 'review', 'recheck', 'redraw', 'redesign', 'studio-edit']);
const instructions = 'For a motion graphic, call motion_create with the user’s complete brief. Then answer every creative request yourself using motion_answer. Follow the returned stage prompt and inspect the attached frames when present. Continue until motion_next or motion_answer returns complete or failed. Show the finished MP4 in chat when the host can preview the saved file, and provide its download link otherwise. No API model is used by this workflow.';

function signalChange(job) { job.events.emit('change'); }

function setProgress(job, message) {
  if (job.progress === message) return;
  job.progress = message;
  job.progressAt = Date.now();
  signalChange(job);
}

function watchStalled(job) {
  if (job.controller.signal.aborted || job.pending.size) return;
  const limit = job.phase === 'starting' ? 60000 : job.phase === 'exporting' ? 210000 : 0;
  if (!limit || Date.now() - job.progressAt < limit) return;
  job.error = 'Motion Studio stopped making progress while ' + (job.progress || job.phase) + '.';
  job.phase = 'failed';
  signalChange(job);
  void stopJob(job, job.error);
}

function requestFromChat(job, prompt, options) {
  if (job.controller.signal.aborted) throw new Error('This motion graphic is closed.');
  if (job.pending.size >= 24) throw new Error('Too many simultaneous creative requests.');
  return new Promise((resolveAnswer, reject) => {
    const requestId = randomUUID();
    const stage = options.label === 'other' && job.phase === 'building' ? 'studio-edit' : options.label || 'creative';
    job.pending.set(requestId, { requestId, stage, prompt, options, resolveAnswer, reject });
    signalChange(job);
  });
}

async function stopJob(job, message) {
  job.controller.abort();
  for (const task of job.pending.values()) task.reject(new Error(message));
  job.pending.clear();
  job.worker?.close();
  job.worker?.closeAllConnections();
  await job.browser?.close().catch(() => {});
}

async function run(job, args) {
  const signal = job.controller.signal;
  const watchdog = setInterval(() => watchStalled(job), 5000);
  watchdog.unref();
  try {
    setProgress(job, 'Starting the private render server');
    const token = randomUUID();
    job.worker = motionStudio.startMotionStudio({ port: 0, host: '127.0.0.1', workerToken: token,
      chatModel: (prompt, options) => requestFromChat(job, prompt, options) });
    await once(job.worker, 'listening', { signal });
    const host = '127.0.0.1:' + job.worker.address().port;
    const origin = 'http://' + host;
    const executablePath = process.env.MOTION_CHROME_PATH;
    setProgress(job, 'Launching the local Chrome renderer');
    // Keep full-size frame uploads off the debugger connection. Other destinations
    // reach the loopback worker as proxy requests and are denied. Fonts load as usual.
    job.browser = await chromium.launch({ headless: true, chromiumSandbox: true,
      timeout: 45000,
      args: ['--proxy-server=' + origin,
        '--proxy-bypass-list=<-loopback>;' + origin + ';https://fonts.googleapis.com:443;https://fonts.gstatic.com:443',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
      ...(executablePath ? { executablePath } : { channel: 'chrome' }) });
    signal.throwIfAborted();
    setProgress(job, 'Loading Motion Studio in Chrome');
    const context = await job.browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' });
    await context.addCookies([{ name: 'motion_chat_worker', value: token, url: origin, httpOnly: true, sameSite: 'Strict' }]);
    const page = await context.newPage();
    await page.goto(origin);
    await page.waitForFunction(() => !!window.MS?.runProject);
    await page.exposeFunction('motionChatProgress', status => setProgress(job, String(status).replace(', keep this tab open', '').slice(0, 240)));
    await page.evaluate(() => {
      window.MotionMCP.label = () => 'Chat';
      let last = '';
      new MutationObserver(() => {
        const message = ['#pjxs', '#pjsound', '#steps li:last-child'].map(selector => document.querySelector(selector)?.textContent).find(Boolean);
        if (message && message !== last) { last = message; window.motionChatProgress(message); }
      }).observe(document.querySelector('main') || document.body, { childList: true, characterData: true, subtree: true });
    });
    job.phase = 'building';
    signalChange(job);
    const { images, files, ...options } = args;
    await page.evaluate(({ brief, seconds, width, height, drawingMode }) => {
      const put = (selector, value) => {
        const element = document.querySelector(selector);
        element.value = value;
        element.dispatchEvent(new Event('input', { bubbles: true }));
      };
      document.querySelector('[data-t=p]').click();
      put('#pdc', seconds);
      put('#pw', width);
      put('#ph', height);
      put('#pq', brief);
      document.querySelector('#pdraw').value = drawingMode;
    }, options);
    const attachments = [];
    for (const image of images || []) attachments.push({ name: image.name, mimeType: image.mimeType, buffer: Buffer.from(image.data, 'base64'), place: image.place });
    for (const file of files || []) attachments.push(await readChatFile(file, signal));
    if (attachments.length) {
      if (attachments.some(file => file.buffer.length > imageLimit)) throw new Error('Choose images under 12 MB each.');
      await page.locator('#project-assets input').setInputFiles(attachments.map(({ name, mimeType, buffer }) => ({ name, mimeType, buffer })));
      await page.waitForFunction(() => !document.querySelector('#project-assets button').disabled);
      const loaded = await page.locator('#project-assets .asset-row').count();
      if (loaded !== attachments.length) throw new Error('Some reference images did not load. Check their format and size.');
      const usage = page.locator('#project-assets .asset-row select');
      for (const [i, file] of attachments.entries()) if (file.place) await usage.nth(i).selectOption('place');
    }
    await page.evaluate(() => window.MS.runProject());
    const project = await page.evaluate(() => {
      const P = window.MS.state().P;
      if (!P) throw new Error(document.querySelector('#msg').textContent || 'Motion Studio did not build the project.');
      return { title: P.name, scenes: P.scenes.length, frameReview: P.review?.frames ?? null,
        reviewedFrames: P.review?.reviewedFrames ?? null, verifiedChanges: (P.review?.applied?.length || 0) + (P.review?.finish?.applied?.length || 0),
        finalStudioEdit: P.notes.find(note => note.startsWith('Final Studio edit changed ')), notes: P.notes.slice(-15) };
    });
    job.phase = 'exporting';
    job.project = project;
    setProgress(job, 'Preparing finalized scenes and audio for MP4 export');
    const downloaded = page.waitForEvent('download', { timeout: 0 });
    downloaded.catch(() => {});
    await page.locator('#pjexp').click();
    await page.waitForFunction(() => window.__lastExport || /^(Export failed:|Export cancelled\.)/.test(document.querySelector('#pjxs').textContent), null, { timeout: 0 });
    const { video, status } = await page.evaluate(() => ({ video: window.__lastExport, status: document.querySelector('#pjxs').textContent }));
    if (!video || video.type !== 'video/mp4') throw new Error(status || 'Motion Studio did not export an MP4.');
    setProgress(job, 'Saving the exported MP4 locally');
    const download = await downloaded;
    const dir = join(outputDir, job.id);
    await mkdir(dir, { recursive: true });
    const output = join(dir, 'motion.mp4');
    await download.saveAs(output);
    if ((await stat(output)).size !== video.size) throw new Error('The saved MP4 is incomplete.');
    signal.throwIfAborted();
    const result = { ...project, video, status, path: output, download: new URL('/video/' + job.id + '.mp4', downloadBase()).href };
    await writeFile(join(dir, 'result.tmp'), JSON.stringify(result), { flag: 'wx' });
    await rename(join(dir, 'result.tmp'), join(dir, 'result.json'));
    job.result = result;
    job.phase = 'complete';
  } catch (error) {
    if (job.phase !== 'cancelled' && !job.error) {
      job.error = String(error.message || error).slice(0, 1500);
      job.phase = 'failed';
    }
  } finally {
    clearInterval(watchdog);
    signalChange(job);
    await stopJob(job, 'The motion graphic job has ended.');
  }
}

function downloadBase() {
  return new URL(process.env.MOTION_CHAT_ASSET_ORIGIN || ('http://127.0.0.1:' + httpServer.address().port));
}

function result(data, content = []) {
  return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }, ...content] };
}

function completed(jobId, saved) {
  const download = new URL('/video/' + jobId + '.mp4', downloadBase()).href;
  return result({ job_id: jobId, state: 'complete', ...saved, download }, [
    { type: 'resource_link', uri: download, name: saved.video.name, mimeType: 'video/mp4' }
  ]);
}

async function existingResult(jobId) {
  try { return JSON.parse(await readFile(join(outputDir, jobId, 'result.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function next(jobId, waitMs) {
  const job = jobs.get(jobId);
  if (!job) {
    const saved = await existingResult(jobId);
    if (saved) return completed(jobId, saved);
    throw new Error('This motion graphic job was not found.');
  }
  job.accessed = Date.now();
  if (!job.pending.size && !['complete', 'failed', 'cancelled'].includes(job.phase) && waitMs) {
    await once(job.events, 'change', { signal: AbortSignal.timeout(waitMs) }).catch(error => {
      if (error.name !== 'AbortError') throw error;
    });
  }
  if (job.result) return completed(jobId, job.result);
  if (job.error) return result({ job_id: jobId, state: job.phase, error: job.error });
  const task = job.pending.values().next().value;
  if (!task) return result({ job_id: jobId, state: job.phase, progress: job.progress, action: 'Call motion_next again to continue this job.' });
  const images = (task.options.images || []).map(url => ({ type: 'image', mimeType: 'image/jpeg', data: url.split(',', 2)[1] }));
  const reasoning = highReasoningStages.has(task.stage) ? 'high' : task.options.effort;
  return result({ job_id: jobId, state: 'awaiting_chat', request_id: task.requestId, stage: task.stage,
    prompt: task.prompt, image_count: images.length, reasoning,
    action: 'Use the prompt and the attached images in order. Call motion_answer with the requested JSON object, encoded as a JSON string.' }, images);
}

const wait = z.number().int().min(0).default(6000).transform(ms => Math.min(ms, 10000));
const format = z.object({ job_id: id, wait_ms: wait });
const attachment = z.object({ name: z.string().min(1).max(180).regex(/^[^/\\\x00-\x1f]+$/),
  mimeType: z.enum(imageMimeTypes), data: z.string().max(imageLimit * 4 / 3).regex(/^[A-Za-z0-9+/]+={0,2}$/), place: z.boolean().optional() });
const chatFile = z.object({ download_url: z.string().max(8192), file_id: z.string().max(256), mime_type: z.string().max(100).optional(),
  file_name: z.string().max(255).optional(), place: z.boolean().optional() });

async function readChatFile(file, signal) {
  const url = URL.canParse(file.download_url) ? new URL(file.download_url) : null;
  if (!url || url.origin !== 'https://files.oaiusercontent.com' || url.username || url.password) throw new Error('Use an image attached directly in ChatGPT, or provide inline image data.');
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]) }).catch(() => null);
  if (!response?.ok || !response.body) throw new Error('The ChatGPT image could not be downloaded. Try attaching it again.');
  const headerType = response.headers.get('content-type')?.split(';')[0];
  const mimeType = imageMimeTypes.includes(headerType) ? headerType : file.mime_type;
  if (!imageMimeTypes.includes(mimeType) || Number(response.headers.get('content-length')) > imageLimit) {
    await response.body.cancel();
    throw new Error('Attach a supported image under 12 MB.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > imageLimit) throw new Error('Attach a supported image under 12 MB.');
    chunks.push(chunk);
  }
  const name = file.file_name?.replace(/[/\\\x00-\x1f]/g, '-').slice(0, 180) || 'reference.' + mimeType.split('/')[1].split('+')[0];
  return { name, mimeType, buffer: Buffer.concat(chunks, size), place: file.place };
}

function makeServer() {
  const server = new McpServer({ name: 'motion-studio-chat', title: 'Motion Studio', version: '1.0.0' }, { instructions });
  function tool(name, description, inputSchema, annotations, handler, metadata) {
    server.registerTool(name, { description, inputSchema, annotations, _meta: metadata }, async args => {
      try { return await handler(args); }
      catch (error) { return { isError: true, content: [{ type: 'text', text: String(error.message || error).slice(0, 1500) }] }; }
    });
  }
  tool('motion_create', 'Start a full motion graphic from the user’s brief. Motion Studio delegates every creative and vision request back to this chat. Use motion_answer and motion_next until a downloadable MP4 is ready.',
    z.object({ brief: z.string().min(3).max(16000), seconds: z.number().int().min(3).max(600).default(30),
      width: z.number().int().min(160).max(7680).default(1080), height: z.number().int().min(160).max(7680).default(1350),
      drawingMode: z.enum(['scene', 'workers', 'workers-high']).default('workers-high'), images: z.array(attachment).max(6).optional(), files: z.array(chatFile).max(6).optional() }),
    { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, async args => {
      if ((args.images?.length || 0) + (args.files?.length || 0) > 6) throw new Error('Attach up to six reference images.');
      if ([...jobs.values()].filter(job => !job.controller.signal.aborted).length >= 2) throw new Error('Two motion graphics are already running. Finish or cancel one first.');
      const job = { id: randomUUID(), phase: 'starting', accessed: Date.now(), controller: new AbortController(),
        events: new EventEmitter(), pending: new Map(), answers: new Map() };
      jobs.set(job.id, job);
      void run(job, args);
      return next(job.id, 6000);
    }, { 'openai/fileParams': ['files'] });
  tool('motion_next', 'Resume a Motion Studio job. Returns the next creative prompt and any rendered images, the current render status, or the completed MP4.', format,
    { readOnlyHint: true, openWorldHint: false }, args => next(args.job_id, args.wait_ms));
  tool('motion_answer', 'Supply this chat’s answer to a pending Motion Studio prompt. Pass only the exact requested JSON object as a string. The next prompt or MP4 is returned.',
    format.extend({ request_id: id, answer_json: z.string().min(2).max(700000) }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }, args => {
      const job = jobs.get(args.job_id);
      if (!job) throw new Error('This motion graphic job was not found.');
      const hash = createHash('sha256').update(args.answer_json).digest('hex');
      if (job.answers.get(args.request_id) === hash) return next(job.id, args.wait_ms);
      const task = job.pending.get(args.request_id);
      if (!task) throw new Error('That creative request is no longer pending. Use motion_next.');
      let answer;
      try { answer = JSON.parse(args.answer_json); } catch { throw new Error('The answer must be valid JSON. The request is still pending.'); }
      if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw new Error('The answer must be a JSON object.');
      job.pending.delete(task.requestId);
      job.answers.set(task.requestId, hash);
      job.progressAt = Date.now();
      task.resolveAnswer(answer);
      return next(job.id, args.wait_ms);
    });
  tool('motion_cancel', 'Cancel a running motion graphic job and release the renderer.', z.object({ job_id: id }),
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }, async ({ job_id }) => {
      const job = jobs.get(job_id);
      if (!job) throw new Error('This motion graphic job was not found.');
      if (!job.controller.signal.aborted && !job.result) {
        job.phase = 'cancelled';
        job.error = 'Motion graphic cancelled.';
        signalChange(job);
        await stopJob(job, job.error);
      }
      return next(job_id, 0);
    });
  return server;
}

async function videoRequest(req, res, jobId) {
  const saved = await existingResult(jobId);
  if (!saved) return res.writeHead(404).end();
  const file = join(outputDir, jobId, 'motion.mp4');
  const { size } = await stat(file);
  let start = 0, end = size - 1;
  const headers = { 'Content-Type': 'video/mp4', 'Content-Disposition': 'inline; filename="' + saved.video.name.replace(/[^a-zA-Z0-9.-]/g, '-') + '"',
    'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!match || (!match[1] && !match[2])) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
    if (match[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else start = Math.max(0, size - Number(match[2]));
    if (start > end || start >= size) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  }
  res.writeHead(req.headers.range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(file, { start, end });
  res.once('close', () => stream.destroy());
  stream.once('error', () => res.destroy());
  stream.pipe(res);
}

const mcp = toNodeHandler(createMcpHandler(makeServer));
const httpServer = createServer(async (req, res) => {
  const host = req.headers.host || '';
  const origin = req.headers.origin;
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host) || (origin && origin !== 'http://' + host)) return res.writeHead(403).end();
  const route = req.url?.split('?')[0];
  const match = /^\/video\/([0-9a-f-]{36})\.mp4$/.exec(route);
  try {
    if (match && id.safeParse(match[1]).success && ['GET', 'HEAD'].includes(req.method)) return await videoRequest(req, res, match[1]);
    if (!stdio && route === '/mcp') return await mcp(req, res);
    return res.writeHead(404).end();
  } catch (error) {
    if (!res.headersSent) res.writeHead(error.code === 'ENOENT' ? 404 : 500);
    res.end();
  }
});

await once(httpServer.listen(stdio ? 0 : port, '127.0.0.1'), 'listening');
if (stdio) await makeServer().connect(new StdioServerTransport());
else console.error('Motion Studio chat MCP at http://127.0.0.1:' + httpServer.address().port + '/mcp');

setInterval(() => {
  for (const [jobId, job] of jobs) {
    if (Date.now() - job.accessed < staleMs) continue;
    jobs.delete(jobId);
    void stopJob(job, 'Motion graphic job expired after an hour without a chat request.');
  }
}, 60000).unref();

async function shutdown() {
  httpServer.close();
  await Promise.allSettled([...jobs.values()].map(job => stopJob(job, 'Motion Studio chat server stopped.')));
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
if (stdio) process.stdin.once('end', shutdown);
