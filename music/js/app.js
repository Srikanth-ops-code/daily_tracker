// Swara – a music website that plays songs through Spotify's official embedded player.
import { CATEGORIES } from './catalog.js';

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const store = {
  get(key, fallback) { try { const v = JSON.parse(localStorage.getItem(`swara.${key}`)); return v ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`swara.${key}`, JSON.stringify(value)); } catch { /* storage full or blocked */ } },
};

// Accepts open.spotify.com links (any locale prefix) and spotify:type:id URIs.
const TYPES = 'track|album|playlist|artist|episode|show';
export function parseSpotify(input) {
  const text = String(input || '').trim();
  let m = text.match(new RegExp(`^https?://open\\.spotify\\.com/(?:intl-[a-z]{2}(?:-[a-z]+)?/)?(?:embed/)?(${TYPES})/([A-Za-z0-9]{22})(?:[/?#].*)?$`, 'i'));
  if (!m) m = text.match(new RegExp(`^spotify:(${TYPES}):([A-Za-z0-9]{22})$`, 'i'));
  if (!m) return null;
  const type = m[1].toLowerCase(), id = m[2];
  return { type, id, uri: `spotify:${type}:${id}`, url: `https://open.spotify.com/${type}/${id}` };
}

const TYPE_LABEL = { track: 'Song', album: 'Album', playlist: 'Playlist', artist: 'Artist', episode: 'Episode', show: 'Podcast' };

// Build the list of catalog items once.
const CATALOG = CATEGORIES.map(cat => ({
  ...cat,
  items: cat.items.map(it => ({ ...parseSpotify(it.url), title: it.title, category: cat.id, color: cat.color })).filter(it => it.uri),
}));
const ALL_ITEMS = [...new Map(CATALOG.flatMap(c => c.items).map(it => [it.uri, it])).values()];

// ---------------------------------------------------------------- saved state
let library = store.get('library', []);   // links the visitor added: [{uri, url, type, id, title}]
let liked = new Set(store.get('liked', []));
const metaCache = store.get('meta', {});
const findItem = uri => ALL_ITEMS.find(i => i.uri === uri) || library.find(i => i.uri === uri);

// ---------------------------------------------------------------- titles & covers from Spotify
const META_TTL = 3 * 24 * 3600 * 1000;
const pending = new Map();
function getMeta(item) {
  const hit = metaCache[item.uri];
  if (hit && Date.now() - hit.t < META_TTL) return Promise.resolve(hit);
  if (pending.has(item.uri)) return pending.get(item.uri);
  const p = fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(item.url)}`)
    .then(async res => {
      let meta;
      if (res.ok) {
        const j = await res.json();
        meta = { title: j.title || item.title, thumb: j.thumbnail_url || '', t: Date.now() };
      } else if (res.status === 404 || res.status === 400) {
        meta = { missing: true, t: Date.now() };   // removed from Spotify: hide it
      } else {
        return null;
      }
      metaCache[item.uri] = meta;
      store.set('meta', metaCache);
      return meta;
    })
    .catch(() => null)                               // offline or blocked: keep the fallback title
    .finally(() => pending.delete(item.uri));
  pending.set(item.uri, p);
  return p;
}

function titleOf(item) {
  const m = metaCache[item.uri];
  return (m && !m.missing && m.title) || item.title || TYPE_LABEL[item.type];
}

// ---------------------------------------------------------------- player (Spotify iFrame API)
let controller = null;
let apiFailed = false;
let current = findItem(store.get('current', '')) || ALL_ITEMS[0];

function embedSrc(item) { return `https://open.spotify.com/embed/${item.type}/${item.id}?utm_source=generator&theme=0`; }

function mountPlayer() {
  const host = $('#embed');
  window.onSpotifyIframeApiReady = IFrameAPI => {
    host.innerHTML = '<div id="embed-target"></div>';
    IFrameAPI.createController($('#embed-target'), { uri: current.uri, width: '100%', height: '100%' }, c => { controller = c; });
  };
  const s = document.createElement('script');
  s.src = 'https://open.spotify.com/embed/iframe-api/v1';
  s.async = true;
  s.onerror = () => { apiFailed = true; plainIframe(current); };
  document.head.appendChild(s);
  // If the API hasn't loaded after 6 seconds, fall back to a normal embed.
  setTimeout(() => { if (!controller && !apiFailed) { apiFailed = true; plainIframe(current); } }, 6000);
  updateNowPlaying();
}

