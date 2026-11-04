const { randomUUID } = require('node:crypto');

const sessions = new Map();
const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const systemPrompt = 'You are a precise JSON API. Reply with a single valid JSON object only: no prose, no markdown fences.';
const lease = 2 * 60 * 60 * 1000;
const options = ['max_tokens', 'temperature', 'effort', 'label', 'timeout'];

function local(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && localHost.test(req.headers.host || '') &&
    (!req.headers.origin || req.headers.origin === 'http://' + req.headers.host) && req.headers['sec-fetch-site'] !== 'cross-site';
}

function problem(message, code = 'mcp_connection') { return Object.assign(new Error(message), { code }); }
function requested(req) { return 'x-motion-mcp' in req.headers || 'x-motion-mcp-tool' in req.headers; }
function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }

function session(id) {
  const item = sessions.get(id);
  if (!item) throw problem('Reconnect the MCP server before continuing.');
  item.used = Date.now();
  return item;
}

const sweep = setInterval(() => {
  for (const [id, entry] of sessions) {
    if (Date.now() - entry.used < lease || entry.active) continue;
    sessions.delete(id);
    void entry.client.close().catch(() => {});
  }
}, 60000);
sweep.unref();

function mode(tool) {
  const fields = tool.inputSchema?.properties || {};
  const required = tool.inputSchema?.required || [];
  const shape = fields.prompt?.type === 'string' ? 'prompt' : fields.messages?.type === 'array' ? 'messages' : null;
  if (!shape || required.some(name => ![shape, 'images', 'system', ...options].includes(name))) return null;
  return { shape, vision: shape === 'messages' || fields.images?.type === 'array' };
}

function argsFor(tool, prompt, opt) {
  const contract = mode(tool), fields = tool.inputSchema.properties;
  if (!contract) throw problem('This MCP tool does not accept a model prompt.', 'mcp_tool');
  if (opt.images?.length && !contract.vision) throw problem('The selected MCP model tool does not accept images for rendered-frame review.', 'mcp_vision');
  const args = {};
  if (contract.shape === 'messages') {
    const content = opt.images ? [{ type: 'text', text: prompt }, ...opt.images.map(url => ({ type: 'image_url', image_url: { url } }))] : prompt;
    args.messages = [{ role: 'system', content: systemPrompt }, { role: 'user', content }];
  } else {
    args.prompt = fields.system ? prompt : systemPrompt + '\n\n' + prompt;
  }
  if (fields.system) args.system = systemPrompt;
  if (fields.images && (opt.images || tool.inputSchema.required?.includes('images'))) args.images = opt.images || [];
  const settings = { max_tokens: opt.max_tokens || 1500, temperature: opt.temperature ?? .9,
    effort: opt.effort || 'medium', label: opt.label || 'other', timeout: opt.timeout || 240000 };
  for (const field of options) if (fields[field]) args[field] = settings[field];
  return args;
}

async function call(entry, tool, args, timeout) {
  entry.active++;
  try {
    return await entry.client.callTool({ name: tool.name, arguments: args }, { timeout });
  } finally { entry.active--; entry.used = Date.now(); }
}

function jsonFrom(result, parse) {
  const text = result.content?.filter(block => block.type === 'text').map(block => block.text).join('\n') || '';
  if (result.isError) throw problem(text.slice(0, 350) || 'The MCP tool failed.', 'mcp_tool');
  let value = object(result.structuredContent) ? result.structuredContent : parse(text);
  const choice = value?.choices?.[0];
  if (choice?.finish_reason === 'length') throw problem('The MCP model hit its output token limit.', 'output_limit');
  if (typeof choice?.message?.content === 'string') value = parse(choice.message.content);
  if (object(value?.json) && Object.keys(value).length === 1) return value.json;
  if (!object(value)) throw problem('The MCP model must return a JSON object.', 'invalid_json');
  return value;
}

async function modelCall(entry, tool, prompt, opt, parse) {
  const parseObject = value => {
    try { return parse(value); }
    catch { throw problem('The MCP model did not return a JSON object.', value.trim() ? 'invalid_json' : 'empty_output'); }
  };
  return jsonFrom(await call(entry, tool, argsFor(tool, prompt, opt), opt.timeout || 240000), parseObject);
}

function modelFor(req, parse, note) {
  if (!requested(req)) return null;
  return async (prompt, opt = {}) => {
    if (!local(req)) throw problem('MCP connections are available from Motion Studio on this computer.');
    const entry = session(req.headers['x-motion-mcp']);
    const tool = entry.tools.get(req.headers['x-motion-mcp-tool']);
    if (!tool || !entry.verified.has(tool.name)) throw problem('Test and select the MCP model tool first.');
    const start = Date.now(), label = 'mcp-' + (opt.label || 'other');
    try {
      const result = await modelCall(entry, tool, prompt, opt, parse);
      note(label, Date.now() - start, null, false);
      return result;
    } catch (error) { note(label, Date.now() - start, null, true); throw error; }
  };
}

