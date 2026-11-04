const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { gateway } = require('./cloud-gateway.cjs');

const root = __dirname;
const run = path.join(root, 'run');
fs.mkdirSync(run, { recursive: true });
const configurationFile = path.join(run, 'connection.json');
let config = fs.existsSync(configurationFile) ? JSON.parse(fs.readFileSync(configurationFile, 'utf8')) : {
  access: randomBytes(32).toString('hex'), gatewayPort: 3124, libraryPort: 3125, mcpPort: 3123
};
const children = [];
let front;
const sanitized = { ...process.env };
for (const name of Object.keys(sanitized)) if (/KEY|TOKEN|SECRET|PASSWORD/.test(name)) delete sanitized[name];
delete sanitized.PORT;
delete sanitized.MOTION_CHAT_ASSET_ORIGIN;
const env = { ...sanitized, MOTION_CHAT_OUTPUT: path.join(root, 'library'), DEEPSEEK_API_KEY: '' };
const processes = {};
function save() {
  fs.writeFileSync(configurationFile, JSON.stringify(config, null, 2));
  fs.writeFileSync(path.join(run, 'processes.json'), JSON.stringify({ controller: process.pid, ...processes }, null, 2));
}
function launch(name, command, args, extras = {}) {
  const out = fs.openSync(path.join(run, name + '.stdout.log'), 'a');
  const err = fs.openSync(path.join(run, name + '.stderr.log'), 'a');
  const child = spawn(command, args, { cwd: path.join(root, 'studio'), windowsHide: true, env: { ...env, ...extras }, stdio: ['ignore', out, err] });
  fs.closeSync(out); fs.closeSync(err);
  children.push(child);
  processes[name] = child.pid;
  child.once('exit', (code, signal) => {
    console.error(name + ' stopped', code, signal);
    config.status = name + ' stopped';
    save();
  });
  save();
  return child;
}
async function ready(port) {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Service on port ' + port + ' did not start.');
}
async function main() {
  config.status = 'starting';
  save();
  front = gateway(config);
  front.listen(config.gatewayPort, '127.0.0.1');
  await once(front, 'listening');
  launch('library', process.execPath, ['studio-library-server.js'], { MOTION_STUDIO_LIBRARY_PORT: String(config.libraryPort) });
  await ready(config.libraryPort);
  const tunnelLog = path.join(run, 'tunnel.stderr.log');
  fs.writeFileSync(tunnelLog, '');
  const tunnel = launch('tunnel', process.env.CLOUDFLARED_PATH || 'cloudflared',
    ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + config.gatewayPort, '--protocol', 'http2']);
  let origin;
  for (let i = 0; i < 120; i++) {
    const match = fs.readFileSync(tunnelLog, 'utf8').match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (match) { origin = match[0]; break; }
    if (tunnel.exitCode !== null) throw new Error('Cloudflare Tunnel stopped. Check run/tunnel.stderr.log.');
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!origin) throw new Error('Cloudflare did not return a URL.');
  config.origin = origin;
  config.libraryUrl = origin + '/open/' + config.access;
  config.mcpUrl = origin + '/mcp/' + config.access;
  save();
  launch('mcp', process.execPath, ['motion-chat-mcp.mjs'], { MOTION_CHAT_PORT: String(config.mcpPort), MOTION_CHAT_ASSET_ORIGIN: origin });
  config.status = 'running';
  save();
  console.log('Motion Studio Cloudflare copy is running.');
}
process.on('SIGTERM', () => { children.forEach(child => child.kill()); process.exit(0); });
process.on('SIGINT', () => { children.forEach(child => child.kill()); process.exit(0); });
main().catch(error => { console.error(error.message); config.status = 'failed'; save(); front?.close(); children.forEach(child => child.kill()); process.exitCode = 1; });
