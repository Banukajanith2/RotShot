// CoopScene: 2 or 3 players against the zombies, built on SoloScene.
//
// Who runs what (host-authoritative):
// - The HOST's browser runs the real game: spawning, zombie AI, damage to
//   zombies, levels, drops. It tells everyone what happened through events
//   ('ev', reliable) and sends zombie positions ('ws', ~15 per second).
// - EVERY player moves their own character, keeps their own health, coins,
//   upgrades, power-up timers and Rot Streak, and sends their state ('ps',
//   ~20 per second). Shots are sent to everyone; only the host's copy of a
//   bullet does damage, the others are just for show.
// - Guests show the host's zombies as "puppets" that glide to the latest
//   positions and replay the host's effects (hits, deaths, explosions).
//
// Co-op rules: each player has one life. At 0 health you are DOWN; a
// teammate standing inside the revive area around your body for 5 seconds
// revives you (they can keep shooting). If nobody does before the bleed-out
// timer ends you are OUT until the next level. While down or out you can
// move the camera with WASD and shout to the team (Save Me! ...).
// Game over only when everyone is down or out at the same time. Coins are
// personal: you get the coins of the zombies you kill.
import Phaser from 'phaser';
import SoloScene, { CROSSHAIR_CURSOR } from './SoloScene.js';
import { SOLO, COOP, SPECIAL } from '../../shared/constants.js';
import { GUN_LENGTH } from '../textures.js';
import { updateTreeFade, DEPTH } from './world.js';
import { net } from '../net.js';
import { t } from '../i18n.js';
import { audio } from '../audio.js';
import { settings } from '../settings.js';
import { hidePanel, showShop, showCoopMenu, showCoopOver, setPauseButton, playerLabel, MP_COLORS } from '../ui.js';
import { RemotePlayer, makeNameTag, drawDownedRing, drawReviveArea, PLAYER_HEIGHT, RING_Y, LIFE } from '../coop/remote.js';
import { Bubble, EdgePointer, ShoutMenu, shoutText, shoutsFor, SHOUT_LOOK, SHOUT_SOUNDS, SAVE_ME } from '../coop/shouts.js';

/** How high a shout bubble is bounced at `time` (it started at `since`). */
function shoutBounce(time, since) {
  return Math.abs(Math.sin((time - since) * 0.009)) * 9;
}
import { keyFor, keyLabel } from '../controls.js';
import { TeamHud } from '../coop/teamhud.js';
import { HUD_TEXT, floatText, sparkleBurst, dirtBurst } from '../solo/effects.js';
import { destroyPickup } from '../solo/powerups.js';
import {
  createZombie, destroyZombie, startTunnelling, digAway, updateElite, sprintWarnFx,
  startSlamFx, drawSlamFx, slamFx, holdRockFx, rockFlightFx, sparkyBurst,
} from '../solo/enemies.js';

// Zombie behaviour states, sent as small numbers in world snapshots
const STATES = ['chase', 'windup', 'dash', 'slam', 'throw'];
const STATE_CODE = Object.fromEntries(STATES.map((s, i) => [s, i]));

// Numbers from the network: use them only if they are real numbers
const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const round2 = (v) => Math.round(v * 100) / 100;

export default class CoopScene extends SoloScene {
  constructor() {
    super('CoopScene');
  }

