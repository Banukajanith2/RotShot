// SoloScene: single player zombie mode.
//
// Flow: startLevel -> zombies spawn in batches -> all killed -> completeLevel
//       -> openShop (game paused) -> nextLevel -> startLevel ...
// If health reaches 0 -> gameOver.
//
// Coordinates: every character's x, y is the point where its FEET touch the
// ground. Collisions happen there (small circles on the ground). Things are
// drawn standing up from that point and depth sorted by y. Bullets travel
// along the ground too, but their sprite is drawn GUN_HEIGHT pixels higher,
// at the height of the gun.
import Phaser from 'phaser';
import { SOLO, LEVEL, UPGRADES, upgradeCost, STORAGE_KEYS } from '../../shared/constants.js';
import { CHAR_ORIGIN_X, CHAR_ORIGIN_Y, GUN_ORIGIN_X, GUN_ORIGIN_Y, GUN_LENGTH, WALK_FRAMES } from '../textures.js';
import { buildWorld, updateTreeFade, ySortDepth, DEPTH } from './world.js';
import { Ambience } from './nature.js';
import { hidePanel, showShop, showGameOver } from '../ui.js';
import { load, save } from '../storage.js';
import { audio } from '../audio.js';

const FONT = '"Trebuchet MS", "Segoe UI", Verdana, sans-serif';

// Shared text style for the HUD: cream text with a thick brown outline.
const HUD_TEXT = {
  fontFamily: FONT,
  fontSize: '20px',
  fontStyle: 'bold',
  color: '#fff3dc',
  stroke: '#3b2414',
  strokeThickness: 5,
};

const BLOOD_COLORS = [0xb3241b, 0x8a1a12, 0xd23a26];

