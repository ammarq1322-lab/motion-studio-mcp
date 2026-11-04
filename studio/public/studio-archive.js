(function () {
'use strict';

const saved = new WeakMap();
const cacheFields = new Set(['boxes', '_fn', '_fc', '_lfn', '_lfc', '_efn', '_efc', '_bgfn', '_bgfc', '_bfc', '_ak', '_avg']);
const clipNames = { narration: 'Narration', effect: 'Sound effect', bed: 'Background audio' };
let playback;

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    throw new Error(error || 'Studio returned HTTP ' + response.status + '.');
  }
  return response;
}

function writeJSON(body) {
  return { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body, (key, value) => cacheFields.has(key) ? undefined : value) };
}

function clipInfo(clip, source) {
  return { source, kind: clip.kind || 'narration', at: clip.at, offset: clip.offset, duration: clip.duration,
    rate: clip.rate, level: clip.level ?? 1, fadeIn: clip.fadeIn ?? .025, fadeOut: clip.fadeOut ?? .10 };
}

async function capture(key, project, clips, signal) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Could not identify the finished MP4.');
  const url = '/api/studio-capture/' + key;
  const sources = [], buffers = new Map();
  const timing = clips.map(clip => {
    const buffer = clip.buffer;
    if (!buffers.has(buffer)) {
      buffers.set(buffer, sources.length);
      sources.push({ channels: buffer.numberOfChannels, rate: buffer.sampleRate, frames: buffer.length });
    }
    return clipInfo(clip, buffers.get(buffer));
  });
  try {
    for (const [buffer, index] of buffers) {
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
      const body = new Blob(channels, { type: 'application/octet-stream' });
      await request(url + '/audio/' + index, { method: 'PUT', body, signal });
    }
    await request(url, { ...writeJSON({ project, clips: timing, sources }), signal });
  } catch (error) {
    void fetch(url, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
}

function stopPlayback() {
  const active = playback;
  playback = null;
  if (active) void active.close().catch(() => {});
}

function startPlayback(project, time) {
  stopPlayback();
  const clips = saved.get(project)?.clips || [];
  if (!clips.length) return null;
  const context = playback = new AudioContext();
  const start = context.currentTime + .04;
  const remaining = clips.flatMap(clip => {
    const consumed = Math.max(0, time - clip.at) * clip.rate;
    if (consumed >= clip.duration) return [];
    return [{ ...clip, at: Math.max(0, clip.at - time), offset: clip.offset + consumed, duration: clip.duration - consumed,
      fadeIn: Math.max(0, clip.fadeIn - consumed / clip.rate) }];
  });
  MN.schedule(context, context.destination, remaining, start);
  void context.resume().catch(stopPlayback);
  return () => time + Math.max(0, context.currentTime - start);
}

function numberField(name, value, min, max, step, change) {
  const label = document.createElement('label'), input = document.createElement('input');
  label.textContent = name;
  input.type = 'number'; input.min = min; input.max = max; input.step = step; input.value = +value.toFixed(4);
  input.onchange = () => {
    if (input.value === '' || !Number.isFinite(input.valueAsNumber)) { input.value = value; return; }
    const next = Math.min(max, Math.max(min, input.valueAsNumber));
    input.value = next;
    change(next);
  };
  label.append(input);
  return label;
}

function showAudio(state) {
  const root = document.querySelector('#archive-clips');
  root.replaceChildren();
  if (!state.clips.length) { root.textContent = 'This project has no audio clips.'; return; }
  state.clips.forEach((clip, index) => {
    const row = document.createElement('details'), title = document.createElement('summary');
    title.textContent = `${clipNames[clip.kind]} ${index + 1} · ${clip.at.toFixed(2)} s`;
    row.append(title);
    const fields = document.createElement('div');
    fields.className = 'archive-clip-fields';
    const update = (name, min, max, step, key) => numberField(name, clip[key], min, max, step, value => {
      clip[key] = value;
      if (key === 'offset') clip.duration = Math.min(clip.duration, clip.buffer.duration - clip.offset);
      title.textContent = `${clipNames[clip.kind]} ${index + 1} · ${clip.at.toFixed(2)} s`;
      if (key === 'offset' || key === 'duration') { showAudio(state); root.children[index].open = true; }
    });
    fields.append(update('Start (s)', 0, 3000, .01, 'at'), update('Trim start (s)', 0, Math.max(0, clip.buffer.duration - .001), .001, 'offset'),
      update('Length (s)', .001, clip.buffer.duration - clip.offset, .001, 'duration'), update('Volume', 0, 2, .01, 'level'),
      update('Speed', .25, 4, .01, 'rate'), update('Fade in (s)', 0, 600, .01, 'fadeIn'), update('Fade out (s)', 0, 600, .01, 'fadeOut'));
    row.append(fields);
    const actions = document.createElement('div');
    actions.className = 'archive-clip-actions';
    const duplicate = document.createElement('button'), remove = document.createElement('button');
    duplicate.type = remove.type = 'button'; duplicate.textContent = 'Duplicate'; remove.textContent = 'Remove';
    duplicate.onclick = () => { state.clips.splice(index + 1, 0, { ...clip }); showAudio(state); root.children[index + 1].open = true; };
    remove.onclick = () => { state.clips.splice(index, 1); showAudio(state); };
    actions.append(duplicate, remove); row.append(actions); root.append(row);
  });
}

async function open(id) {
  const url = '/api/studio-library/' + id;
  const data = await (await request(url + '/project')).json();
  const context = new OfflineAudioContext(1, 1, 44100);
  const buffers = [];
  for (const [index, source] of data.sources.entries()) {
    const samples = new Float32Array(await (await request(url + '/audio/' + index)).arrayBuffer());
    if (samples.length !== source.frames * source.channels) throw new Error('A saved audio source is incomplete.');
    const buffer = context.createBuffer(source.channels, source.frames, source.rate);
    for (let channel = 0; channel < source.channels; channel++) {
      buffer.copyToChannel(samples.subarray(channel * source.frames, (channel + 1) * source.frames), channel);
    }
    buffers.push(buffer);
  }
  const project = data.project;
  project.scenes.forEach(shot => { shot.S.boxes = {}; shot.hist ||= []; });
  await Promise.all(project.scenes.map(shot => ME.prepareImages(shot.S)));
  saved.set(project, { clips: data.clips.map(clip => ({ ...clip, buffer: buffers[clip.source] })), revision: data.revision });
  MS.openProject(project, 0);
  const state = saved.get(project);
  document.querySelector('#archive-controls').hidden = false;
  showAudio(state);
  const save = document.querySelector('#archive-save'), status = document.querySelector('#archive-status');
  save.onclick = async () => {
    save.disabled = true; status.textContent = 'Saving changes…';
    try {
      const response = await request(url + '/project', writeJSON({ project,
        clips: state.clips.map(clip => clipInfo(clip, clip.source)), revision: state.revision }));
      state.revision = (await response.json()).revision;
      status.textContent = 'Changes saved.';
    } catch (error) { status.textContent = error.message; }
    finally { save.disabled = false; }
  };
}

window.MotionArchive = { capture, audio: project => saved.get(project)?.clips, isSaved: project => saved.has(project), startPlayback, stopPlayback };
const id = new URLSearchParams(location.search).get('archive');
if (id && /^[a-f0-9-]{36}$/.test(id)) {
  const status = document.querySelector('#msg');
  status.textContent = 'Opening the saved project…';
  void open(id).catch(error => {
    const back = document.createElement('a'); back.href = '/library'; back.textContent = 'Back to library';
    status.replaceChildren(document.createTextNode(error.message + ' '), back);
  });
}
})();
