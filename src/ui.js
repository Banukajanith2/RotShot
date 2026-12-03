// DOM overlay menus. Every panel is plain HTML placed inside #ui.
// Only one panel is shown at a time. Buttons call the handlers passed in.
// All text goes through t() so it follows the language setting.
import { UPGRADES, upgradeCost } from '../shared/constants.js';
import { audio } from './audio.js';
import { settings } from './settings.js';
import { t, LANGUAGES } from './i18n.js';
import { ACTIONS, keyFor, keyLabel, bindKey, resetKeys, isTyping } from './controls.js';

const root = document.getElementById('ui');

// The 4 multiplayer player colours (same order as the player textures)
export const MP_COLORS = [
  { css: '#3d8bd9', key: 'color.blue' },
  { css: '#d94a3d', key: 'color.red' },
  { css: '#49b85a', key: 'color.green' },
  { css: '#9b59d0', key: 'color.purple' },
];

// Every enabled menu button clicks, except shop "Buy" buttons, which play the
// upgrade sound from the game instead.
root.addEventListener('click', (e) => {
  const btn = e.target.closest('.btn, .choice, .swatch');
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
  const render = () => {
    const muted = audio.muted;
    btn.innerHTML = muted ? SOUND_OFF_ICON : SOUND_ON_ICON;
    const label = muted ? t('sound.unmute') : t('sound.mute');
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(muted));
  };
  render();
  audio.onMuteChange(render);
  settings.onChange((key) => key === 'language' && render());

  btn.addEventListener('click', () => {
    audio.toggleMute();
    audio.play('uiClick');
    btn.blur(); // so Space or Enter do not toggle it again while playing
  });

  window.addEventListener('keydown', (e) => {
    // The mute key (M by default, rebindable). Ignored while typing.
    if (e.code === keyFor('mute') && !isTyping(e) && !e.repeat) audio.toggleMute();
  });

  document.documentElement.lang = settings.get('language');
  settings.onChange((key, value) => {
    if (key === 'language') document.documentElement.lang = value;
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

/**
 * A multiplayer player's display name: what they typed, or "Player 2" (in the
 * viewer's language) if they left the name empty. Not escaped.
 */
export function playerLabel(p) {
  return p.name || t('mp.playerN', { n: p.num });
}

// Replace the current panel. `animate` = false avoids the pop-in when we
// only refresh the same panel (for example after buying an upgrade).
function showPanel(html, { wide = false, animate = true } = {}) {
  showCredit(false); // only the main menu turns it back on
  root.innerHTML = `<div class="panel${wide ? ' wide' : ''}">${html}</div>`;
  const panel = root.firstElementChild;
  if (!animate) panel.style.animation = 'none';
  fitOnOneLine(panel);
  return panel;
}

// Titles, buttons and setting labels must never wrap onto a second line.
// They are styled with `white-space: nowrap`; if a (translated) text is still
// too wide for its space, shrink its font a little at a time until it fits.
const ONE_LINE = 'h2, .btn, .setting-label, .choice';
const TITLE_MIN_PX = 16; // same as the subtitle text
function fitOnOneLine(panel) {
  for (const el of panel.querySelectorAll(ONE_LINE)) {
    el.style.fontSize = '';
    let size = parseFloat(getComputedStyle(el).fontSize);
    const min = el.tagName === 'H2' ? TITLE_MIN_PX : 11;
    while (el.scrollWidth > el.clientWidth + 1 && size > min) {
      size -= 1;
      el.style.fontSize = `${size}px`;
    }
  }
}

// Panels are re-fitted when the window size changes (e.g. phone rotation)
window.addEventListener('resize', () => {
  const panel = root.firstElementChild;
  if (panel) fitOnOneLine(panel);
});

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

// Back button shared by every sub-menu
const backButton = () =>
  `<button id="btn-back" class="back-chevron" title="${escapeHtml(t('common.back'))}" aria-label="${escapeHtml(t('common.back'))}">
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>`;

// Header row for sub-menus: round Back button, centred title, and an empty
// spacer as wide as the button so the title stays centred in the panel.
const panelHeader = (title) => `<div class="panel-header">${backButton()}<h2>${title}</h2><span class="header-spacer"></span></div>`;

// ---------------------------------------------------------------------------
// Main menu
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {string} o.name           current player name
 * @param {boolean} [o.animate]
 * @param {(name: string) => void} o.onNameChange
 * @param {() => void} o.onSolo
 * @param {() => void} o.onMultiplayer
 * @param {() => void} o.onAchievements
 * @param {() => void} o.onSettings
 */
export function showMainMenu(o) {
  // The controls hint shows the player's own key bindings
  const move = ['up', 'left', 'down', 'right'].map((a) => keyLabel(keyFor(a))).join('');
  const controls = t('menu.controls', { move, dodge: keyLabel(keyFor('dodge')), mute: keyLabel(keyFor('mute')) });
  const panel = showPanel(
    `
    <h1 class="title">RotShot</h1>
    <p class="subtitle">${t('menu.subtitle')}</p>
    <div class="stack">
      <div>
        <label class="field" for="name-input">${t('menu.name')}</label>
        <input id="name-input" type="text" maxlength="16" placeholder="${escapeHtml(t('menu.namePlaceholder'))}" value="${escapeHtml(o.name)}" />
      </div>
      <button id="btn-solo" class="btn">${t('menu.solo')}</button>
      <button id="btn-multi" class="btn">${t('menu.multi')}</button>
      <div class="row">
        <button id="btn-achievements" class="btn secondary">${t('menu.achievements')}</button>
        <button id="btn-settings" class="btn secondary">${t('menu.settings')}</button>
      </div>
      <p class="muted-text">${escapeHtml(controls)}</p>
    </div>
  `,
    { animate: o.animate !== false }
  );
  showCredit(true);

  const input = panel.querySelector('#name-input');
  input.addEventListener('input', () => o.onNameChange(input.value));
  onClick(panel, 'btn-solo', o.onSolo);
  onClick(panel, 'btn-multi', o.onMultiplayer);
  onClick(panel, 'btn-achievements', o.onAchievements);
  onClick(panel, 'btn-settings', o.onSettings);
}

// ---------------------------------------------------------------------------
// Achievements: the top 3 single player runs
// ---------------------------------------------------------------------------
// Each stat is an icon + number (icons keep the line short in every
// language; the translated name shows on hover and to screen readers).
const STAT_ICONS = {
  // skull
  kills: `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.5c-3.3 0-5.7 2.3-5.7 5.3 0 1.8.8 3.1 2 3.9V13h1.6v-1.4h1.3V13h1.6v-1.4h1.3V13h1.6v-2.3c1.2-.8 2-2.1 2-3.9 0-3-2.4-5.3-5.7-5.3z" fill="#3b2414"/><circle cx="5.7" cy="7.2" r="1.5" fill="#fff3dc"/><circle cx="10.3" cy="7.2" r="1.5" fill="#fff3dc"/></svg>`,
  // flame
  streak: `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8.6 1C9 4 12.5 5.5 12.5 9.6 12.5 12.6 10.4 15 8 15s-4.5-2.2-4.5-5c0-2.3 1.3-3.6 2.4-4.6.1 1.4.7 2.3 1.6 2.6C7.3 6 6.7 3.5 8.6 1z" fill="#e0582a" stroke="#3b2414" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 14c-1.1 0-2-.9-2-2.2 0-1.2.9-2 1.6-2.8.2 1 .8 1.5 1.3 1.6.2-.6.1-1.3.1-1.3.6.6 1 1.4 1 2.4C10 13.1 9.1 14 8 14z" fill="#ffd970"/></svg>`,
  // green cross (revives in co-op)
  revives: `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 1.8h4v4.2h4.2v4H10v4.2H6V10H1.8V6H6z" fill="#6cc24a" stroke="#3b2414" stroke-width="1.4" stroke-linejoin="round"/></svg>`,
  // coin
  coins: `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="6.6" fill="#f2b33d" stroke="#8a5a10" stroke-width="1.6"/><circle cx="7.2" cy="7.2" r="2.6" fill="#ffd970"/></svg>`,
};

function runStat(kind, label, value) {
  const name = escapeHtml(label);
  return `<span class="run-stat" title="${name}" aria-label="${name}: ${value}">${STAT_ICONS[kind]}<b>${value}</b></span>`;
}
/**
 * @param {object} o
 * @param {Array<{level:number, kills:number, coins:number, streak:number, date:string}>} o.runs
 * @param {boolean} [o.animate]
 * @param {() => void} o.onBack
 */
export function showAchievements(o) {
  const lang = settings.get('language');
  const date = (iso) => {
    try {
      return new Date(iso).toLocaleDateString(lang, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };
  const cards = o.runs.length
    ? o.runs
        .map(
          (r, i) => `
      <div class="run-card rank-${i + 1}">
        <div class="medal">${i + 1}</div>
        <div class="run-info">
          <div class="run-head">
            <span class="run-level">${t('ach.level', { n: r.level })}</span>
            <span class="run-date">${escapeHtml(date(r.date))}</span>
          </div>
          <div class="run-stats">
            ${runStat('kills', t('ach.kills'), r.kills)}
            ${runStat('streak', t('ach.streak'), r.streak)}
            ${runStat('coins', t('ach.coins'), r.coins)}
          </div>
        </div>
      </div>`
        )
        .join('')
    : `<p class="muted-text">${t('ach.none')}</p>`;

  const panel = showPanel(
    `
    ${panelHeader(`${t('ach.title')}`)}
    <p class="subtitle">${t('ach.topRuns')}</p>
    <div class="stack">${cards}</div>
  `,
    { animate: o.animate !== false }
  );
  onClick(panel, 'btn-back', o.onBack);
}

// ---------------------------------------------------------------------------
// Multiplayer menu
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {boolean} o.lobbiesEnabled whether the lobby buttons work yet
 * @param {boolean} [o.animate]
 * @param {() => void} [o.onCreateLobby]
 * @param {() => void} [o.onJoinLobby]
 * @param {() => void} o.onSettings
 * @param {() => void} o.onBack
 * @param {string} [o.error] message shown under the buttons (e.g. "the host left")
 */
export function showMultiplayerMenu(o) {
  const tip = o.lobbiesEnabled ? '' : `data-tip="${escapeHtml(t('multi.comingSoon'))}"`;
  const disabled = o.lobbiesEnabled ? '' : 'disabled';
  const panel = showPanel(
    `
    ${panelHeader(`${t('multi.title')}`)}
    <p class="subtitle">${t('multi.subtitle')}</p>
    <div class="stack">
      <span class="tooltip" ${tip}><button id="btn-create" class="btn" ${disabled}>${t('multi.create')}</button></span>
      <span class="tooltip" ${tip}><button id="btn-join" class="btn" ${disabled}>${t('multi.join')}</button></span>
      <button id="btn-mp-settings" class="btn secondary">${t('multi.settings')}</button>
    </div>
    ${o.error ? `<p class="error-text" role="alert">${escapeHtml(o.error)}</p>` : ''}
  `,
    { animate: o.animate !== false }
  );
  onClick(panel, 'btn-create', o.onCreateLobby);
  onClick(panel, 'btn-join', o.onJoinLobby);
  onClick(panel, 'btn-mp-settings', o.onSettings);
  onClick(panel, 'btn-back', o.onBack);
}

// ---------------------------------------------------------------------------
// Connecting to the multiplayer server
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {boolean} o.waking   it is taking a while: explain the server is waking up
 * @param {boolean} [o.animate]
 * @param {() => void} o.onBack  cancel
 */
export function showConnecting(o) {
  const panel = showPanel(
    `
    ${panelHeader(t('net.connecting'))}
    <div class="spinner" aria-hidden="true"></div>
    <p class="muted-text" role="status">${o.waking ? t('net.waking') : '&nbsp;'}</p>
  `,
    { animate: o.animate !== false }
  );
  onClick(panel, 'btn-back', o.onBack);
}

// ---------------------------------------------------------------------------
// Join a lobby by invite code
// ---------------------------------------------------------------------------
/** "abcd" -> "ABC D": capitals, no symbols, a space after the first 3. */
function formatTypedCode(text) {
  const bare = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return bare.length > 3 ? `${bare.slice(0, 3)} ${bare.slice(3)}` : bare;
}

/**
 * @param {object} o
 * @param {string} [o.code]   code typed so far
 * @param {string} [o.error]  message to show under the field
 * @param {boolean} [o.animate]
 * @param {(code: string) => void} o.onInput
 * @param {(code: string) => void} o.onJoin
 * @param {() => void} o.onBack
 */
export function showJoinLobby(o) {
  const panel = showPanel(
    `
    ${panelHeader(t('join.title'))}
    <div class="stack">
      <div>
        <label class="field" for="code-input">${t('join.code')}</label>
        <input id="code-input" class="code-input" type="text" maxlength="7" placeholder="ABC DEF"
          autocomplete="off" autocapitalize="characters" spellcheck="false" value="${escapeHtml(formatTypedCode(o.code ?? ''))}" />
      </div>
      <p class="error-text" role="alert">${o.error ? escapeHtml(o.error) : ''}</p>
      <button id="btn-join-go" class="btn">${t('join.button')}</button>
    </div>
  `,
    { animate: o.animate !== false }
  );
  const input = panel.querySelector('#code-input');
  input.addEventListener('input', () => {
    input.value = formatTypedCode(input.value);
    o.onInput(input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') o.onJoin(input.value);
  });
  onClick(panel, 'btn-join-go', () => o.onJoin(input.value));
  onClick(panel, 'btn-back', o.onBack);
  input.focus();
}

// ---------------------------------------------------------------------------
// Lobby: invite code, players, colours, Start (host only)
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {{code:string, hostId:string, players:Array<{id:string,name:string,color:number}>}} o.lobby
 * @param {string} o.you        our player id
 * @param {string} o.codeText   the code formatted for display ("ABC DEF")
 * @param {number} o.maxPlayers
 * @param {number} o.minPlayers
 * @param {boolean} o.canStart  false until co-op games exist
 * @param {boolean} [o.animate]
 * @param {(color: number) => void} o.onColor
 * @param {() => void} o.onStart
 * @param {() => void} o.onBack  leave the lobby
 */
export function showLobby(o) {
  const { lobby } = o;
  const isHost = lobby.hostId === o.you;
  const me = lobby.players.find((p) => p.id === o.you);

  const rows = [];
  for (let i = 0; i < o.maxPlayers; i++) {
    const p = lobby.players[i];
    if (!p) {
      rows.push(`<div class="lobby-player empty"><span class="dot"></span><span class="lobby-name">${t('lobby.empty')}</span></div>`);
      continue;
    }
    const tags = [
      p.id === lobby.hostId ? `<span class="tag host">${t('lobby.host')}</span>` : '',
      p.id === o.you ? `<span class="tag">${t('lobby.you')}</span>` : '',
    ].join('');
    rows.push(
      `<div class="lobby-player"><span class="dot" style="--dot:${MP_COLORS[p.color].css}"></span><span class="lobby-name">${escapeHtml(playerLabel(p))}</span>${tags}</div>`
    );
  }

  const taken = new Set(lobby.players.filter((p) => p.id !== o.you).map((p) => p.color));
  const swatches = MP_COLORS.map((c, i) => {
    const label = escapeHtml(t(c.key));
    return `<button class="swatch${me?.color === i ? ' on' : ''}" data-color="${i}" style="--swatch:${c.css}" title="${label}" aria-label="${label}" ${taken.has(i) ? 'disabled' : ''}></button>`;
  }).join('');

  let action;
  if (isHost) {
    const enough = lobby.players.length >= o.minPlayers;
    const tip = !o.canStart ? t('multi.comingSoon') : enough ? '' : t('lobby.needPlayers');
    action = `<span class="tooltip" ${tip ? `data-tip="${escapeHtml(tip)}"` : ''}><button id="btn-start" class="btn" ${o.canStart && enough ? '' : 'disabled'}>${t('lobby.start')}</button></span>`;
  } else {
    action = `<p class="muted-text">${t('lobby.waitHost')}</p>`;
  }

  const panel = showPanel(
    `
    ${panelHeader(t('lobby.title'))}
    <p class="field-caption">${t('lobby.code')}</p>
    <div class="lobby-code-row">
      <span class="lobby-code" id="lobby-code">${escapeHtml(o.codeText)}</span>
      <button id="btn-copy" class="btn small secondary">${t('lobby.copy')}</button>
    </div>
    <h3 class="settings-section">${t('lobby.players', { n: lobby.players.length, max: o.maxPlayers })}</h3>
    <div class="lobby-players">${rows.join('')}</div>
    <div class="settings-list">${settingRow(t('lobby.color'), `<div class="choices">${swatches}</div>`)}</div>
    <div class="stack lobby-action">${action}</div>
  `,
    { animate: o.animate !== false }
  );

  const copy = panel.querySelector('#btn-copy');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(o.codeText);
    } catch {
      // Clipboard blocked: select the code so the player can copy it by hand
      const range = document.createRange();
      range.selectNodeContents(panel.querySelector('#lobby-code'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    copy.textContent = t('lobby.copied');
    setTimeout(() => {
      if (copy.isConnected) copy.textContent = t('lobby.copy');
    }, 1500);
  });
  panel.querySelectorAll('[data-color]').forEach((btn) => {
    btn.addEventListener('click', () => o.onColor(Number(btn.dataset.color)));
  });
  onClick(panel, 'btn-start', o.onStart);
  onClick(panel, 'btn-back', o.onBack);
}

// ---------------------------------------------------------------------------
// Settings building blocks
// ---------------------------------------------------------------------------
function settingRow(label, control) {
  return `<div class="setting-row"><span class="setting-label">${label}</span><div class="setting-control">${control}</div></div>`;
}

function toggle(id, on) {
  return `<button id="${id}" class="choice toggle${on ? ' on' : ''}" aria-pressed="${on}">${on ? t('common.on') : t('common.off')}</button>`;
}

function slider(key) {
  const value = Math.round(settings.get(key) * 100);
  return `<input type="range" class="slider" data-volume="${key}" min="0" max="100" step="5" value="${value}" />
    <span class="slider-value" data-volume-label="${key}">${value}%</span>`;
}

// Wire an On/Off toggle button to a boolean setting (or a custom getter/setter)
function wireToggle(panel, id, get, set) {
  const el = panel.querySelector(`#${id}`);
  el.addEventListener('click', () => {
    const next = !get();
    set(next);
    el.classList.toggle('on', next);
    el.setAttribute('aria-pressed', String(next));
    el.textContent = next ? t('common.on') : t('common.off');
  });
}

// ---------------------------------------------------------------------------
// General settings
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {boolean} [o.animate]
 * @param {() => void} o.onControls  open Settings > Controls
 * @param {() => void} o.onBack
 * @param {() => void} o.onReset     clear saved progress
 */
export function showSettings(o) {
  const langs = LANGUAGES.map(
    (l) => `<option value="${l.code}" lang="${l.code}"${settings.get('language') === l.code ? ' selected' : ''}>${l.name}</option>`
  ).join('');

  const panel = showPanel(
    `
    ${panelHeader(`${t('settings.title')}`)}
    <div class="settings-list">
      <h3 class="settings-section">${t('settings.general')}</h3>
      ${settingRow(t('settings.language'), `<select id="set-language" class="select">${langs}</select>`)}
      ${settingRow(t('settings.controls'), `<button id="btn-controls" class="choice">&rarr;</button>`)}
      <h3 class="settings-section">${t('settings.audio')}</h3>
      ${settingRow(t('settings.sound'), toggle('set-sound', !audio.muted))}
      ${settingRow(t('settings.master'), slider('master'))}
      ${settingRow(t('settings.music'), slider('music'))}
      ${settingRow(t('settings.sfx'), slider('sfx'))}
      <h3 class="settings-section">${t('settings.gameplay')}</h3>
      ${settingRow(t('settings.shake'), toggle('set-shake', settings.get('screenShake')))}
      ${settingRow(t('settings.damageNumbers'), toggle('set-numbers', settings.get('damageNumbers')))}
      ${settingRow(t('settings.ambient'), toggle('set-ambient', settings.get('ambient')))}
    </div>
    <button id="set-reset" class="btn small danger reset-btn">${t('settings.reset')}</button>
  `,
    { animate: o.animate !== false }
  );
  onClick(panel, 'btn-controls', o.onControls);

  // Language: re-renders the whole menu through the settings listener
  const language = panel.querySelector('#set-language');
  language.addEventListener('change', () => {
    audio.play('uiClick');
    settings.set('language', language.value);
  });

  // Volume sliders update live
  panel.querySelectorAll('[data-volume]').forEach((input) => {
    const key = input.dataset.volume;
    const label = panel.querySelector(`[data-volume-label="${key}"]`);
    input.addEventListener('input', () => {
      settings.set(key, Number(input.value) / 100);
      label.textContent = `${input.value}%`;
    });
  });

  wireToggle(panel, 'set-sound', () => !audio.muted, (on) => audio.setMuted(!on));
  wireToggle(panel, 'set-shake', () => settings.get('screenShake'), (on) => settings.set('screenShake', on));
  wireToggle(panel, 'set-numbers', () => settings.get('damageNumbers'), (on) => settings.set('damageNumbers', on));
  wireToggle(panel, 'set-ambient', () => settings.get('ambient'), (on) => settings.set('ambient', on));

  // Reset progress needs a second click to confirm
  const reset = panel.querySelector('#set-reset');
  reset.addEventListener('click', () => {
    if (reset.dataset.confirm !== '1') {
      reset.dataset.confirm = '1';
      reset.textContent = t('settings.resetConfirm');
      return;
    }
    o.onReset();
    reset.textContent = t('settings.resetDone');
    reset.disabled = true;
  });

  onClick(panel, 'btn-back', o.onBack);
}

// ---------------------------------------------------------------------------
// Settings > Controls: rebind keys
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {boolean} [o.animate]
 * @param {() => void} o.onBack
 */
export function showControls(o) {
  const rows = ACTIONS.map((a) =>
    settingRow(t(`keys.${a}`), `<button class="choice keybind" data-action="${a}">${escapeHtml(keyLabel(keyFor(a)))}</button>`)
  ).join('');

  const panel = showPanel(
    `
    ${panelHeader(`${t('settings.controls')}`)}
    <div class="settings-list">${rows}</div>
    <p class="muted-text">${t('keys.note')}</p>
    <button id="btn-reset-keys" class="btn small secondary">${t('keys.reset')}</button>
  `,
    { animate: o.animate !== false }
  );

  const refresh = () =>
    panel.querySelectorAll('[data-action]').forEach((b) => {
      b.textContent = keyLabel(keyFor(b.dataset.action));
      b.classList.remove('listening');
    });

  // Click a key button, then press the new key. Listening in the capture
  // phase and stopping the event means Esc only cancels the rebind (it does
  // not also leave the menu) and the key does nothing else.
  let stopListening = null;
  panel.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopListening?.();
      refresh();
      btn.classList.add('listening');
      btn.textContent = t('keys.press');
      const onKey = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopListening();
        if (e.code !== 'Escape') bindKey(btn.dataset.action, e.code);
        refresh();
        audio.play('uiClick');
      };
      stopListening = () => {
        window.removeEventListener('keydown', onKey, true);
        stopListening = null;
      };
      window.addEventListener('keydown', onKey, true);
    });
  });

  onClick(panel, 'btn-reset-keys', () => {
    stopListening?.();
    resetKeys();
    refresh();
  });
  onClick(panel, 'btn-back', () => {
    stopListening?.();
    o.onBack();
  });
}

/** True while the Controls page is waiting for a key press. */
export function isCapturingKey() {
  return !!root.querySelector('.keybind.listening');
}

// ---------------------------------------------------------------------------
// Multiplayer settings
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {boolean} [o.animate]
 * @param {() => void} o.onBack
 */
export function showMultiplayerSettings(o) {
  const swatches = MP_COLORS.map(
    (c, i) =>
      `<button class="swatch${settings.get('mpColor') === i ? ' on' : ''}" data-color="${i}" style="--swatch:${c.css}" title="${escapeHtml(t(c.key))}" aria-label="${escapeHtml(t(c.key))}"></button>`
  ).join('');

  const panel = showPanel(
    `
    ${panelHeader(`${t('mpset.title')}`)}
    <div class="settings-list">
      ${settingRow(t('mpset.color'), `<div class="choices">${swatches}</div>`)}
      ${settingRow(t('mpset.nameTags'), toggle('mp-names', settings.get('mpNameTags')))}
      ${settingRow(t('mpset.ping'), toggle('mp-ping', settings.get('mpPing')))}
    </div>
    <p class="muted-text">${t('mpset.note')}</p>
  `,
    { animate: o.animate !== false }
  );

  panel.querySelectorAll('[data-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      settings.set('mpColor', Number(btn.dataset.color));
      panel.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('on', b === btn));
    });
  });
  wireToggle(panel, 'mp-names', () => settings.get('mpNameTags'), (on) => settings.set('mpNameTags', on));
  wireToggle(panel, 'mp-ping', () => settings.get('mpPing'), (on) => settings.set('mpPing', on));
  onClick(panel, 'btn-back', o.onBack);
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
 * @param {string} [o.nextLabel]     co-op: "Ready" / "Waiting for team (1/3)"
 * @param {boolean} [o.nextDisabled] co-op: already marked ready
 */