function plainIframe(item) {
  $('#embed').innerHTML = `<iframe title="Spotify player" src="${esc(embedSrc(item))}" width="100%" height="100%" frameborder="0"
    allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`;
}

export function playItem(item) {
  if (!item) return;
  current = item;
  store.set('current', item.uri);
  if (controller) {
    controller.loadUri(item.uri);
    setTimeout(() => { try { controller.play(); } catch { /* user can press play in the player */ } }, 700);
  } else {
    plainIframe(item);
  }
  updateNowPlaying();
  document.body.classList.add('player-open');
  document.querySelectorAll('.card').forEach(c => c.classList.toggle('is-current', c.dataset.uri === item.uri));
}

function updateNowPlaying() {
  $('#np-title').textContent = titleOf(current);
  $('#np-type').textContent = TYPE_LABEL[current.type] || '';
  $('#np-open').href = current.url;
  const btn = $('#np-like');
  btn.classList.toggle('on', liked.has(current.uri));
  btn.setAttribute('aria-pressed', liked.has(current.uri));
}

function toggleLike(uri) {
  if (liked.has(uri)) liked.delete(uri); else liked.add(uri);
  store.set('liked', [...liked]);
  updateNowPlaying();
  document.querySelectorAll(`.like[data-uri="${CSS.escape(uri)}"]`).forEach(b => b.classList.toggle('on', liked.has(uri)));
}

// ---------------------------------------------------------------- cards
function cardHtml(item, sub) {
  const isLiked = liked.has(item.uri);
  return `
  <article class="card ${current && current.uri === item.uri ? 'is-current' : ''}" data-uri="${esc(item.uri)}" tabindex="0" role="button" aria-label="Play ${esc(titleOf(item))}">
    <div class="cover" style="--c:${esc(item.color || '#535353')}">
      <span class="cover-fallback">${esc(titleOf(item).slice(0, 1))}</span>
      <img alt="" loading="lazy" hidden>
      <button class="play-fab" data-play="${esc(item.uri)}" aria-label="Play">▶</button>
    </div>
    <div class="card-title">${esc(titleOf(item))}</div>
    <div class="card-sub">
      <span>${esc(sub || TYPE_LABEL[item.type])}</span>
      <button class="like ${isLiked ? 'on' : ''}" data-uri="${esc(item.uri)}" aria-label="Like">♥</button>
    </div>
  </article>`;
}

// Fill in real titles and covers, and hide links Spotify no longer has.
function hydrate(root) {
  root.querySelectorAll('.card').forEach(card => {
    const item = findItem(card.dataset.uri);
    if (!item) return;
    const apply = meta => {
      if (!meta || !card.isConnected) return;
      if (meta.missing) { card.remove(); return; }
      if (meta.title) { $('.card-title', card).textContent = meta.title; card.setAttribute('aria-label', `Play ${meta.title}`); }
      if (meta.thumb) {
        const img = $('img', card);
        img.onload = () => { img.hidden = false; $('.cover-fallback', card).hidden = true; };
        img.src = meta.thumb;
      }
    };
    const cached = metaCache[item.uri];
    if (cached) apply(cached);
    getMeta(item).then(apply);
  });
}

