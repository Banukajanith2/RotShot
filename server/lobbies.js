// Lobby bookkeeping for co-op multiplayer. Pure logic (no sockets), so the
// server and tests can use it directly.
//
// A lobby has a 6 character invite code, up to MP.MAX_PLAYERS players and one
// host (the creator). If the host leaves, the lobby closes for everyone.
import { MP, normalizeCode } from '../shared/constants.js';

/**
 * Clean a player name: no control characters, trimmed, capped. May be '':
 * players without a name are shown as "Player <num>" in their own language.
 */
export function cleanName(name) {
  const text = typeof name === 'string' ? name : '';
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, MP.NAME_MAX).trim();
}

/** A colour index 0..COLORS-1, or 0 for anything invalid. */
export function cleanColor(color) {
  return Number.isInteger(color) && color >= 0 && color < MP.COLORS ? color : 0;
}

function randomCode() {
  let code = '';
  for (let i = 0; i < MP.CODE_LENGTH; i++) {
    code += MP.CODE_ALPHABET[Math.floor(Math.random() * MP.CODE_ALPHABET.length)];
  }
  return code;
}

export class Lobbies {
  constructor() {
    this.byCode = new Map(); // code -> lobby
    this.byPlayer = new Map(); // player id -> lobby
  }

  get count() {
    return this.byCode.size;
  }

  lobbyOf(playerId) {
    return this.byPlayer.get(playerId) ?? null;
  }

  /** Create a lobby with this player as host. Leaves any current lobby first. */
  create(playerId, name, color) {
    this.leave(playerId);
    let code;
    do code = randomCode();
    while (this.byCode.has(code));
    const lobby = { code, hostId: playerId, state: 'lobby', players: [] };
    this.byCode.set(code, lobby);
    this.addPlayer(lobby, playerId, name, color);
    return { lobby };
  }

  /** Join by code. Returns { lobby } or { error: 'badCode' | 'notFound' | 'full' | 'started' }. */
  join(playerId, rawCode, name, color) {
    const code = normalizeCode(rawCode);
    if (code.length !== MP.CODE_LENGTH) return { error: 'badCode' };
    const lobby = this.byCode.get(code);
    if (!lobby) return { error: 'notFound' };
    if (lobby.players.some((p) => p.id === playerId)) return { lobby }; // already in it
    if (lobby.state !== 'lobby') return { error: 'started' };
    if (lobby.players.length >= MP.MAX_PLAYERS) return { error: 'full' };
    this.leave(playerId);
    this.addPlayer(lobby, playerId, name, color);
    return { lobby };
  }

  addPlayer(lobby, playerId, name, color) {
    lobby.players.push({
      id: playerId,
      name: cleanName(name),
      num: this.freeNumber(lobby),
      color: this.freeColor(lobby, cleanColor(color)),
    });
    this.byPlayer.set(playerId, lobby);
  }

  /**
   * Player number 1..MAX_PLAYERS in joining order: the host is always 1, and a
   * newcomer takes the lowest number nobody in the lobby has (so if Player 2
   * leaves, the next to join becomes Player 2). Unnamed players are shown as
   * "Player <num>", so two of them can never look the same.
   */
  freeNumber(lobby) {
    const used = new Set(lobby.players.map((p) => p.num));
    let n = 1;
    while (used.has(n)) n++;
    return n;
  }

  /** The wanted colour if nobody has it, otherwise the first free one. */
  freeColor(lobby, wanted, exceptId = null) {
    const taken = new Set(lobby.players.filter((p) => p.id !== exceptId).map((p) => p.color));
    if (!taken.has(wanted)) return wanted;
    for (let c = 0; c < MP.COLORS; c++) if (!taken.has(c)) return c;
    return wanted; // cannot happen while MAX_PLAYERS <= COLORS
  }

  /** Change colour if it is free. Returns the lobby, or null if nothing changed. */
  setColor(playerId, color) {
    const lobby = this.lobbyOf(playerId);
    if (!lobby || !Number.isInteger(color) || color < 0 || color >= MP.COLORS) return null;
    if (lobby.players.some((p) => p.id !== playerId && p.color === color)) return null;
    const me = lobby.players.find((p) => p.id === playerId);
    if (me.color === color) return null;
    me.color = color;
    return lobby;
  }

  /**
   * Remove a player from their lobby.
   * Returns { lobby, closed } (closed = the host left, so the lobby is gone),
   * or null if they were not in a lobby.
   */
  leave(playerId) {
    const lobby = this.lobbyOf(playerId);
    if (!lobby) return null;
    this.byPlayer.delete(playerId);
    lobby.players = lobby.players.filter((p) => p.id !== playerId);
    if (lobby.hostId === playerId || lobby.players.length === 0) {
      for (const p of lobby.players) this.byPlayer.delete(p.id);
      this.byCode.delete(lobby.code);
      return { lobby, closed: true };
    }
    return { lobby, closed: false };
  }

  /** Host starts the game. Returns { lobby } or { error: 'notHost' | 'needPlayers' | 'started' | 'noLobby' }. */
  start(playerId) {
    const lobby = this.lobbyOf(playerId);
    if (!lobby) return { error: 'noLobby' };
    if (lobby.hostId !== playerId) return { error: 'notHost' };
    if (lobby.state !== 'lobby') return { error: 'started' };
    if (lobby.players.length < MP.MIN_PLAYERS) return { error: 'needPlayers' };
    lobby.state = 'playing';
    return { lobby };
  }

  /** Host sends everyone back to the lobby after a game. Returns the lobby or null. */
  reset(playerId) {
    const lobby = this.lobbyOf(playerId);
    if (!lobby || lobby.hostId !== playerId || lobby.state !== 'playing') return null;
    lobby.state = 'lobby';
    return lobby;
  }

  /** What clients are told about a lobby. */
  static view(lobby) {
    return {
      code: lobby.code,
      hostId: lobby.hostId,
      state: lobby.state,
      players: [...lobby.players]
        .sort((a, b) => a.num - b.num)
        .map((p) => ({ id: p.id, name: p.name, num: p.num, color: p.color })),
    };
  }
}