  create() {
    const lobby = net.lobby;
    this.myId = net.id;
    this.hostId = lobby?.hostId;
    this.isHost = this.hostId === this.myId;
    this.roster = lobby?.players ?? [];
    this.me = this.roster.find((p) => p.id === this.myId) ?? { id: this.myId, name: '', num: 1, color: 0 };

    this.team = new Map(); // id -> RemotePlayer (everyone except us)
    this.outbox = []; // host: events waiting to be sent this frame
    this.nextNetId = 0; // host: ids for zombies and pickups
    this.netZombies = new Map(); // guest: id -> puppet zombie
    this.life = 'alive'; // 'alive' | 'down' | 'out'
    this.bleedLeft = 0;
    this.reviveMs = {}; // host: player id -> revive progress in ms
    this.reviveFrac = {}; // guest: player id -> 0..1 (from the host)
    this.hello = new Set(); // host: guests whose game has loaded
    this.ready = new Set(); // host: players who pressed Ready in the shop
    this.readyCount = { n: 0, of: this.roster.length || 1 };
    this.isReady = false;
    this.netRemaining = 0;
    this.netBoss = null;
    this.menuOpen = false;
    this.started = false;
    this.lastStateAt = 0;
    this.lastWorldAt = 0;
    this.ping = null;
    this.revivesGiven = 0; // teammates we revived (for the results)
    this.shoutIdx = 0; // our current shout (index into SHOUTS in shouts.js)
    this.shoutUntil = 0;
    this.countingDown = false;

    // World, local player, HUD. Its startLevel(1) call waits for everyone.
    super.create();

    // Everyone starts side by side in the middle, in player number order
    const W = SOLO.WORLD_WIDTH;
    const H = SOLO.WORLD_HEIGHT;
    const startX = (info) => W / 2 + (info.num - 2) * COOP.START_SPACING;
    this.player.body.reset(startX(this.me), H / 2);
    for (const info of this.roster) {
      if (info.id !== this.myId) this.team.set(info.id, new RemotePlayer(this, info, startX(info), H / 2));
    }

    this.myTag = makeNameTag(this, this.me);
    this.downGfx = this.add.graphics().setDepth(DEPTH.EFFECT_HIGH + 1);
    this.areaGfx = this.add.graphics().setDepth(DEPTH.SHADOW + 0.3); // revive areas on the ground

    // Shouts: our clickable "..." bubble with its 3 options, and one bubble
    // plus one screen-edge pointer per teammate
    this.myBubble = new Bubble(this).clickable(() => {
      this.shoutMenu.open = !this.shoutMenu.open;
      audio.play('uiClick');
    });
    this.shoutMenu = new ShoutMenu(this, (i) => this.doShout(i));
    this.shoutViews = new Map();

    // Big "next level in 5" countdown
    this.countText = this.add.text(0, 0, '', { ...HUD_TEXT, fontSize: '72px', color: '#f2b33d', strokeThickness: 10 })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 2).setVisible(false);
    this.countSub = this.add.text(0, 0, '', { ...HUD_TEXT, fontSize: '22px' })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 2).setVisible(false);
    this.teamHud = new TeamHud(this);
    this.statusText = this.add
      .text(0, 0, '', { ...HUD_TEXT, fontSize: '20px', align: 'center', strokeThickness: 5 })
      .setOrigin(0.5, 1)
      .setScrollFactor(0)
      .setDepth(DEPTH.HUD);

    // Power-ups and guns on the ground are shared: the host decides who gets one
    this.powerups.gate = (p) => this.gatePickup(p);
    this.arsenal.gate = (p) => this.gatePickup(p);
    if (this.isHost) {
      for (const [mgr, gun] of [[this.powerups, 0], [this.arsenal, 1]]) {
        const drop = mgr.drop.bind(mgr);
        mgr.drop = (x, y, key) => {
          const p = drop(x, y, key);
          p.id = ++this.nextNetId;
          this.fx('pu', { id: p.id, kind: p.kind, x: Math.round(x), y: Math.round(y), g: gun });
          return p;
        };
      }
    }

    const stop = [
      net.on('msg', (m) => this.onMessage(m)),
      net.on('lobby:update', (l) => this.onRoster(l)),
      net.on('lobby:closed', (info) => this.onClosed(info)),
    ];
    // Ping every 2 seconds for the ping display
    this.pingTimer = window.setInterval(async () => {
      const ms = await net.ping();
      if (this.sys.isActive()) this.ping = ms;
    }, 2000);
    this.events.once('shutdown', () => {
      stop.forEach((fn) => fn());
      window.clearInterval(this.pingTimer);
      window.clearInterval(this.helloTimer);
      this.team.forEach((r) => r.destroy());
      this.team.clear();
    });

    // Guests tell the host when their game has loaded (repeated until the
    // first level starts, in case the host's scene was still loading)
    if (!this.isHost) {
      const hi = () => !this.started && net.send({ t: 'hi' }, { to: this.hostId });
      hi();
      this.helloTimer = window.setInterval(hi, 500);
    }
  }

  // -------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------
  update(time, delta) {
    super.update(time, delta);
    if (this.frozen) return;
    if (this.isHost) this.hostTick(time, delta);
    this.updateDown(time, delta);
    this.updateTeam(time, delta);
    this.updateCountdown(time);
    this.sendState(time);
    if (this.isHost) this.flush();
  }

  hostTick(time, delta) {
    if (this.state === 'waiting') {
      const everyone = [...this.team.keys()].every((id) => this.hello.has(id));
      if (everyone || time >= this.waitUntil) {
        this.started = true;
        this.startLevel(1);
      }
      return;
    }
    this.announceZombies();
    this.updateRevives(time, delta);
    if (time - this.lastWorldAt >= COOP.WORLD_SNAPSHOT_MS) {
      this.lastWorldAt = time;
      this.sendWorld();
    }
    // Game over only when nobody is left standing
    const anyoneUp = this.life === 'alive' || [...this.team.values()].some((r) => r.alive);
    if (!anyoneUp && (this.state === 'playing' || this.state === 'levelEnd')) this.teamOver();
  }

  // Host: queue an event for the other players (sent at the end of the frame)
  fx(type, data = {}) {
    if (this.isHost) this.outbox.push({ k: type, ...data });
  }

  flush() {
    if (this.outbox.length === 0) return;
    net.send({ t: 'ev', e: this.outbox });
    this.outbox = [];
  }

  // Every player: our own state, 20 times a second (may be dropped)
  sendState(time) {
    if (time - this.lastStateAt < COOP.PLAYER_STATE_MS) return;
    this.lastStateAt = time;
    const p = this.player;
    net.send(
      {
        t: 'ps',
        x: Math.round(p.x),
        y: Math.round(p.y),
        a: round2(this.aim),
        m: this.life === 'alive' && p.body.velocity.lengthSq() > 100 ? 1 : 0,
        r: time < this.dodgeUntil ? 1 : 0,
        l: LIFE.indexOf(this.life),
        hp: Math.ceil(this.hp),
        mx: this.maxHp,
        g: this.arsenal.key || '',
        k: this.kills,
        c: this.coinsCollected,
        b: round2(this.bleedLeft / COOP.BLEED_OUT_MS),
        h: time < this.hurtFlashUntil ? 1 : 0,
        v: this.revivesGiven,
      },
      { volatile: true }
    );
  }

  // Host: zombie positions (and revive progress, zombies left, boss health)
  sendWorld() {
    const z = [];
    for (const zz of this.zombies.getChildren()) {
      if (!zz.active || zz.dead || zz.netId === undefined) continue;
      const y = zz.emerging ? zz.groundY ?? zz.y : zz.y;
      const moving = zz.body && zz.body.velocity.lengthSq() > 25 ? 1 : 0;
      z.push([zz.netId, Math.round(zz.x), Math.round(y), Math.max(0, Math.round(zz.hp)), zz.flipX ? 1 : 0, moving, STATE_CODE[zz.state] ?? 0]);
    }
    const rv = {};
    for (const [id, ms] of Object.entries(this.reviveMs)) if (ms > 0) rv[id] = round2(ms / COOP.REVIVE_MS);
    const boss = this.boss && !this.boss.dead ? round2(this.boss.hp / this.boss.maxHp) : -1;
    net.send({ t: 'ws', z, rv, rem: Math.max(0, this.levelTotal - this.killedThisLevel), bf: boss }, { volatile: true });
  }

  // Host: tell everyone about new zombies and golden zombies digging away
  announceZombies() {
    for (const z of this.zombies.getChildren()) {
      if (z.netId === undefined) {
        z.netId = ++this.nextNetId;
        this.fx('zs', {
          id: z.netId,
          kind: z.kind,
          x: Math.round(z.x),
          y: Math.round(z.groundY ?? z.y),
          el: z.elite,
          mh: z.maxHp,
          ug: z.underground ? 1 : 0,
          rm: z.riseMs ?? SOLO.ZOMBIE_RISE_MS,
        });
      }
      if (z.leaving && !z.leaveSent) {
        z.leaveSent = true;
        this.fx('dig', { id: z.netId });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Players: targets, biting, area attacks (host)
  // -------------------------------------------------------------------------
  /** Everyone as {id, x, y, life}, us first. */
  everyone() {
    return [{ id: this.myId, x: this.player.x, y: this.player.y, life: this.life, local: true }, ...this.team.values()];
  }

  /** Zombies go after the nearest player who is still standing. */
  targetFor(z) {
    let best = null;
    let bestD = Infinity;
    if (this.life === 'alive') {
      best = this.player;
      bestD = Math.hypot(this.player.x - z.x, this.player.y - z.y);
    }
    for (const r of this.team.values()) {
      if (!r.alive) continue;
      const d = Math.hypot(r.x - z.x, r.y - z.y);
      if (d < bestD) {
        best = r;
        bestD = d;
      }
    }
    return best ?? this.player;
  }

  biteTarget(target, damage, frosty, time) {
    if (target === this.player) super.biteTarget(target, damage, frosty, time);
    else this.fx('bite', { to: target.id, d: Math.round(damage), fr: frosty ? 1 : 0 });
  }

  areaDamage(x, y, rx, ry, damage) {
    if (!this.isHost) return; // guests get these from the host
    super.areaDamage(x, y, rx, ry, damage);
    this.fx('area', { x: Math.round(x), y: Math.round(y), rx, ry, d: damage });
  }

  /** A screen-sized rectangle around a player (for spawning and Leaf Storm). */
  viewAround(p) {
    const cam = this.cameras.main.worldView;
    return new Phaser.Geom.Rectangle(p.x - cam.width / 2, p.y - PLAYER_HEIGHT / 2 - cam.height / 2, cam.width, cam.height);
  }

  canSee(x, y) {
    return this.everyone().some((p) => p.life === 'alive' && this.viewAround(p).contains(x, y));
  }

  // Zombies appear around a random player who is still standing
  spawnFrame() {
    const up = this.everyone().filter((p) => p.life === 'alive');
    const anchor = up.length ? Phaser.Utils.Array.GetRandom(up) : this.everyone()[0];
    if (anchor.local) return { view: this.cameras.main.worldView, anchor: this.player };
    return { view: this.viewAround(anchor), anchor };
  }

  nearPlayer(x, y, dist) {
    return this.everyone().some((p) => Math.hypot(x - p.x, y - p.y) < dist);
  }

  // -------------------------------------------------------------------------
  // Kills, coins and effects the host shares
  // -------------------------------------------------------------------------
  isRemote(by) {
    return by !== undefined && by !== this.myId;
  }

  creditKill(z, opts) {
    if (this.isRemote(opts.by)) this.fx('kc', { to: opts.by });
    else super.creditKill(z, opts);
  }

  rewardKill(z, opts) {
    if (!this.isRemote(opts.by)) return super.rewardKill(z, opts);
    this.fx('reward', {
      to: opts.by,
      x: Math.round(z.x),
      y: Math.round(z.y),
      b: this.baseCoinValue(z),
      n: this.coinCount(z),
      dr: opts.drowned ? 1 : 0,
    });
  }

  hitFx(z, amount, angle, sound) {
    super.hitFx(z, amount, angle, sound);
    if (z.netId !== undefined) this.fx('hit', { id: z.netId, n: amount, a: round2(angle), s: sound ? 1 : 0 });
  }

  killZombie(z, angle, opts = {}) {
    if (!z.dead && z.netId !== undefined) this.fx('kill', { id: z.netId, a: round2(angle), dr: opts.drowned ? 1 : 0 });
    super.killZombie(z, angle, opts);
  }

  explosionFx(x, y, radius, loud) {
    super.explosionFx(x, y, radius, loud);
    this.fx('boom', { x: Math.round(x), y: Math.round(y), r: radius, l: loud ? 1 : 0 });
  }

  addFire(x, y, fromHost = false) {
    if (!this.isHost && !fromHost) return;
    super.addFire(x, y);
    this.fx('fire', { x: Math.round(x), y: Math.round(y) });
  }

  addPuddle(x, y, fromHost = false) {
    if (!this.isHost && !fromHost) return;
    super.addPuddle(x, y);
    this.fx('puddle', { x: Math.round(x), y: Math.round(y) });
  }

  riseFromGround(z, duration) {
    if (!z.emerging) z.groundY = z.y;
    // A digger surfacing (already known to the others)
    if (z.netId !== undefined) this.fx('rise', { id: z.netId, x: Math.round(z.x), y: Math.round(z.y), ms: duration });
    super.riseFromGround(z, duration);
  }

  applyInstantPowerup(kind) {
    super.applyInstantPowerup(kind);
    if (kind === 'leafstorm') this.fx('leaf', { x: Math.round(this.player.x), y: Math.round(this.player.y), by: this.myId });
  }

  // --- Guests do not run the game: these become no-ops ---------------------
  damageZombie(z, amount, angle, opts) {
    return this.isHost ? super.damageZombie(z, amount, angle, opts) : false;
  }

  knock(...args) {
    if (this.isHost) super.knock(...args);
  }

  explode(...args) {
    if (this.isHost) super.explode(...args);
  }

  leafStorm(...args) {
    if (this.isHost) super.leafStorm(...args);
  }

  finishKill(z, angle, opts) {
    if (this.isHost) return super.finishKill(z, angle, opts);
    // Guest: only the look of it (the host handles coins, drops, puddles)
    this.killFx(z, angle, opts);
    if (z.elite === 'sparky') sparkyBurst(this, z.x, z.y);
    this.netZombies.delete(z.netId);
    destroyZombie(z);
  }

  // -------------------------------------------------------------------------
  // Shooting: our shots go to everyone
  // -------------------------------------------------------------------------
  fireBullet(kind) {
    const shot = super.fireBullet(kind);
    net.send({ t: 'shot', ...shot, x: round2(shot.x), y: round2(shot.y), a: Math.round(shot.a * 1000) / 1000 });
    return shot;
  }

  firePumpkin(world) {
    const shot = super.firePumpkin(world);
    net.send({ t: 'shot', ...shot });
    return shot;
  }

  fireBlower(time) {
    const shot = super.fireBlower(time);
    net.send({ t: 'shot', ...shot, a: round2(shot.a) });
    return shot;
  }

  // Someone else fired. On the host their bullets are real; elsewhere just for show.
  onShot(m) {
    const shot = {
      k: m.k,
      x: num(m.x),
      y: num(m.y),
      a: num(m.a),
      tx: num(m.tx),
      ty: num(m.ty),
      d: Phaser.Math.Clamp(num(m.d), 0, 10000),
      p: Phaser.Math.Clamp(Math.floor(num(m.p)), 0, 5),
      e: m.e ? 1 : 0,
      r: m.r ? 1 : 0,
    };
    const volume = this.hearing(shot.x, shot.y);
    if (shot.k === 'normal' || shot.k === 'pinecone') {
      this.spawnBullet(shot, m.from);
      this.muzzleFlash(shot.x, shot.y);
      audio.play('shoot', { volume: volume * 0.8, rate: shot.k === 'pinecone' ? 0.8 : 1 });
    } else if (shot.k === 'pumpkin') {
      this.lobPumpkin(shot, m.from);
      audio.play('shoot', { volume: volume * 1.2, rate: 0.5 });
    } else if (shot.k === 'blower') {
      if (this.isHost) this.blowerCone(shot, m.from);
      const mx = shot.x + Math.cos(shot.a) * GUN_LENGTH;
      const my = shot.y - SOLO.GUN_HEIGHT + Math.sin(shot.a) * GUN_LENGTH;
      this.blowerLeaves(mx, my, shot.a);
      const r = this.team.get(m.from);
      if (r && this.time.now >= (r.nextBlowerSoundAt ?? 0)) {
        r.nextBlowerSoundAt = this.time.now + 200;
        audio.play('blower', { volume });
      }
    }
  }

  /** Other players' sounds get quieter with distance. */
  hearing(x, y) {
    const d = Math.hypot(x - this.player.x, y - this.player.y);
    return Math.max(0, 1 - d / COOP.HEARING_DISTANCE);
  }

  // -------------------------------------------------------------------------
  // Power-ups and guns on the ground: first come, first served (host decides)
  // -------------------------------------------------------------------------
  gatePickup(p) {
    if (this.life !== 'alive') return false;
    if (this.isHost) {
      this.fx('pick', { id: p.id, by: this.myId, kind: p.kind, x: Math.round(p.x), y: Math.round(p.y) });
      return true;
    }
    if (!p.claimed) {
      p.claimed = true;
      net.send({ t: 'claim', id: p.id }, { to: this.hostId });
    }
    return false;
  }

  /** Remove a pickup by id from either list. Returns { p, gun } or null. */
  takePickup(id) {
    for (const [mgr, gun] of [[this.powerups, false], [this.arsenal, true]]) {
      const i = mgr.onGround.findIndex((p) => p.id === id);
      if (i < 0) continue;
      const p = mgr.onGround[i];
      mgr.onGround.splice(i, 1);
      destroyPickup(p);
      return { p, gun };
    }
    return null;
  }

  // Host: a guest touched a pickup
  onClaim(m) {
    const found = this.takePickup(m.id);
    if (!found) return; // someone else was faster
    const { p } = found;
    this.fx('pick', { id: p.id, by: m.from, kind: p.kind, x: Math.round(p.x), y: Math.round(p.y) });
    const r = this.team.get(m.from);
    if (!found.gun && p.kind === 'leafstorm' && r) {
      this.leafStorm(r.x, r.y, this.viewAround(r), m.from);
      this.fx('leaf', { x: Math.round(r.x), y: Math.round(r.y), by: m.from });
      this.leafStormFx(r.x, r.y, false);
    }
  }

  // Everyone: a pickup was taken
  onPick(e) {
    const found = this.takePickup(e.id);
    if (e.by !== this.myId) return;
    const gun = found ? found.gun : ['pumpkin', 'blower', 'pinecone'].includes(e.kind);
    if (gun) this.arsenal.equip(e.kind, e.x, e.y);
    else this.powerups.collect(e.kind, e.x, e.y);
  }

  // -------------------------------------------------------------------------
  // Down, revive, out
  // -------------------------------------------------------------------------
  hurtPlayer(damage) {
    if (this.life !== 'alive') return;
    super.hurtPlayer(damage);
  }

  // Our health reached 0: we go down (the game is not over yet). The body
  // stays where it fell; the camera is ours to move with WASD.
  gameOver() {
    if (this.life !== 'alive') return;
    this.life = 'down';
    this.bleedLeft = COOP.BLEED_OUT_MS;
    this.player.setVelocity(0, 0);
    this.dodgeUntil = 0;
    if (this.rollProxy.visible) this.endDodgeVisuals();
    const dir = this.player.flipX ? 1 : -1;
    this.player.setAngle(90 * dir).setAlpha(0.9);
    this.gun.setVisible(false);
    this.cameras.main.stopFollow();
    dirtBurst(this, this.player.x, this.player.y, false, 6);
    audio.play('playerHurt', { rate: 0.7 });
    this.lastStateAt = 0; // tell the others right away
  }

  updatePlayer(time, delta) {
    if (this.life === 'alive') {
      super.updatePlayer(time, delta);
      return;
    }
    // Down or out: the body stays put, WASD (or arrows) moves the camera
    this.player.setVelocity(0, 0);
    this.playerShadow.setPosition(this.player.x, this.player.y);
    const c = this.controls;
    const dx = (c.isDown('right') ? 1 : 0) - (c.isDown('left') ? 1 : 0);
    const dy = (c.isDown('down') ? 1 : 0) - (c.isDown('up') ? 1 : 0);
    if (dx || dy) {
      const cam = this.cameras.main;
      const step = (COOP.GHOST_CAMERA_SPEED * delta) / 1000 / Math.hypot(dx, dy);
      cam.scrollX += dx * step; // the camera's world bounds keep it on the map
      cam.scrollY += dy * step;
    }
  }

  updateDown(time, delta) {
    if (this.life !== 'down' || (this.state !== 'playing' && this.state !== 'levelEnd')) return;
    // The bleed-out timer pauses while a teammate is reviving us
    if (this.reviveProgress(this.myId) <= 0) this.bleedLeft -= delta;
    if (this.bleedLeft <= 0) this.goOut();
  }

  goOut() {
    this.life = 'out';
    this.bleedLeft = 0;
    // Nobody can revive us now: a Save Me! still showing goes away
    if (this.shoutIdx === SAVE_ME) this.shoutUntil = 0;
    this.player.setAlpha(0.35);
    audio.play('gameOver', { volume: 0.5 });
    this.lastStateAt = 0;
  }

  /** Stand up again with `frac` of max health. */
  getUp(frac, label) {
    if (this.life === 'alive') return;
    this.life = 'alive';
    this.bleedLeft = 0;
    this.shoutUntil = 0;
    this.shoutMenu.open = false;
    this.hp = Math.max(1, Math.round(this.maxHp * frac));
    this.invulnUntil = this.time.now + COOP.REVIVE_INVULN_MS;
    this.player.setAngle(0).setAlpha(1);
    this.gun.setVisible(true);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15, 0, PLAYER_HEIGHT / 2);
    audio.play('respawn');
    this.hud.popup(label, '#8fe06a');
    this.lastStateAt = 0;
  }

  // We shout to the team: shown over our body for SHOUT_MS
  doShout(index) {
    if (this.life === 'alive' || !shoutsFor(this.life).includes(index)) return;
    this.shoutIdx = index;
    this.shoutUntil = this.time.now + COOP.SHOUT_MS;
    this.shoutMenu.open = false;
    audio.play(SHOUT_SOUNDS[index]);
    net.send({ t: 'shout', s: index });
  }

  reviveProgress(id) {
    return this.isHost ? (this.reviveMs[id] || 0) / COOP.REVIVE_MS : this.reviveFrac[id] || 0;
  }

  /** Is `o` standing inside the revive area around `p`'s body? */
  inReviveArea(o, p) {
    const R = COOP.REVIVE_RADIUS;
    return Math.hypot((o.x - p.x) / R, (o.y - p.y) / (R * 0.7)) <= 1;
  }

  // Host: a downed player is revived when a teammate stays in the revive area
  // around their body for REVIVE_MS (leaving it makes the progress drain)
  updateRevives(time, delta) {
    if (this.state !== 'playing' && this.state !== 'levelEnd') return;
    const all = this.everyone();
    for (const p of all) {
      if (p.life !== 'down') {
        delete this.reviveMs[p.id];
        continue;
      }
      const helpers = all.filter((o) => o.id !== p.id && o.life === 'alive' && this.inReviveArea(o, p));
      const ms = (this.reviveMs[p.id] || 0) + (helpers.length ? delta : -delta * 2);
      if (ms < COOP.REVIVE_MS) {
        this.reviveMs[p.id] = Math.max(0, ms);
        continue;
      }
      delete this.reviveMs[p.id];
      if (p.local) {
        this.getUp(COOP.REVIVE_HP_FRACTION, t('coop.revived'));
      } else {
        p.life = 'alive'; // until their own state message confirms it
        this.fx('revive', { to: p.id });
      }
      // Everyone who helped gets a revive in the results
      for (const h of helpers) {
        if (h.local) this.revivesGiven++;
        else this.fx('helped', { to: h.id });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Teammates, camera, name tags, shouts, HUD
  // -------------------------------------------------------------------------
  updateTeam(time, delta) {
    const tags = settings.get('mpNameTags');
    for (const r of this.team.values()) r.update(time, delta, tags);
    updateTreeFade(this.trees, [this.player, ...[...this.team.values()].map((r) => r.sprite)]);

    // Our own name tag
    const p = this.player;
    this.myTag.setVisible(tags && this.life !== 'out' && p.visible);
    this.myTag.setPosition(p.x, p.y - PLAYER_HEIGHT - (this.life === 'alive' ? 10 : -14));

    // Down markers and revive areas around everyone who needs help
    const g = this.downGfx;
    const area = this.areaGfx;
    g.clear();
    area.clear();
    const inGame = this.state === 'playing' || this.state === 'levelEnd';
    if (this.life === 'down') {
      drawReviveArea(area, p.x, p.y, COOP.REVIVE_RADIUS, this.reviveProgress(this.myId) > 0);
      drawDownedRing(g, p.x, p.y, this.bleedLeft / COOP.BLEED_OUT_MS, this.reviveProgress(this.myId));
    }
    for (const r of this.team.values()) {
      if (r.life !== 'down') continue;
      drawReviveArea(area, r.x, r.y, COOP.REVIVE_RADIUS, this.reviveProgress(r.id) > 0);
      drawDownedRing(g, r.x, r.y, r.bleed, this.reviveProgress(r.id));
    }

    this.updateShouts(time, inGame);

    // What to do while down or out
    let status = '';
    const move = ['up', 'left', 'down', 'right'].map((a) => keyLabel(keyFor(a))).join('');
    if (this.life === 'down') status = `${t('coop.down')}\n${t('coop.shoutHint')} ${t('coop.lookAround', { move })}`;
    if (this.life === 'out') status = `${t('coop.out')}\n${t('coop.lookAround', { move })}`;
    const showStatus = !!status && inGame;
    this.statusText.setVisible(showStatus);
    if (showStatus) this.statusText.setText(status).setPosition(this.scale.width / 2, this.scale.height - 60);

    this.teamHud.update([...this.team.values()], settings.get('mpPing') ? this.ping : null);
  }

  // Our "..." bubble (or our shout) and the teammates' shouts
  updateShouts(time, inGame) {
    const p = this.player;
    // Over our own body while down or out
    const mine = this.life !== 'alive' && inGame;
    const shouting = time < this.shoutUntil;
    const top = p.y - (this.life === 'down' ? RING_Y + 30 : PLAYER_HEIGHT + 12);
    this.myBubble.show(mine);
    if (mine) {
      if (shouting) this.myBubble.draw(shoutText(this.shoutIdx), SHOUT_LOOK).at(p.x, top - shoutBounce(time, this.shoutUntil - COOP.SHOUT_MS));
      else this.myBubble.draw('...').at(p.x, top);
    }
    if (!mine) this.shoutMenu.open = false;
    this.shoutMenu.update(p.x, top - this.myBubble.h - 8, shoutsFor(this.life));

    for (const r of this.team.values()) {
      let v = this.shoutViews.get(r.id);
      if (!v) {
        v = { bubble: new Bubble(this), edge: new EdgePointer(this) };
        this.shoutViews.set(r.id, v);
      }
      const active = inGame && !r.alive && time < r.shoutUntil;
      v.bubble.show(active);
      if (!active) {
        v.edge.hide();
        continue;
      }
      const bounce = shoutBounce(time, r.shoutUntil - COOP.SHOUT_MS);
      const text = shoutText(r.shout);
      const y = r.y - (r.life === 'down' ? RING_Y + 30 : PLAYER_HEIGHT + 12);
      v.bubble.draw(text, SHOUT_LOOK).at(r.x, y - bounce);
      // Off our screen: a pointer at the screen edge towards their body
      v.edge.update(r.x, r.y - PLAYER_HEIGHT / 2, text, playerLabel(r.info), MP_COLORS[r.info.color]?.css ?? '#fff3dc', bounce);
    }
  }

  hudState(time) {
    const s = super.hudState(time);
    if (!this.isHost) {
      s.remaining = this.netRemaining;
      s.boss = this.netBoss === null ? null : { name: '', frac: this.netBoss };
    }
    return s;
  }

  // -------------------------------------------------------------------------
  // Level flow
  // -------------------------------------------------------------------------
  startLevel(level) {
    // The first call (from create) waits until everyone's game has loaded
    if (!this.started) {
      this.state = 'waiting';
      this.level = 1;
      this.levelTotal = 0;
      this.killedThisLevel = 0;
      this.regularTotal = Infinity;
      this.regularSpawned = 0;
      this.waitUntil = this.time.now + 8000;
      this.hud.banner(t('coop.waitingPlayers'), '');
      return;
    }
    if (!this.isHost) return;
    this.isReady = false;
    this.ready.clear();
    this.stopCountdown();
    this.getUp(COOP.RESPAWN_HP_FRACTION, t('coop.backIn'));
    super.startLevel(level);
    this.fx('lvl', { n: level });
  }

  // Guest: the host started a level
  enterLevel(n) {
    this.started = true;
    if (this.state === 'shop') {
      hidePanel();
      this.physics.resume();
    }
    setPauseButton(true);
    this.isReady = false;
    this.stopCountdown();
    this.getUp(COOP.RESPAWN_HP_FRACTION, t('coop.backIn'));
    this.setupLevel(n);
    this.regularTotal = Infinity; // only the host decides when a level is done
    this.netRemaining = this.levelTotal;
  }

  completeLevel() {
    super.completeLevel();
    this.fx('done');
  }

  // Players who are down or out are not healed; they are back next level
  finishLevel() {
    if (this.life === 'alive') return super.finishLevel();
    this.state = 'levelEnd';
    for (const c of this.coins) c.magnet = true;
    this.hud.banner(t('banner.complete'), t('coop.outBanner'));
    audio.play('levelComplete');
    this.time.delayedCall(1700, () => this.openShop());
  }

  openShop() {
    this.menuOpen = false;
    super.openShop();
  }

  renderShop(animate) {
    if (this.countingDown) return;
    showShop({
      level: this.level,
      coins: this.coinTotal,
      upgrades: this.upgrades,
      values: { speed: this.playerSpeed(), damage: this.gunDamage(), health: this.maxHp },
      hp: this.hp,
      maxHp: this.maxHp,
      animate,
      onBuy: (key) => this.buyUpgrade(key),
      onNext: () => this.markReady(),
      nextLabel: this.isReady ? t('coop.waitingTeam', this.readyCount) : t('coop.ready'),
      nextDisabled: this.isReady,
    });
  }

  markReady() {
    if (this.isReady || this.state !== 'shop' || this.countingDown) return;
    this.isReady = true;
    if (this.isHost) {
      this.ready.add(this.myId);
      this.checkAllReady();
    } else {
      net.send({ t: 'ready' }, { to: this.hostId });
      this.renderShop(false);
    }
  }

  // Host: once everyone still here pressed Ready, a 5 second countdown runs
  // on every screen, then the next level starts for all at the same moment
  checkAllReady() {
    if (this.countingDown) return;
    const ids = [this.myId, ...this.team.keys()];
    const n = ids.filter((id) => this.ready.has(id)).length;
    this.readyCount = { n, of: ids.length };
    this.fx('rdy', this.readyCount);
    if (n === ids.length && this.state === 'shop') {
      this.fx('cd', { ms: COOP.NEXT_LEVEL_COUNTDOWN_MS });
      this.startCountdown(COOP.NEXT_LEVEL_COUNTDOWN_MS);
      return;
    }
    if (this.state === 'shop') this.renderShop(false);
  }

  startCountdown(ms) {
    if (this.countingDown) return;
    this.countingDown = true;
    this.countdownEnds = this.time.now + ms;
    this.countShown = null;
    hidePanel();
    this.countSub.setText(t('coop.getReady'));
  }

  stopCountdown() {
    this.countingDown = false;
    this.countText.setVisible(false);
    this.countSub.setVisible(false);
  }

  updateCountdown(time) {
    if (!this.countingDown) return;
    const left = this.countdownEnds - time;
    const n = Math.max(0, Math.ceil(left / 1000));
    const cx = this.scale.width / 2;
    const cy = this.scale.height * 0.4;
    this.countText.setVisible(n > 0).setPosition(cx, cy);
    this.countSub.setVisible(true).setPosition(cx, cy + 62);
    if (n !== this.countShown && n > 0) {
      this.countShown = n;
      this.countText.setText(String(n)).setScale(1.5);
      this.tweens.add({ targets: this.countText, scale: 1, duration: 300, ease: 'Back.easeOut' });
      audio.play('streakTick', { rate: n === 1 ? 1.4 : 1 });
    }
    // The host starts the level; guests wait for its 'lvl' message
    if (left <= 0 && this.isHost) {
      this.stopCountdown();
      this.nextLevel();
    }
  }

  // -------------------------------------------------------------------------
  // Game over (everyone down or out)
  // -------------------------------------------------------------------------
  teamStats() {
    return this.roster
      .filter((info) => info.id === this.myId || this.team.has(info.id))
      .map((info) => {
        const r = this.team.get(info.id);
        return {
          ...info,
          kills: info.id === this.myId ? this.kills : r?.kills ?? 0,
          coins: info.id === this.myId ? this.coinsCollected : r?.coins ?? 0,
          revives: info.id === this.myId ? this.revivesGiven : r?.revives ?? 0,
        };
      });
  }

  teamOver() {
    const stats = this.teamStats();
    this.fx('over', { lv: this.level, st: stats });
    this.flush();
    net.resetLobby(); // after the message above, so it still reaches everyone
    this.showTeamOver(this.level, stats);
  }

  showTeamOver(level, stats) {
    if (this.state === 'dead') return;
    this.state = 'dead';
    this.menuOpen = false;
    this.spawnTimer?.remove();
    setPauseButton(false);
    audio.stopMusic();
    audio.play('gameOver');
    this.player.setVelocity(0, 0);
    this.physics.pause();
    this.zombieBars.clear();
    this.statusText.setVisible(false);
    this.stopCountdown();
    this.input.setDefaultCursor('');
    const players = (Array.isArray(stats) ? stats : []).map((p) => ({
      id: String(p.id),
      name: String(p.name ?? ''),
      num: num(p.num, 1),
      color: num(p.color),
      kills: num(p.kills),
      coins: num(p.coins),
      revives: num(p.revives),
    }));
    this.time.delayedCall(900, () => {
      showCoopOver({
        level,
        players,
        you: this.myId,
        onLobby: () => this.scene.start('MenuScene', { view: 'lobby' }),
        onMenu: () => {
          net.leaveLobby();
          this.scene.start('MenuScene');
        },
      });
    });
  }

  // -------------------------------------------------------------------------
  // In-game menu (Esc or the pause button). The game does NOT pause.
  // -------------------------------------------------------------------------
  togglePause() {
    if (this.menuOpen) {
      this.closeMenu();
      return;
    }
    if (this.state !== 'playing' && this.state !== 'levelEnd' && this.state !== 'waiting') return;
    this.menuOpen = true;
    setPauseButton(false);
    this.input.setDefaultCursor('');
    showCoopMenu({ onContinue: () => this.closeMenu(), onLeave: () => this.leaveGame() });
  }

  closeMenu() {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    hidePanel();
    setPauseButton(true);
    this.input.setDefaultCursor(CROSSHAIR_CURSOR);
  }

  leaveGame() {
    this.menuOpen = false;
    net.leaveLobby();
    hidePanel();
    this.scene.start('MenuScene', { view: 'multiplayer' });
  }

  // -------------------------------------------------------------------------
  // Lobby changes
  // -------------------------------------------------------------------------
  onRoster(lobby) {
    this.roster = lobby.players;
    for (const [id, r] of this.team) {
      if (lobby.players.some((p) => p.id === id)) continue;
      this.hud.popup(t('coop.left', { name: playerLabel(r.info) }), '#fff3dc');
      const v = this.shoutViews.get(id);
      if (v) {
        v.bubble.destroy();
        v.edge.destroy();
        this.shoutViews.delete(id);
      }
      r.destroy();
      this.team.delete(id);
      delete this.reviveMs[id];
    }
    if (this.isHost && this.state === 'shop') this.checkAllReady();
  }

  onClosed(info) {
    const error = t(info?.reason === 'hostLeft' ? 'err.hostLeft' : 'err.disconnected');
    hidePanel();
    this.scene.start('MenuScene', { view: 'multiplayer', error });
  }

  // -------------------------------------------------------------------------
  // Messages from the other players
  // -------------------------------------------------------------------------
  onMessage(m) {
    if (!m || typeof m !== 'object' || !this.sys.isActive()) return;
    switch (m.t) {
      case 'ps': {
        const r = this.team.get(m.from);
        if (!r) return;
        const before = r.life;
        r.apply(m);
        if (before === 'alive' && r.life === 'down') this.hud.popup(t('coop.isDown', { name: playerLabel(r.info) }), '#ff6a5a');
        return;
      }
      case 'shot':
        if (this.team.has(m.from)) this.onShot(m);
        return;
      case 'shout': {
        const r = this.team.get(m.from);
        if (!r || !Number.isInteger(m.s) || !shoutsFor(r.life).includes(m.s)) return;
        r.shout = m.s;
        r.shoutUntil = this.time.now + COOP.SHOUT_MS;
        audio.play(SHOUT_SOUNDS[m.s]); // full volume wherever they are: it is a call to the team
        return;
      }
      case 'ws':
        if (!this.isHost && m.from === this.hostId) this.onWorld(m);
        return;
      case 'ev':
        if (!this.isHost && m.from === this.hostId && Array.isArray(m.e)) m.e.forEach((e) => this.onEvent(e));
        return;
      // To the host only
      case 'hi':
        if (!this.isHost) return;
        this.hello.add(m.from);
        // A late hello after the start: send the current level to that player
        if (this.started && this.state !== 'waiting') net.send({ t: 'ev', e: [{ k: 'lvl', n: this.level }] }, { to: m.from });
        return;
      case 'claim':
        if (this.isHost) this.onClaim(m);
        return;
      case 'ready':
        if (this.isHost && this.team.has(m.from)) {
          this.ready.add(m.from);
          this.checkAllReady();
        }
        return;
      default:
    }
  }

  // Guest: zombie positions from the host
  onWorld(m) {
    const now = this.time.now;
    if (Array.isArray(m.z)) {
      for (const row of m.z) {
        if (!Array.isArray(row)) continue;
        const z = this.netZombies.get(row[0]);
        if (!z || !z.active || z.dead) continue;
        z.netX = num(row[1], z.x);
        z.netY = num(row[2], z.y);
        z.hp = num(row[3], z.hp);
        z.netFlip = !!row[4];
        z.netMoving = !!row[5];
        z.netState = STATES[row[6]] ?? 'chase';
        z.lastSeen = now;
      }
    }
    this.reviveFrac = m.rv && typeof m.rv === 'object' ? m.rv : {};
    this.netRemaining = num(m.rem, this.netRemaining);
    this.netBoss = num(m.bf, -1) >= 0 ? m.bf : null;
  }

  // Guest: one event from the host
  onEvent(e) {
    if (!e || typeof e !== 'object') return;
    if (e.to !== undefined && e.to !== this.myId) return; // meant for someone else
    const z = e.id !== undefined ? this.netZombies.get(e.id) : null;
    const live = z && z.active && !z.dead;
    switch (e.k) {
      case 'zs':
        return this.spawnPuppet(e);
      case 'rise':
        if (live) this.surfacePuppet(z, e);
        return;
      case 'hit':
        if (live) this.hitFx(z, num(e.n), num(e.a), !!e.s);
        return;
      case 'kill':
        if (!live) return;
        z.dead = true;
        z.body.enable = false;
        if (z.boss) this.bossDeath(z, num(e.a), { drowned: !!e.dr });
        else this.finishKill(z, num(e.a), { drowned: !!e.dr });
        return;
      case 'dig':
        if (live) {
          this.netZombies.delete(e.id);
          digAway(this, z);
        }
        return;
      case 'boom':
        return this.explosionFx(num(e.x), num(e.y), num(e.r, 40), !!e.l);
      case 'fire':
        return this.addFire(num(e.x), num(e.y), true);
      case 'puddle':
        return this.addPuddle(num(e.x), num(e.y), true);
      case 'area':
        // Same check as single player, for our own player only
        return SoloScene.prototype.areaDamage.call(this, num(e.x), num(e.y), num(e.rx, 1), num(e.ry, 1), num(e.d));
      case 'bite':
        return SoloScene.prototype.biteTarget.call(this, this.player, num(e.d), !!e.fr, this.time.now);
      case 'kc':
        return SoloScene.prototype.creditKill.call(this, null, {});
      case 'reward':
        return this.giveCoins(num(e.x), num(e.y), num(e.b, 1), Phaser.Math.Clamp(num(e.n, 1), 1, 30), !!e.dr);
      case 'pu': {
        const mgr = e.g ? this.arsenal : this.powerups;
        const p = mgr.drop(num(e.x), num(e.y), e.kind);
        p.id = e.id;
        return;
      }
      case 'pick':
        return this.onPick(e);
      case 'leaf':
        if (e.by !== this.myId) this.leafStormFx(num(e.x), num(e.y), false);
        return;
      case 'sprint':
        if (live) sprintWarnFx(this, z);
        return;
      case 'slamStart':
        if (live) {
          z.slamStartedAt = this.time.now;
          startSlamFx(this, z);
        }
        return;
      case 'slam':
        if (live) slamFx(this, z);
        return;
      case 'hold':
        if (live) holdRockFx(this, z);
        return;
      case 'throw':
        if (this.boss?.heldRock) {
          this.boss.heldRock.destroy();
          this.boss.heldRock = null;
          this.boss.setScale(SPECIAL.BRUTE.SCALE);
        }
        return rockFlightFx(this, num(e.x), num(e.y), num(e.h, 60), num(e.tx), num(e.ty), null);
      case 'lvl':
        return this.enterLevel(Math.max(1, Math.floor(num(e.n, 1))));
      case 'done':
        if (this.state === 'playing') this.finishLevel();
        return;
      case 'rdy':
        this.readyCount = { n: num(e.n), of: num(e.of, 1) };
        if (this.state === 'shop') this.renderShop(false);
        return;
      case 'revive':
        return this.getUp(COOP.REVIVE_HP_FRACTION, t('coop.revived'));
      case 'helped':
        this.revivesGiven++;
        return;
      case 'cd':
        if (this.state === 'shop') this.startCountdown(Phaser.Math.Clamp(num(e.ms, 5000), 0, 10000));
        return;
      case 'over':
        return this.showTeamOver(num(e.lv, this.level), e.st);
      default:
    }
  }

  // -------------------------------------------------------------------------
  // Guest: the host's zombies, shown as puppets
  // -------------------------------------------------------------------------
  spawnPuppet(e) {
    if (this.netZombies.has(e.id) || !['zombie', 'sprinter', 'bloater', 'digger', 'golden', 'brute'].includes(e.kind)) return;
    const x = num(e.x);
    const y = num(e.y);
    const z = createZombie(this, e.kind, x, y, ['blazing', 'frosty', 'sparky'].includes(e.el) ? e.el : null);
    z.netId = e.id;
    z.maxHp = Math.max(1, num(e.mh, z.maxHp));
    z.hp = z.maxHp;
    z.netX = x;
    z.netY = y;
    z.lastSeen = this.time.now;
    this.netZombies.set(e.id, z);
    if (e.ug) startTunnelling(this, z);
    else this.riseFromGround(z, num(e.rm, SOLO.ZOMBIE_RISE_MS));
    if (z.boss) {
      this.boss = z;
      audio.play('bossRoar');
      this.hud.popup(t('popup.brute'), '#ff6a5a');
    }
    if (z.kind === 'golden') {
      sparkleBurst(this, x, y - 20, 0xffd970, 14);
      floatText(this, x, y - z.height - 10, t('float.golden'), '#ffd970', 20);
    }
  }

  // A digger comes up out of its tunnel
  surfacePuppet(z, e) {
    if (!z.underground) return;
    z.underground = false;
    z.mound?.destroy();
    z.mound = null;
    z.setVisible(true);
    z.shadow.setVisible(true);
    z.aura?.setVisible(true);
    z.x = num(e.x, z.x);
    z.y = num(e.y, z.y);
    z.netX = z.x;
    z.netY = z.y;
    this.riseFromGround(z, num(e.ms, 420));
  }

  updateZombies(time, delta) {
    if (this.isHost) return super.updateZombies(time, delta);
    const k = Math.min(1, (delta / 1000) * COOP.SMOOTHING);
    for (const z of this.zombies.getChildren().slice()) {
      if (!z.active || z.dead || z.leaving || z.emerging) continue;
      // Gone from the host's snapshots for a while: remove it quietly
      if (time - (z.lastSeen ?? time) > 3000) {
        this.netZombies.delete(z.netId);
        destroyZombie(z);
        continue;
      }
      const dx = z.netX - z.x;
      const dy = z.netY - z.y;
      if (Math.hypot(dx, dy) > COOP.SNAP_DISTANCE) {
        z.x = z.netX;
        z.y = z.netY;
      } else {
        z.x += dx * k;
        z.y += dy * k;
      }
      z.body.setVelocity(0, 0);
      if (z.underground) {
        z.mound?.setPosition(z.x, z.y);
        if (time >= (z.nextClodAt ?? 0)) {
          z.nextClodAt = time + 220;
          dirtBurst(this, z.x, z.y, false, 3);
        }
        continue;
      }
      if (z.elite) updateElite(this, z, time);
      this.animatePuppet(z, time);
    }
  }

  animatePuppet(z, time) {
    z.state = z.netState ?? 'chase';
    // Back to normal size once a crouch, slam or throw is over
    if (z.state !== 'windup' && z.state !== 'slam' && z.state !== 'throw' && z.scaleY !== z.def.scale) z.setScale(z.def.scale);
    if (z.state === 'slam' && z.telegraph) drawSlamFx(z, Math.min(1, (time - (z.slamStartedAt ?? time)) / SPECIAL.BRUTE.SLAM_WINDUP_MS));
    z.heldRock?.setPosition(z.x, z.y - z.height - 12);
    // Walk frames, sway, depth and shadow as in single player; puppets have
    // no velocity, so the facing comes from the host
    this.animateZombie(z, time, !!z.netMoving);
    z.setFlipX(!!z.netFlip);
  }
}
