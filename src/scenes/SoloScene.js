// SoloScene: single player zombie mode.
//
// Flow: startLevel -> zombies spawn in batches (plus a Brute every 5th level
//       and sometimes a Golden Zombie) -> all killed -> completeLevel
//       -> openShop (game paused) -> nextLevel -> startLevel ...
// If health reaches 0 -> gameOver.
//
// Coordinates: every character's x, y is the point where its FEET touch the
// ground. Collisions happen there (small circles on the ground). Things are
// drawn standing up from that point and depth sorted by y. Bullets travel
// along the ground too, but their sprite is drawn GUN_HEIGHT pixels higher,
// at the height of the gun.
//
// Helpers live in src/solo/: enemies (zombie types and specials), streak
// (Rot Streak), powerups, weapons (special guns), hud and effects.
import Phaser from 'phaser';
import {
  SOLO, LEVEL, UPGRADES, upgradeCost, STORAGE_KEYS,
  STREAK, DODGE, ELITE, POWERUP, SPECIAL, SPECIAL_GUNS,
} from '../../shared/constants.js';
import { CHAR_ORIGIN_X, CHAR_ORIGIN_Y, GUN_ORIGIN_X, GUN_ORIGIN_Y, GUN_LENGTH, WALK_FRAMES } from '../textures.js';
import { buildWorld, updateTreeFade, ySortDepth, DEPTH } from './world.js';
import { Ambience } from './nature.js';
import { hidePanel, showShop, showGameOver, showPauseMenu, setPauseButton } from '../ui.js';
import { load, save } from '../storage.js';
import { audio } from '../audio.js';
import { settings } from '../settings.js';
import { t } from '../i18n.js';
import { KeyState } from '../controls.js';
import { recordRun } from '../runs.js';
import { RotStreak } from '../solo/streak.js';
import { PowerUps } from '../solo/powerups.js';
import { Arsenal } from '../solo/weapons.js';
import { Hud } from '../solo/hud.js';
import {
  floatText, splat, gooSplat, stain, dirtBurst, explosion, shellCasing,
  sparkleBurst, splash, leafSwirl,
} from '../solo/effects.js';
import {
  chooseKind, rollElite, createZombie, destroyZombie, restoreTint, updateSpecial,
  fleeTarget, digAway, startTunnelling, updateTunnel, updateElite, sparkyBurst,
} from '../solo/enemies.js';

// How tall the player is on screen (used to place effects and text)
const PLAYER_HEIGHT = 50;

// Crosshair mouse cursor (an inline SVG, hotspot in the middle). The dark
// outline under the cream lines keeps it visible on any background.
const CROSSHAIR_SVG = `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'>
<g fill='none' stroke='#2b1a0e' stroke-width='4' stroke-linecap='round'>
<circle cx='16' cy='16' r='9'/><path d='M16 2v7M16 23v7M2 16h7M23 16h7'/></g>
<g fill='none' stroke='#fff3dc' stroke-width='2' stroke-linecap='round'>
<circle cx='16' cy='16' r='9'/><path d='M16 2v7M16 23v7M2 16h7M23 16h7'/></g>
<circle cx='16' cy='16' r='2' fill='#e0482f' stroke='#2b1a0e' stroke-width='1'/></svg>`;
export const CROSSHAIR_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(CROSSHAIR_SVG)}") 16 16, crosshair`;

export default class SoloScene extends Phaser.Scene {
  // CoopScene extends this scene with its own key
  constructor(key = 'SoloScene') {
    super(key);
  }

  // -------------------------------------------------------------------------
  // Setup
  // -------------------------------------------------------------------------
  create() {
    hidePanel();
    const W = SOLO.WORLD_WIDTH;
    const H = SOLO.WORLD_HEIGHT;

    // Walkable area: inset at the top and sides so tall sprites never stick
    // out of the map (bounds apply to the feet circles).
    const top = SOLO.WORLD_TOP_MARGIN;
    const side = SOLO.WORLD_SIDE_MARGIN;
    this.physics.world.setBounds(side, top, W - side * 2, H - top);
    this.physics.resume();
    const world = buildWorld(this, W, H, { seed: 'solo', clear: [{ x: W / 2, y: H / 2, r: 200 }] });
    this.trees = world.trees;
    // Everything that blocks walking (rocks + tree trunks), used for spawn
    // checks; simpler shapes (one circle per rock) for zombie steering.
    this.blockers = [...world.rocks, ...world.trunks];
    this.steerAround = [...world.rockSteer, ...world.trunks];
    this.rockCircles = world.rocks; // three circles per rock, left to right
    this.river = world.river;

    this.rocks = this.makeSolidGroup(world.rocks);
    this.trunks = this.makeSolidGroup(world.trunks);
    // The river: invisible rectangles over the water (bridges are left open)
    this.water = this.physics.add.staticGroup();
    for (const r of this.river.blockRects()) {
      const zone = this.add.zone(r.x, r.y, r.w, r.h);
      this.physics.add.existing(zone, true);
      this.water.add(zone);
    }

    // Leaves, butterflies, flowing water and the rest of the forest life
    this.ambience = new Ambience(this, world);

    // Blood Moon: a faint red wash over the whole map (in world space)
    this.bloodMoonTint = this.add.rectangle(0, 0, W, H, 0xb3241b, 1).setOrigin(0, 0).setAlpha(0).setDepth(DEPTH.SHADE + 0.2);

    // Run state (reset every time the scene starts)
    this.state = 'playing'; // 'playing' | 'levelEnd' | 'shop' | 'dead'
    this.level = 1;
    this.coinTotal = 0; // coins available to spend
    this.coinsCollected = 0; // all coins picked up this run (for stats)
    this.kills = 0;
    this.upgrades = { speed: 0, damage: 0, health: 0 };
    this.maxHp = SOLO.PLAYER_BASE_HP;
    this.hp = this.maxHp;
    this.nextShotAt = 0;
    this.aim = 0;
    this.recoil = 0;
    this.dodgeUntil = 0;
    this.dodgeReadyAt = 0;
    this.invulnUntil = 0;
    this.playerSlowUntil = 0;
    this.hurtFlashUntil = 0;
    this.nextFireDamageAt = 0;
    this.nextGhostAt = 0;
    this.nextBlowerSoundAt = 0;
    this.inGoo = false;
    this.frozen = false;
    this.boss = null;

    // Player: origin at the feet, small circle body on the ground
    this.player = this.physics.add.image(W / 2, H / 2, 'player0_0');
    this.player.setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y);
    this.setCircleBody(this.player, SOLO.PLAYER_RADIUS);
    this.player.setCollideWorldBounds(true);
    this.playerShadow = this.add.image(0, 0, 'shadow').setDepth(DEPTH.SHADOW);
    this.gun = this.add.image(0, 0, 'gun').setOrigin(GUN_ORIGIN_X, GUN_ORIGIN_Y);
    // During a dodge roll this centred copy spins instead of the player
    this.rollProxy = this.add.image(0, 0, 'player0_0').setVisible(false);

    // Groups and lists
    this.bullets = this.physics.add.group({ defaultKey: 'bullet', maxSize: 120 });
    this.zombies = this.physics.add.group();
    this.coins = []; // plain images, moved by hand in updateCoins
    this.lobs = []; // lobbed things in flight (pumpkins, boss rocks)
    this.fires = []; // fire patches left by Blazing elites
    this.puddles = []; // goo puddles left by Bloaters

    this.physics.add.overlap(this.bullets, this.zombies, this.onBulletHitZombie, null, this);
    this.physics.add.overlap(this.bullets, this.rocks, this.onBulletHitRock, null, this);
    this.physics.add.collider(this.player, [this.rocks, this.trunks, this.water]);
    this.physics.add.collider(this.zombies, [this.rocks, this.trunks]);
    // Zombies being knocked back are allowed into the water (and drown)
    this.physics.add.collider(this.zombies, this.water, null, (z) => !(z.knockUntil > this.time.now), this);

    // One graphics object draws every zombie's little health bar
    this.zombieBars = this.add.graphics().setDepth(DEPTH.EFFECT_HIGH - 1);

    // Systems
    this.streak = new RotStreak({
      onTierUp: (tier) => {
        this.hud.popup(`${t(`tier.${tier.key}`)}!`, tier.color);
        if (tier.explosive) this.cameras.main.flash(250, 255, 90, 60);
      },
      onEnd: (count) => this.hud.popup(t('popup.streakEnd', { n: count }), '#fff3dc'),
    });
    this.powerups = new PowerUps(this, (kind) => this.applyInstantPowerup(kind));
    this.arsenal = new Arsenal(this, (key) => this.gun.setTexture(key ? `gun_${key}` : 'gun'));

    // Camera follows the player's body (not the feet) and stays in the world
    const cam = this.cameras.main;
    cam.setBounds(0, 0, W, H);
    cam.startFollow(this.player, true, 0.15, 0.15, 0, PLAYER_HEIGHT / 2);

    // Keyboard: rebindable keys from Settings > Controls (arrows always move).
    // KeyState also clears held keys when the tab loses focus.
    this.controls = new KeyState();
    // Esc pauses (and unpauses) the game
    this.paused = false;
    const onEsc = (e) => {
      if (e.code === 'Escape' && !e.repeat) this.togglePause();
    };
    window.addEventListener('keydown', onEsc);

