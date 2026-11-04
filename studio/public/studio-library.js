(function () {
'use strict';

const grid = document.querySelector('#videos'), status = document.querySelector('#status');
const cards = new Map();

function makeCard(job) {
  const card = document.createElement('article');
  const player = document.createElement('video'), copy = document.createElement('div');
  const title = document.createElement('h2'), details = document.createElement('p'), actions = document.createElement('div');
  copy.className = 'copy'; details.className = 'details'; actions.className = 'actions';
  player.controls = true; player.preload = 'metadata'; player.playsInline = true;
  player.setAttribute('aria-label', job.title);
  const videoUrl = '/api/studio-library/' + job.id + '/video';
  player.src = videoUrl;
  title.textContent = job.title;
  details.textContent = [job.video.dur + ' s', `${job.video.w} × ${job.video.h}`, new Date(job.completedAt).toLocaleDateString()].join(' · ');
  const download = document.createElement('a');
  download.href = videoUrl; download.download = job.video.name || 'motion.mp4'; download.textContent = 'Download MP4';
  if (job.editable) {
    const open = document.createElement('a');
    open.href = '/index.html?archive=' + job.id; open.className = 'primary'; open.textContent = 'Open in Studio';
    actions.append(open);
  } else {
    const label = document.createElement('small'); label.textContent = 'MP4 only'; actions.append(label);
  }
  actions.append(download); copy.append(title, details, actions); card.append(player, copy);
  return card;
}

async function refresh() {
  try {
    const response = await fetch('/api/studio-library', { cache: 'no-store' });
    if (!response.ok) throw new Error('The local library is unavailable.');
    const { jobs } = await response.json();
    const ids = new Set(jobs.map(job => job.id));
    for (const [id, entry] of cards) {
      if (!ids.has(id)) { entry.card.remove(); cards.delete(id); }
    }
    jobs.forEach((job, index) => {
      const version = JSON.stringify(job);
      let entry = cards.get(job.id);
      if (!entry || entry.version !== version) {
        const card = makeCard(job);
        if (entry) entry.card.replaceWith(card);
        entry = { card, version }; cards.set(job.id, entry);
      }
      if (grid.children[index] !== entry.card) grid.insertBefore(entry.card, grid.children[index] || null);
    });
    const message = jobs.length ? `${jobs.length} completed ${jobs.length === 1 ? 'video' : 'videos'}` : 'Finished videos from chat will appear here.';
    if (status.textContent !== message) status.textContent = message;
  } catch (error) { status.textContent = error.message; }
  finally { setTimeout(refresh, 5000); }
}

void refresh();
})();