// ---------------------------------------------------------------- pages
const view = () => $('#view');

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function homePage() {
  const quick = CATALOG.map(c => c.items[0]).filter(Boolean);
  const noticeHidden = store.get('noticeHidden', false);
  view().innerHTML = `
  <header class="page-head gradient" style="--c:#5b2a86"><h1>${greeting()}</h1></header>
  ${noticeHidden ? '' : `<div class="notice"><span>🎧 Songs play through Spotify's own embedded player. Spotify members hear full songs; everyone else hears 30-second previews. Swara never asks for any password.</span><button class="icon-btn" id="hide-notice" aria-label="Dismiss">✕</button></div>`}
  <section class="quick-grid">
    ${quick.map(it => `<button class="quick" data-play="${esc(it.uri)}" style="--c:${esc(it.color)}"><span class="quick-icon">${esc(CATALOG.find(c => c.id === it.category).icon)}</span><span class="quick-title">${esc(titleOf(it))}</span><span class="play-fab small">▶</span></button>`).join('')}
  </section>
  ${CATALOG.map(cat => `
  <section class="row">
    <div class="row-head"><h2>${esc(cat.icon)} ${esc(cat.name)}</h2><a href="#/c/${esc(cat.id)}" class="show-all">Show all</a></div>
    <div class="row-scroll">${cat.items.map(it => cardHtml(it, cat.name)).join('')}</div>
  </section>`).join('')}`;
  const hide = $('#hide-notice');
  if (hide) hide.addEventListener('click', () => { store.set('noticeHidden', true); hide.parentElement.remove(); });
}

function categoryPage(id) {
  const cat = CATALOG.find(c => c.id === id);
  if (!cat) { location.hash = '#/'; return; }
  view().innerHTML = `
  <header class="page-head big gradient" style="--c:${esc(cat.color)}">
    <span class="eyebrow">Collection</span>
    <h1>${esc(cat.icon)} ${esc(cat.name)}</h1>
    <p>${esc(cat.blurb)}</p>
  </header>
  <div class="actions-bar"><button class="play-fab large" data-play="${esc(cat.items[0]?.uri || '')}" aria-label="Play ${esc(cat.name)}">▶</button></div>
  <section class="grid">${cat.items.map(it => cardHtml(it)).join('')}</section>`;
}

function searchResultsHtml(query) {
  const q = query.trim().toLowerCase();
  if (!q) {
    return `<h2 class="section-title">Browse all</h2>
    <section class="browse-grid">${CATALOG.map(c => `<a class="browse-tile" href="#/c/${esc(c.id)}" style="--c:${esc(c.color)}"><span>${esc(c.name)}</span><i>${esc(c.icon)}</i></a>`).join('')}</section>`;
  }
  const pool = [...ALL_ITEMS, ...library.filter(l => !ALL_ITEMS.some(a => a.uri === l.uri))];
  const results = pool.filter(it => {
    const cat = CATALOG.find(c => c.id === it.category);
    return `${titleOf(it)} ${it.title} ${cat ? cat.name : ''}`.toLowerCase().includes(q);
  });
  const shown = query.trim();
  return `<div class="row-head"><h2>Results in Swara</h2><a class="show-all" target="_blank" rel="noopener noreferrer" href="https://open.spotify.com/search/${encodeURIComponent(shown)}">Search “${esc(shown)}” on Spotify ↗</a></div>
    ${results.length ? `<section class="grid">${results.map(it => cardHtml(it, CATALOG.find(c => c.id === it.category)?.name)).join('')}</section>`
      : `<p class="muted">No playlists here match “${esc(shown)}”. Use Spotify search above, then paste the song link into <a href="#/library">Your Library</a>.</p>`}`;
}

function searchPage(query = '') {
  view().innerHTML = `
  <header class="page-head"><h1>Search</h1></header>
  <form class="search-box" id="search-form" role="search">
    <span aria-hidden="true">🔍</span>
    <input id="search-input" type="search" placeholder="What do you want to listen to?" value="${esc(query)}" autocomplete="off" aria-label="Search">
  </form>
  <div id="search-results">${searchResultsHtml(query)}</div>`;
  const input = $('#search-input');
  input.focus();
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      history.replaceState(null, '', `#/search${input.value ? `?q=${encodeURIComponent(input.value)}` : ''}`);
      const box = $('#search-results');
      box.innerHTML = searchResultsHtml(input.value);
      hydrate(box);
    }, 200);
  });
  $('#search-form').addEventListener('submit', e => e.preventDefault());
}

