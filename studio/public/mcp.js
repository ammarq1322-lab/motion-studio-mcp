(function () {
'use strict';

var $ = function (id) { return document.getElementById(id); };
var sessionKey = 'motion-studio-mcp-model', active, connection, pending = false;
try { active = JSON.parse(sessionStorage.getItem(sessionKey) || 'null'); } catch (e) { active = null; }

var MCP = window.MotionMCP = {
  active: function () { return active; },
  label: function () { return active ? 'MCP model' : 'DeepSeek'; },
  identity: function () { return active ? active.id + '/' + active.tool : ''; },
  headers: function () {
    return Object.assign({}, active ? { 'X-Motion-Mcp': active.id, 'X-Motion-Mcp-Tool': active.tool } : {}, window.MotionStudioKey?.headers());
  },
  locked: function () { return false; }
};

function status(text) { $('mcp-status').textContent = text; }
function chosen() { return connection?.tools.find(function (tool) { return tool.name === $('mcp-tool').value; }); }
function refresh() {
  var tool = chosen();
  $('mcp-active').textContent = active ? 'Model · ' + active.server + ' / ' + active.tool + (active.vision ? ' · image test passed' : '') : 'Model · Existing API';
  $('mcp-tools').hidden = !connection;
  $('mcp-select').disabled = pending || !tool?.model;
  $('mcp-vision').disabled = pending || !tool?.model?.vision;
  $('mcp-run').disabled = pending || !tool;
  $('mcp-connect').disabled = pending;
  $('mcp-disconnect').hidden = !connection && !active;
  $('mcp-disconnect').disabled = pending;
  $('mcp-direct').disabled = pending || !active;
}

function choose(model) {
  active = model;
  try {
    if (model) sessionStorage.setItem(sessionKey, JSON.stringify(model));
    else sessionStorage.removeItem(sessionKey);
  } catch (e) { }
  document.dispatchEvent(new Event('motion-model-change'));
  refresh();
}

async function request(action, body) {
  var response = await fetch('/api/mcp/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  var result = await response.json();
  if (!response.ok) throw Error(result.error || 'The MCP request failed.');
  return result;
}

async function action(work, changesModel) {
  if (pending) return;
  if (changesModel && MCP.locked()) { status('Wait for the current build or export to finish before switching models.'); return; }
  pending = true; refresh();
  try { await work(); } catch (error) { status(error.message); }
  finally { pending = false; refresh(); }
}

$('mcp-connect').onclick = function () {
  action(async function () {
    status('Connecting and reading the tool catalog…');
    var token = $('mcp-token').value.trim();
    $('mcp-token').value = '';
    var previous = connection;
    connection = await request('connect', { url: $('mcp-url').value.trim(), token: token, transport: $('mcp-transport').value });
    if (previous && previous.id !== active?.id) request('disconnect', { id: previous.id }).catch(function () {});
    $('mcp-tool').replaceChildren();
    connection.tools.forEach(function (tool) {
      var option = document.createElement('option');
      option.value = tool.name;
      option.textContent = tool.name + (tool.model ? ' · model tool' : '');
      $('mcp-tool').appendChild(option);
    });
    $('mcp-tool').onchange();
    status('Connected to ' + connection.name + ' · ' + connection.tools.length + ' tools');
  });
};

$('mcp-disconnect').onclick = function () {
  action(async function () {
    var id = connection?.id || active?.id;
    if (!id) return;
    await request('disconnect', { id: id });
    if (connection?.id === id) connection = null;
    status(active?.id === id ? 'Disconnected. Reconnect the model or choose the existing API.' : 'MCP server disconnected.');
  }, true);
};

$('mcp-tool').onchange = function () {
  var tool = chosen();
  $('mcp-description').textContent = tool?.description || '';
  $('mcp-schema').textContent = tool ? JSON.stringify(tool.inputSchema, null, 2) : '';
  $('mcp-result').textContent = '';
  $('mcp-args').value = '{}';
  refresh();
};

function testModel(vision) {
  action(async function () {
    var tool = chosen();
    if (!tool?.model) return;
    status(vision ? 'Testing image review through MCP…' : 'Testing JSON responses through MCP…');
    var image;
    if (vision) {
      var cv = document.createElement('canvas'); cv.width = cv.height = 64;
      var ctx = cv.getContext('2d'); ctx.fillStyle = '#dd1827'; ctx.fillRect(0, 0, 64, 64);
      image = cv.toDataURL('image/jpeg', .88);
    }
    var model = await request('select', { id: connection.id, tool: tool.name, image: image });
    if (MCP.locked()) { status('Model test passed. Select it again after the current build finishes.'); return; }
    choose(model);
    status(vision ? 'Image test passed. Motion Studio will use this MCP model.' : 'JSON test passed. Motion Studio will use this MCP model.');
  }, true);
}

$('mcp-select').onclick = function () { testModel(false); };
$('mcp-vision').onclick = function () { testModel(true); };
$('mcp-direct').onclick = function () { action(async function () { choose(null); status('Using the existing API.'); }, true); };
$('mcp-run').onclick = function () {
  action(async function () {
    var tool = chosen(), args;
    if (!tool) return;
    try { args = JSON.parse($('mcp-args').value); } catch (e) { throw Error('Enter valid JSON tool arguments.'); }
    status('Running ' + tool.name + '…');
    var result = await request('call', { id: connection.id, tool: tool.name, args: args });
    $('mcp-result').textContent = JSON.stringify(result, null, 2);
    status(result.isError ? 'The tool returned an error.' : 'Tool finished.');
  });
};
refresh();
})();
