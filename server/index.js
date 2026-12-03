// RotShot multiplayer server: Express 5 + Socket.IO 4.
//
// The server only runs lobbies and passes messages between players. The
// host's browser runs the zombie game itself (host-authoritative co-op), so
// this stays small enough for a free hosting plan.
//
//   node server/index.js          (port 3000, or the PORT env variable)
//
// Env variables:
//   PORT             port to listen on (hosts like Render set this)
//   CLIENT_ORIGINS   extra comma separated origins allowed to connect
//                    (the GitHub Pages site and localhost are always allowed)
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { Lobbies, cleanName, cleanColor } from './lobbies.js';
import { MP } from '../shared/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const DEFAULT_ORIGINS = [
  'https://banukajanith2.github.io',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
];

function allowedOrigins() {
  const extra = (process.env.CLIENT_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return [...DEFAULT_ORIGINS, ...extra];
}

/** Start the server. Returns { io, httpServer, lobbies, port, close }. */
export function startServer(port = Number(process.env.PORT) || MP.SERVER_PORT) {
  const app = express();
  // Health check: used by the host platform and to wake a sleeping server
  // as soon as someone opens the Multiplayer menu.
  app.get('/health', (_req, res) => res.json({ ok: true }));
  // In production the same server can also serve the built game
  if (existsSync(DIST)) app.use(express.static(DIST));

  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: allowedOrigins() },
    maxHttpBufferSize: 64 * 1024, // game messages are small; refuse anything big
  });
  const lobbies = new Lobbies();

  const room = (lobby) => `lobby:${lobby.code}`;
  const broadcast = (lobby) => io.to(room(lobby)).emit('lobby:update', Lobbies.view(lobby));

  // Remove a player from their lobby and tell everyone who is left
  function leave(socket) {
    const result = lobbies.leave(socket.id);
    if (!result) return;
    const { lobby, closed } = result;
    socket.leave(room(lobby));
    if (closed) {
      // The host left: close the lobby (and end the game) for everyone
      socket.to(room(lobby)).emit('lobby:closed', { reason: 'hostLeft' });
      io.in(room(lobby)).socketsLeave(room(lobby));
    } else {
      broadcast(lobby);
    }
  }

  io.on('connection', (socket) => {
    // Every handler checks its payload: clients cannot be trusted.
    const reply = (ack, data) => typeof ack === 'function' && ack(data);
    const obj = (data) => (data && typeof data === 'object' ? data : {});

    socket.on('lobby:create', (data, ack) => {
      const d = obj(data);
      const { lobby } = lobbies.create(socket.id, cleanName(d.name), cleanColor(d.color));
      socket.join(room(lobby));
      reply(ack, { ok: true, you: socket.id, lobby: Lobbies.view(lobby) });
    });

    socket.on('lobby:join', (data, ack) => {
      const d = obj(data);
      const before = lobbies.lobbyOf(socket.id);
      const result = lobbies.join(socket.id, d.code, cleanName(d.name), cleanColor(d.color));
      if (result.error) return reply(ack, { ok: false, error: result.error });
      if (before && before !== result.lobby) socket.leave(room(before));
      socket.join(room(result.lobby));
      reply(ack, { ok: true, you: socket.id, lobby: Lobbies.view(result.lobby) });
      broadcast(result.lobby);
    });

    socket.on('lobby:color', (data) => {
      const lobby = lobbies.setColor(socket.id, obj(data).color);
      if (lobby) broadcast(lobby);
    });

    socket.on('lobby:start', (_data, ack) => {
      const result = lobbies.start(socket.id);
      if (result.error) return reply(ack, { ok: false, error: result.error });
      reply(ack, { ok: true });
      io.to(room(result.lobby)).emit('game:start', {
        lobby: Lobbies.view(result.lobby),
        seed: Math.floor(Math.random() * 2 ** 31),
      });
    });

    socket.on('lobby:leave', () => leave(socket));

    socket.on('lobby:reset', () => {
      const lobby = lobbies.reset(socket.id);
      if (lobby) broadcast(lobby);
    });

    // Game messages during a match. The server does not look inside them
    // (the host's browser runs the game); it only passes them on to the other
    // players in the same running lobby, or to one of them if `to` is set.
    //   'g'  = reliable (events: shots, kills, level changes)
    //   'gv' = volatile, may be dropped (positions, sent many times a second)
    const relay = (volatile) => (msg) => {
      const lobby = lobbies.lobbyOf(socket.id);
      if (!lobby || lobby.state !== 'playing' || !msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      const out = { ...msg, from: socket.id };
      let target;
      if (typeof msg.to === 'string') {
        if (!lobby.players.some((p) => p.id === msg.to)) return;
        target = io.to(msg.to);
      } else {
        target = socket.to(room(lobby));
      }
      (volatile ? target.volatile : target).emit('g', out);
    };
    socket.on('g', relay(false));
    socket.on('gv', relay(true));

    // Round trip time check for the ping display
    socket.on('net:ping', (_data, ack) => reply(ack, Date.now()));

    socket.on('disconnect', () => leave(socket));
  });

  return new Promise((resolve) => {
    httpServer.listen(port, () => {
      const actual = httpServer.address().port;
      resolve({
        io,
        httpServer,
        lobbies,
        port: actual,
        close: () => new Promise((done) => io.close(() => done())),
      });
    });
  });
}

// Run directly: node server/index.js
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { port } = await startServer();
  console.log(`RotShot server listening on http://localhost:${port}`);
}
