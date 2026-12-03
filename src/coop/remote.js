// A teammate as seen on this screen. Their own browser moves them and sends
// their state (position, aim, health, ...) about 20 times a second; here we
// glide towards the latest state and draw them like the local player.
import Phaser from 'phaser';
import { SOLO, COOP } from '../../shared/constants.js';
import { CHAR_ORIGIN_X, CHAR_ORIGIN_Y, GUN_ORIGIN_X, GUN_ORIGIN_Y, WALK_FRAMES } from '../textures.js';
import { ySortDepth, DEPTH } from '../scenes/depth.js';
import { HUD_TEXT } from '../solo/effects.js';
import { MP_COLORS, playerLabel } from '../ui.js';
import { SAVE_ME } from './shouts.js';

export const PLAYER_HEIGHT = 50;
export const LIFE = ['alive', 'down', 'out'];

/** Name tag above a player's head, in their colour. */
export function makeNameTag(scene, info) {
  return scene.add
    .text(0, 0, playerLabel(info), {
      ...HUD_TEXT,
      fontSize: '14px',
      color: MP_COLORS[info.color]?.css ?? '#fff3dc',
      stroke: '#2b1a0e',
      strokeThickness: 4,
    })
    .setOrigin(0.5, 1)
    .setDepth(DEPTH.EFFECT_HIGH + 1);
}

export class RemotePlayer {
  /** @param {{id:string, name:string, num:number, color:number}} info */
  constructor(scene, info, x, y) {
    this.scene = scene;
    this.id = info.id;
    this.info = info;
    this.x = x;
    this.y = y;
    this.tx = x; // latest reported position
    this.ty = y;
    this.aim = 0;
    this.moving = false;
    this.rolling = false;
    this.life = 'alive';
    this.hp = SOLO.PLAYER_BASE_HP;
    this.maxHp = SOLO.PLAYER_BASE_HP;
    this.gunKey = '';
    this.kills = 0;
    this.coins = 0;
    this.bleed = 1; // bleed-out time left while down (0..1)
    this.hurt = false;
    this.revives = 0; // teammates this player revived
    this.shout = 0; // index into SHOUTS
    this.shoutUntil = 0; // scene time when the shout disappears
    this.heard = false; // got at least one state message

    this.sprite = scene.add.image(x, y, 'player0_0').setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y);
    this.shadow = scene.add.image(x, y, 'shadow').setDepth(DEPTH.SHADOW);
    this.gun = scene.add.image(x, y, 'gun').setOrigin(GUN_ORIGIN_X, GUN_ORIGIN_Y);
    this.roll = scene.add.image(x, y, 'player0_0').setVisible(false); // centred copy that spins
    this.tag = makeNameTag(scene, info);
  }

  get alive() {
    return this.life === 'alive';
  }

  /** Apply a state message: { x, y, a, m, r, l, hp, mx, g, k, c, b, h }. */
  apply(s) {
    if (typeof s.x !== 'number' || typeof s.y !== 'number') return;
    this.tx = s.x;
    this.ty = s.y;
    if (!this.heard) {
      this.x = s.x;
      this.y = s.y;
      this.heard = true;
    }
    this.aim = Number(s.a) || 0;
    this.moving = !!s.m;
    this.rolling = !!s.r;
    this.life = LIFE[s.l] ?? 'alive';
    this.hp = Number(s.hp) || 0;
    this.maxHp = Number(s.mx) || SOLO.PLAYER_BASE_HP;
    this.gunKey = typeof s.g === 'string' ? s.g : '';
    this.kills = Number(s.k) || 0;
    this.coins = Number(s.c) || 0;
    this.bleed = typeof s.b === 'number' ? s.b : 1;
    this.hurt = !!s.h;
    this.revives = Number(s.v) || 0;
    if (this.alive) this.shoutUntil = 0; // back up: the shout is over
    if (this.life === 'out' && this.shout === SAVE_ME) this.shoutUntil = 0; // out: Save Me! is over
  }

  update(time, delta, showTag) {
    // Glide to the reported position (jump if far off, e.g. after lag)
    const dx = this.tx - this.x;
    const dy = this.ty - this.y;
    if (Math.hypot(dx, dy) > COOP.SNAP_DISTANCE) {
      this.x = this.tx;
      this.y = this.ty;
    } else {
      const k = Math.min(1, (delta / 1000) * COOP.SMOOTHING);
      this.x += dx * k;
      this.y += dy * k;
    }

    const { sprite, gun, roll } = this;
    const facingLeft = Math.cos(this.aim) < 0;
    const frame = this.moving && this.alive ? Math.floor(time / SOLO.WALK_FRAME_MS) % WALK_FRAMES : 0;
    sprite.setTexture(`player0_${frame}`).setPosition(this.x, this.y).setFlipX(facingLeft).setDepth(ySortDepth(this.y));
    this.shadow.setPosition(this.x, this.y);

    // Lying down when down, faded when out until the next level
    if (this.alive) {
      sprite.setAngle(0).setAlpha(1);
    } else {
      sprite.setAngle(facingLeft ? 90 : -90).setAlpha(this.life === 'out' ? 0.35 : 0.9);
    }
    if (this.hurt) sprite.setTint(0xff7060);
    else sprite.clearTint();

    // Dodge roll: the centred copy somersaults instead
    const rolling = this.rolling && this.alive;
    roll.setVisible(rolling);
    sprite.setVisible(!rolling);
    if (rolling) {
      roll.setTexture(sprite.texture.key).setFlipX(facingLeft).setPosition(this.x, this.y - 23).setDepth(sprite.depth);
      roll.angle += (facingLeft ? -1 : 1) * delta * 0.9;
    } else {
      roll.setAngle(0);
    }

    // Gun in the hand, rotated to the aim; hidden while rolling or down
    const showGun = this.alive && !rolling;
    gun.setVisible(showGun);
    if (showGun) {
      gun.setTexture(this.gunKey ? `gun_${this.gunKey}` : 'gun');
      gun.setPosition(this.x + (facingLeft ? -3 : 3), this.y - SOLO.GUN_HEIGHT);
      gun.setRotation(this.aim).setFlipY(facingLeft);
      gun.setDepth(sprite.depth + (Math.sin(this.aim) < -0.5 ? -0.5 : 0.5));
    }

    this.tag.setVisible(showTag && this.life !== 'out');
    this.tag.setPosition(this.x, this.y - PLAYER_HEIGHT - (this.alive ? 10 : -14));
  }

  /** The point a camera following this player should look at. */
  get followTarget() {
    return this.sprite;
  }

  destroy() {
    for (const o of [this.sprite, this.shadow, this.gun, this.roll, this.tag]) o.destroy();
  }
}

