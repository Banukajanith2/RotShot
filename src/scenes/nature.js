// Ambient forest life: flowing water, sparkles on the river, falling leaves,
// butterflies, glowing motes, drifting canopy shade, sunlight patches and
// swaying grass. Purely visual: nothing here affects gameplay.
//
// All of it lives in WORLD space (nothing is pinned to the screen), so the
// lighting and life move naturally with the map when the camera moves.
//
// Usage in a scene:
//   this.ambience = new Ambience(this, world);
//   ...in update(): this.ambience.update(time, delta);
import Phaser from 'phaser';
import { DEPTH } from './depth.js';
import { settings } from '../settings.js';

const LEAF_COLORS = [0xe0582a, 0xf2b33d, 0xb8561a, 0xd23a26, 0xffa040, 0xa66fd1];
const BUTTERFLY_COLORS = [0xfff27a, 0xffffff, 0xf7a1c4, 0x9fd8ff, 0xffb35c];

const LEAF_COUNT = 24;
const BUTTERFLY_COUNT = 6;
const MOTE_COUNT = 18;
const SPARKLE_COUNT = 16;
const SHADE_COUNT = 7;
const WATER_FLOW_SPEED = 0.03; // texture pixels per millisecond
const WIND = 22; // sideways drift of leaves, px per second

export class Ambience {
  /**
   * @param {Phaser.Scene} scene
   * @param {ReturnType<import('./world.js').buildWorld>} world
   */
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.cam = scene.cameras.main;
    // Settings > Forest effects off = no leaves, butterflies, motes or sparkles
    const lively = settings.get('ambient');

    // Canopy shade: big soft dark blobs gliding slowly over the ground
    this.shades = [];
    for (let i = 0; i < SHADE_COUNT; i++) {
      const s = scene.add
        .image(Phaser.Math.Between(0, world.width), Phaser.Math.Between(0, world.height), 'shade')
        .setDepth(DEPTH.SHADE)
        .setScale(Phaser.Math.FloatBetween(2.2, 3.6))
        .setAngle(Phaser.Math.Between(0, 359));
      s.vx = Phaser.Math.FloatBetween(4, 9);
      s.vy = Phaser.Math.FloatBetween(-2, 2);
      this.shades.push(s);
    }

    // Sparkles that drift downstream on the river
    this.sparkles = [];
    for (let i = 0; i < (lively ? SPARKLE_COUNT : 0); i++) {
      const sp = scene.add.image(0, 0, 'mote').setDepth(DEPTH.WATER_DETAIL).setBlendMode(Phaser.BlendModes.ADD);
      this.resetSparkle(sp, true);
      this.sparkles.push(sp);
    }

