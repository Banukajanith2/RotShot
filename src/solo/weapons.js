// Special guns: dropped by Golden Zombies, the Brute and sometimes elites.
// Walking over one equips it (replacing any other special gun). Each has
// limited ammo; when it runs out you are back to your normal gun.
//
// This file keeps track of what is equipped and of guns lying on the ground.
// The actual firing lives in SoloScene (it needs bullets, zombies, etc).
import Phaser from 'phaser';
import { SPECIAL_GUNS } from '../../shared/constants.js';
import { audio } from '../audio.js';
import { createPickup, updatePickups, destroyPickup } from './powerups.js';
import { floatText, sparkleBurst } from './effects.js';
import { t } from '../i18n.js';

export const GUN_KEYS = ['pumpkin', 'blower', 'pinecone'];

export class Arsenal {
  constructor(scene, onEquip) {
    this.scene = scene;
    this.onEquip = onEquip; // (key or null) -> scene swaps the gun sprite
    this.key = null; // equipped special gun, or null for the normal gun
    this.ammo = 0;
    this.onGround = [];
    this.gate = null; // co-op: (pickup) => collect it now?
  }

  get def() {
    return this.key ? SPECIAL_GUNS[this.key] : null;
  }

  /** 0..1 ammo left, for the HUD. */
  ammoFraction() {
    return this.key ? this.ammo / this.def.ammo : 0;
  }

  /** Drop a gun pickup. Random kind unless `key` is given. */
  drop(x, y, key) {
    const kind = key || Phaser.Utils.Array.GetRandom(GUN_KEYS);
    const p = createPickup(this.scene, x, y, `gun_${kind}`, SPECIAL_GUNS.PICKUP_LIFETIME_MS, 0xffc95e);
    p.sprite.setScale(1.4);
    p.kind = kind;
    this.onGround.push(p);
    return p;
  }

  update(delta, time, player) {
    this.onGround = updatePickups(this.onGround, delta, time, player, 30, (p) => this.equip(p.kind, p.x, p.y), this.gate);
  }

  equip(kind, x, y) {
    this.key = kind;
    this.ammo = SPECIAL_GUNS[kind].ammo;
    audio.play('gunPickup');
    sparkleBurst(this.scene, x, y - 16, 0xffc95e, 14);
    floatText(this.scene, x, y - 50, t(`gun.${kind}`), '#ffc95e', 20);
    this.onEquip(kind);
  }

  /** Use up ammo; switches back to the normal gun when empty. */
  spend(amount = 1) {
    if (!this.key) return;
    this.ammo -= amount;
    if (this.ammo <= 0) {
      this.key = null;
      this.ammo = 0;
      this.onEquip(null);
    }
  }

  clear() {
    this.onGround.forEach(destroyPickup);
    this.onGround = [];
  }
}