function libraryPage() {
  const likedItems = [...liked].map(findItem).filter(Boolean);
  view().innerHTML = `
  <header class="page-head gradient" style="--c:#2d46b9"><span class="eyebrow">Your collection</span><h1>Your Library</h1></header>
  <form class="add-form" id="add-form">
    <label for="add-input">Add any song, album, playlist or artist from Spotify</label>
    <div class="add-row">
      <input id="add-input" placeholder="Paste a Spotify link, e.g. https://open.spotify.com/track/…" autocomplete="off" required>
      <button class="btn">Add</button>
    </div>
    <p class="muted small">In Spotify: open the song → <b>Share</b> → <b>Copy link</b>, then paste it here. Your library is saved in this browser.</p>
    <p class="form-msg" id="add-msg" role="status"></p>
  </form>
  <section class="row"><div class="row-head"><h2>♥ Liked</h2></div>
    ${likedItems.length ? `<section class="grid">${likedItems.map(it => cardHtml(it)).join('')}</section>` : '<p class="muted">Tap ♥ on any playlist or song to save it here.</p>'}
  </section>
  <section class="row"><div class="row-head"><h2>Added by you</h2></div>
    ${library.length ? `<section class="grid">${library.map(it => cardHtml(it, `${TYPE_LABEL[it.type]} · added`).replace('</article>', `<button class="remove" data-remove="${esc(it.uri)}">Remove</button></article>`)).join('')}</section>`
      : '<p class="muted">Nothing added yet.</p>'}
  </section>`;

  $('#add-form').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('#add-msg');
    const parsed = parseSpotify($('#add-input').value);
    if (!parsed) { msg.className = 'form-msg error'; msg.textContent = 'That is not a Spotify link. It should start with https://open.spotify.com/'; return; }
    if (library.some(i => i.uri === parsed.uri)) { msg.className = 'form-msg'; msg.textContent = 'Already in your library.'; return; }
    const item = { ...parsed, title: TYPE_LABEL[parsed.type], color: '#535353' };
    const meta = await getMeta(item);
    if (meta && meta.missing) { msg.className = 'form-msg error'; msg.textContent = 'Spotify could not find that link.'; return; }
    if (meta && meta.title) item.title = meta.title;
    library = [item, ...library];
    store.set('library', library);
    render();
    playItem(item);
  });
}

// ---------------------------------------------------------------- router
function render() {
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  if (path.startsWith('/c/')) categoryPage(path.slice(3));
  else if (path === '/search') searchPage(params.get('q') || '');
  else if (path === '/library') libraryPage();
  else homePage();
  document.querySelectorAll('[data-nav]').forEach(a => {
    const target = a.getAttribute('href').replace(/^#/, '');
    a.classList.toggle('active', target === path || (target === '/' && (path === '' || path === '/')));
  });
  hydrate(view());
  $('#main').scrollTop = 0;
}

// One click handler for the whole page.
document.addEventListener('click', e => {
  const like = e.target.closest('.like');
  if (like) { e.stopPropagation(); toggleLike(like.dataset.uri); return; }
  const remove = e.target.closest('[data-remove]');
  if (remove) {
    e.stopPropagation();
    library = library.filter(i => i.uri !== remove.dataset.remove);
    store.set('library', library);
    render();
    return;
  }
  const play = e.target.closest('[data-play]');
  if (play) { e.stopPropagation(); playItem(findItem(play.dataset.play)); return; }
  const card = e.target.closest('.card');
  if (card) playItem(findItem(card.dataset.uri));
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('card')) {
    e.preventDefault();
    playItem(findItem(e.target.dataset.uri));
  }
});

function init() {
  $('#nav-browse').innerHTML = CATALOG.map(c => `<a href="#/c/${esc(c.id)}" data-nav><span class="dot" style="--c:${esc(c.color)}"></span>${esc(c.name)}</a>`).join('');
  $('#np-like').addEventListener('click', () => toggleLike(current.uri));
  $('#np-toggle').addEventListener('click', () => document.body.classList.toggle('player-open'));
  window.addEventListener('hashchange', render);
  render();
  mountPlayer();
}

init();
