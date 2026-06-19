const STORAGE_KEY = 'watchlist_v1';
const STATUS_CYCLE = ['not_watched', 'watching', 'finished'];
const STATUS_LABELS = { not_watched: 'Not Watched', watching: 'Watching', finished: 'Finished' };
const TMDB_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJiMDQzMzgzZGI3ZmRiMDg5NWU3YTJmYmQzZmMxMjA4ZSIsIm5iZiI6MTc4MTg3MjU3MS42NDQsInN1YiI6IjZhMzUzN2JiNjNiODA5NzIxZjI4ZTA3ZiIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.n5XBk6a6HFlrfNK9GOvKgUVwWfgqyEgVeHcAz0YnsaI';
const SECTIONS = ['main', 'favorites', 'disliked'];

let items = [];
let dragSrcId = null;
let debounceTimer = null;
let selectedTmdbItem = null;

function loadItems() {
  try {
    items = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    // migrate old items without a section
    items.forEach(i => { if (!i.section) i.section = 'main'; });
  } catch {
    items = [];
  }
}

function saveItems() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

function genId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function addItem(tmdbItem) {
  if (!tmdbItem) return;
  items.push({ id: genId(), title: tmdbItem.title, year: tmdbItem.year, status: 'not_watched', section: 'main' });
  saveItems();
  renderAll();
}

function cycleStatus(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;
  item.status = STATUS_CYCLE[(STATUS_CYCLE.indexOf(item.status) + 1) % STATUS_CYCLE.length];
  saveItems();
  renderAll();
}

function deleteItem(id) {
  items = items.filter(i => i.id !== id);
  saveItems();
  renderAll();
}

function moveItem(id, toSection) {
  const item = items.find(i => i.id === id);
  if (!item || item.section === toSection) return;
  item.section = toSection;
  saveItems();
  renderAll();
}

function reorderItem(id, targetId, targetSection) {
  const srcIdx = items.findIndex(i => i.id === id);
  if (srcIdx === -1) return;
  const [moved] = items.splice(srcIdx, 1);
  moved.section = targetSection;
  if (targetId) {
    const destIdx = items.findIndex(i => i.id === targetId);
    items.splice(destIdx, 0, moved);
  } else {
    // dropped on empty zone — append to section
    const lastIdx = items.reduce((acc, it, idx) => it.section === targetSection ? idx : acc, -1);
    items.splice(lastIdx + 1, 0, moved);
  }
  saveItems();
  renderAll();
}

function renderSection(section) {
  const ul = document.getElementById(`list-${section}`);
  const emptyMsg = document.querySelector(`.empty-msg[data-section="${section}"]`);
  const sectionItems = items.filter(i => i.section === section);
  ul.innerHTML = '';
  emptyMsg.style.display = sectionItems.length ? 'none' : 'block';

  sectionItems.forEach(item => {
    const li = document.createElement('li');
    li.className = 'item';
    li.draggable = true;
    li.dataset.id = item.id;

    const yearStr = item.year ? ` (${item.year})` : '';
    li.innerHTML = `
      <span class="drag-handle">⠿</span>
      <span class="item-title">${escHtml(item.title)}${escHtml(yearStr)}</span>
      <span class="status-badge ${item.status}" data-id="${item.id}">${STATUS_LABELS[item.status]}</span>
      <button class="delete-btn" data-id="${item.id}" title="Remove">✕</button>
    `;

    li.querySelector('.status-badge').addEventListener('click', e => cycleStatus(e.currentTarget.dataset.id));
    li.querySelector('.delete-btn').addEventListener('click', e => deleteItem(e.currentTarget.dataset.id));

    li.addEventListener('dragstart', e => {
      dragSrcId = item.id;
      li.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    });

    li.addEventListener('dragend', () => {
      dragSrcId = null;
      document.querySelectorAll('.item, .drop-zone').forEach(el => el.classList.remove('drag-over', 'dragging'));
    });

    li.addEventListener('dragover', e => {
      e.preventDefault();
      document.querySelectorAll('.item').forEach(el => el.classList.remove('drag-over'));
      li.classList.add('drag-over');
    });

    li.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      if (!dragSrcId || dragSrcId === item.id) return;
      reorderItem(dragSrcId, item.id, section);
    });

    ul.appendChild(li);
  });

  // make the zone itself a drop target (for empty sections or dropping after last item)
  ul.addEventListener('dragover', e => {
    e.preventDefault();
    ul.classList.add('drag-over');
  });
  ul.addEventListener('dragleave', () => ul.classList.remove('drag-over'));
  ul.addEventListener('drop', e => {
    e.preventDefault();
    ul.classList.remove('drag-over');
    if (!dragSrcId) return;
    // only act if dropped on the zone itself, not on a child item
    if (e.target === ul) reorderItem(dragSrcId, null, section);
  });
}

function renderAll() {
  SECTIONS.forEach(renderSection);
}

async function searchTmdb(query) {
  const url = `https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(query)}&include_adult=false&language=en-US&page=1`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${TMDB_TOKEN}`, accept: 'application/json' }
  });
  const data = await res.json();
  return (data.results || [])
    .filter(r => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 3)
    .map(r => ({
      title: r.title || r.name,
      year: (r.release_date || r.first_air_date || '').slice(0, 4),
      type: r.media_type
    }));
}

function showSuggestions(results) {
  let dropdown = document.getElementById('suggestions');
  if (!dropdown) {
    dropdown = document.createElement('ul');
    dropdown.id = 'suggestions';
    document.querySelector('.add-bar').appendChild(dropdown);
  }
  dropdown.innerHTML = '';
  if (!results.length) { dropdown.style.display = 'none'; return; }

  results.forEach(r => {
    const li = document.createElement('li');
    const yearStr = r.year ? ` (${r.year})` : '';
    li.innerHTML = `<span class="suggestion-title">${escHtml(r.title)}${escHtml(yearStr)}</span><span class="suggestion-type">${r.type === 'tv' ? 'Show' : 'Movie'}</span>`;
    li.addEventListener('mousedown', e => {
      e.preventDefault();
      selectedTmdbItem = r;
      hideSuggestions();
      addItem(selectedTmdbItem);
      input.value = '';
      selectedTmdbItem = null;
      input.focus();
    });
    dropdown.appendChild(li);
  });
  dropdown.style.display = 'block';
}

function hideSuggestions() {
  const dropdown = document.getElementById('suggestions');
  if (dropdown) dropdown.style.display = 'none';
}

function escHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const input = document.getElementById('title-input');

input.addEventListener('input', () => {
  const q = input.value.trim();
  selectedTmdbItem = null;
  clearTimeout(debounceTimer);
  if (q.length < 2) { hideSuggestions(); return; }
  debounceTimer = setTimeout(async () => {
    const results = await searchTmdb(q);
    showSuggestions(results);
  }, 300);
});

input.addEventListener('blur', () => setTimeout(hideSuggestions, 150));
input.addEventListener('keydown', e => { if (e.key === 'Escape') hideSuggestions(); });

document.getElementById('add-btn').addEventListener('click', () => {
  if (selectedTmdbItem) {
    addItem(selectedTmdbItem);
    input.value = '';
    selectedTmdbItem = null;
    input.focus();
  }
});

loadItems();
renderAll();
