// DOM overlay menus. Every panel is plain HTML placed inside #ui.
// Only one panel is shown at a time. Buttons call the handlers passed in.
import { UPGRADES, upgradeCost } from '../shared/constants.js';
import { audio } from './audio.js';

const root = document.getElementById('ui');

// Every enabled menu button clicks, except shop "Buy" buttons, which play the
// upgrade sound from the game instead.
root.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn');
  if (btn && !btn.disabled && !btn.dataset.buy) audio.play('uiClick');
});

// ---------------------------------------------------------------------------
// Sound on/off button (fixed in a corner) and the M key
// ---------------------------------------------------------------------------
// Speaker icons (24x24 SVG). Brown speaker; waves when on, a red cross when muted.
const SPEAKER = '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="#3b2414" stroke="#3b2414" stroke-width="1.5" stroke-linejoin="round"/>';
const SOUND_ON_ICON = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">${SPEAKER}
  <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="#3b2414" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const SOUND_OFF_ICON = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">${SPEAKER}
  <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" fill="none" stroke="#c8442f" stroke-width="2.4" stroke-linecap="round"/></svg>`;

export function setupSoundControls() {
  const btn = document.getElementById('sound-btn');
  const render = (muted) => {
    btn.innerHTML = muted ? SOUND_OFF_ICON : SOUND_ON_ICON;
    const label = muted ? 'Unmute sound (M)' : 'Mute sound (M)';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(muted));
  };
  render(audio.muted);
  audio.onMuteChange(render);

  btn.addEventListener('click', () => {
    audio.toggleMute();
    audio.play('uiClick');
    btn.blur(); // so Space or Enter do not toggle it again while playing
  });

  window.addEventListener('keydown', (e) => {
    // Ignore M while typing a name or lobby code
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (e.code === 'KeyM' && !typing && !e.repeat) audio.toggleMute();
  });
}

// Escape text before putting it into HTML (player names come from users).
export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Replace the current panel. `animate` = false avoids the pop-in when we
// only refresh the same panel (for example after buying an upgrade).
function showPanel(html, { wide = false, animate = true } = {}) {
  showCredit(false); // only the main menu turns it back on
  root.innerHTML = `<div class="panel${wide ? ' wide' : ''}">${html}</div>`;
  const panel = root.firstElementChild;
  if (!animate) panel.style.animation = 'none';
  return panel;
}

// Small helper: wire a click handler to the element with this id.
function onClick(panel, id, handler) {
  const el = panel.querySelector(`#${id}`);
  if (el && handler) el.addEventListener('click', handler);
}

export function hidePanel() {
  showCredit(false);
  root.innerHTML = '';
}

// Creator credit badge in the bottom left (main menu only)
const credit = document.getElementById('credit');
credit.addEventListener('click', (e) => {
  if (e.target.closest('a')) audio.play('uiClick');
});
function showCredit(visible) {
  credit.hidden = !visible;
}

export function isPanelOpen() {
  return root.childElementCount > 0;
}

// ---------------------------------------------------------------------------
// Main menu
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {string} o.name           current player name
 * @param {number} o.bestLevel      best solo level reached (0 if none)
 * @param {boolean} o.lobbiesEnabled whether the PvP buttons work yet
 * @param {(name: string) => void} o.onNameChange
 * @param {() => void} o.onSolo
 * @param {() => void} [o.onCreateLobby]
 * @param {() => void} [o.onJoinLobby]
 */
