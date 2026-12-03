// Rebindable keyboard controls.
//
// Bindings are stored in settings ('keys') as KeyboardEvent.code values such
// as 'KeyW' or 'Space', so they work the same on every keyboard layout.
// The arrow keys always move as well, whatever the bindings are.
import { settings } from './settings.js';

export const ACTIONS = ['up', 'down', 'left', 'right', 'dodge', 'mute'];

export const DEFAULT_KEYS = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  dodge: 'Space',
  mute: 'KeyM',
};

// Always-on alternates for movement
const ALTERNATES = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

/** Current key code for an action. */
export function keyFor(action) {
  const keys = settings.get('keys');
  return (keys && keys[action]) || DEFAULT_KEYS[action];
}

/**
 * Bind an action to a key. If another action already uses that key, the two
 * swap so nothing is ever left unbound.
 */
export function bindKey(action, code) {
  const keys = { ...DEFAULT_KEYS, ...settings.get('keys') };
  const other = ACTIONS.find((a) => a !== action && keys[a] === code);
  if (other) keys[other] = keys[action];
  keys[action] = code;
  settings.set('keys', keys);
}

export function resetKeys() {
  settings.set('keys', { ...DEFAULT_KEYS });
}

/** Short readable name for a key code ('KeyW' -> 'W', 'ArrowUp' -> '↑'). */
export function keyLabel(code) {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  const names = {
    Space: 'Space',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    ShiftLeft: 'L Shift',
    ShiftRight: 'R Shift',
    ControlLeft: 'L Ctrl',
    ControlRight: 'R Ctrl',
    AltLeft: 'L Alt',
    AltRight: 'R Alt',
    Enter: 'Enter',
    Tab: 'Tab',
    Backspace: 'Backspace',
    CapsLock: 'Caps',
  };
  return names[code] || code;
}

/** Is this keydown happening inside a text box? (then game keys are ignored) */
export function isTyping(e) {
  return e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
}

/**
 * Tracks which keys are held. Create one per game scene and call destroy()
 * when the scene shuts down.
 */
export class KeyState {
  constructor() {
    this.down = new Set();
    this.pressed = new Set(); // keys pressed since the last consume
    this.onDown = (e) => {
      if (isTyping(e)) return;
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      // Stop the page from scrolling with Space or the arrow keys
      if (e.code === 'Space' || e.code.startsWith('Arrow') || this.isBound(e.code)) e.preventDefault();
    };
    this.onUp = (e) => this.down.delete(e.code);
    // If the tab loses focus while a key is held, the key-up never arrives
    this.onBlur = () => {
      this.down.clear();
      this.pressed.clear();
    };
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }

  isBound(code) {
    return ACTIONS.some((a) => keyFor(a) === code);
  }

  /** Is the action's key (or its arrow alternate) held right now? */
  isDown(action) {
    return this.down.has(keyFor(action)) || (ALTERNATES[action] && this.down.has(ALTERNATES[action]));
  }

  /** True once per key press (for actions like dodge). */
  justPressed(action) {
    const code = keyFor(action);
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }

  /** Forget presses that were not used this frame (so they do not linger). */
  endFrame() {
    this.pressed.clear();
  }

  destroy() {
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
