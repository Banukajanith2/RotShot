// Small visual effects made with tweens (no particle plugin). Every function
// takes the scene first and cleans up after itself.
import Phaser from 'phaser';
import { DEPTH, ySortDepth } from '../scenes/depth.js';

export const FONT = '"Trebuchet MS", "Segoe UI", Verdana, "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

// Shared text style: cream text with a thick brown outline.
export const HUD_TEXT = {
  fontFamily: FONT,
  fontSize: '20px',
  fontStyle: 'bold',
  color: '#fff3dc',
  stroke: '#3b2414',
  strokeThickness: 5,
};

const BLOOD_COLORS = [0xb3241b, 0x8a1a12, 0xd23a26];
const GOO_COLORS = [0x8fd13a, 0x6a9c2a, 0xc6e86a];

// Floating number or text that drifts up and fades out.
export function floatText(scene, x, y, text, color, size = 16) {
  const t = scene.add
    .text(x, y, text, { ...HUD_TEXT, fontSize: `${size}px`, color, strokeThickness: 4 })
    .setOrigin(0.5)
    .setDepth(DEPTH.TEXT);
  scene.tweens.add({
    targets: t,
    y: y - 30,
    alpha: 0,
    duration: 650,
    ease: 'Quad.easeOut',
    onComplete: () => t.destroy(),
  });
}