export function showMainMenu(o) {
  const lobbyTip = o.lobbiesEnabled ? '' : 'data-tip="Coming soon"';
  const lobbyDisabled = o.lobbiesEnabled ? '' : 'disabled';
  const best = o.bestLevel > 0 ? `Best solo level: <b>${o.bestLevel}</b>` : 'No solo runs yet. Go get them!';

  const panel = showPanel(`
    <h1 class="title">RotShot</h1>
    <p class="subtitle">Top-down autumn zombie blaster</p>
    <div class="stack">
      <div>
        <label class="field" for="name-input">Your name</label>
        <input id="name-input" type="text" maxlength="16" placeholder="Player" value="${escapeHtml(o.name)}" />
      </div>
      <button id="btn-solo" class="btn">Single Player (Zombies)</button>
      <div class="row">
        <span class="tooltip" ${lobbyTip}><button id="btn-create" class="btn secondary" ${lobbyDisabled}>Create Lobby (PvP)</button></span>
        <span class="tooltip" ${lobbyTip}><button id="btn-join" class="btn secondary" ${lobbyDisabled}>Join Lobby (PvP)</button></span>
      </div>
      <p class="muted-text">${best}</p>
      <p class="muted-text">WASD / arrows to move, mouse to aim, hold left click to shoot. M toggles sound.</p>
    </div>
  `);

  showCredit(true);

  const input = panel.querySelector('#name-input');
  input.addEventListener('input', () => o.onNameChange(input.value));
  onClick(panel, 'btn-solo', o.onSolo);
  onClick(panel, 'btn-create', o.onCreateLobby);
  onClick(panel, 'btn-join', o.onJoinLobby);
}

// ---------------------------------------------------------------------------
// Solo upgrade shop
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {number} o.level      level just completed
 * @param {number} o.coins      coins available to spend
 * @param {{speed:number, damage:number, health:number}} o.upgrades current upgrade levels
 * @param {{speed:number, damage:number, health:number}} o.values  current stat values
 * @param {number} o.hp
 * @param {number} o.maxHp
 * @param {boolean} [o.animate]
 * @param {(key: string) => void} o.onBuy
 * @param {() => void} o.onNext
 */
export function showShop(o) {
  const rows = Object.entries(UPGRADES)
    .map(([key, up]) => {
      const lvl = o.upgrades[key];
      const maxed = lvl >= up.max;
      const cost = upgradeCost(key, lvl);
      const canBuy = !maxed && o.coins >= cost;
      const pips = Array.from({ length: up.max }, (_, i) => `<span class="pip${i < lvl ? ' on' : ''}"></span>`).join('');
      const next = maxed ? 'Maxed out' : `${o.values[key]} &rarr; ${o.values[key] + up.perLevel} ${up.unit}`;
      return `
        <div class="upgrade">
          <div class="info">
            <div class="name">${up.label} <span class="muted-text">Lv ${lvl}/${up.max}</span></div>
            <div class="muted-text">${next}</div>
            <div class="pips">${pips}</div>
          </div>
          <button class="btn" data-buy="${key}" ${canBuy ? '' : 'disabled'}>
            ${maxed ? 'MAX' : `Buy ${cost}`}
          </button>
        </div>`;
    })
    .join('');

  const panel = showPanel(
    `
    <h2>Level ${o.level} cleared!</h2>
    <p class="coins">Coins: ${o.coins}</p>
    <p class="muted-text">Health: ${Math.ceil(o.hp)} / ${o.maxHp}</p>
    <div class="stack" style="margin: 14px 0 18px">${rows}</div>
    <button id="btn-next" class="btn">Start level ${o.level + 1}</button>
  `,
    { wide: true, animate: o.animate !== false }
  );

  panel.querySelectorAll('[data-buy]').forEach((btn) => {
    btn.addEventListener('click', () => o.onBuy(btn.dataset.buy));
  });
  onClick(panel, 'btn-next', o.onNext);
}

// ---------------------------------------------------------------------------
// Solo game over
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {number} o.level
 * @param {number} o.kills
 * @param {number} o.coins       total coins collected this run
 * @param {number} o.bestLevel
 * @param {boolean} o.newBest
 * @param {() => void} o.onRetry
 * @param {() => void} o.onMenu
 */
export function showGameOver(o) {
  const panel = showPanel(`
    <h2>You got rotted!</h2>
    ${o.newBest ? '<p class="coins">New best level!</p>' : ''}
    <div class="stats">
      <span>Level reached</span><b>${o.level}</b>
      <span>Zombies killed</span><b>${o.kills}</b>
      <span>Coins collected</span><b>${o.coins}</b>
      <span>Best level</span><b>${o.bestLevel}</b>
    </div>
    <div class="row">
      <button id="btn-retry" class="btn">Try again</button>
      <button id="btn-menu" class="btn secondary">Main menu</button>
    </div>
  `);
  onClick(panel, 'btn-retry', o.onRetry);
  onClick(panel, 'btn-menu', o.onMenu);
}