// How tall characters are on screen (used to place effects and text)
const PLAYER_HEIGHT = 50;
const ZOMBIE_HEIGHT = 50 * SOLO.ZOMBIE_SCALE;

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
  constructor() {
    super('SoloScene');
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
    // Everything that blocks walking (rocks + tree trunks), used for steering
    // and spawn checks. Only rocks block bullets.
    this.blockers = [...world.rocks, ...world.trunks];
    // Simpler shapes for zombie steering (one circle per rock)
    this.steerAround = [...world.rockSteer, ...world.trunks];
    this.rockCircles = world.rocks; // three circles per rock, left to right

    this.rocks = this.makeSolidGroup(world.rocks);
    this.trunks = this.makeSolidGroup(world.trunks);

    // The river: invisible rectangles over the water (bridges are left open)
    this.river = world.river;
    this.water = this.physics.add.staticGroup();
    for (const r of this.river.blockRects()) {
      const zone = this.add.zone(r.x, r.y, r.w, r.h);
      this.physics.add.existing(zone, true);
      this.water.add(zone);
    }

    // Leaves, butterflies, flowing water and the rest of the forest life
    this.ambience = new Ambience(this, world);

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

    // Player: origin at the feet, small circle body on the ground
    this.player = this.physics.add.image(W / 2, H / 2, 'player0_0');
    this.player.setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y);
    setCircleBody(this.player, SOLO.PLAYER_RADIUS);
    this.player.setCollideWorldBounds(true);
    this.playerShadow = this.add.image(0, 0, 'shadow').setDepth(DEPTH.SHADOW);
    this.gun = this.add.image(0, 0, 'gun').setOrigin(GUN_ORIGIN_X, GUN_ORIGIN_Y);

    // Groups
    this.bullets = this.physics.add.group({ defaultKey: 'bullet', maxSize: 60 });
    this.zombies = this.physics.add.group();
    this.coins = []; // plain images, moved by hand in updateCoins
    this.physics.add.overlap(this.bullets, this.zombies, this.onBulletHitZombie, null, this);
    this.physics.add.overlap(this.bullets, this.rocks, this.onBulletHitRock, null, this);
    this.physics.add.collider(this.player, [this.rocks, this.trunks, this.water]);
    this.physics.add.collider(this.zombies, [this.rocks, this.trunks, this.water]);

    // One graphics object draws every zombie's little health bar
    this.zombieBars = this.add.graphics().setDepth(DEPTH.EFFECT_HIGH - 1);

    // Camera follows the player's body (not the feet) and stays in the world
    const cam = this.cameras.main;
    cam.setBounds(0, 0, W, H);
    cam.startFollow(this.player, true, 0.15, 0.15, 0, PLAYER_HEIGHT / 2);

    // Input. Captures are off so keys still work in text boxes elsewhere.
    this.keys = this.input.keyboard.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT', false);
    // If the tab loses focus while a key is held, the key-up never arrives.
    const onBlur = () => this.input.keyboard.resetKeys();
    window.addEventListener('blur', onBlur);

    // Crosshair cursor over the game canvas while playing
    this.input.setDefaultCursor(CROSSHAIR_CURSOR);

    this.events.once('shutdown', () => {
      window.removeEventListener('blur', onBlur);
      this.input.setDefaultCursor(''); // back to the themed arrow from style.css
    });

    this.createHud();
    this.updatePlayerVisuals(0, false);
    audio.playMusic('musicSolo');
    this.startLevel(1);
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
  // Main loop
  // -------------------------------------------------------------------------
  update(time, delta) {
    this.ambience.update(time, delta); // the forest stays alive even in the shop
    if (this.state === 'shop' || this.state === 'dead') return;

    this.updatePlayer(time, delta);
    this.updateZombies(time);
    this.updateBullets(time);
    this.updateCoins(delta);
    updateTreeFade(this.trees, [this.player]);
    this.drawZombieBars();
    this.updateHud();

    // Level is done when every zombie has spawned and none are left alive
    if (this.state === 'playing' && this.spawned >= this.levelTotal && this.zombies.getLength() === 0) {
      this.completeLevel();
    }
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
    const k = this.keys;
    const dx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    const dy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const len = Math.hypot(dx, dy) || 1; // normalise so diagonals are not faster
    const speed = this.playerSpeed();
    this.player.setVelocity((dx / len) * speed, (dy / len) * speed);

    // Aim from the hand to the mouse. Convert the mouse to world space every
    // frame because the camera moves even when the mouse does not.
    const pointer = this.input.activePointer;
    const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const hand = this.handPosition();
    this.aim = Math.atan2(world.y - hand.y, world.x - hand.x);

    this.recoil = Math.max(0, this.recoil - delta * 0.04);
    this.updatePlayerVisuals(time, dx !== 0 || dy !== 0);

    if (pointer.leftButtonDown() && time >= this.nextShotAt) {
      this.nextShotAt = time + SOLO.FIRE_RATE_MS;
      this.shoot();
    }
  }

  // Walk frames, facing, shadow and the gun that follows the aim.
  updatePlayerVisuals(time, moving) {
    const p = this.player;
    const frame = moving ? Math.floor(time / SOLO.WALK_FRAME_MS) % WALK_FRAMES : 0;
    p.setTexture(`player0_${frame}`);
    const facingLeft = Math.cos(this.aim) < 0;
    p.setFlipX(facingLeft);
    p.setDepth(ySortDepth(p.y));
    this.playerShadow.setPosition(p.x, p.y);

    const hand = this.handPosition();
    this.gun.setPosition(hand.x - Math.cos(this.aim) * this.recoil, hand.y - Math.sin(this.aim) * this.recoil);
    this.gun.setRotation(this.aim).setFlipY(facingLeft);
    // When aiming up, the gun is behind the body; otherwise in front
    this.gun.setDepth(p.depth + (Math.sin(this.aim) < -0.5 ? -0.5 : 0.5));
  }

  shoot() {
    const hand = this.handPosition();
    const cos = Math.cos(this.aim);
    const sin = Math.sin(this.aim);
    // Muzzle on screen (gun height) and its matching point on the ground
    const mx = hand.x + cos * GUN_LENGTH;
    const my = hand.y + sin * GUN_LENGTH;
    const angle = this.aim + Phaser.Math.FloatBetween(-SOLO.BULLET_SPREAD, SOLO.BULLET_SPREAD);

    const bullet = this.bullets.get(mx, my);
    if (!bullet) return; // pool is full (should not happen)
    bullet.enableBody(true, mx, my, true, true);
    // The body sits GUN_HEIGHT below the sprite, on the ground
    bullet.body.setCircle(4, 4, SOLO.GUN_HEIGHT);
    bullet.setRotation(angle);
    bullet.body.setVelocity(Math.cos(angle) * SOLO.BULLET_SPEED, Math.sin(angle) * SOLO.BULLET_SPEED);
    bullet.dieAt = this.time.now + SOLO.BULLET_LIFETIME_MS;
    bullet.damage = this.gunDamage();
    bullet.setDepth(ySortDepth(my + SOLO.GUN_HEIGHT) + 1);

    audio.play('shoot');
    this.recoil = 4;

    // Muzzle flash
    const flash = this.add.image(mx, my, 'dot').setTint(0xfff27a).setScale(1.8).setDepth(DEPTH.EFFECT_HIGH);
    this.tweens.add({ targets: flash, scale: 0.4, alpha: 0, duration: 80, onComplete: () => flash.destroy() });
  }

  hurtPlayer(damage) {
    if (this.state !== 'playing' && this.state !== 'levelEnd') return;
    this.hp = Math.max(0, this.hp - damage);
    this.cameras.main.shake(140, 0.006);
    this.player.setTint(0xff7060);
    this.time.delayedCall(120, () => this.player.clearTint());
    this.floatText(this.player.x, this.player.y - PLAYER_HEIGHT - 6, `-${damage}`, '#ff5a4a');
    audio.play('playerHurt');
    if (this.hp <= 0) this.gameOver();
  }

  // -------------------------------------------------------------------------
  // Bullets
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

  onBulletHitZombie(bullet, zombie) {
    // Arcade passes group members in the same order as the groups given to
    // overlap(), but guard anyway in case they arrive swapped.
    if (bullet.texture.key !== 'bullet') [bullet, zombie] = [zombie, bullet];
    if (!bullet.active || !zombie.active) return;

    bullet.disableBody(true, true);
    zombie.hp -= bullet.damage;

    // Tiny knockback, white hit flash, number and blood (at body height)
    zombie.x += Math.cos(bullet.rotation) * 3;
    zombie.y += Math.sin(bullet.rotation) * 3;
    zombie.setTintFill(0xffffff);
    this.time.delayedCall(60, () => zombie.active && zombie.clearTint());
    this.floatText(zombie.x, zombie.y - ZOMBIE_HEIGHT - 4, String(bullet.damage), '#ffffff');
    this.splat(zombie.x, zombie.y - ZOMBIE_HEIGHT * 0.45, bullet.rotation, 4, false);

    if (zombie.hp <= 0) this.killZombie(zombie, bullet.rotation);
    else audio.play('zombieHit');
  }

  onBulletHitRock(bullet) {
    if (!bullet.active) return;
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

  // True if a ground circle at (x, y) with radius r overlaps a rock, a trunk
  // or the river.
  hitsBlocker(x, y, r) {
    return this.river.isWater(x, y, r) || this.blockers.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r);
  }

  // Where a zombie should walk to reach the player. Usually the player, but
  // if the river is in between, first the nearest end of a bridge, then
  // across it.
  chaseTarget(z) {
    const p = this.player;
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
    if (Math.abs(z.x - best.x) < best.half - SOLO.ZOMBIE_RADIUS) {
      // Lined up with the walkway: walk straight across to the far side
      return { x: best.x, y: river.center(best.x) + pSide * clearance };
    }
    // Head for the bridge end on this side
    return { x: best.x, y: river.center(best.x) + zSide * clearance };
  }

  // -------------------------------------------------------------------------
  // Zombies
  // -------------------------------------------------------------------------
  spawnBatch() {
    if (this.state !== 'playing') return;
    const room = LEVEL.maxAlive(this.level) - this.zombies.getLength();
    const left = this.levelTotal - this.spawned;
    const count = Math.min(LEVEL.spawnBatch(this.level), room, left);
    for (let i = 0; i < count; i++) this.spawnZombie();
  }

  spawnZombie() {
    // Try a few spots so a zombie never appears inside a rock or tree
    let pos = this.pickSpawnPoint();
    for (let i = 0; i < 10 && this.hitsBlocker(pos.x, pos.y, SOLO.ZOMBIE_RADIUS + 4); i++) {
      pos = this.pickSpawnPoint();
    }
    const z = this.zombies.create(pos.x, pos.y, 'zombie_0');
    z.setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y).setScale(SOLO.ZOMBIE_SCALE);
    setCircleBody(z, SOLO.ZOMBIE_RADIUS);
    z.setCollideWorldBounds(true);
    z.setFlipX(this.player.x < pos.x); // face the player while rising
    z.shadow = this.add.image(pos.x, pos.y, 'shadow').setDepth(DEPTH.SHADOW).setScale(SOLO.ZOMBIE_SCALE);

    z.hp = LEVEL.zombieHealth(this.level);
    z.maxHp = z.hp;
    // A little speed variety stops them moving in perfect lockstep
    z.speed = LEVEL.zombieSpeed(this.level) * Phaser.Math.FloatBetween(0.9, 1.1);
    z.damage = LEVEL.zombieDamage(this.level);
    z.nextBiteAt = 0;
    z.wobble = Phaser.Math.FloatBetween(0, 1000);

    this.spawned++;
    this.riseFromGround(z);
  }

  // Most zombies appear just off screen; some rise up in plain view (but not
  // right next to the player).
  pickSpawnPoint() {
    if (Math.random() < SOLO.SPAWN_IN_VIEW_CHANCE) {
      const p = this.findVisibleSpawnPoint();
      if (p) return p;
    }
    return this.findSpawnPoint();
  }

  // A random point inside the visible screen, at least SPAWN_IN_VIEW_MIN_DIST
  // from the player. Returns null if none is found (for example a tiny window).
  findVisibleSpawnPoint() {
    const view = this.cameras.main.worldView;
    const pad = 50;
    for (let i = 0; i < 15; i++) {
      const x = Phaser.Math.Between(view.x + pad, view.right - pad);
      // Feet low enough that the whole body (drawn upward) is on screen
      const y = Phaser.Math.Between(Math.max(view.y + pad + ZOMBIE_HEIGHT, SOLO.WORLD_TOP_MARGIN + 20), view.bottom - pad);
      const farEnough = Math.hypot(x - this.player.x, y - this.player.y) >= SOLO.SPAWN_IN_VIEW_MIN_DIST;
      if (farEnough && !this.hitsBlocker(x, y, SOLO.ZOMBIE_RADIUS + 4)) return { x, y };
    }
    return null;
  }

  // The zombie climbs out of the ground: only the part above the ground line
  // is shown (a crop that grows), with dirt flying up. It cannot move, bite
  // or be shot until it is fully out.
  riseFromGround(z) {
    const groundY = z.y;
    const feetRow = CHAR_ORIGIN_Y * z.frame.height; // texture row of the feet
    const s = SOLO.ZOMBIE_SCALE;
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
    };
    apply();

    this.dirtBurst(z.x, groundY, true);
    this.time.delayedCall(SOLO.ZOMBIE_RISE_MS * 0.5, () => z.active && this.dirtBurst(z.x, groundY, false));
    if (this.cameras.main.worldView.contains(z.x, groundY)) audio.play('zombieRise');

    this.tweens.add({
      targets: rise,
      t: 1,
      duration: SOLO.ZOMBIE_RISE_MS,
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

  // Clods of dirt thrown up around a spot on the ground. `mound` also
  // leaves a dark patch of churned earth that fades away.
  dirtBurst(x, y, mound) {
    const colors = [0x8a5a2f, 0x6b4220, 0xb8743a];
    for (let i = 0; i < 7; i++) {
      const clod = this.add
        .image(x + Phaser.Math.Between(-10, 10), y - 2, 'dot')
        .setTint(Phaser.Utils.Array.GetRandom(colors))
        .setScale(Phaser.Math.FloatBetween(0.4, 0.8))
        .setDepth(ySortDepth(y) + 1);
      const dx = Phaser.Math.Between(-28, 28);
      const peak = Phaser.Math.Between(14, 34);
      const time = Phaser.Math.Between(320, 480);
      this.tweens.add({ targets: clod, x: clod.x + dx, duration: time });
      this.tweens.add({
        targets: clod,
        y: y - peak,
        duration: time / 2,
        ease: 'Quad.easeOut',
        yoyo: true, // up, then back down
        onComplete: () => clod.destroy(),
      });
    }
    if (mound) {
      const patch = this.add
        .image(x, y, 'dot')
        .setTint(0x5a3416)
        .setAlpha(0.7)
        .setScale(3.6, 1.4)
        .setDepth(DEPTH.EFFECT_LOW);
      this.tweens.add({ targets: patch, alpha: 0, delay: 2200, duration: 1200, onComplete: () => patch.destroy() });
    }
  }

  // Pick a random point just outside the camera view (but inside the world).
  findSpawnPoint() {
    const W = SOLO.WORLD_WIDTH;
    const H = SOLO.WORLD_HEIGHT;
    const edge = 30;
    const m = SOLO.SPAWN_MARGIN;
    const view = this.cameras.main.worldView;

    const sides = [];
    if (view.x - m > edge) sides.push('left');
    if (view.right + m < W - edge) sides.push('right');
    if (view.y - m > edge) sides.push('top');
    // Characters stand upward from their feet, so spawn a bit further below
    // the view to keep the whole body hidden.
    if (view.bottom + m + ZOMBIE_HEIGHT < H - edge) sides.push('bottom');

    if (sides.length > 0) {
      const side = Phaser.Utils.Array.GetRandom(sides);
      let x;
      let y;
      if (side === 'left' || side === 'right') {
        x = side === 'left' ? view.x - m : view.right + m;
        y = Phaser.Math.Between(view.y - m, view.bottom + m);
      } else {
        y = side === 'top' ? view.y - m : view.bottom + m + ZOMBIE_HEIGHT;
        x = Phaser.Math.Between(view.x - m, view.right + m);
      }
      return {
        x: Phaser.Math.Clamp(x, edge, W - edge),
        y: Phaser.Math.Clamp(y, SOLO.WORLD_TOP_MARGIN + 20, H - edge),
      };
    }

    // The screen is bigger than the world: just spawn far from the player.
    let best = { x: edge, y: edge };
    let bestDist = -1;
    for (let i = 0; i < 12; i++) {
      const p = { x: Phaser.Math.Between(edge, W - edge), y: Phaser.Math.Between(SOLO.WORLD_TOP_MARGIN + 20, H - edge) };
      const d = Phaser.Math.Distance.Between(p.x, p.y, this.player.x, this.player.y);
      if (d > bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  updateZombies(time) {
    const list = this.zombies.getChildren();
    const px = this.player.x;
    const py = this.player.y;
    const touch = SOLO.PLAYER_RADIUS + SOLO.ZOMBIE_RADIUS;
    const minGap = SOLO.ZOMBIE_RADIUS * 2;

    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (z.emerging) continue; // still climbing out of the ground
      const dist = Math.hypot(px - z.x, py - z.y) || 1; // to the player (for biting)

      // Walk towards the player, or towards a bridge if the river is between
      const target = this.chaseTarget(z);
      const dx = target.x - z.x;
      const dy = target.y - z.y;
      const tdist = Math.hypot(dx, dy) || 1;

      // Chase direction (stop pushing in once touching the player)
      let vx = dist > touch ? dx / tdist : 0;
      let vy = dist > touch ? dy / tdist : 0;

      // Steer around rocks and trunks: if one is close and roughly ahead, add
      // a sideways push along its edge (towards whichever side the player is on).
      for (const o of this.steerAround) {
        const ox = z.x - o.x;
        const oy = z.y - o.y;
        const od = Math.hypot(ox, oy) || 1;
        const range = o.r + SOLO.ZOMBIE_RADIUS + 30;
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
      for (let j = 0; j < list.length; j++) {
        if (j === i) continue;
        const ox = z.x - list[j].x;
        const oy = z.y - list[j].y;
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
        if (z.lastX !== undefined && moved < 12 && dist > touch + 20) {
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
      z.body.setVelocity(vx * z.speed, vy * z.speed);

      // Look: face the player, shamble with a 2-frame walk and a lazy sway
      const moving = vlen > 0.05;
      const frame = moving ? Math.floor((time + z.wobble) / (SOLO.WALK_FRAME_MS * 1.6)) % WALK_FRAMES : 0;
      z.setTexture(`zombie_${frame}`);
      z.setFlipX(dx < 0);
      z.rotation = Math.sin((time + z.wobble) * 0.006) * 0.08;
      z.setDepth(ySortDepth(z.y));
      z.shadow.setPosition(z.x, z.y);

      // Bite on a cooldown while touching
      if (dist < touch + 4 && time >= z.nextBiteAt) {
        z.nextBiteAt = time + SOLO.ZOMBIE_HIT_COOLDOWN_MS;
        this.hurtPlayer(z.damage);
        if (this.state === 'dead') return;
      }
    }
  }

  // Small health bar under each zombie's feet (only once it is hurt)
  drawZombieBars() {
    const g = this.zombieBars;
    g.clear();
    for (const z of this.zombies.getChildren()) {
      if (z.hp >= z.maxHp || z.emerging) continue;
      const w = 30;
      const x = z.x - w / 2;
      const y = z.y + 8;
      g.fillStyle(0x3b2414, 1).fillRoundedRect(x - 2, y - 2, w + 4, 8, 3);
      g.fillStyle(0xe0482f, 1).fillRoundedRect(x, y, Math.max(2, w * (z.hp / z.maxHp)), 4, 2);
    }
  }

  killZombie(zombie, angle) {
    this.kills++;
    audio.play('zombieDie');
    this.killedThisLevel++;
    this.splat(zombie.x, zombie.y - ZOMBIE_HEIGHT * 0.4, angle, 10, false);
    this.stain(zombie.x, zombie.y);
    this.dropCoin(zombie.x, zombie.y);

    // The zombie topples over backwards and fades away
    const dir = Math.cos(angle) >= 0 ? 1 : -1;
    const body = this.add
      .image(zombie.x, zombie.y, zombie.texture.key)
      .setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y)
      .setScale(SOLO.ZOMBIE_SCALE)
      .setFlipX(zombie.flipX)
      .setDepth(zombie.depth);
    this.tweens.add({
      targets: body,
      angle: 90 * dir,
      x: zombie.x + dir * 8,
      duration: 260,
      ease: 'Quad.easeIn',
    });
    this.tweens.add({ targets: body, alpha: 0, delay: 350, duration: 400, onComplete: () => body.destroy() });
    const shadow = zombie.shadow;
    this.tweens.add({ targets: shadow, alpha: 0, delay: 350, duration: 400, onComplete: () => shadow.destroy() });
    zombie.destroy();
  }

  // -------------------------------------------------------------------------
  // Coins
  // -------------------------------------------------------------------------
  dropCoin(x, y) {
    const coin = this.add.image(x, y, 'coin').setDepth(DEPTH.COIN).setScale(0).setOrigin(0.5, 1);
    coin.value = LEVEL.coinValue(this.level);
    coin.magnet = false;
    this.tweens.add({ targets: coin, scale: 1, duration: 250, ease: 'Back.easeOut' });
    this.coins.push(coin);
  }

  updateCoins(delta) {
    const dt = delta / 1000;
    const px = this.player.x;
    const py = this.player.y;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      const dx = px - c.x;
      const dy = py - c.y;
      const dist = Math.hypot(dx, dy);
      if (dist < SOLO.COIN_PICKUP_RADIUS) {
        this.collectCoin(i);
      } else if (c.magnet || dist < SOLO.COIN_MAGNET_RADIUS) {
        c.magnet = true; // once pulled, keep pulling until collected
        const step = Math.min(SOLO.COIN_MAGNET_SPEED * dt, dist);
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
    this.floatText(coin.x, coin.y - 20, `+${coin.value}`, '#ffd970');
    if (!silent) audio.play('coin');
    coin.destroy();
  }

  // -------------------------------------------------------------------------
  // Level flow
  // -------------------------------------------------------------------------
  startLevel(level) {
    this.level = level;
    this.levelTotal = LEVEL.zombieCount(level);
    this.spawned = 0;
    this.killedThisLevel = 0;
    this.state = 'playing';
    this.showBanner(`Level ${level}`, `${this.levelTotal} zombies incoming`);
    audio.play('levelStart');

    this.spawnTimer = this.time.addEvent({
      delay: SOLO.SPAWN_INTERVAL_MS,
      loop: true,
      callback: this.spawnBatch,
      callbackScope: this,
    });
  }

  completeLevel() {
    this.state = 'levelEnd';
    this.spawnTimer.remove();

    // Pull in every coin still on the ground
    for (const c of this.coins) c.magnet = true;

    const heal = Math.round(this.maxHp * SOLO.LEVEL_END_HEAL_FRACTION);
    this.hp = Math.min(this.maxHp, this.hp + heal);
    this.showBanner('Level complete!', `+${heal} health`);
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
    this.player.setVelocity(0, 0);
    this.updatePlayerVisuals(0, false);
    this.physics.pause();
    this.updateHud();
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
    this.updateHud();
    audio.play('upgrade');
    this.renderShop(false);
  }

  nextLevel() {
    if (this.state !== 'shop') return; // ignore double clicks
    hidePanel();
    this.physics.resume();
    this.startLevel(this.level + 1);
  }

  gameOver() {
    this.state = 'dead';
    audio.stopMusic();
    audio.play('gameOver');
    this.spawnTimer?.remove();
    this.player.setVelocity(0, 0);
    this.physics.pause();
    this.updateHud();
    this.zombieBars.clear();

    // Death effect: blood, the player falls over and the gun drops
    this.splat(this.player.x, this.player.y - PLAYER_HEIGHT / 2, 0, 14, false);
    this.stain(this.player.x, this.player.y);
    const dir = this.player.flipX ? 1 : -1; // fall away from the aim
    this.tweens.add({ targets: this.player, angle: 90 * dir, alpha: 0.6, duration: 350, ease: 'Quad.easeIn' });
    this.tweens.add({ targets: this.gun, y: this.player.y - 4, angle: 90 * dir, alpha: 0, duration: 400 });

    // Save the best level reached
    const previousBest = Number(load(STORAGE_KEYS.BEST_LEVEL, 0)) || 0;
    const newBest = this.level > previousBest;
    if (newBest) save(STORAGE_KEYS.BEST_LEVEL, this.level);

    this.time.delayedCall(900, () => {
      showGameOver({
        level: this.level,
        kills: this.kills,
        coins: this.coinsCollected,
        bestLevel: Math.max(previousBest, this.level),
        newBest,
        onRetry: () => this.scene.restart(),
        onMenu: () => this.scene.start('MenuScene'),
      });
    });
  }

  // -------------------------------------------------------------------------
  // Effects
  // -------------------------------------------------------------------------
  // Floating number or text that drifts up and fades out.
  floatText(x, y, text, color) {
    const t = this.add
      .text(x, y, text, { ...HUD_TEXT, fontSize: '16px', color, strokeThickness: 4 })
      .setOrigin(0.5)
      .setDepth(DEPTH.TEXT);
    this.tweens.add({
      targets: t,
      y: y - 30,
      alpha: 0,
      duration: 650,
      ease: 'Quad.easeOut',
      onComplete: () => t.destroy(),
    });
  }

  // Blood droplets that fly out in the direction of the hit.
  splat(x, y, angle, count, all) {
    for (let i = 0; i < count; i++) {
      const spread = all || count > 6 ? Math.PI : 0.9;
      const a = angle + Phaser.Math.FloatBetween(-spread, spread);
      const dist = Phaser.Math.Between(10, count > 6 ? 44 : 28);
      const drop = this.add
        .image(x, y, 'dot')
        .setTint(Phaser.Utils.Array.GetRandom(BLOOD_COLORS))
        .setScale(Phaser.Math.FloatBetween(0.35, 0.8))
        .setDepth(DEPTH.EFFECT_HIGH);
      this.tweens.add({
        targets: drop,
        x: x + Math.cos(a) * dist,
        y: y + Math.sin(a) * dist,
        scale: 0.1,
        duration: Phaser.Math.Between(220, 420),
        ease: 'Quad.easeOut',
        onComplete: () => drop.destroy(),
      });
    }
  }

  // A blood stain on the ground that fades away after a few seconds.
  stain(x, y) {
    const stain = this.add
      .image(x, y, 'dot')
      .setTint(0x7a1a12)
      .setAlpha(0.55)
      .setScale(Phaser.Math.FloatBetween(2.6, 3.6), Phaser.Math.FloatBetween(1.2, 1.6))
      .setDepth(DEPTH.EFFECT_LOW);
    this.tweens.add({ targets: stain, alpha: 0, delay: 4000, duration: 1500, onComplete: () => stain.destroy() });
  }

  showBanner(title, subtitle) {
    if (this.banner) this.banner.forEach((o) => o.destroy());
    const cx = this.scale.width / 2;
    const cy = this.scale.height * 0.32;
    const big = this.add
      .text(cx, cy, title, { ...HUD_TEXT, fontSize: '56px', color: '#f2b33d', strokeThickness: 9 })
      .setOrigin(0.5);
    const small = this.add.text(cx, cy + 48, subtitle, { ...HUD_TEXT, fontSize: '22px' }).setOrigin(0.5);
    this.banner = [big, small];
    for (const o of this.banner) o.setScrollFactor(0).setDepth(DEPTH.HUD + 1);

    big.setScale(0.5);
    this.tweens.add({ targets: big, scale: 1, duration: 350, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: this.banner,
      alpha: 0,
      delay: 1500,
      duration: 450,
      onComplete: () => {
        big.destroy();
        small.destroy();
      },
    });
  }

  // -------------------------------------------------------------------------
  // HUD (drawn in Phaser, fixed to the camera)
  // -------------------------------------------------------------------------
  createHud() {
    const fix = (o) => o.setScrollFactor(0).setDepth(DEPTH.HUD);
    this.hud = {
      bars: fix(this.add.graphics()),
      hpText: fix(this.add.text(0, 0, '', { ...HUD_TEXT, fontSize: '16px', strokeThickness: 4 }).setOrigin(0.5)),
      coinIcon: fix(this.add.image(0, 0, 'coin').setScale(1.3)),
      coinText: fix(this.add.text(0, 0, '', HUD_TEXT).setOrigin(0, 0.5)),
      levelText: fix(this.add.text(0, 0, '', { ...HUD_TEXT, fontSize: '26px', color: '#f2b33d' }).setOrigin(0.5, 0)),
      leftText: fix(this.add.text(0, 0, '', { ...HUD_TEXT, fontSize: '17px' }).setOrigin(0.5, 0)),
      killsText: fix(this.add.text(0, 0, '', HUD_TEXT).setOrigin(1, 0)),
    };
    this.updateHud();
  }

  updateHud() {
    const h = this.hud;
    const w = this.scale.width;

    // Health bar (top left)
    const bx = 16;
    const by = 16;
    const bw = 230;
    const bh = 24;
    const frac = Phaser.Math.Clamp(this.hp / this.maxHp, 0, 1);
    h.bars.clear();
    h.bars.fillStyle(0x3b2414, 1).fillRoundedRect(bx - 3, by - 3, bw + 6, bh + 6, 10);
    h.bars.fillStyle(0x6b2a1e, 1).fillRoundedRect(bx, by, bw, bh, 8);
    if (frac > 0) {
      const color = frac > 0.5 ? 0x6cc24a : frac > 0.25 ? 0xf2b33d : 0xe0482f;
      h.bars.fillStyle(color, 1).fillRoundedRect(bx, by, Math.max(bw * frac, 16), bh, 8);
    }
    h.hpText.setPosition(bx + bw / 2, by + bh / 2).setText(`${Math.ceil(this.hp)} / ${this.maxHp}`);

    // Coins (under the health bar)
    h.coinIcon.setPosition(bx + 11, by + bh + 26);
    h.coinText.setPosition(bx + 28, by + bh + 26).setText(String(this.coinTotal));

    // Level and zombies remaining (top centre)
    h.levelText.setPosition(w / 2, 12).setText(`Level ${this.level}`);
    const remaining = Math.max(0, this.levelTotal - this.killedThisLevel);
    h.leftText.setPosition(w / 2, 46).setText(`Zombies left: ${remaining}`);

    // Kills (top right)
    h.killsText.setPosition(w - 16, 16).setText(`Kills: ${this.kills}`);
  }
}

// Give a sprite a circular Arcade body of `radius` world pixels, centred on
// its origin (the feet). Arcade scales the body with the sprite, so divide by
// the scale first.
function setCircleBody(sprite, radius) {
  const r = radius / Math.abs(sprite.scaleX);
  sprite.body.setCircle(r, sprite.displayOriginX - r, sprite.displayOriginY - r);
}