    // Falling leaves, butterflies and light motes (above the characters)
    this.leaves = [];
    for (let i = 0; i < (lively ? LEAF_COUNT : 0); i++) {
      const leaf = scene.add.image(0, 0, 'leaf').setDepth(DEPTH.AMBIENT);
      this.resetLeaf(leaf, true);
      this.leaves.push(leaf);
    }
    this.butterflies = [];
    for (let i = 0; i < (lively ? BUTTERFLY_COUNT : 0); i++) {
      const b = scene.add.image(0, 0, 'butterfly').setDepth(DEPTH.AMBIENT).setScale(0.9);
      this.resetButterfly(b);
      this.butterflies.push(b);
    }
    this.motes = [];
    for (let i = 0; i < (lively ? MOTE_COUNT : 0); i++) {
      const m = scene.add.image(0, 0, 'mote').setDepth(DEPTH.AMBIENT).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffe9a8);
      this.resetMote(m, true);
      this.motes.push(m);
    }

    // Patches of sunlight breaking through the canopy. They are fixed to
    // spots in the WORLD (not the screen), so light moves with the map as
    // you walk, and they slowly brighten and dim.
    this.sunPatches = [];
    const area = (world.width * world.height) / 1_000_000;
    for (let i = Math.round(5 * area); i > 0; i--) {
      const sun = scene.add
        .image(Phaser.Math.Between(0, world.width), Phaser.Math.Between(0, world.height), 'sunlight')
        .setDepth(DEPTH.SHADE)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(0xffd9a0)
        .setScale(Phaser.Math.FloatBetween(1.2, 2.2), Phaser.Math.FloatBetween(0.9, 1.5))
        .setAngle(Phaser.Math.Between(0, 359));
      sun.phase = Math.random() * 10;
      this.sunPatches.push(sun);
    }
  }

  // A random point in (or around) the current view, in world space
  viewPoint(pad = 0) {
    const v = this.cam.worldView;
    return {
      x: Phaser.Math.FloatBetween(v.x - pad, v.right + pad),
      y: Phaser.Math.FloatBetween(v.y - pad, v.bottom + pad),
    };
  }

  resetLeaf(leaf, anywhere) {
    const v = this.cam.worldView;
    const p = this.viewPoint(60);
    leaf.x = p.x - WIND; // start a little upwind
    leaf.y = anywhere ? p.y : v.y - Phaser.Math.Between(10, 80);
    leaf.groundY = leaf.y + Phaser.Math.Between(140, 420); // where it lands
    leaf.vy = Phaser.Math.FloatBetween(28, 48);
    leaf.spin = Phaser.Math.FloatBetween(-2.5, 2.5);
    leaf.phase = Math.random() * 10;
    leaf.landedAt = 0;
    leaf.setTint(Phaser.Utils.Array.GetRandom(LEAF_COLORS)).setAlpha(1).setScale(Phaser.Math.FloatBetween(0.9, 1.4));
  }

  resetButterfly(b) {
    const p = this.viewPoint(-40);
    b.x = p.x;
    b.y = p.y;
    b.heading = Math.random() * Math.PI * 2;
    b.speed = Phaser.Math.FloatBetween(30, 55);
    b.phase = Math.random() * 10;
    b.setTint(Phaser.Utils.Array.GetRandom(BUTTERFLY_COLORS));
  }

  resetMote(m, anywhere) {
    const v = this.cam.worldView;
    const p = this.viewPoint(0);
    m.x = p.x;
    m.y = anywhere ? p.y : v.bottom + 10;
    m.vy = -Phaser.Math.FloatBetween(6, 16);
    m.phase = Math.random() * 10;
    m.setScale(Phaser.Math.FloatBetween(0.5, 1.1));
  }

  resetSparkle(sp, anywhere) {
    const river = this.world.river;
    const v = this.cam.worldView;
    const x = anywhere
      ? Phaser.Math.FloatBetween(v.x - 50, v.right + 50)
      : Phaser.Math.FloatBetween(v.x - 120, v.x + v.width * 0.6);
    sp.x = x;
    sp.y = river.center(x) + Phaser.Math.FloatBetween(-0.75, 0.75) * river.half(x);
    sp.offset = sp.y - river.center(x); // keep the same spot across the river
    sp.life = 0;
    sp.maxLife = Phaser.Math.Between(1200, 2600);
    sp.setScale(Phaser.Math.FloatBetween(0.4, 0.8)).setAlpha(0);
  }

  update(time, delta) {
    const dt = delta / 1000;
    const v = this.cam.worldView;
    const out = (o, pad) => o.x < v.x - pad || o.x > v.right + pad || o.y < v.y - pad || o.y > v.bottom + pad;

    // Flowing water and bobbing lily pads
    this.world.water.tilePositionX -= delta * WATER_FLOW_SPEED;
    for (const pad of this.world.lilyPads) {
      pad.y = pad.baseY + Math.sin(time * 0.002 + pad.x * 0.05) * 1.5;
    }

    // Grass sways in the breeze (only the tufts on screen)
    for (const g of this.world.grass) {
      if (g.x < v.x - 40 || g.x > v.right + 40 || g.y < v.y - 10 || g.y > v.bottom + 40) continue;
      g.rotation = Math.sin(time * 0.0018 + g.swayPhase) * 0.12;
    }

    // Canopy shade glides and wraps around the world
    for (const s of this.shades) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.x > this.world.width + 400) s.x = -400;
      if (s.y < -400) s.y = this.world.height + 400;
      if (s.y > this.world.height + 400) s.y = -400;
    }

    // River sparkles: drift with the current, fade in and out
    const river = this.world.river;
    for (const sp of this.sparkles) {
      sp.life += delta;
      sp.x += 34 * dt;
      sp.y = river.center(sp.x) + sp.offset;
      const k = sp.life / sp.maxLife;
      sp.setAlpha(Math.sin(Math.min(1, k) * Math.PI) * 0.9);
      if (k >= 1 || out(sp, 150)) this.resetSparkle(sp, false);
    }

    // Leaves flutter down, land, rest a moment, then fade away
    for (const leaf of this.leaves) {
      if (leaf.landedAt) {
        const rest = time - leaf.landedAt;
        if (rest > 2500) leaf.setAlpha(Math.max(0, 1 - (rest - 2500) / 800));
        if (rest > 3300 || out(leaf, 200)) this.resetLeaf(leaf, false);
        continue;
      }
      leaf.y += leaf.vy * dt;
      leaf.x += (WIND + Math.sin(time * 0.003 + leaf.phase) * 30) * dt;
      leaf.rotation += leaf.spin * dt;
      leaf.scaleY = leaf.scaleX * (0.55 + 0.45 * Math.abs(Math.sin(time * 0.004 + leaf.phase))); // tumbling
      if (leaf.y >= leaf.groundY) {
        leaf.landedAt = time;
        leaf.scaleY = leaf.scaleX * 0.8;
        leaf.setDepth(DEPTH.GRASS + 0.1); // now lying on the ground
      } else if (out(leaf, 200)) {
        this.resetLeaf(leaf, false);
      }
      if (!leaf.landedAt) leaf.setDepth(DEPTH.AMBIENT);
    }

    // Butterflies wander and flap
    for (const b of this.butterflies) {
      b.heading += Phaser.Math.FloatBetween(-2.5, 2.5) * dt;
      b.x += Math.cos(b.heading) * b.speed * dt;
      b.y += Math.sin(b.heading) * b.speed * dt + Math.sin(time * 0.008 + b.phase) * 0.4;
      b.scaleX = 0.9 * (0.25 + 0.75 * Math.abs(Math.sin(time * 0.022 + b.phase)));
      if (out(b, 160)) this.resetButterfly(b);
    }

    // Light motes rise slowly and twinkle
    for (const m of this.motes) {
      m.y += m.vy * dt;
      m.x += Math.sin(time * 0.001 + m.phase) * 8 * dt;
      m.setAlpha(0.35 + 0.35 * Math.sin(time * 0.003 + m.phase));
      if (out(m, 30)) this.resetMote(m, false);
    }

    // Sunlight patches breathe gently (as if leaves sway in front of the sun)
    for (const sun of this.sunPatches) {
      sun.setAlpha(0.45 + 0.25 * Math.sin(time * 0.0007 + sun.phase));
    }
  }
}