/** Height above the feet of the down marker's centre (bubbles sit above it). */
export const RING_Y = PLAYER_HEIGHT + 34;
const RING_R = 14;

/**
 * Down marker over a player: a red circle that turns green clockwise while a
 * teammate revives them (no numbers). A thin cream arc around it shows how
 * much time is left before they are out.
 */
export function drawDownedRing(g, x, y, bleed, revive) {
  const cy = y - RING_Y;
  const r = RING_R;
  const start = -Math.PI / 2;
  g.fillStyle(0x2b1a0e, 0.85).fillCircle(x, cy, r + 5);
  g.lineStyle(5, 0xe0482f, 1).strokeCircle(x, cy, r);
  const k = Phaser.Math.Clamp(revive, 0, 1);
  if (k > 0) {
    g.lineStyle(5, 0x6cc24a, 1).beginPath();
    g.arc(x, cy, r, start, start + Math.PI * 2 * k, false);
    g.strokePath();
  }
  // Time left before bleeding out
  g.lineStyle(2, 0xfff3dc, 0.9).beginPath();
  g.arc(x, cy, r + 8, start, start + Math.PI * 2 * Phaser.Math.Clamp(bleed, 0, 1), false);
  g.strokePath();
  // A little cross so it reads as "needs help" (green once revived a bit)
  g.fillStyle(k > 0 ? 0x8fe06a : 0xfff3dc, 1).fillRect(x - 1.5, cy - 5, 3, 10).fillRect(x - 5, cy - 1.5, 10, 3);
}

/** The revive area on the ground around a downed body (brighter while in use). */
export function drawReviveArea(g, x, y, radius, active) {
  g.fillStyle(0x6cc24a, active ? 0.22 : 0.1).fillEllipse(x, y, radius * 2, radius * 1.4);
  g.lineStyle(2, 0x6cc24a, active ? 0.9 : 0.5).strokeEllipse(x, y, radius * 2, radius * 1.4);
}