export function showShop(o) {
  const rows = Object.entries(UPGRADES)
    .map(([key, up]) => {
      const lvl = o.upgrades[key];
      const maxed = lvl >= up.max;
      const cost = upgradeCost(key, lvl);
      const canBuy = !maxed && o.coins >= cost;
      const pips = Array.from({ length: up.max }, (_, i) => `<span class="pip${i < lvl ? ' on' : ''}"></span>`).join('');
      const next = maxed ? t('shop.maxed') : `${o.values[key]} &rarr; ${o.values[key] + up.perLevel} ${t(`unit.${key}`)}`;
      return `
        <div class="upgrade">
          <div class="info">
            <div class="name">${t(`upg.${key}`)} <span class="muted-text">${t('shop.lv', { n: lvl, max: up.max })}</span></div>
            <div class="muted-text">${next}</div>
            <div class="pips">${pips}</div>
          </div>
          <button class="btn" data-buy="${key}" ${canBuy ? '' : 'disabled'}>
            ${maxed ? t('shop.max') : t('shop.buy', { n: cost })}
          </button>
        </div>`;
    })
    .join('');

  const panel = showPanel(
    `
    <h2>${t('shop.cleared', { n: o.level })}</h2>
    <p class="coins">${t('shop.coins', { n: o.coins })}</p>
    <p class="muted-text">${t('shop.health', { hp: Math.ceil(o.hp), max: o.maxHp })}</p>
    <div class="stack" style="margin: 14px 0 18px">${rows}</div>
    <button id="btn-next" class="btn" ${o.nextDisabled ? 'disabled' : ''}>${o.nextLabel ? escapeHtml(o.nextLabel) : t('shop.start', { n: o.level + 1 })}</button>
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
 * @param {number} [o.streak]      longest Rot Streak this run
 * @param {number} [o.bestStreak]  longest Rot Streak ever (localStorage)
 * @param {() => void} o.onRetry
 * @param {() => void} o.onMenu
 */
export function showGameOver(o) {
  const panel = showPanel(`
    <h2>${t('over.title')}</h2>
    ${o.newBest ? `<p class="coins">${t('over.newBest')}</p>` : ''}
    <div class="stats">
      <span>${t('over.level')}</span><b>${o.level}</b>
      <span>${t('over.kills')}</span><b>${o.kills}</b>
      <span>${t('over.coins')}</span><b>${o.coins}</b>
      <span>${t('over.streak')}</span><b>${o.streak ?? 0}</b>
      <span>${t('over.bestLevel')}</span><b>${o.bestLevel}</b>
      <span>${t('over.bestStreak')}</span><b>${o.bestStreak ?? 0}</b>
    </div>
    <div class="row">
      <button id="btn-retry" class="btn">${t('over.retry')}</button>
      <button id="btn-menu" class="btn secondary">${t('over.menu')}</button>
    </div>
  `);
  onClick(panel, 'btn-retry', o.onRetry);
  onClick(panel, 'btn-menu', o.onMenu);
}

// ---------------------------------------------------------------------------
// In-game pause button (top left, before the health bar)
// ---------------------------------------------------------------------------
const pauseBtn = document.getElementById('pause-btn');
let pauseHandler = null;
pauseBtn.addEventListener('click', () => {
  audio.play('uiClick');
  pauseBtn.blur(); // so Space (dodge) does not press it again
  pauseHandler?.();
});

/** Show or hide the pause button; `onClick` is what it does while shown. */
export function setPauseButton(visible, onClick) {
  pauseBtn.hidden = !visible;
  if (onClick) pauseHandler = onClick;
  const label = t('pause.title');
  pauseBtn.title = `${label} (Esc)`;
  pauseBtn.setAttribute('aria-label', label);
}

// ---------------------------------------------------------------------------
// Pause menu (Esc during a game)
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {() => void} o.onContinue
 * @param {() => void} o.onMenu
 */
export function showPauseMenu(o) {
  const panel = showPanel(`
    <h2>${t('pause.title')}</h2>
    <div class="stack">
      <button id="btn-continue" class="btn">${t('pause.continue')}</button>
      <button id="btn-pause-menu" class="btn secondary">${t('pause.menu')}</button>
    </div>
    <p class="muted-text">${t('pause.hint')}</p>
  `);
  onClick(panel, 'btn-continue', o.onContinue);
  onClick(panel, 'btn-pause-menu', o.onMenu);
}

// ---------------------------------------------------------------------------
// Co-op: in-game menu (Esc). The game keeps running for the team meanwhile.
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {() => void} o.onContinue
 * @param {() => void} o.onLeave
 */
export function showCoopMenu(o) {
  const panel = showPanel(`
    <h2>${t('coop.menuTitle')}</h2>
    <div class="stack">
      <button id="btn-continue" class="btn">${t('pause.continue')}</button>
      <button id="btn-leave" class="btn secondary">${t('coop.leave')}</button>
    </div>
    <p class="muted-text">${t('coop.menuHint')}</p>
  `);
  onClick(panel, 'btn-continue', o.onContinue);
  onClick(panel, 'btn-leave', o.onLeave);
}

// ---------------------------------------------------------------------------
// Co-op: game over with the team's scores
// ---------------------------------------------------------------------------
/**
 * @param {object} o
 * @param {number} o.level  the level the team reached
 * @param {Array<{id:string, name:string, num:number, color:number, kills:number, coins:number, revives:number}>} o.players
 * @param {string} o.you
 * @param {() => void} o.onLobby
 * @param {() => void} o.onMenu
 */
export function showCoopOver(o) {
  // Ranked by kills (coins break a tie); number 1 is the top player
  const ranked = [...o.players].sort((a, b) => b.kills - a.kills || b.coins - a.coins);
  const rows = ranked
    .map((p, i) => {
      const color = MP_COLORS[p.color]?.css ?? '#fff3dc';
      const you = p.id === o.you ? `<span class="tag">${t('lobby.you')}</span>` : '';
      const top = i === 0 ? `<span class="tag host">${t('coop.topPlayer')}</span>` : '';
      return `
      <div class="lobby-player result-row rank-${i + 1}">
        <span class="medal small">${i + 1}</span>
        <span class="dot" style="--dot:${color}"></span>
        <div class="result-main">
          <div class="result-top"><span class="lobby-name">${escapeHtml(playerLabel(p))}</span>${top}${you}</div>
          <div class="result-stats">
            ${runStat('kills', t('ach.kills'), p.kills)}
            ${runStat('coins', t('ach.coins'), p.coins)}
            ${runStat('revives', t('coop.revives'), p.revives ?? 0)}
          </div>
        </div>
      </div>`;
    })
    .join('');
  const panel = showPanel(`
    <h2>${t('over.title')}</h2>
    <p class="coins">${t('coop.reached', { n: o.level })}</p>
    <div class="lobby-players">${rows}</div>
    <div class="row">
      <button id="btn-lobby" class="btn">${t('coop.toLobby')}</button>
      <button id="btn-menu" class="btn secondary">${t('over.menu')}</button>
    </div>
  `);
  onClick(panel, 'btn-lobby', o.onLobby);
  onClick(panel, 'btn-menu', o.onMenu);
}
