// Player settings, saved in localStorage as one JSON object.
//
//   settings.get('music')          -> 0.7
//   settings.set('music', 0.5)     -> saves and tells every listener
//   settings.onChange((key, value) => ...)
//
// Mute is not here: audio.js owns it (the corner button and M key).
import { load, save } from './storage.js';

const STORAGE_KEY = 'rotshot.settings';
const LANGUAGE_CODES = ['en', 'es', 'fr', 'de', 'zh'];

function browserLanguage() {
  const code = (typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en').slice(0, 2).toLowerCase();
  return LANGUAGE_CODES.includes(code) ? code : 'en';
}

const DEFAULTS = {
  language: browserLanguage(),
  master: 0.8, // 0..1
  music: 0.7,
  sfx: 0.9,
  screenShake: true,
  damageNumbers: true,
  ambient: true, // falling leaves, butterflies, motes, river sparkles
  // Multiplayer preferences (used once multiplayer exists)
  mpColor: 0, // index into the 4 player colours
  mpNameTags: true,
  mpPing: true,
  // Key bindings (KeyboardEvent.code per action, see controls.js)
  keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', dodge: 'Space', mute: 'KeyM' },
};

function readSaved() {
  try {
    const parsed = JSON.parse(load(STORAGE_KEY, '{}'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {}; // corrupted value: fall back to defaults
  }
}

class Settings {
  constructor() {
    // Only keep known keys with the right type
    const saved = readSaved();
    this.values = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS)) {
      if (typeof saved[key] === typeof DEFAULTS[key]) this.values[key] = saved[key];
    }
    // Key bindings: merge over the defaults, keeping only string values
    const keys = { ...DEFAULTS.keys };
    if (saved.keys && typeof saved.keys === 'object') {
      for (const action of Object.keys(keys)) {
        if (typeof saved.keys[action] === 'string' && saved.keys[action]) keys[action] = saved.keys[action];
      }
    }
    this.values.keys = keys;
    if (!LANGUAGE_CODES.includes(this.values.language)) this.values.language = DEFAULTS.language;
    this.listeners = new Set();
  }

  get(key) {
    return this.values[key];
  }

  set(key, value) {
    if (this.values[key] === value) return; // (objects are always new copies, so they save)
    this.values[key] = value;
    save(STORAGE_KEY, JSON.stringify(this.values));
    this.listeners.forEach((fn) => fn(key, value));
  }

  /** Listen for changes. Returns a function that stops listening. */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const settings = new Settings();
