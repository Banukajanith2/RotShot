// Power-ups: dropped by elites and special zombies, picked up by walking
// over them. Timed ones show a countdown in the HUD; instant ones (Leaf Storm,
// Hearty Apple) are handled by the scene through the onInstant hook.
//
// Timers count down in update() (game time only), so they pause in the shop.
import Phaser from 'phaser';
import { POWERUP } from '../../shared/constants.js';
import { DEPTH } from '../scenes/depth.js';
import { audio } from '../audio.js';
import { floatText, sparkleBurst } from './effects.js';
import { t } from '../i18n.js';

export const POWERUPS = {
  rotshot: { label: 'Rot Shot', texture: 'pu_rotshot', duration: POWERUP.ROT_SHOT_MS, color: '#ff6a5a' },
  coinrain: { label: 'Coin Rain', texture: 'pu_coinrain', duration: POWERUP.COIN_RAIN_MS, color: '#ffd970' },
  overclock: { label: 'Overclock', texture: 'pu_overclock', duration: POWERUP.OVERCLOCK_MS, color: '#9fd8ff' },
  leafstorm: { label: 'Leaf Storm', texture: 'pu_leafstorm', duration: 0, color: '#ffa040' },
  apple: { label: 'Hearty Apple', texture: 'pu_apple', duration: 0, color: '#8fe06a' },
};

// ---------------------------------------------------------------------------
// Generic floating pickup (also used for special guns)
// ---------------------------------------------------------------------------
export function createPickup(scene, x, y, texture, lifetimeMs, glowColor) {
  const glow = scene.add
    .image(x, y - 14, 'sunlight')
    .setTint(glowColor)
    .setBlendMode(Phaser.BlendModes.ADD)
    .setScale(0.32)
    .setDepth(DEPTH.COIN);
  const sprite = scene.add.image(x, y - 14, texture).setDepth(DEPTH.COIN + 0.5);
  sprite.setScale(0);
  scene.tweens.add({ targets: sprite, scale: 1, duration: 300, ease: 'Back.easeOut' });
  return { x, y, sprite, glow, life: lifetimeMs, maxLife: lifetimeMs, phase: Math.random() * 10 };
}

/**
 * Bob, blink, expire and collect a list of pickups.
 * `gate(p)` (optional, co-op) decides if touching one collects it now.
 * @returns the same list with collected / expired pickups removed
 */
export function updatePickups(list, delta, time, player, radius, onCollect, gate) {
  return list.filter((p) => {
    p.life -= delta;
    const bob = Math.sin(time * 0.005 + p.phase) * 4;
    p.sprite.y = p.y - 16 + bob;
    p.glow.y = p.y - 14;
    p.glow.setAlpha(0.7 + 0.3 * Math.sin(time * 0.008 + p.phase));
    // Blink when about to vanish
    const blinking = p.life < POWERUP.BLINK_MS;
    p.sprite.setVisible(!blinking || Math.floor(time / 120) % 2 === 0);

    if (Math.hypot(player.x - p.x, player.y - p.y) < radius && (!gate || gate(p))) {
      onCollect(p);
      destroyPickup(p);
      return false;
    }
    if (p.life <= 0) {
      destroyPickup(p);
      return false;
    }
    return true;
  });
}

export function destroyPickup(p) {
  p.sprite.destroy();
  p.glow.destroy();
}

// ---------------------------------------------------------------------------
// Power-up manager
// ---------------------------------------------------------------------------
export class PowerUps {
  /**
   * @param {Phaser.Scene} scene
   * @param {(key: string) => void} onInstant  apply an instant power-up
   */
  constructor(scene, onInstant) {
    this.scene = scene;
    this.onInstant = onInstant;
    this.onGround = [];
    this.active = {}; // key -> ms left
    this.gate = null; // co-op: (pickup) => collect it now?
  }

  /** Drop a power-up at (x, y). Random kind unless `key` is given. */
  drop(x, y, key) {
    const kind = key || Phaser.Utils.Array.GetRandom(Object.keys(POWERUPS));
    const p = createPickup(this.scene, x, y, POWERUPS[kind].texture, POWERUP.LIFETIME_MS, 0xfff3a0);
    p.kind = kind;
    this.onGround.push(p);
    return p;
  }

  isActive(key) {
    return (this.active[key] || 0) > 0;
  }

  /** For the HUD: [{ key, frac }] of the running timed power-ups. */
  activeList() {
    return Object.entries(this.active)
      .filter(([, ms]) => ms > 0)
      .map(([key, ms]) => ({ key, frac: ms / POWERUPS[key].duration }));
  }

  update(delta, time, player) {
    for (const key of Object.keys(this.active)) this.active[key] = Math.max(0, this.active[key] - delta);
    this.onGround = updatePickups(this.onGround, delta, time, player, POWERUP.PICKUP_RADIUS, (p) => this.collect(p.kind, p.x, p.y), this.gate);
  }

  collect(kind, x, y) {
    const def = POWERUPS[kind];
    audio.play('powerup');
    sparkleBurst(this.scene, x, y - 16, 0xfff3a0, 12);
    floatText(this.scene, x, y - 50, t(`pu.${kind}`), def.color, 20);
    if (def.duration > 0) this.active[kind] = def.duration;
    else this.onInstant(kind);
  }

  /** Remove everything (used when the run ends). */
  clear() {
    this.onGround.forEach(destroyPickup);
    this.onGround = [];
    this.active = {};
  }
}