async function connect(body) {
  if (sessions.size >= 12) throw problem('Too many active MCP connections. Disconnect an existing connection.');
  let url;
  try { url = new URL(body.url); } catch { throw problem('Enter a valid MCP server URL.'); }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && localHost.test(url.host))) || url.username || url.password || url.hash) {
    throw problem('Use HTTPS or a local HTTP MCP endpoint. Enter any token separately.');
  }
  if (body.token != null && (typeof body.token !== 'string' || body.token.length > 4000 || /[\r\n]/.test(body.token))) throw problem('Invalid MCP access token.');
  const { Client, StreamableHTTPClientTransport, SSEClientTransport } = await import('@modelcontextprotocol/client');
  const kind = body.transport || 'http';
  if (!['http', 'auto', 'sse'].includes(kind)) throw problem('Choose a supported MCP transport.');
  const client = new Client({ name: 'Motion Studio', version: '1.0.0' }, kind === 'auto' ? { versionNegotiation: { mode: 'auto' } } : {});
  const headers = body.token ? { Authorization: 'Bearer ' + body.token } : {};
  const transportOptions = { requestInit: { headers }, fetch: (target, init) => {
    const endpoint = new URL(target instanceof Request ? target.url : target, url);
    if (endpoint.origin !== url.origin) throw problem('The MCP server attempted to change its origin.');
    return fetch(target, { ...init, redirect: 'error' });
  } };
  const transport = kind === 'sse' ? new SSEClientTransport(url, transportOptions) : new StreamableHTTPClientTransport(url, transportOptions);
  try {
    await client.connect(transport, { timeout: 20000 });
    const tools = new Map();
    let cursor;
    const cursors = new Set();
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined, { timeout: 20000 });
      for (const tool of page.tools) tools.set(tool.name, tool);
      cursor = page.nextCursor;
      if (cursor && (cursors.has(cursor) || cursors.size >= 20)) throw problem('The MCP tool catalog could not be read completely.');
      if (cursor) cursors.add(cursor);
    } while (cursor);
    const id = randomUUID(), info = client.getServerVersion();
    const name = String(info?.title || info?.name || url.hostname).slice(0, 100);
    sessions.set(id, { client, name, tools, verified: new Set(), used: Date.now(), active: 0 });
    return { id, name, tools: [...tools.values()].map(tool => ({ name: tool.name, description: tool.description?.slice(0, 800),
      inputSchema: tool.inputSchema, model: mode(tool) })) };
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}

async function handle(req, res, route, send, parse) {
  if (!local(req)) return send(res, 403, { error: 'MCP connections are managed from Motion Studio on this computer.' });
  if (req.method !== 'POST' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'MCP configuration requests require JSON.' });
  req.setEncoding('utf8');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 600000) return send(res, 413, { error: 'The MCP request is too large.' });
  }
  let body;
  try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'Invalid MCP request.' }); }
  if (!object(body)) return send(res, 400, { error: 'Invalid MCP request.' });
  try {
    if (route === '/api/mcp/connect') return send(res, 200, await connect(body));
    const entry = session(body.id);
    if (route === '/api/mcp/disconnect') {
      if (entry.active) throw problem('Wait for this MCP server’s running requests to finish.');
      sessions.delete(body.id);
      await entry.client.close().catch(() => {});
      return send(res, 200, { disconnected: true });
    }
    const tool = entry.tools.get(body.tool);
    if (!tool) throw problem('Choose a tool from the MCP server’s catalog.');
    if (route === '/api/mcp/select') {
      const opt = { max_tokens: 200, temperature: 0, timeout: 45000, label: 'mcp-test', effort: 'low' };
      if (typeof body.image === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(body.image) && body.image.length < 25000) opt.images = [body.image];
      const prompt = opt.images ? 'Look at the supplied image. Return JSON with one key named "color" and the lowercase English name of the dominant color.' : 'Return exactly {"ok":true}.';
      const result = await modelCall(entry, tool, prompt, opt, parse);
      if (opt.images ? result.color !== 'red' : result.ok !== true) throw problem('The MCP model did not pass the ' + (opt.images ? 'image' : 'JSON') + ' test.');
      entry.verified.add(tool.name);
      return send(res, 200, { id: body.id, tool: tool.name, server: entry.name, vision: !!opt.images });
    }
    if (route === '/api/mcp/call') {
      if (!object(body.args)) throw problem('Tool arguments must be a JSON object.');
      const result = await call(entry, tool, body.args, 120000);
      if (JSON.stringify(result).length > 600000) throw problem('The MCP tool result was too large to display.');
      return send(res, 200, result);
    }
    return send(res, 404, { error: 'Unknown MCP request.' });
  } catch (error) {
    return send(res, 502, { error: String(error.message || 'MCP request failed.').slice(0, 450), code: error.code });
  }
}

module.exports = { handle, modelFor, requested };
