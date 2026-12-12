// Agent pages that show another website inside the Daily Tracker.
import { esc } from './utils.js';

export const GAME_URL = 'https://firing-fish-game.netlify.app/';
// Served from this same site (the music/ folder), so it opens inside the tracker.
export const MUSIC_URL = 'music/index.html';

function embedPage(url, title) {
  return async ctx => {
    ctx.el.innerHTML = `
    <div class="embed-bar">
      <span class="muted">${esc(title)} is open inside Daily Tracker. Use the sidebar to go back to your dashboard.</span>
      <a class="text-button" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open in new tab ↗</a>
    </div>
    <div class="embed-frame">
      <iframe src="${esc(url)}" title="${esc(title)}"
        allow="autoplay; encrypted-media; fullscreen; clipboard-write; picture-in-picture; gamepad"
        allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
    </div>`;
  };
}

export const agentGame = embedPage(GAME_URL, 'Firing Fish');
export const agentMusic = embedPage(MUSIC_URL, 'Swara Music');