// Droplets that fly out in the direction of a hit (blood by default).
export function splat(scene, x, y, angle, count, colors = BLOOD_COLORS) {
  for (let i = 0; i < count; i++) {
    const spread = count > 6 ? Math.PI : 0.9;
    const a = angle + Phaser.Math.FloatBetween(-spread, spread);
    const dist = Phaser.Math.Between(10, count > 6 ? 44 : 28);
    const drop = scene.add
      .image(x, y, 'dot')
      .setTint(Phaser.Utils.Array.GetRandom(colors))
      .setScale(Phaser.Math.FloatBetween(0.35, 0.8))
      .setDepth(DEPTH.EFFECT_HIGH);
    scene.tweens.add({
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

export function gooSplat(scene, x, y, count) {
  splat(scene, x, y, 0, count, GOO_COLORS);
}

// A stain on the ground that fades away after a few seconds.
export function stain(scene, x, y, color = 0x7a1a12) {
  const s = scene.add
    .image(x, y, 'dot')
    .setTint(color)
    .setAlpha(0.55)
    .setScale(Phaser.Math.FloatBetween(2.6, 3.6), Phaser.Math.FloatBetween(1.2, 1.6))
    .setDepth(DEPTH.EFFECT_LOW);
  scene.tweens.add({ targets: s, alpha: 0, delay: 4000, duration: 1500, onComplete: () => s.destroy() });
}

// Clods of dirt thrown up around a spot. `patch` also leaves churned earth.
export function dirtBurst(scene, x, y, patch, count = 7) {
  const colors = [0x8a5a2f, 0x6b4220, 0xb8743a];
  for (let i = 0; i < count; i++) {
    const clod = scene.add
      .image(x + Phaser.Math.Between(-10, 10), y - 2, 'dot')
      .setTint(Phaser.Utils.Array.GetRandom(colors))
      .setScale(Phaser.Math.FloatBetween(0.4, 0.8))
      .setDepth(ySortDepth(y) + 1);
    const time = Phaser.Math.Between(320, 480);
    scene.tweens.add({ targets: clod, x: clod.x + Phaser.Math.Between(-28, 28), duration: time });
    scene.tweens.add({
      targets: clod,
      y: y - Phaser.Math.Between(14, 34),
      duration: time / 2,
      ease: 'Quad.easeOut',
      yoyo: true, // up, then back down
      onComplete: () => clod.destroy(),
    });
  }
  if (patch) {
    const p = scene.add.image(x, y, 'dot').setTint(0x5a3416).setAlpha(0.7).setScale(3.6, 1.4).setDepth(DEPTH.EFFECT_LOW);
    scene.tweens.add({ targets: p, alpha: 0, delay: 2200, duration: 1200, onComplete: () => p.destroy() });
  }
}

// An expanding ring on the ground (shockwaves, explosions, zaps).
export function ring(scene, x, y, radius, color, duration = 350, width = 6) {
  const g = scene.add.graphics().setDepth(DEPTH.EFFECT_HIGH);
  const state = { r: radius * 0.2, a: 1 };
  scene.tweens.add({
    targets: state,
    r: radius,
    a: 0,
    duration,
    ease: 'Quad.easeOut',
    onUpdate: () => {
      g.clear();
      g.lineStyle(width, color, state.a);
      g.strokeEllipse(x, y, state.r * 2, state.r * 1.2);
    },
    onComplete: () => g.destroy(),
  });
}

// A big orange explosion with flying debris.
export function explosion(scene, x, y, radius) {
  ring(scene, x, y, radius, 0xffb020, 380, 8);
  const flash = scene.add.image(x, y - 10, 'sunlight').setTint(0xffa040).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.EFFECT_HIGH).setScale(0.2);
  scene.tweens.add({ targets: flash, scale: radius / 90, alpha: 0, duration: 320, onComplete: () => flash.destroy() });
  splat(scene, x, y - 10, 0, 12, [0xffb020, 0xe0482f, 0x5a3416, 0xfff3a0]);
  stain(scene, x, y, 0x3b2414);
}

// Brass shell casing flicked out of the gun, landing on the ground.
export function shellCasing(scene, x, y, angle, groundY) {
  const side = Math.cos(angle) >= 0 ? -1 : 1; // ejects backwards
  const c = scene.add.image(x, y, 'dot').setTint(0xf2b33d).setScale(0.38, 0.22).setDepth(DEPTH.EFFECT_HIGH);
  const tx = x + side * Phaser.Math.Between(8, 22);
  scene.tweens.add({ targets: c, x: tx, angle: Phaser.Math.Between(180, 540), duration: 300 });
  scene.tweens.add({
    targets: c,
    y: y - Phaser.Math.Between(8, 16),
    duration: 130,
    ease: 'Quad.easeOut',
    onComplete: () => {
      scene.tweens.add({
        targets: c,
        y: groundY,
        duration: 170,
        ease: 'Quad.easeIn',
        onComplete: () => {
          c.setDepth(DEPTH.EFFECT_LOW);
          scene.tweens.add({ targets: c, alpha: 0, delay: 1200, duration: 500, onComplete: () => c.destroy() });
        },
      });
    },
  });
}

// Golden sparkles bursting out (gold, pickups).
export function sparkleBurst(scene, x, y, color = 0xffd970, count = 10) {
  for (let i = 0; i < count; i++) {
    const s = scene.add.image(x, y, 'mote').setTint(color).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.EFFECT_HIGH);
    const a = Math.random() * Math.PI * 2;
    const d = Phaser.Math.Between(16, 46);
    scene.tweens.add({
      targets: s,
      x: x + Math.cos(a) * d,
      y: y + Math.sin(a) * d,
      alpha: 0,
      scale: 0.3,
      duration: Phaser.Math.Between(300, 600),
      onComplete: () => s.destroy(),
    });
  }
}

// Water splash when something falls in the river.
export function splash(scene, x, y) {
  ring(scene, x, y, 40, 0xffffff, 500, 4);
  splat(scene, x, y - 6, -Math.PI / 2, 10, [0xffffff, 0x9fd8ff, 0x6fc0e0]);
}

// A swirl of leaves blowing out from a point (Leaf Storm).
export function leafSwirl(scene, x, y, radius) {
  const colors = [0xe0582a, 0xf2b33d, 0xb8561a, 0xd23a26, 0xffa040];
  for (let i = 0; i < 46; i++) {
    const leaf = scene.add.image(x, y, 'leaf').setTint(Phaser.Utils.Array.GetRandom(colors)).setDepth(DEPTH.EFFECT_HIGH).setScale(1.4);
    const start = Math.random() * Math.PI * 2;
    const state = { t: 0 };
    scene.tweens.add({
      targets: state,
      t: 1,
      duration: Phaser.Math.Between(600, 900),
      ease: 'Quad.easeOut',
      onUpdate: () => {
        const a = start + state.t * 4; // spirals outward
        leaf.setPosition(x + Math.cos(a) * radius * state.t, y + Math.sin(a) * radius * 0.7 * state.t);
        leaf.rotation = a * 2;
        leaf.alpha = 1 - state.t * state.t;
      },
      onComplete: () => leaf.destroy(),
    });
  }
}
