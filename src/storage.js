// Tiny localStorage wrapper. Storage can throw (private mode, blocked
// cookies), so every access is wrapped and falls back to a default.

export function load(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore: the game still works, it just will not remember this.
  }
}