    // Crosshair cursor over the game canvas while playing
    this.input.setDefaultCursor(CROSSHAIR_CURSOR);

    this.events.once('shutdown', () => {
      this.controls.destroy();
      setPauseButton(false);
      window.removeEventListener('keydown', onEsc);
      this.input.setDefaultCursor(''); // back to the themed arrow from style.css
    });

    this.hud = new Hud(this);
    // Pause button before the health bar (does the same as Esc)
    setPauseButton(true, () => this.togglePause());
    this.updatePlayerVisuals(0, false);
    audio.playMusic('musicSolo');
    this.startLevel(1);
  }

  // Give a sprite a circular Arcade body of `radius` world pixels, centred
  // on its origin (the feet). Arcade scales the body with the sprite, so
  // divide by the scale first.
  setCircleBody(sprite, radius) {
    const r = radius / Math.abs(sprite.scaleX);
    sprite.body.setCircle(r, sprite.displayOriginX - r, sprite.displayOriginY - r);
  }

  // Invisible static circle bodies for a list of {x, y, r} ground circles.
  makeSolidGroup(circles) {
    const group = this.physics.add.staticGroup();
    for (const c of circles) {
      const zone = this.add.zone(c.x, c.y, c.r * 2, c.r * 2);
      this.physics.add.existing(zone, true);
      zone.body.setCircle(c.r);
      group.add(zone);
    }
    return group;
  }

  // -------------------------------------------------------------------------
  // Pause (Esc): freezes the whole scene and shows the pause menu
  // -------------------------------------------------------------------------
  togglePause() {
    if (this.paused) {
      this.resumeGame();
      return;
    }
    // Only mid-level: the shop and game over screens already stop the game,
    // and the boss's freeze frame must finish first.
    if ((this.state !== 'playing' && this.state !== 'levelEnd') || this.frozen) return;
    this.paused = true;
    this.pausedAt = performance.now();
    setPauseButton(false);
    // Pausing the scene stops its update loop, physics, tweens and timers
    this.scene.pause();
    this.input.setDefaultCursor(''); // normal menu cursor while paused
    showPauseMenu({
      onContinue: () => this.resumeGame(),
      onMenu: () => {
        this.paused = false;
        hidePanel();
        this.scene.start('MenuScene');
      },
    });
  }

  resumeGame() {
    if (!this.paused) return;
    this.paused = false;
    hidePanel();
    // The scene clock jumps ahead by the paused time when it resumes, so push
    // every stored deadline forward by the same amount.
    this.shiftTimers(performance.now() - this.pausedAt);
    this.controls.endFrame(); // forget keys pressed while paused
    this.input.setDefaultCursor(CROSSHAIR_CURSOR);
    setPauseButton(true);
    this.scene.resume();
  }

  // Move all absolute timestamps (cooldowns, deadlines) forward by ms.
  // If you add a new "...At" / "...Until" timestamp, add it here too.
  shiftTimers(ms) {
    const shift = (obj, keys) => {
      for (const k of keys) if (typeof obj[k] === 'number' && obj[k] > 0) obj[k] += ms;
    };
    shift(this, [
      'nextShotAt', 'dodgeUntil', 'dodgeReadyAt', 'invulnUntil', 'playerSlowUntil',
      'hurtFlashUntil', 'nextFireDamageAt', 'nextGhostAt', 'nextBlowerSoundAt',
    ]);
    for (const z of this.zombies.getChildren()) {
      shift(z, [
        'nextBiteAt', 'stateEnds', 'nextDashAt', 'nextSlamAt', 'nextThrowAt', 'escapeAt',
        'knockUntil', 'unstickUntil', 'stuckCheckAt', 'nextTrailAt', 'nextParticleAt',
        'nextSparkleAt', 'nextClodAt',
      ]);
    }
    for (const h of [...this.fires, ...this.puddles]) shift(h, ['until']);
    for (const b of this.bullets.getChildren()) if (b.active) shift(b, ['dieAt']);
  }

  // -------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------
  update(time, delta) {
    if (this.frozen) return; // freeze frame on the boss's killing blow
    this.ambience.update(time, delta); // the forest stays alive even in the shop
    if (this.state === 'shop' || this.state === 'dead') {
      this.controls.endFrame();
      return;
    }

    this.streak.update(delta);
    this.powerups.update(delta, time, this.player);
    this.arsenal.update(delta, time, this.player);
    this.updatePlayer(time, delta);
    this.updateZombies(time, delta);
    this.updateBullets(time);
    this.updateLobs(delta);
    this.updateHazards(time);
    this.updateCoins(delta);
    updateTreeFade(this.trees, [this.player]);
    this.drawZombieBars();
    this.hud.update(this.hudState(time));
    this.controls.endFrame();

    // Level is done when everything has spawned and nothing required is alive
    const allSpawned = this.regularSpawned >= this.regularTotal && (!this.isBossLevel || this.bossSpawned);
    if (this.state === 'playing' && allSpawned && this.requiredAlive() === 0) this.completeLevel();
  }

  // Zombies that must die to finish the level (golden zombies are optional)
  requiredAlive() {
    return this.zombies.getChildren().filter((z) => !z.bonus).length;
  }

  // -------------------------------------------------------------------------
  // Player
  // -------------------------------------------------------------------------
  playerSpeed() {
    return SOLO.PLAYER_BASE_SPEED + UPGRADES.speed.perLevel * this.upgrades.speed;
  }

  gunDamage() {
    return SOLO.GUN_BASE_DAMAGE + UPGRADES.damage.perLevel * this.upgrades.damage;
  }

  // Where the hand holding the gun is, in world space
  handPosition() {
    const facingLeft = Math.cos(this.aim) < 0;
    return { x: this.player.x + (facingLeft ? -3 : 3), y: this.player.y - SOLO.GUN_HEIGHT };
  }

  updatePlayer(time, delta) {
    const c = this.controls;
    const dx = (c.isDown('right') ? 1 : 0) - (c.isDown('left') ? 1 : 0);
    const dy = (c.isDown('down') ? 1 : 0) - (c.isDown('up') ? 1 : 0);

    // Aim from the hand to the mouse. Convert the mouse to world space every
    // frame because the camera moves even when the mouse does not.
    const pointer = this.input.activePointer;
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const hand = this.handPosition();
    this.aim = Math.atan2(world.y - hand.y, world.x - hand.x);
    this.recoil = Math.max(0, this.recoil - delta * 0.04);

    const dodging = time < this.dodgeUntil;
    if (dodging) {
      this.updateDodge(time);
      return; // no steering or shooting mid-roll
    }
    if (this.rollProxy.visible) this.endDodgeVisuals();

    let speed = this.playerSpeed();
    if (time < this.playerSlowUntil) speed *= ELITE.FROSTY.SLOW_MULT;
    if (this.inGoo) speed *= SPECIAL.BLOATER.SLOW_MULT;
    const len = Math.hypot(dx, dy) || 1; // normalise so diagonals are not faster
    this.player.setVelocity((dx / len) * speed, (dy / len) * speed);

    if (this.controls.justPressed('dodge') && time >= this.dodgeReadyAt) {
      this.startDodge(dx, dy, time);
      return;
    }
    this.updatePlayerVisuals(time, dx !== 0 || dy !== 0);
    this.handleFiring(time, pointer, world);
  }

  // Walk frames, facing, tint, shadow and the gun that follows the aim.
  updatePlayerVisuals(time, moving) {
    const p = this.player;
    const frame = moving ? Math.floor(time / SOLO.WALK_FRAME_MS) % WALK_FRAMES : 0;
    p.setTexture(`player0_${frame}`);
    const facingLeft = Math.cos(this.aim) < 0;
    p.setFlipX(facingLeft);
    p.setDepth(ySortDepth(p.y));
    this.playerShadow.setPosition(p.x, p.y);
    // Red flash when hurt, icy blue while slowed by a Frosty elite
    if (time < this.hurtFlashUntil) p.setTint(0xff7060);
    else if (time < this.playerSlowUntil) p.setTint(0xbfe8ff);
    else if (this.inGoo) p.setTint(0xd8f58a);
    else p.clearTint();

    const hand = this.handPosition();
    this.gun.setPosition(hand.x - Math.cos(this.aim) * this.recoil, hand.y - Math.sin(this.aim) * this.recoil);
    this.gun.setRotation(this.aim).setFlipY(facingLeft);
    // When aiming up, the gun is behind the body; otherwise in front
    this.gun.setDepth(p.depth + (Math.sin(this.aim) < -0.5 ? -0.5 : 0.5));
  }

  // --- Dodge roll ----------------------------------------------------------
  startDodge(dx, dy, time) {
    const a = dx || dy ? Math.atan2(dy, dx) : this.aim;
    this.dodgeUntil = time + DODGE.DURATION_MS;
    this.invulnUntil = this.dodgeUntil + DODGE.EXTRA_IFRAMES_MS;
    this.dodgeReadyAt = time + DODGE.COOLDOWN_MS;
    this.player.setVelocity(Math.cos(a) * DODGE.SPEED, Math.sin(a) * DODGE.SPEED);
    audio.play('dodge');
    dirtBurst(this, this.player.x, this.player.y, false, 4);

    // The real player sprite hides; a centred copy does the somersault
    const left = Math.cos(a) < 0;
    this.player.setVisible(false);
    this.gun.setVisible(false);
    this.rollProxy.setTexture(this.player.texture.key).setFlipX(left).setAngle(0).setVisible(true);
    this.tweens.add({ targets: this.rollProxy, angle: left ? -360 : 360, duration: DODGE.DURATION_MS });
    this.updateDodge(time);
  }

  updateDodge(time) {
    const p = this.player;
    // Centre of the body is about half the height above the feet
    this.rollProxy.setPosition(p.x, p.y - 23).setDepth(ySortDepth(p.y));
    this.playerShadow.setPosition(p.x, p.y);
    if (time >= this.nextGhostAt) {
      this.nextGhostAt = time + 45;
      const ghost = this.add
        .image(this.rollProxy.x, this.rollProxy.y, this.rollProxy.texture.key)
        .setFlipX(this.rollProxy.flipX)
        .setAngle(this.rollProxy.angle)
        .setTintFill(0xfff3dc)
        .setAlpha(0.45)
        .setDepth(this.rollProxy.depth - 0.1);
      this.tweens.add({ targets: ghost, alpha: 0, duration: 220, onComplete: () => ghost.destroy() });
    }
  }

  endDodgeVisuals() {
    this.rollProxy.setVisible(false);
    this.player.setVisible(true);
    this.gun.setVisible(true);
  }

  // --- Shooting --------------------------------------------------------------
  handleFiring(time, pointer, world) {
    if (!pointer.leftButtonDown()) return;
    const key = this.arsenal.key;
    if (key === 'blower') {
      if (time >= this.nextShotAt) {
        this.nextShotAt = time + SPECIAL_GUNS.blower.tickMs;
        this.fireBlower(time);
      }
      return;
    }
    if (time < this.nextShotAt) return;
    const rateMult = this.streak.fireRateMult() * (this.powerups.isActive('overclock') ? 2 : 1);
    const base = key ? SPECIAL_GUNS[key].fireMs : SOLO.FIRE_RATE_MS;
    this.nextShotAt = time + base / rateMult;
    if (key === 'pumpkin') this.firePumpkin(world);
    else this.fireBullet(key === 'pinecone' ? 'pinecone' : 'normal');
  }

  muzzlePosition() {
    const hand = this.handPosition();
    return { x: hand.x + Math.cos(this.aim) * GUN_LENGTH, y: hand.y + Math.sin(this.aim) * GUN_LENGTH };
  }

  muzzleFlash(x, y, scale = 1.8) {
    const flash = this.add.image(x, y, 'dot').setTint(0xfff27a).setScale(scale).setDepth(DEPTH.EFFECT_HIGH);
    this.tweens.add({ targets: flash, scale: scale * 0.2, alpha: 0, duration: 80, onComplete: () => flash.destroy() });
  }

  // Normal bullets and pinecones (which bounce off rocks). Returns the shot
  // (co-op sends it to the other players).
  fireBullet(kind) {
    const pine = kind === 'pinecone';
    const m = this.muzzlePosition();
    const shot = {
      k: pine ? 'pinecone' : 'normal',
      x: m.x,
      y: m.y,
      a: this.aim + Phaser.Math.FloatBetween(-SOLO.BULLET_SPREAD, SOLO.BULLET_SPREAD),
      d: Math.round(this.gunDamage() * (pine ? SPECIAL_GUNS.pinecone.damageMult : 1)),
      p: this.streak.pierce(),
      e: this.streak.explosive() ? 1 : 0,
      r: this.powerups.isActive('rotshot') ? 1 : 0,
    };
    this.spawnBullet(shot, this.myId);

    audio.play('shoot', pine ? { rate: 0.8 } : undefined);
    this.recoil = 4;
    this.muzzleFlash(m.x, m.y);
    const hand = this.handPosition();
    shellCasing(this, hand.x, hand.y, this.aim, this.player.y + 2);
    if (pine) this.arsenal.spend();
    return shot;
  }

  /**
   * Put a bullet in flight. `shot` = { k: 'normal'|'pinecone', x, y (muzzle),
   * a (angle), d (damage), p (pierce), e (explosive), r (Rot Shot active) }.
   * `owner` is who fired it (undefined in single player), for kill credit.
   */
  spawnBullet(shot, owner) {
    const pine = shot.k === 'pinecone';
    const texture = pine ? 'pinecone' : 'bullet';
    const b = this.bullets.get(shot.x, shot.y, texture);
    if (!b) return null; // pool is full (should not happen)
    b.setTexture(texture);
    b.enableBody(true, shot.x, shot.y, true, true);
    // The body sits GUN_HEIGHT below the sprite, on the ground
    const r = pine ? 5 : 4;
    b.body.setCircle(r, b.displayOriginX - r, b.displayOriginY - r + SOLO.GUN_HEIGHT);
    const speed = pine ? SPECIAL_GUNS.pinecone.speed : SOLO.BULLET_SPEED;
    b.body.setVelocity(Math.cos(shot.a) * speed, Math.sin(shot.a) * speed);
    b.setRotation(shot.a);
    b.isBullet = true;
    b.dieAt = this.time.now + SOLO.BULLET_LIFETIME_MS * (pine ? 1.6 : 1);
    b.damage = shot.d;
    b.pierce = shot.p;
    b.bounces = pine ? SPECIAL_GUNS.pinecone.bounces : 0;
    b.explosive = !!shot.e;
    b.rotshot = !!shot.r;
    b.owner = owner;
    b.hitSet = new Set();
    b.setDepth(ySortDepth(shot.y + SOLO.GUN_HEIGHT) + 1);
    return b;
  }

  // Pumpkin Launcher: lob an exploding pumpkin at the crosshair. Returns the
  // shot (co-op sends it to the other players).
  firePumpkin(world) {
    const p = this.player;
    // The crosshair points at body height; the pumpkin lands on the ground below it
    const shot = {
      k: 'pumpkin',
      x: p.x,
      y: p.y,
      tx: world.x,
      ty: Phaser.Math.Clamp(world.y + SOLO.GUN_HEIGHT, SOLO.WORLD_TOP_MARGIN, SOLO.WORLD_HEIGHT - 10),
      d: this.gunDamage() * SPECIAL_GUNS.pumpkin.damageMult,
      r: this.powerups.isActive('rotshot') ? 1 : 0,
    };
    this.lobPumpkin(shot, this.myId);
    const m = this.muzzlePosition();
    this.muzzleFlash(m.x, m.y, 2.6);
    audio.play('shoot', { rate: 0.5, volume: 1.4 });
    this.recoil = 8;
    this.arsenal.spend();
    return shot;
  }

  /** The pumpkin's flight; it explodes where it lands. */
  lobPumpkin(shot, owner) {
    const cfg = SPECIAL_GUNS.pumpkin;
    const dist = Math.hypot(shot.tx - shot.x, shot.ty - shot.y);
    this.lob({
      texture: 'pumpkin',
      scale: 1.3,
      fromX: shot.x,
      fromY: shot.y,
      startHeight: SOLO.GUN_HEIGHT,
      toX: shot.tx,
      toY: shot.ty,
      duration: Math.max(250, (dist / cfg.flightSpeed) * 1000),
      arc: 50 + dist * 0.18,
      spin: 7,
      onLand: (x, y) => this.explode(x, y, cfg.radius, shot.d, 320, { by: owner, rotshot: !!shot.r }),
    });
  }

  // Leaf Blower: damages and shoves every zombie in a cone in front of you.
  // Returns the shot (co-op sends it to the other players).
  fireBlower(time) {
    const p = this.player;
    const shot = {
      k: 'blower',
      x: p.x,
      y: p.y,
      a: this.aim,
      d: this.gunDamage() * SPECIAL_GUNS.blower.damageMult,
      r: this.powerups.isActive('rotshot') ? 1 : 0,
    };
    this.blowerCone(shot, this.myId);
    const m = this.muzzlePosition();
    this.blowerLeaves(m.x, m.y, this.aim);
    if (time >= this.nextBlowerSoundAt) {
      this.nextBlowerSoundAt = time + 200;
      audio.play('blower');
    }
    this.recoil = 2;
    this.arsenal.spend();
    return shot;
  }

  /** Damage and shove the zombies in the blower's cone. */
  blowerCone(shot, owner) {
    const cfg = SPECIAL_GUNS.blower;
    const half = Phaser.Math.DegToRad(cfg.coneDeg / 2);
    for (const z of this.zombies.getChildren().slice()) {
      if (!this.targetable(z)) continue;
      const d = Math.hypot(z.x - shot.x, z.y - shot.y);
      if (d > cfg.range + z.def.radius) continue;
      const diff = Phaser.Math.Angle.Wrap(Math.atan2(z.y - shot.y, z.x - shot.x) - shot.a);
      if (Math.abs(diff) > half) continue;
      this.knock(z, shot.a, cfg.push, cfg.pushMs, owner);
      this.damageZombie(z, shot.d, shot.a, { quiet: true, by: owner, rotshot: !!shot.r });
    }
  }

  /** Leaves streaming out of the blower's nozzle at (x, y). */
  blowerLeaves(x, y, aim) {
    const cfg = SPECIAL_GUNS.blower;
    const half = Phaser.Math.DegToRad(cfg.coneDeg / 2);
    const colors = [0xe0582a, 0xf2b33d, 0xb8561a, 0xffa040];
    for (let i = 0; i < 4; i++) {
      const a = aim + Phaser.Math.FloatBetween(-half, half);
      const r = cfg.range * Phaser.Math.FloatBetween(0.6, 1);
      const leaf = this.add.image(x, y, 'leaf').setTint(Phaser.Utils.Array.GetRandom(colors)).setDepth(DEPTH.EFFECT_HIGH);
      this.tweens.add({
        targets: leaf,
        x: x + Math.cos(a) * r,
        y: y + Math.sin(a) * r,
        angle: Phaser.Math.Between(-400, 400),
        alpha: 0,
        duration: 320,
        onComplete: () => leaf.destroy(),
      });
    }
  }

  // Something thrown in an arc (pumpkins, the Brute's rocks)
  lob(o) {
    const sprite = this.add.image(o.fromX, o.fromY - o.startHeight, o.texture).setScale(o.scale || 1);
    const shadow = this.add.image(o.fromX, o.fromY, 'shadow').setDepth(DEPTH.SHADOW).setScale(0.6);
    this.lobs.push({ ...o, sprite, shadow, t: 0 });
  }

  updateLobs(delta) {
    this.lobs = this.lobs.filter((l) => {
      l.t = Math.min(1, l.t + delta / l.duration);
      const x = Phaser.Math.Linear(l.fromX, l.toX, l.t);
      const groundY = Phaser.Math.Linear(l.fromY, l.toY, l.t);
      const height = l.startHeight * (1 - l.t) + l.arc * 4 * l.t * (1 - l.t);
      l.sprite.setPosition(x, groundY - height).setDepth(ySortDepth(groundY) + 1);
      l.sprite.rotation += (l.spin * delta) / 1000;
      l.shadow.setPosition(x, groundY).setScale(0.6 * (1 - Math.min(0.6, height / 300)));
      if (l.t < 1) return true;
      l.sprite.destroy();
      l.shadow.destroy();
      l.onLand(l.toX, l.toY);
      return false;
    });
  }

  // Damage (with falloff) and shove every zombie near (x, y).
  // opts.by = who caused it (kill credit), opts.rotshot = their Rot Shot.
  explode(x, y, radius, damage, knockSpeed, opts = {}) {
    this.explosionFx(x, y, radius, !!knockSpeed);
    for (const z of this.zombies.getChildren().slice()) {
      if (!this.targetable(z)) continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d > radius + z.def.radius) continue;
      const angle = Math.atan2(z.y - y, z.x - x);
      if (knockSpeed) this.knock(z, angle, knockSpeed, 220, opts.by);
      this.damageZombie(z, damage * (1 - 0.6 * Math.min(1, d / radius)), angle, { ...opts, quiet: true });
    }
  }

  /** The look and sound of an explosion (loud = pumpkin, quiet = Rot God pop). */
  explosionFx(x, y, radius, loud) {
    explosion(this, x, y, radius);
    audio.play('explosion', loud ? undefined : { volume: 0.35, rate: 1.4 });
  }

  /**
   * Area attack centred on (x, y): hurts the player if they stand inside the
   * squashed circle rx by ry. (Co-op checks every player.)
   */
  areaDamage(x, y, rx, ry, damage) {
    const p = this.player;
    if (Math.hypot((p.x - x) / rx, (p.y - y) / ry) <= 1) this.hurtPlayer(damage);
  }

  hurtPlayer(damage) {
    if (this.state !== 'playing' && this.state !== 'levelEnd') return;
    if (this.time.now < this.invulnUntil) return; // dodge rolls dodge everything
    this.hp = Math.max(0, this.hp - damage);
    if (settings.get('screenShake')) this.cameras.main.shake(140, 0.006);
    this.hurtFlashUntil = this.time.now + 120;
    if (settings.get('damageNumbers')) floatText(this, this.player.x, this.player.y - PLAYER_HEIGHT - 6, `-${Math.round(damage)}`, '#ff5a4a');
    audio.play('playerHurt');
    this.streak.onHurt();
    if (this.hp <= 0) this.gameOver();
  }

  // -------------------------------------------------------------------------
  // Bullets and damage
  // -------------------------------------------------------------------------
  updateBullets(time) {
    const W = SOLO.WORLD_WIDTH;
    const H = SOLO.WORLD_HEIGHT;
    for (const b of this.bullets.getChildren()) {
      if (!b.active) continue;
      if (time >= b.dieAt || b.x < -20 || b.y < -40 || b.x > W + 20 || b.y > H + 20) {
        b.disableBody(true, true);
        continue;
      }
      b.setDepth(ySortDepth(b.y + SOLO.GUN_HEIGHT) + 1);
    }
  }

  // Can this zombie be hit right now?
  targetable(z) {
    return z.active && !z.dead && !z.emerging && !z.underground && !z.leaving;
  }

  onBulletHitZombie(bullet, zombie) {
    // Arcade passes group members in the same order as the groups given to
    // overlap(), but guard anyway in case they arrive swapped.
    if (!bullet.isBullet) [bullet, zombie] = [zombie, bullet];
    if (!bullet.active || !this.targetable(zombie) || bullet.hitSet.has(zombie)) return;
    bullet.hitSet.add(zombie);
    // Piercing bullets (Feral streak) keep going through one more zombie
    if (bullet.pierce > 0) bullet.pierce--;
    else bullet.disableBody(true, true);

    if (!zombie.boss) {
      zombie.x += Math.cos(bullet.rotation) * 3; // tiny knockback
      zombie.y += Math.sin(bullet.rotation) * 3;
    }
    const gx = bullet.body.center.x;
    const gy = bullet.body.center.y;
    const opts = { by: bullet.owner, rotshot: bullet.rotshot };
    this.damageZombie(zombie, bullet.damage, bullet.rotation, opts);
    // ROT GOD streak: every hit also explodes a little
    if (bullet.explosive) this.explode(gx, gy, STREAK.EXPLOSIVE_RADIUS, bullet.damage * STREAK.EXPLOSIVE_DAMAGE_MULT, 0, opts);
  }

  onBulletHitRock(bullet, rock) {
    if (!bullet.isBullet) [bullet, rock] = [rock, bullet];
    if (!bullet.active) return;
    const c = bullet.body.center;
    // Pinecones bounce: reflect the velocity off the rock's surface
    if (bullet.bounces > 0) {
      const len = Math.hypot(c.x - rock.x, c.y - rock.y) || 1;
      const nx = (c.x - rock.x) / len;
      const ny = (c.y - rock.y) / len;
      const v = bullet.body.velocity;
      const dot = v.x * nx + v.y * ny;
      if (dot < 0) {
        v.x -= 2 * dot * nx;
        v.y -= 2 * dot * ny;
        bullet.bounces--;
        bullet.setRotation(Math.atan2(v.y, v.x));
        bullet.x += nx * 6;
        bullet.y += ny * 6;
        bullet.hitSet.clear(); // can hit the same zombie again after a bounce
        audio.play('zombieHit', { rate: 2.2, volume: 0.3 });
      }
      return;
    }
    bullet.disableBody(true, true);
    // Little puff of stone dust where the bullet was drawn
    for (let i = 0; i < 3; i++) {
      const a = bullet.rotation + Math.PI + Phaser.Math.FloatBetween(-1, 1);
      const dust = this.add.image(bullet.x, bullet.y, 'dot').setTint(0xd8cbb5).setScale(0.5).setDepth(DEPTH.EFFECT_HIGH);
      this.tweens.add({
        targets: dust,
        x: bullet.x + Math.cos(a) * 14,
        y: bullet.y + Math.sin(a) * 14,
        scale: 0.1,
        alpha: 0,
        duration: 220,
        onComplete: () => dust.destroy(),
      });
    }
  }

  /**
   * Hurt a zombie. Returns true if it died.
   * opts.quiet: no hit sound (for rapid hits like the leaf blower)
   * opts.by: who hit it (co-op kill credit; undefined = this player)
   * opts.rotshot: whether the attacker has Rot Shot (default: our own power-up)
   */
  damageZombie(z, amount, angle, opts = {}) {
    if (!this.targetable(z)) return false;
    // Rot Shot: one-hit kills, except bosses and golden zombies (double damage)
    const rotshot = opts.rotshot ?? this.powerups.isActive('rotshot');
    if (rotshot) amount = z.boss || z.bonus ? amount * 2 : z.hp;
    amount = Math.max(1, Math.round(amount));
    z.hp -= amount;
    this.hitFx(z, amount, angle, z.hp > 0 && !opts.quiet);

    if (z.hp <= 0) {
      this.killZombie(z, angle, opts);
      return true;
    }
    return false;
  }

  /** Hit flash, damage number, splat and (if `sound`) the hit sound. */
  hitFx(z, amount, angle, sound) {
    z.setTintFill(0xffffff); // hit flash
    this.time.delayedCall(60, () => z.active && !z.dead && restoreTint(z));
    if (settings.get('damageNumbers')) floatText(this, z.x, z.y - z.height - 4, String(amount), '#ffffff');
    const bodyY = z.y - z.height * 0.45;
    if (z.kind === 'bloater') gooSplat(this, z.x, bodyY, 4);
    else splat(this, z.x, bodyY, angle, 4);
    if (sound) audio.play('zombieHit');
  }

  // Shove a zombie. While shoved it may slide into the river and drown.
  // `by` gets the kill if it drowns.
  knock(z, angle, speed, ms, by) {
    if (z.boss || z.bonus || !this.targetable(z)) return;
    z.knockBy = by;
    z.knockUntil = this.time.now + ms;
    z.knockVx = Math.cos(angle) * speed;
    z.knockVy = Math.sin(angle) * speed;
    if (z.state === 'dash' || z.state === 'windup') {
      z.state = 'chase';
      z.setScale(z.def.scale);
    }
  }

  // True if a ground circle at (x, y) with radius r overlaps a rock, a trunk
  // or the river.
  hitsBlocker(x, y, r) {
    return this.river.isWater(x, y, r) || this.blockers.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r);
  }

  // --- Hooks that co-op overrides (more than one player) --------------------
  /** Something happened that other players should see (co-op only). */
  fx(_type, _data) {}

  /** The player this zombie goes after (anything with x and y). */
  targetFor(_z) {
    return this.player;
  }

  /** A zombie bites its target. */
  biteTarget(_target, damage, frosty, time) {
    this.hurtPlayer(damage);
    if (frosty) this.playerSlowUntil = time + ELITE.FROSTY.SLOW_MS;
  }

  /** Is this point on (or near) a player's screen? */
  canSee(x, y) {
    return this.cameras.main.worldView.contains(x, y);
  }

  /** Where to spawn around: a view rectangle and the player it surrounds. */
  spawnFrame() {
    return { view: this.cameras.main.worldView, anchor: this.player };
  }

  /** True if (x, y) is closer than `dist` to a player. */
  nearPlayer(x, y, dist) {
    return Math.hypot(x - this.player.x, y - this.player.y) < dist;
  }

  // Where a zombie should walk to reach its target player. Usually the
  // player, but if the river is in between, first the nearest end of a
  // bridge, then across it.
  chaseTarget(z, p = this.targetFor(z)) {
    const river = this.river;
    const zSide = river.side(z.x, z.y);
    const pSide = river.side(p.x, p.y);
    if (zSide === pSide) return p;

    // Pick the bridge with the shortest detour
    let best = river.bridges[0];
    for (const b of river.bridges) {
      if (Math.abs(b.x - z.x) + Math.abs(b.x - p.x) < Math.abs(best.x - z.x) + Math.abs(best.x - p.x)) best = b;
    }
    const clearance = river.half(best.x) + 45;
    if (Math.abs(z.x - best.x) < best.half - z.def.radius) {
      // Lined up with the walkway: walk straight across to the far side
      return { x: best.x, y: river.center(best.x) + pSide * clearance };
    }
    // Head for the bridge end on this side
    return { x: best.x, y: river.center(best.x) + zSide * clearance };
  }

  // -------------------------------------------------------------------------
  // Spawning
  // -------------------------------------------------------------------------
  spawnBatch() {
    if (this.state !== 'playing') return;
    const room = LEVEL.maxAlive(this.level) - this.requiredAlive();
    const left = this.regularTotal - this.regularSpawned;
    const count = Math.min(LEVEL.spawnBatch(this.level), room, left);
    for (let i = 0; i < count; i++) this.spawnZombie();
  }

  spawnZombie(kind = chooseKind(this.level)) {
    // Try a few spots so a zombie never appears inside a rock, tree or river
    let pos = this.pickSpawnPoint();
    for (let i = 0; i < 10 && this.hitsBlocker(pos.x, pos.y, SOLO.ZOMBIE_RADIUS + 4); i++) {
      pos = this.pickSpawnPoint();
    }
    const z = createZombie(this, kind, pos.x, pos.y, rollElite(this.level, this.bloodMoon));
    this.regularSpawned++;
    if (kind === 'digger') startTunnelling(this, z);
    else this.riseFromGround(z);
    return z;
  }

  spawnBoss() {
    if (this.state !== 'playing' || this.bossSpawned) return;
    let pos = this.findVisibleSpawnPoint() || this.findSpawnPoint();
    for (let i = 0; i < 10 && this.hitsBlocker(pos.x, pos.y, SPECIAL.BRUTE.RADIUS + 10); i++) {
      pos = this.findVisibleSpawnPoint() || this.findSpawnPoint();
    }
    const z = createZombie(this, 'brute', pos.x, pos.y);
    z.nextThrowAt = this.time.now + 3000;
    this.boss = z;
    this.bossSpawned = true;
    this.riseFromGround(z, 1400);
    audio.play('bossRoar');
    this.hud.popup(t('popup.brute'), '#ff6a5a');
  }

  spawnGolden() {
    if (this.state !== 'playing') return;
    const pos = this.findVisibleSpawnPoint() || this.findSpawnPoint();
    if (this.hitsBlocker(pos.x, pos.y, 18)) return; // rare: try again next level
    const z = createZombie(this, 'golden', pos.x, pos.y);
    z.escapeAt = this.time.now + SOLO.ZOMBIE_RISE_MS + SPECIAL.GOLDEN.ESCAPE_MS;
    this.riseFromGround(z);
    sparkleBurst(this, pos.x, pos.y - 20, 0xffd970, 14);
    floatText(this, pos.x, pos.y - z.height - 10, t('float.golden'), '#ffd970', 20);
  }

  // Most zombies appear just off screen; some rise up in plain view (but not
  // right next to the player).
  pickSpawnPoint() {
    const frame = this.spawnFrame();
    if (Math.random() < SOLO.SPAWN_IN_VIEW_CHANCE) {
      const p = this.findVisibleSpawnPoint(frame);
      if (p) return p;
    }
    return this.findSpawnPoint(frame);
  }

  // A random point inside the visible screen, at least SPAWN_IN_VIEW_MIN_DIST
  // from the player. Returns null if none is found (for example a tiny window).
  findVisibleSpawnPoint(frame = this.spawnFrame()) {
    const { view } = frame;
    const pad = 50;
    const zh = 50 * SOLO.ZOMBIE_SCALE;
    for (let i = 0; i < 15; i++) {
      const x = Phaser.Math.Between(view.x + pad, view.right - pad);
      // Feet low enough that the whole body (drawn upward) is on screen
      const y = Phaser.Math.Between(Math.max(view.y + pad + zh, SOLO.WORLD_TOP_MARGIN + 20), view.bottom - pad);
      const farEnough = !this.nearPlayer(x, y, SOLO.SPAWN_IN_VIEW_MIN_DIST);
      if (farEnough && !this.hitsBlocker(x, y, SOLO.ZOMBIE_RADIUS + 4)) return { x, y };
    }
    return null;
  }

  // Pick a random point just outside the camera view (but inside the world).
  findSpawnPoint(frame = this.spawnFrame()) {
    const W = SOLO.WORLD_WIDTH;
    const H = SOLO.WORLD_HEIGHT;
    const edge = 30;
    const m = SOLO.SPAWN_MARGIN;
    const zh = 50 * SOLO.ZOMBIE_SCALE;
    const { view, anchor } = frame;

    const sides = [];
    if (view.x - m > edge) sides.push('left');
    if (view.right + m < W - edge) sides.push('right');
    if (view.y - m > edge) sides.push('top');
    // Characters stand upward from their feet, so spawn a bit further below
    // the view to keep the whole body hidden.
    if (view.bottom + m + zh < H - edge) sides.push('bottom');

    if (sides.length > 0) {
      const side = Phaser.Utils.Array.GetRandom(sides);
      let x;
      let y;
      if (side === 'left' || side === 'right') {
        x = side === 'left' ? view.x - m : view.right + m;
        y = Phaser.Math.Between(view.y - m, view.bottom + m);
      } else {
        y = side === 'top' ? view.y - m : view.bottom + m + zh;
        x = Phaser.Math.Between(view.x - m, view.right + m);
      }
      return {
        x: Phaser.Math.Clamp(x, edge, W - edge),
        y: Phaser.Math.Clamp(y, SOLO.WORLD_TOP_MARGIN + 20, H - edge),
      };
    }

    // The screen is bigger than the world: just spawn far from the player.
    let best = { x: edge, y: SOLO.WORLD_TOP_MARGIN + 20 };
    let bestDist = -1;
    for (let i = 0; i < 12; i++) {
      const p = { x: Phaser.Math.Between(edge, W - edge), y: Phaser.Math.Between(SOLO.WORLD_TOP_MARGIN + 20, H - edge) };
      const d = Phaser.Math.Distance.Between(p.x, p.y, anchor.x, anchor.y);
      if (d > bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  // The zombie climbs out of the ground: only the part above the ground line
  // is shown (a crop that grows), with dirt flying up. It cannot move, bite
  // or be shot until it is fully out.
  riseFromGround(z, duration = SOLO.ZOMBIE_RISE_MS) {
    z.riseMs = duration; // co-op tells the other players how long it takes
    const groundY = z.y;
    const feetRow = CHAR_ORIGIN_Y * z.frame.height; // texture row of the feet
    const s = z.def.scale;
    z.emerging = true;
    z.body.enable = false;
    z.setDepth(ySortDepth(groundY));
    z.shadow.setScale(0);

    const rise = { t: 0 };
    const apply = () => {
      const h = Math.max(1, Math.round(z.frame.height * rise.t));
      z.setCrop(0, 0, z.frame.width, h);
      // Keep the bottom of the visible part on the ground line
      z.y = groundY + Math.max(0, feetRow - h) * s;
      z.rotation = Math.sin(rise.t * 40) * 0.12 * (1 - rise.t); // struggle
      z.shadow.setScale(s * rise.t);
      z.aura?.setPosition(z.x, groundY).setAlpha(rise.t);
    };
    apply();

    dirtBurst(this, z.x, groundY, true, z.boss ? 16 : 7);
    this.time.delayedCall(duration * 0.5, () => z.active && dirtBurst(this, z.x, groundY, false));
    if (this.cameras.main.worldView.contains(z.x, groundY)) audio.play('zombieRise');

    this.tweens.add({
      targets: rise,
      t: 1,
      duration,
      ease: 'Sine.easeOut',
      onUpdate: () => z.active && apply(),
      onComplete: () => {
        if (!z.active) return;
        z.setCrop();
        z.y = groundY;
        z.rotation = 0;
        z.emerging = false;
        z.body.enable = true;
        z.body.reset(z.x, groundY);
      },
    });
  }

  // -------------------------------------------------------------------------
  // Zombie behaviour
  // -------------------------------------------------------------------------
  updateZombies(time, delta) {
    const list = this.zombies.getChildren().slice(); // zombies may die mid-loop

    for (const z of list) {
      if (!z.active || z.dead) continue;
      if (z.underground) {
        updateTunnel(this, z, time, delta);
        continue;
      }
      if (z.emerging || z.leaving) continue; // still climbing in or out
      if (z.elite) updateElite(this, z, time);

      // Shoved: slide, and drown if pushed into the river
      if (time < z.knockUntil) {
        z.body.setVelocity(z.knockVx, z.knockVy);
        if (this.river.isWater(z.x, z.y, -6) && !this.river.bridgeAt(z.x)) {
          this.drown(z);
          continue;
        }
        this.animateZombie(z, time, true);
        continue;
      }

      const handled = updateSpecial(this, z, time, delta);
      if (!z.active || z.leaving) continue;
      const prey = this.targetFor(z);
      const dist = Math.hypot(prey.x - z.x, prey.y - z.y) || 1;
      if (!handled) {
        const target = z.kind === 'golden' ? fleeTarget(this, z) : this.chaseTarget(z, prey);
        const speed = z.kind === 'golden' ? SPECIAL.GOLDEN.SPEED : z.speed;
        this.steer(z, target, speed, dist, time, list);
      }
      this.animateZombie(z, time, z.body.velocity.length() > 5);

      // Bite on a cooldown while touching (golden zombies never bite)
      const touch = SOLO.PLAYER_RADIUS + z.def.radius;
      if (z.kind !== 'golden' && dist < touch + 4 && time >= z.nextBiteAt) {
        z.nextBiteAt = time + SOLO.ZOMBIE_HIT_COOLDOWN_MS;
        const dashing = z.kind === 'sprinter' && z.state === 'dash';
        this.biteTarget(prey, z.damage * (dashing ? SPECIAL.SPRINTER.DAMAGE_MULT : 1), z.elite === 'frosty', time);
        if (this.state === 'dead') return;
      }
    }
  }

  // Walk towards a target: steer around rocks, keep apart from other
  // zombies, and break free if stuck.
  steer(z, target, speed, distToPlayer, time, list) {
    const dx = target.x - z.x;
    const dy = target.y - z.y;
    const tdist = Math.hypot(dx, dy) || 1;
    const touch = SOLO.PLAYER_RADIUS + z.def.radius;

    // Chase direction (stop pushing in once touching the player)
    let vx = distToPlayer > touch ? dx / tdist : 0;
    let vy = distToPlayer > touch ? dy / tdist : 0;

    // Steer around rocks and trunks: if one is close and roughly ahead, add
    // a sideways push along its edge (towards whichever side the target is on).
    for (const o of this.steerAround) {
      const ox = z.x - o.x;
      const oy = z.y - o.y;
      const od = Math.hypot(ox, oy) || 1;
      const range = o.r + z.def.radius + 30;
      if (od > range) continue;
      const ahead = -(ox * vx + oy * vy) / od; // > 0 when walking towards it
      if (ahead <= 0) continue;
      let tx = -oy / od;
      let ty = ox / od;
      if (tx * dx + ty * dy < 0) {
        tx = -tx;
        ty = -ty;
      }
      const weight = ((range - od) / range) * 2.5 * ahead;
      vx += tx * weight;
      vy += ty * weight;
    }

    // Separation: push away from any zombie that is too close
    let sx = 0;
    let sy = 0;
    for (const o of list) {
      if (o === z || !o.active || o.underground) continue;
      const minGap = z.def.radius + o.def.radius;
      const ox = z.x - o.x;
      const oy = z.y - o.y;
      const d2 = ox * ox + oy * oy;
      if (d2 >= minGap * minGap) continue;
      if (d2 < 0.01) {
        // Exactly on top of each other: nudge in a random direction
        sx += Math.random() - 0.5;
        sy += Math.random() - 0.5;
        continue;
      }
      const d = Math.sqrt(d2);
      const strength = (minGap - d) / minGap;
      sx += (ox / d) * strength;
      sy += (oy / d) * strength;
    }
    vx += sx * SOLO.ZOMBIE_SEPARATION;
    vy += sy * SOLO.ZOMBIE_SEPARATION;

    // Safety net: if a chasing zombie has barely moved for a while, it is
    // wedged somewhere. Push it sideways for a moment to break free.
    if (time >= (z.stuckCheckAt ?? 0)) {
      const moved = Math.hypot(z.x - (z.lastX ?? z.x), z.y - (z.lastY ?? z.y));
      if (z.lastX !== undefined && moved < 12 && distToPlayer > touch + 20) {
        z.unstickUntil = time + 700;
        z.unstickDir = Math.random() < 0.5 ? 1 : -1;
      }
      z.lastX = z.x;
      z.lastY = z.y;
      z.stuckCheckAt = time + 1500;
    }
    if (time < (z.unstickUntil ?? 0)) {
      vx += (-dy / tdist) * z.unstickDir * 1.5;
      vy += (dx / tdist) * z.unstickDir * 1.5;
    }

    const vlen = Math.hypot(vx, vy);
    if (vlen > 1) {
      vx /= vlen;
      vy /= vlen;
    }
    z.body.setVelocity(vx * speed, vy * speed);
  }

  // Walk frames, facing, sway, depth and shadow
  animateZombie(z, time, moving) {
    const frame = moving ? Math.floor((time + z.wobble) / (SOLO.WALK_FRAME_MS * 1.6)) % WALK_FRAMES : 0;
    z.setTexture(`${z.def.texture}_${frame}`);
    const vx = z.body.velocity.x;
    if (Math.abs(vx) > 5) z.setFlipX(vx < 0);
    if (z.state !== 'windup' && z.state !== 'slam') z.rotation = Math.sin((time + z.wobble) * 0.006) * 0.08;
    z.setDepth(ySortDepth(z.y));
    z.shadow.setPosition(z.x, z.y);
  }

  drown(z) {
    this.killZombie(z, 0, { drowned: true, by: z.knockBy });
  }

  // Small health bar under each hurt zombie's feet (the boss uses the HUD)
  drawZombieBars() {
    const g = this.zombieBars;
    g.clear();
    for (const z of this.zombies.getChildren()) {
      if (z.hp >= z.maxHp || z.boss || !this.targetable(z)) continue;
      const w = 30 * Math.min(1.5, z.def.scale / SOLO.ZOMBIE_SCALE);
      const x = z.x - w / 2;
      const y = z.y + 8;
      g.fillStyle(0x3b2414, 1).fillRoundedRect(x - 2, y - 2, w + 4, 8, 3);
      g.fillStyle(z.bonus ? 0xf2b33d : 0xe0482f, 1).fillRoundedRect(x, y, Math.max(2, w * (z.hp / z.maxHp)), 4, 2);
    }
  }

  // -------------------------------------------------------------------------
  // Deaths, rewards and drops
  // -------------------------------------------------------------------------
  killZombie(z, angle, opts = {}) {
    if (z.dead) return;
    z.dead = true;
    z.body.setVelocity(0, 0);
    z.body.enable = false;
    if (!z.bonus) this.killedThisLevel++;
    this.creditKill(z, opts);
    if (z.boss) this.bossDeath(z, angle, opts);
    else this.finishKill(z, angle, opts);
  }

  /** Count the kill for whoever made it (in single player: always you). */
  creditKill(_z, _opts) {
    this.kills++;
    this.streak.onKill();
  }

  // The boss's killing blow: a short freeze frame, then a screen shake.
  // (These two effects are used ONLY here.)
  bossDeath(z, angle, opts = {}) {
    const B = SPECIAL.BRUTE;
    z.setTintFill(0xffffff);
    this.frozen = true;
    this.physics.world.pause();
    this.tweens.pauseAll();
    window.setTimeout(() => {
      if (!this.sys.isActive()) return;
      this.frozen = false;
      this.physics.world.resume();
      this.tweens.resumeAll();
      if (settings.get('screenShake')) this.cameras.main.shake(B.DEATH_SHAKE_MS, B.DEATH_SHAKE_INTENSITY);
      audio.play('bossRoar', { rate: 1.4, volume: 0.8 });
      explosion(this, z.x, z.y - z.height * 0.3, 90);
      this.finishKill(z, angle, opts);
      this.boss = null;
    }, B.DEATH_FREEZE_MS);
  }

  finishKill(z, angle, opts) {
    this.killFx(z, angle, opts);
    if (z.kind === 'bloater') {
      // Bursts into a slowing goo puddle; standing too close hurts
      this.addPuddle(z.x, z.y);
      const B = SPECIAL.BLOATER;
      this.areaDamage(z.x, z.y, B.BURST_RADIUS, B.BURST_RADIUS * 0.7, B.BURST_DAMAGE);
    }
    if (z.elite === 'sparky') sparkyBurst(this, z.x, z.y);
    this.rewardKill(z, opts);

    // Drops: elites always give a power-up; specials and plain zombies sometimes
    if (z.elite || Math.random() < z.def.powerupChance) this.powerups.drop(z.x + 20, z.y);
    if (z.kind === 'golden' || z.boss || (z.elite && Math.random() < SPECIAL_GUNS.ELITE_DROP_CHANCE)) {
      this.arsenal.drop(z.x - 20, z.y);
    }
    destroyZombie(z);
  }

  /** The look and sound of a zombie dying (no game effects). */
  killFx(z, angle, opts) {
    const bodyY = z.y - z.height * 0.4;
    if (opts.drowned) {
      splash(this, z.x, z.y);
      audio.play('splash');
    }
    if (z.kind === 'bloater') {
      audio.play('bloaterPop');
      gooSplat(this, z.x, bodyY, 16);
    } else {
      audio.play('zombieDie');
      splat(this, z.x, bodyY, angle, z.boss ? 24 : 10);
      if (!opts.drowned) stain(this, z.x, z.y);
    }
    if (z.kind === 'golden') sparkleBurst(this, z.x, bodyY, 0xffd970, 20);

    // The body topples over and fades (drowned ones just sink)
    if (!opts.drowned) {
      const dir = Math.cos(angle) >= 0 ? 1 : -1;
      const corpse = this.add
        .image(z.x, z.y, z.texture.key)
        .setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y)
        .setScale(z.def.scale)
        .setFlipX(z.flipX)
        .setDepth(z.depth);
      if (z.elite) corpse.setTint(z.tintTopLeft);
      this.tweens.add({ targets: corpse, angle: 90 * dir, x: z.x + dir * 8 * z.def.scale, duration: 260, ease: 'Quad.easeIn' });
      this.tweens.add({ targets: corpse, alpha: 0, delay: 350, duration: 400, onComplete: () => corpse.destroy() });
    }
  }

  /** Coins for the killer: drowned zombies pay double straight away; others drop coins. */
  rewardKill(z, opts) {
    this.giveCoins(z.x, z.y, this.baseCoinValue(z), this.coinCount(z), !!opts.drowned);
  }

  coinCount(z) {
    return z.kind === 'golden' ? SPECIAL.GOLDEN.COINS : z.boss ? SPECIAL.BRUTE.COINS : 1;
  }

  /** Drop `count` coins (or pay double at once if drowned) worth `base` before our bonuses. */
  giveCoins(x, y, base, count, drowned) {
    if (drowned) {
      const v = this.coinValue(base) * 2;
      this.coinTotal += v;
      this.coinsCollected += v;
      floatText(this, x, y - 30, t('float.drowned', { n: v }), '#9fd8ff', 18);
      return;
    }
    for (let i = 0; i < count; i++) {
      const spread = count > 1 ? 40 : 0;
      this.dropCoin(x + Phaser.Math.Between(-spread, spread), y + Phaser.Math.Between(-spread / 2, spread / 2), this.coinValue(base));
    }
  }

  /** Coin value from the level and the zombie (the same for every player). */
  baseCoinValue(z) {
    return LEVEL.coinValue(this.level) * (z.elite ? ELITE.COIN_MULT : 1);
  }

  /** Our own coin bonuses (Rot Streak, Coin Rain) on top of a base value. */
  coinValue(base) {
    let v = base * this.streak.coinMult();
    if (this.powerups.isActive('coinrain')) v *= 2;
    return Math.max(1, Math.round(v));
  }

  // Leaf Storm and Hearty Apple take effect right away
  applyInstantPowerup(kind) {
    if (kind === 'apple') {
      const heal = Math.round(this.maxHp * POWERUP.APPLE_HEAL);
      this.hp = Math.min(this.maxHp, this.hp + heal);
      floatText(this, this.player.x, this.player.y - PLAYER_HEIGHT - 26, `+${heal}`, '#8fe06a', 20);
      return;
    }
    if (kind === 'leafstorm') {
      this.leafStormFx(this.player.x, this.player.y, true);
      this.leafStorm(this.player.x, this.player.y, this.cameras.main.worldView, this.myId);
    }
  }

  /** The Leaf Storm swirl (and a screen flash for whoever picked it up). */
  leafStormFx(x, y, flash) {
    leafSwirl(this, x, y - 20, 520);
    if (flash) this.cameras.main.flash(220, 255, 190, 110);
  }

  /** Leaf Storm damage to every zombie inside `view` (a screen around x, y). */
  leafStorm(x, y, view, by) {
    for (const z of this.zombies.getChildren().slice()) {
      if (!this.targetable(z) || !view.contains(z.x, z.y - 20)) continue;
      const angle = Math.atan2(z.y - y, z.x - x);
      const opts = { quiet: true, by };
      if (z.boss) this.damageZombie(z, z.maxHp * POWERUP.LEAF_STORM_BOSS_DAMAGE, angle, opts);
      else if (z.kind === 'zombie' && !z.elite) this.damageZombie(z, z.hp, angle, opts);
      else this.damageZombie(z, z.maxHp * POWERUP.LEAF_STORM_SPECIAL_DAMAGE, angle, opts);
    }
  }

  // -------------------------------------------------------------------------
  // Hazards: fire trails (Blazing elites) and goo puddles (Bloaters)
  // -------------------------------------------------------------------------
  addFire(x, y) {
    const cfg = ELITE.BLAZING;
    const sprite = this.add.image(x, y, 'flame').setOrigin(0.5, 1).setDepth(ySortDepth(y) - 1).setScale(0.9);
    this.tweens.add({ targets: sprite, scaleY: 1.2, duration: 120, yoyo: true, repeat: -1 });
    this.fires.push({ x, y, sprite, until: this.time.now + cfg.FIRE_LIFE_MS });
  }

  addPuddle(x, y) {
    const cfg = SPECIAL.BLOATER;
    const sprite = this.add.image(x, y, 'goo').setDepth(DEPTH.EFFECT_LOW + 0.2).setScale((cfg.PUDDLE_RADIUS * 2) / 100).setAlpha(0);
    this.tweens.add({ targets: sprite, alpha: 0.9, duration: 200 });
    this.puddles.push({ x, y, r: cfg.PUDDLE_RADIUS, sprite, until: this.time.now + cfg.PUDDLE_MS });
  }

  updateHazards(time) {
    const p = this.player;
    const fade = (h) => {
      h.dying = true;
      this.tweens.killTweensOf(h.sprite);
      this.tweens.add({ targets: h.sprite, alpha: 0, duration: 600, onComplete: () => h.sprite.destroy() });
    };
    this.fires = this.fires.filter((f) => (time < f.until ? true : (fade(f), false)));
    this.puddles = this.puddles.filter((g) => (time < g.until ? true : (fade(g), false)));

    this.inGoo = this.puddles.some((g) => Math.hypot((p.x - g.x) / g.r, (p.y - g.y) / (g.r * 0.62)) <= 1);
    const cfg = ELITE.BLAZING;
    const inFire = this.fires.some((f) => Math.hypot(p.x - f.x, p.y - f.y) < cfg.FIRE_RADIUS + SOLO.PLAYER_RADIUS);
    if (inFire && time >= this.nextFireDamageAt) {
      this.nextFireDamageAt = time + cfg.FIRE_TICK_MS;
      this.hurtPlayer(cfg.FIRE_DAMAGE);
    }
  }

  // -------------------------------------------------------------------------
  // Coins
  // -------------------------------------------------------------------------
  dropCoin(x, y, value) {
    const coin = this.add.image(x, y, 'coin').setDepth(DEPTH.COIN).setScale(0).setOrigin(0.5, 1);
    coin.value = value;
    coin.magnet = false;
    this.tweens.add({ targets: coin, scale: 1, duration: 250, ease: 'Back.easeOut' });
    this.coins.push(coin);
  }

  updateCoins(delta) {
    const dt = delta / 1000;
    const px = this.player.x;
    const py = this.player.y;
    const rain = this.powerups.isActive('coinrain'); // Coin Rain pulls every coin
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      const dx = px - c.x;
      const dy = py - c.y;
      const dist = Math.hypot(dx, dy);
      if (dist < SOLO.COIN_PICKUP_RADIUS) {
        this.collectCoin(i);
      } else if (c.magnet || rain || dist < SOLO.COIN_MAGNET_RADIUS) {
        c.magnet = true; // once pulled, keep pulling until collected
        const step = Math.min(SOLO.COIN_MAGNET_SPEED * (rain ? 1.6 : 1) * dt, dist);
        c.x += (dx / dist) * step;
        c.y += (dy / dist) * step;
      }
    }
  }

  // `silent` skips the sound (used when many coins are collected at once)
  collectCoin(index, silent = false) {
    const coin = this.coins[index];
    this.coins.splice(index, 1);
    this.coinTotal += coin.value;
    this.coinsCollected += coin.value;
    floatText(this, coin.x, coin.y - 20, `+${coin.value}`, '#ffd970');
    if (!silent) audio.play('coin');
    coin.destroy();
  }

  // -------------------------------------------------------------------------
  // Level flow
  // -------------------------------------------------------------------------
  startLevel(level) {
    this.setupLevel(level);
    this.spawnTimer = this.time.addEvent({
      delay: SOLO.SPAWN_INTERVAL_MS,
      loop: true,
      callback: this.spawnBatch,
      callbackScope: this,
    });
    if (this.isBossLevel) this.time.delayedCall(1800, () => this.spawnBoss());

    // Sometimes a Golden Zombie shows up partway through the level
    const G = SPECIAL.GOLDEN;
    if (level >= G.START_LEVEL && Math.random() < G.CHANCE_PER_LEVEL) {
      this.time.delayedCall(Phaser.Math.Between(G.SPAWN_DELAY_MIN_MS, G.SPAWN_DELAY_MAX_MS), () => this.spawnGolden());
    }
  }

  /** Level numbers, Blood Moon, banner and sound (co-op guests use this too). */
  setupLevel(level) {
    this.level = level;
    this.regularTotal = LEVEL.zombieCount(level);
    this.regularSpawned = 0;
    this.isBossLevel = level % SPECIAL.BRUTE.EVERY === 0;
    this.bossSpawned = false;
    this.boss = null;
    this.levelTotal = this.regularTotal + (this.isBossLevel ? 1 : 0);
    this.killedThisLevel = 0;
    this.bloodMoon = level % ELITE.BLOOD_MOON_EVERY === 0;
    this.tweens.add({ targets: this.bloodMoonTint, alpha: this.bloodMoon ? 0.14 : 0, duration: 800 });
    this.state = 'playing';

    const title = t('banner.level', { n: level });
    if (this.isBossLevel) this.hud.banner(title, t('banner.brute'), '#ff6a5a');
    else if (this.bloodMoon) this.hud.banner(title, t('banner.bloodMoon'), '#ff6a5a');
    else this.hud.banner(title, t('banner.incoming', { n: this.levelTotal }));
    audio.play('levelStart');
  }

  completeLevel() {
    this.state = 'levelEnd';
    this.spawnTimer.remove();
    // A golden zombie still around gets away
    for (const z of this.zombies.getChildren().slice()) if (z.bonus && !z.dead) digAway(this, z);
    this.finishLevel();
  }

  /** Heal, banner and sound, then the shop (co-op guests use this too). */
  finishLevel() {
    this.state = 'levelEnd';
    // Pull in every coin still on the ground
    for (const c of this.coins) c.magnet = true;

    const heal = Math.round(this.maxHp * SOLO.LEVEL_END_HEAL_FRACTION);
    this.hp = Math.min(this.maxHp, this.hp + heal);
    this.hud.banner(t('banner.complete'), t('banner.heal', { n: heal }));
    audio.play('levelComplete');
    this.time.delayedCall(1700, () => this.openShop());
  }

  openShop() {
    if (this.state !== 'levelEnd') return;
    // Any coin that has not arrived yet is collected now
    if (this.coins.length > 0) audio.play('coin');
    while (this.coins.length > 0) this.collectCoin(this.coins.length - 1, true);
    for (const b of this.bullets.getChildren()) if (b.active) b.disableBody(true, true);

    this.state = 'shop';
    setPauseButton(false);
    this.player.setVelocity(0, 0);
    if (this.rollProxy.visible) this.endDodgeVisuals();
    this.updatePlayerVisuals(0, false);
    this.physics.pause();
    this.hud.update(this.hudState(this.time.now));
    this.renderShop(true);
  }

  renderShop(animate) {
    showShop({
      level: this.level,
      coins: this.coinTotal,
      upgrades: this.upgrades,
      values: { speed: this.playerSpeed(), damage: this.gunDamage(), health: this.maxHp },
      hp: this.hp,
      maxHp: this.maxHp,
      animate,
      onBuy: (key) => this.buyUpgrade(key),
      onNext: () => this.nextLevel(),
    });
  }

  buyUpgrade(key) {
    if (this.state !== 'shop') return;
    const current = this.upgrades[key];
    const cost = upgradeCost(key, current);
    if (current >= UPGRADES[key].max || this.coinTotal < cost) return;

    this.coinTotal -= cost;
    this.upgrades[key]++;
    if (key === 'health') {
      // More max health also fills the new part of the bar
      this.maxHp += UPGRADES.health.perLevel;
      this.hp += UPGRADES.health.perLevel;
    }
    this.hud.update(this.hudState(this.time.now));
    audio.play('upgrade');
    this.renderShop(false);
  }

  nextLevel() {
    if (this.state !== 'shop') return; // ignore double clicks
    hidePanel();
    setPauseButton(true);
    this.physics.resume();
    this.startLevel(this.level + 1);
  }

  gameOver() {
    this.state = 'dead';
    setPauseButton(false);
    audio.stopMusic();
    audio.play('gameOver');
    this.spawnTimer?.remove();
    this.player.setVelocity(0, 0);
    this.physics.pause();
    if (this.rollProxy.visible) this.endDodgeVisuals();
    this.hud.update(this.hudState(this.time.now));
    this.zombieBars.clear();

    // Death effect: blood, the player falls over and the gun drops
    splat(this, this.player.x, this.player.y - PLAYER_HEIGHT / 2, 0, 14);
    stain(this, this.player.x, this.player.y);
    const dir = this.player.flipX ? 1 : -1; // fall away from the aim
    this.tweens.add({ targets: this.player, angle: 90 * dir, alpha: 0.6, duration: 350, ease: 'Quad.easeIn' });
    this.tweens.add({ targets: this.gun, y: this.player.y - 4, angle: 90 * dir, alpha: 0, duration: 400 });

    // Save the best level and best streak
    const previousBest = Number(load(STORAGE_KEYS.BEST_LEVEL, 0)) || 0;
    const newBest = this.level > previousBest;
    if (newBest) save(STORAGE_KEYS.BEST_LEVEL, this.level);
    const runStreak = this.streak.best;
    const bestStreak = Math.max(Number(load(STORAGE_KEYS.BEST_STREAK, 0)) || 0, runStreak);
    save(STORAGE_KEYS.BEST_STREAK, bestStreak);
    recordRun({ level: this.level, kills: this.kills, coins: this.coinsCollected, streak: runStreak });

    this.time.delayedCall(900, () => {
      showGameOver({
        level: this.level,
        kills: this.kills,
        coins: this.coinsCollected,
        bestLevel: Math.max(previousBest, this.level),
        newBest,
        streak: runStreak,
        bestStreak,
        onRetry: () => this.scene.restart(),
        onMenu: () => this.scene.start('MenuScene'),
      });
    });
  }

  // Everything the HUD needs this frame
  hudState(time) {
    return {
      hp: this.hp,
      maxHp: this.maxHp,
      coins: this.coinTotal,
      level: this.level,
      bloodMoon: this.bloodMoon,
      remaining: Math.max(0, this.levelTotal - this.killedThisLevel),
      kills: this.kills,
      streak: { count: this.streak.count, tier: this.streak.tier, frac: this.streak.fraction() },
      dodgeFrac: Phaser.Math.Clamp(1 - (this.dodgeReadyAt - time) / DODGE.COOLDOWN_MS, 0, 1),
      powerups: this.powerups.activeList(),
      weapon: this.arsenal.key ? { key: this.arsenal.key, label: this.arsenal.def.label, frac: this.arsenal.ammoFraction() } : null,
      boss: this.boss && !this.boss.dead ? { name: 'THE BRUTE', frac: Math.max(0, this.boss.hp / this.boss.maxHp) } : null,
    };
  }
}
