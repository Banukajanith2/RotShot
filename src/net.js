// Client side networking (Socket.IO).
//
// By default the game connects to the server it was loaded from. A build for
// GitHub Pages sets VITE_SERVER_URL to the separately hosted server (Render).
// In development Vite proxies /socket.io to the local server on port 3000.
import { io } from 'socket.io-client';
import { MP } from '../shared/constants.js';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || '';

class Net {
  constructor() {
    this.socket = null;
    this.id = null; // our socket id once connected
    this.lobby = null; // latest lobby view from the server
    this.listeners = new Map(); // event -> Set of handlers
  }

  get connected() {
    return !!this.socket?.connected;
  }

  /**
   * Ping the server without waiting, so a sleeping free server starts waking
   * up while the player is still in the menus.
   */
  wake() {
    const url = `${SERVER_URL || '.'}/health`;
    fetch(url, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
  }

  /**
   * Connect if needed. Resolves when connected; rejects on timeout.
   * `onSlow` is called once if it takes a while (the server is waking up).
   */
  connect({ onSlow } = {}) {
    if (this.connected) return Promise.resolve();
    if (!this.socket) this.createSocket();
    return new Promise((resolve, reject) => {
      const slow = setTimeout(() => onSlow?.(), MP.WAKING_HINT_MS);
      const fail = setTimeout(() => finish(new Error('timeout')), MP.CONNECT_TIMEOUT_MS);
      const ok = () => finish(null);
      const finish = (err) => {
        clearTimeout(slow);
        clearTimeout(fail);
        this.socket.off('connect', ok);
        this.cancelConnect = null;
        if (err) reject(err);
        else resolve();
      };
      this.cancelConnect = () => finish(new Error('cancelled'));
      this.socket.on('connect', ok);
      this.socket.connect();
    });
  }

  createSocket() {
    this.socket = io(SERVER_URL || undefined, {
      autoConnect: false,
      // Keep retrying while a free server wakes up
      reconnectionDelay: 1000,
      reconnectionDelayMax: 4000,
    });
    this.socket.on('connect', () => {
      this.id = this.socket.id;
    });
    this.socket.on('disconnect', (reason) => {
      // Our own disconnect() is not an error
      if (reason !== 'io client disconnect' && this.lobby) {
        this.lobby = null;
        this.emitLocal('lobby:closed', { reason: 'disconnected' });
      }
    });
    this.socket.on('lobby:update', (lobby) => {
      this.lobby = lobby;
      this.emitLocal('lobby:update', lobby);
    });
    this.socket.on('lobby:closed', (info) => {
      this.lobby = null;
      this.emitLocal('lobby:closed', info);
    });
    this.socket.on('game:start', (info) => {
      this.lobby = info.lobby;
      this.emitLocal('game:start', info);
    });
    // Game messages from the other players (see CoopScene)
    this.socket.on('g', (msg) => this.emitLocal('msg', msg));
  }

  /**
   * Send a game message to the other players in the match.
   * opts.to = one player's id; opts.volatile = may be dropped (positions).
   */
  send(msg, opts = {}) {
    if (!this.connected) return;
    const out = opts.to ? { ...msg, to: opts.to } : msg;
    if (opts.volatile) this.socket.volatile.emit('gv', out);
    else this.socket.emit('g', out);
  }

  /** Host: the game is over, everyone goes back to the lobby screen. */
  resetLobby() {
    this.socket?.emit('lobby:reset');
  }

  /** Stop a connect() that is still waiting. */
  abortConnect() {
    this.cancelConnect?.();
    if (this.socket && !this.socket.connected) this.socket.disconnect();
  }

  // Emit with an acknowledgement, as a promise
  request(event, data) {
    return new Promise((resolve) => {
      this.socket.timeout(10000).emit(event, data, (err, res) => {
        resolve(err ? { ok: false, error: 'timeout' } : res);
      });
    });
  }

  async createLobby(name, color) {
    const res = await this.request('lobby:create', { name, color });
    if (res.ok) this.lobby = res.lobby;
    return res;
  }

  async joinLobby(code, name, color) {
    const res = await this.request('lobby:join', { code, name, color });
    if (res.ok) this.lobby = res.lobby;
    return res;
  }

  setColor(color) {
    this.socket?.emit('lobby:color', { color });
  }

  startGame() {
    return this.request('lobby:start', {});
  }

  leaveLobby() {
    if (this.lobby) this.socket?.emit('lobby:leave');
    this.lobby = null;
  }

  /** Round trip time in ms, or null if it failed. */
  async ping() {
    if (!this.connected) return null;
    const start = performance.now();
    const res = await this.request('net:ping', {});
    return typeof res === 'number' ? Math.round(performance.now() - start) : null;
  }

  isHost() {
    return !!this.lobby && this.lobby.hostId === this.id;
  }

  // Tiny event emitter for scenes and menus. on() returns an unsubscribe function.
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emitLocal(event, data) {
    this.listeners.get(event)?.forEach((fn) => fn(data));
  }
}

export const net = new Net();
