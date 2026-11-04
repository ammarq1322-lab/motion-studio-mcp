import { createServer } from 'node:http';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';

const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const base = new URL(process.env.MCP_MODEL_BASE || 'http://127.0.0.1:3101');
const model = process.env.MCP_MODEL_ID || 'qwen3-vl-2b';
const port = Number(process.env.MCP_PORT || 3102);
const vision = process.env.MCP_MODEL_VISION === '1';
if (base.protocol !== 'http:' || !localHost.test(base.host) || base.username || base.password) throw new Error('Set MCP_MODEL_BASE to a local inference server.');

const fields = {
  prompt: z.string().min(1).max(120000), system: z.string().max(5000).optional(),
  max_tokens: z.number().int().min(1).max(32768).optional(), temperature: z.number().min(0).max(1.5).optional(),
  timeout: z.number().int().min(1000).max(240000).optional()
};
if (vision) fields.images = z.array(z.string().max(1800000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/)).max(12).optional();

const handle = toNodeHandler(createMcpHandler(() => {
  const server = new McpServer({ name: 'Local Model MCP', title: 'Local Model MCP · ' + model, version: '1.0.0' });
  server.registerTool('generate_json', {
    description: 'Generate a JSON response from the configured local model' + (vision ? ', with optional JPEG frame references.' : '.'),
    inputSchema: z.object(fields), annotations: { readOnlyHint: true }
  }, async (args) => {
    const content = args.images?.length ? [{ type: 'text', text: args.prompt }, ...args.images.map(url => ({ type: 'image_url', image_url: { url } }))] : args.prompt;
    try {
      const response = await fetch(new URL('/v1/chat/completions', base), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
        signal: AbortSignal.timeout(args.timeout || 240000),
        body: JSON.stringify({ model, stream: false, temperature: args.temperature ?? .3, max_tokens: args.max_tokens || 1500,
          response_format: { type: 'json_object' }, messages: [{ role: 'system', content: args.system || 'Return one valid JSON object.' }, { role: 'user', content }] })
      });
      const answer = await response.json();
      if (!response.ok) throw new Error(answer.error?.message || 'Local inference returned HTTP ' + response.status);
      return { content: [], structuredContent: { choices: answer.choices } };
    } catch (error) {
      return { content: [{ type: 'text', text: 'Local model: ' + error.message }], isError: true };
    }
  });
  server.registerTool('local_model_info', {
    description: 'Show the model configured behind this MCP server.', inputSchema: z.object({}), annotations: { readOnlyHint: true }
  }, async () => ({ content: [], structuredContent: { model, vision } }));
  return server;
}));

createServer((req, res) => {
  if (!localHost.test(req.headers.host || '') || (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
    res.writeHead(403).end(); return;
  }
  if (req.url?.split('?')[0] !== '/mcp') { res.writeHead(404).end(); return; }
  return handle(req, res);
}).listen(port, '127.0.0.1', () => console.log(`Local Model MCP on http://127.0.0.1:${port}/mcp · ${model}`));
