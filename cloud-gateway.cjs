const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { timingSafeEqual } = require('node:crypto');

function gateway(config) {
  function equal(value) {
    const input = Buffer.from(value || '');
    const expected = Buffer.from(config.access);
    return input.length === expected.length && timingSafeEqual(input, expected);
  }
  function reply(res, status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  }
  const server = http.createServer((req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return reply(res, 400, { error: 'Invalid URL.' }); }
    const publicOrigin = config.origin;
    if (req.headers.origin && req.headers.origin !== publicOrigin &&
        req.headers.origin !== 'http://127.0.0.1:' + config.gatewayPort) return reply(res, 403, { error: 'Invalid origin.' });
    if (url.pathname.startsWith('/open/')) {
      if (!['GET', 'HEAD'].includes(req.method) || !equal(url.pathname.slice(6))) return reply(res, 404, { error: 'Not found.' });
      res.writeHead(303, { Location: '/library', 'Set-Cookie': 'motion_cloud=' + config.access + '; Path=/; Secure; HttpOnly; SameSite=Lax' });
      return res.end();
    }
    const mcpRoute = url.pathname.startsWith('/mcp/');
    const cookie = req.headers.cookie?.split(/;\s*/).find(value => value.startsWith('motion_cloud='))?.slice(13);
    const authorization = req.headers.authorization?.replace(/^Bearer /i, '');
    const videoRoute = /^\/video\/[a-f0-9-]{36}\.mp4$/.test(url.pathname) && ['GET', 'HEAD'].includes(req.method);
    if (!(mcpRoute ? equal(url.pathname.slice(5)) : equal(cookie) || equal(authorization) || videoRoute)) {
      return reply(res, 401, { error: 'Open your private Motion Studio library link.' });
    }
    if (url.pathname.startsWith('/api/mcp/')) return reply(res, 404, { error: 'Not found.' });
    const port = mcpRoute || videoRoute ? config.mcpPort : config.libraryPort;
    const headers = { ...req.headers, host: '127.0.0.1:' + port };
    delete headers.authorization;
    delete headers.cookie;
    for (const name of Object.keys(headers)) if (name.startsWith('cf-') || name.startsWith('x-forwarded-')) delete headers[name];
    if (headers.origin) headers.origin = 'http://' + headers.host;
    delete headers['sec-fetch-site'];
    if (mcpRoute) {
      if (req.method === 'GET' || req.method === 'DELETE') return reply(res, 405, { error: 'Use MCP HTTP POST.' });
      headers.accept = 'application/json, text/event-stream';
    }
    const upstream = http.request({ hostname: '127.0.0.1', port, path: mcpRoute ? '/mcp' : req.url, method: req.method, headers }, incoming => {
      const forwarded = { ...incoming.headers, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
      delete forwarded.connection;
      delete forwarded['transfer-encoding'];
      if (mcpRoute && incoming.headers['content-type']?.startsWith('text/event-stream')) {
        // Quick Tunnels require a single HTTP response. These tools finish each call with one JSON-RPC result.
        let content = '', size = 0;
        incoming.setEncoding('utf8');
        incoming.on('data', chunk => {
          size += Buffer.byteLength(chunk);
          if (size > 40 * 1024 * 1024) incoming.destroy(new Error('MCP response is too large.'));
          else content += chunk;
        });
        incoming.on('end', () => {
          const messages = content.split(/\r?\n\r?\n/).flatMap(event => {
            const data = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
            try { return [JSON.parse(data)]; } catch { return []; }
          });
          const result = messages.findLast(message => Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'));
          if (!result) return reply(res, 502, { error: 'The MCP response was incomplete.' });
          reply(res, incoming.statusCode, result);
        });
      } else {
        res.writeHead(incoming.statusCode, forwarded);
        incoming.pipe(res);
      }
      incoming.on('error', () => { if (!res.headersSent) reply(res, 502, { error: 'The local service disconnected.' }); else res.destroy(); });
    });
    upstream.on('error', () => { if (!res.headersSent) reply(res, 503, { error: 'Motion Studio is starting. Try again shortly.' }); else res.destroy(); });
    req.once('aborted', () => upstream.destroy());
    res.once('close', () => { if (!res.writableFinished) upstream.destroy(); });
    req.pipe(upstream);
  });
  return server;
}
module.exports = { gateway };
