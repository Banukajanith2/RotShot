// Multiplayer server test: starts the server on a free port, connects a few
// socket.io clients and checks the lobby rules.
//
//   npm run test:server
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { MP, formatCode } from '../shared/constants.js';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures++;
}

const server = await startServer(0); // 0 = any free port
const url = `http://localhost:${server.port}`;
const clients = [];

function client() {
  const socket = io(url, { transports: ['websocket'], forceNew: true });
  clients.push(socket);
  return new Promise((resolve) => socket.on('connect', () => resolve(socket)));
}
const request = (socket, event, data) => new Promise((resolve) => socket.emit(event, data, resolve));
const nextEvent = (socket, event, ms = 2000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });

try {
  // Health check over HTTP
  const health = await fetch(`${url}/health`).then((r) => r.json());
  check('GET /health answers ok', health.ok === true);

  const [a, b, c, d] = await Promise.all([client(), client(), client(), client()]);

  // Create: the host gets a 6 character code from the readable alphabet
  const created = await request(a, 'lobby:create', { name: '  Alice <b>\u0007', color: 1 });
  const code = created.lobby?.code ?? '';
  check('create returns ok', created.ok === true);
  check('code is 6 readable characters', code.length === 6 && [...code].every((ch) => MP.CODE_ALPHABET.includes(ch)), code);
  check('creator is host', created.lobby.hostId === a.id);
  check('name is cleaned (control chars removed, trimmed)', created.lobby.players[0].name === 'Alice <b>', created.lobby.players[0].name);
  check('creator keeps chosen colour', created.lobby.players[0].color === 1);

  // Bad codes
  const notFound = await request(b, 'lobby:join', { code: 'ZZZZZZ', name: 'Bob' });
  check('unknown code -> notFound', notFound.error === 'notFound', JSON.stringify(notFound));
  const badCode = await request(b, 'lobby:join', { code: 'AB', name: 'Bob' });
  check('short code -> badCode', badCode.error === 'badCode', JSON.stringify(badCode));
  const junk = await request(b, 'lobby:join', 'not an object');
  check('junk payload -> badCode, no crash', junk.error === 'badCode', JSON.stringify(junk));

  // Join with the display format, lower case: "abc def"
  const aSeesB = nextEvent(a, 'lobby:update');
  const joined = await request(b, 'lobby:join', { code: formatCode(code).toLowerCase(), name: 'Bob', color: 1 });
  check('join with "abc def" format works', joined.ok === true, JSON.stringify(joined));
  check('duplicate colour is replaced by a free one', joined.lobby.players[1].color !== 1, String(joined.lobby.players[1].color));
  const update = await aSeesB;
  check('host gets a lobby update with 2 players', update.players.length === 2);

  // Empty name falls back to "Player"
  const third = await request(c, 'lobby:join', { code, name: '   ', color: 3 });
  check('third player joins', third.ok === true);
  check('empty name stays empty (shown as "Player 3")', third.lobby.players[2].name === '' && third.lobby.players[2].num === 3);
  check('player numbers follow joining order (host = 1)', third.lobby.players.map((p) => p.num).join() === '1,2,3');

  // Full lobby
  const full = await request(d, 'lobby:join', { code, name: 'Dave' });
  check(`lobby is full at ${MP.MAX_PLAYERS}`, full.error === 'full', JSON.stringify(full));

  // Colour change: taken colours are refused, free ones accepted
  b.emit('lobby:color', { color: 1 }); // Alice has 1
  b.emit('lobby:color', { color: 2 });
  const colorUpdate = await nextEvent(a, 'lobby:update');
  const bob = colorUpdate.players.find((p) => p.id === b.id);
  check('free colour change accepted, taken one ignored', bob.color === 2, String(bob.color));

  // Only the host can start
  const notHost = await request(b, 'lobby:start', {});
  check('guest cannot start', notHost.error === 'notHost', JSON.stringify(notHost));

  // Leaving (non-host) updates the others
  const afterLeave = nextEvent(a, 'lobby:update');
  c.emit('lobby:leave');
  check('guest leaving updates the lobby', (await afterLeave).players.length === 2);

  // Start
  const startA = nextEvent(a, 'game:start');
  const startB = nextEvent(b, 'game:start');
  const started = await request(a, 'lobby:start', {});
  check('host starts the game', started.ok === true, JSON.stringify(started));
  const [ga, gb] = await Promise.all([startA, startB]);
  check('everyone gets game:start with the same seed', ga.seed === gb.seed && Number.isInteger(ga.seed));
  const late = await request(d, 'lobby:join', { code, name: 'Late' });
  check('joining a started game -> started', late.error === 'started', JSON.stringify(late));

  // Game message relay: to everyone else, or to one player
  const relayed = nextEvent(b, 'g');
  a.emit('g', { t: 'hello', n: 1 });
  const got = await relayed;
  check('game message reaches the other player with its sender', got.t === 'hello' && got.n === 1 && got.from === a.id, JSON.stringify(got));
  const direct = nextEvent(a, 'g');
  b.emit('g', { t: 'direct', to: a.id });
  check('targeted game message reaches that player', (await direct).t === 'direct');
  let outsiderGot = false;
  b.once('g', () => (outsiderGot = true));
  d.emit('g', { t: 'spam' }); // d is not in this lobby
  d.emit('g', ['not', 'an', 'object']);
  a.emit('g', { t: 'x', to: 'someone-else' }); // unknown target
  await new Promise((r) => setTimeout(r, 150));
  check('messages from outsiders, bad payloads and unknown targets are dropped', !outsiderGot);
  b.removeAllListeners('g');

  // Back to the lobby after a game: only the host can do it
  b.emit('lobby:reset');
  await new Promise((r) => setTimeout(r, 100));
  check('guest cannot reset the lobby', server.lobbies.lobbyOf(a.id).state === 'playing');
  const resetUpdate = nextEvent(b, 'lobby:update');
  a.emit('lobby:reset');
  check('host resets the lobby to waiting', (await resetUpdate).state === 'lobby');
  const restart = nextEvent(b, 'game:start');
  await request(a, 'lobby:start', {});
  check('the host can start another game', !!(await restart).seed);

  // Host disconnects: the lobby closes for everyone
  const closed = nextEvent(b, 'lobby:closed');
  a.disconnect();
  check('host leaving closes the lobby (hostLeft)', (await closed).reason === 'hostLeft');
  await new Promise((r) => setTimeout(r, 100));
  check('closed lobby is deleted', server.lobbies.count === 0, String(server.lobbies.count));
  const gone = await request(d, 'lobby:join', { code, name: 'Dave' });
  check('closed lobby code no longer works', gone.error === 'notFound', JSON.stringify(gone));

  // Starting alone is refused
  const solo = await request(d, 'lobby:create', { name: 'Solo' });
  const needPlayers = await request(d, 'lobby:start', {});
  check(`starting with fewer than ${MP.MIN_PLAYERS} players is refused`, solo.ok && needPlayers.error === 'needPlayers', JSON.stringify(needPlayers));

  // Numbers are reused: if Player 2 leaves, the next to join becomes Player 2
  // and is listed in slot 2 (d is host of the "Solo" lobby, so Player 1)
  await request(c, 'lobby:join', { code: solo.lobby.code, name: '' }); // Player 2
  await request(b, 'lobby:join', { code: solo.lobby.code, name: '' }); // Player 3
  c.emit('lobby:leave');
  await new Promise((r) => setTimeout(r, 100));
  const e = await client();
  const rejoin = await request(e, 'lobby:join', { code: solo.lobby.code, name: '' });
  const order = rejoin.lobby.players.map((p) => `${p.num}:${p.id === e.id ? 'new' : p.id === b.id ? 'b' : 'host'}`).join();
  check('a newcomer takes the free number 2 and slot 2', order === '1:host,2:new,3:b', order);

  // Ping
  const pong = await request(d, 'net:ping', {});
  check('net:ping answers', typeof pong === 'number');
} catch (err) {
  check('test ran without errors', false, err.stack);
} finally {
  clients.forEach((s) => s.disconnect());
  await server.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
