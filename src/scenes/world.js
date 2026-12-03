// Builds the ground, river, scenery and solid obstacles.
//
// The ground is seen from above; trees, rocks, bushes and characters are drawn
// from the side and stand on it. Anything that stands up is depth sorted by
// the y of its ground point (see ySortDepth) so nearer things cover farther
// things. That is also how you walk "behind" a tree or rock.
//
// Solids:
// - rock footprints (circles) block characters AND bullets
// - tree trunks (circles) block characters only (bullets fly past)
// - the river blocks characters only, except on its bridges
import Phaser from 'phaser';
import {
  TREE_ORIGIN_Y,
  TREE_TRUNK_RADIUS,
  TREE_CANOPY_HALF_W,
  TREE_CANOPY_TOP,
  ROCK_ORIGIN_Y,
  ROCK_FOOT_RADIUS,
  ROCK_FOOT_SPREAD,
} from '../textures.js';
import { DEPTH, ySortDepth } from './depth.js';
import { makeRiver, drawRiver } from './river.js';

export { DEPTH, ySortDepth };

const ROCK_KEYS = ['rockPurple', 'rockOrange', 'rockGrey'];
const TREE_KEYS = ['treeRed', 'treeGold', 'treePurple'];
const BUSH_KEYS = ['bushOrange', 'bushPurple'];
const FLOWER_KEYS = ['flowerWhite', 'flowerYellow', 'flowerPink'];

/**
 * Fill a width x height world with ground, river, scenery, rocks and trees.
 * @param {Phaser.Scene} scene
 * @param {number} width
 * @param {number} height
 * @param {object} [opts]
 * @param {string} [opts.seed]   same seed = same layout
 * @param {Array<{x:number,y:number,r:number}>} [opts.clear] areas kept free of solids
 * @returns {{
 *   rocks: Array<{x:number,y:number,r:number}>,     circles that block bullets and characters
 *   rockSteer: Array<{x:number,y:number,r:number}>, one big circle per rock (for steering)
 *   trunks: Array<{x:number,y:number,r:number}>,    circles that block characters only
 *   trees: Phaser.GameObjects.Image[],               for canopy fading
 *   river: object,                                   shape and bridges (see river.js)
 *   water: Phaser.GameObjects.TileSprite,            scrolled to make it flow
 *   grass: Phaser.GameObjects.Image[],               swayed by the ambience
 *   lilyPads: Phaser.GameObjects.Image[],            bobbed by the ambience
 * }}
 */
export function buildWorld(scene, width, height, opts = {}) {
  const rng = new Phaser.Math.RandomDataGenerator([opts.seed || 'rotshot']);
  const clear = opts.clear || [];
  const area = (width * height) / 1_000_000; // in "million pixels"

  scene.add.tileSprite(0, 0, width, height, 'ground').setOrigin(0, 0).setDepth(DEPTH.GROUND);

  // The river comes first so nothing else is placed in the water
  const river = makeRiver(width, height, rng);
  const water = drawRiver(scene, river);
  const dry = (x, y, margin) => !river.isWater(x, y, margin);

  // Grass tufts in small clumps. Origin at the bottom so they sway from the root.
  const grass = [];
  const clumps = Math.round(70 * area);
  for (let i = 0; i < clumps; i++) {
    const cx = rng.between(20, width - 20);
    const cy = rng.between(20, height - 20);
    const n = rng.between(1, 4);
    for (let j = 0; j < n; j++) {
      const x = cx + rng.between(-24, 24);
      const y = cy + rng.between(-16, 16);
      if (!dry(x, y, 22)) continue;
      const tuft = scene.add
        .image(x, y, 'grass')
        .setOrigin(0.5, 1)
        .setDepth(DEPTH.GRASS)
        .setScale(rng.realInRange(0.8, 1.3))
        .setFlipX(rng.frac() < 0.5);
      tuft.swayPhase = x * 0.013 + y * 0.007;
      grass.push(tuft);
    }
  }

  // Flowers in little patches, leaf piles and a few mushrooms
  const flowerPatches = Math.round(22 * area);
  for (let i = 0; i < flowerPatches; i++) {
    const cx = rng.between(30, width - 30);
    const cy = rng.between(30, height - 30);
    const key = rng.pick(FLOWER_KEYS);
    for (let j = rng.between(3, 7); j > 0; j--) {
      const x = cx + rng.between(-26, 26);
      const y = cy + rng.between(-16, 16);
      if (dry(x, y, 16)) scene.add.image(x, y, key).setDepth(DEPTH.GRASS).setScale(rng.realInRange(0.8, 1.15));
    }
  }
  for (let i = Math.round(26 * area); i > 0; i--) {
    const x = rng.between(20, width - 20);
    const y = rng.between(20, height - 20);
    if (dry(x, y, 16)) {
      scene.add.image(x, y, 'leafPile').setDepth(DEPTH.GRASS).setAngle(rng.between(-25, 25)).setFlipX(rng.frac() < 0.5);
    }
  }
  for (let i = Math.round(7 * area); i > 0; i--) {
    const cx = rng.between(30, width - 30);
    const cy = rng.between(30, height - 30);
    for (let j = rng.between(1, 3); j > 0; j--) {
      const x = cx + rng.between(-14, 14);
      const y = cy + rng.between(-8, 8);
      if (dry(x, y, 14)) {
        scene.add.image(x, y, 'mushroom').setOrigin(0.5, 0.9).setScale(rng.realInRange(0.8, 1.2)).setDepth(ySortDepth(y));
      }
    }
  }

  // Reeds along both banks and lily pads on the water (away from bridges)
  for (let x = 20; x < width - 20; x += rng.between(50, 130)) {
    if (river.bridgeAt(x, -60)) continue;
    for (const bank of [-1, 1]) {
      if (rng.frac() < 0.45) continue;
      const y = bank < 0 ? river.top(x) - 3 : river.bottom(x) + 8;
      scene.add.image(x, y, 'reeds').setOrigin(0.5, 1).setScale(rng.realInRange(0.8, 1.2)).setFlipX(rng.frac() < 0.5).setDepth(ySortDepth(y));
    }
  }
  const lilyPads = [];
  for (let x = 40; x < width - 40; x += rng.between(90, 220)) {
    if (river.bridgeAt(x, -50)) continue;
    const y = river.center(x) + rng.realInRange(-0.55, 0.55) * river.half(x);
    const pad = scene.add.image(x, y, 'lilypad').setDepth(DEPTH.WATER_DETAIL).setAngle(rng.between(-30, 30));
    pad.baseY = y;
    lilyPads.push(pad);
    if (rng.frac() < 0.4) {
      const flower = scene.add.image(x - 2, y - 2, 'lilyflower').setDepth(DEPTH.WATER_DETAIL);
      flower.baseY = y - 2;
      lilyPads.push(flower);
    }
  }

  // Big things are placed with a spacing check. `placed` holds a rough
  // radius for each so they do not overlap each other, the clear areas or
  // the river.
  const placed = [];
  const fits = (x, y, r, gap) =>
    dry(x, y, r + 20) &&
    !clear.some((c) => Math.hypot(c.x - x, c.y - y) < c.r + r) &&
    !placed.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + gap);

  // Rocks: footprint is three circles in a row (a flat oval). `rockSteer`
  // holds one big circle per rock for zombie steering: steering around the
  // three small ones could trap a zombie in the notch between two of them.
  const rocks = [];
  const rockSteer = [];
  const wantedRocks = Math.round(8 * area);
  for (let n = 0, tries = 0; n < wantedRocks && tries < wantedRocks * 20; tries++) {
    const s = rng.realInRange(0.8, 1.45);
    const x = rng.between(90, width - 90);
    const y = rng.between(100, height - 60);
    const reach = (ROCK_FOOT_SPREAD + ROCK_FOOT_RADIUS) * s;
    if (!fits(x, y, reach, 80)) continue;
    scene.add
      .image(x, y, rng.pick(ROCK_KEYS))
      .setOrigin(0.5, ROCK_ORIGIN_Y)
      .setScale(s)
      .setFlipX(rng.frac() < 0.5)
      .setDepth(ySortDepth(y));
    for (const dx of [-ROCK_FOOT_SPREAD, 0, ROCK_FOOT_SPREAD]) {
      rocks.push({ x: x + dx * s, y, r: ROCK_FOOT_RADIUS * s });
    }
    rockSteer.push({ x, y, r: reach });
    placed.push({ x, y, r: reach });
    n++;
  }

  // Trees: solid trunk, canopy you can walk behind
  const trees = [];
  const trunks = [];
  const wantedTrees = Math.round(7 * area);
  for (let tries = 0; trees.length < wantedTrees && tries < wantedTrees * 20; tries++) {
    const s = rng.realInRange(0.85, 1.25);
    const x = rng.between(70, width - 70);
    const y = rng.between(170, height - 30);
    if (!fits(x, y, TREE_CANOPY_HALF_W * s * 0.8, 30)) continue;
    const tree = scene.add
      .image(x, y, rng.pick(TREE_KEYS))
      .setOrigin(0.5, TREE_ORIGIN_Y)
      .setScale(s)
      .setFlipX(rng.frac() < 0.5)
      .setDepth(ySortDepth(y));
    tree.canopyHalfW = TREE_CANOPY_HALF_W * s;
    tree.canopyTop = TREE_CANOPY_TOP * s;
    trees.push(tree);
    trunks.push({ x, y: y - 2, r: TREE_TRUNK_RADIUS * s });
    placed.push({ x, y, r: TREE_CANOPY_HALF_W * s * 0.8 });
  }

  // Bushes: decoration only, but depth sorted so they look grounded
  const bushes = Math.round(14 * area);
  for (let i = 0; i < bushes; i++) {
    const x = rng.between(30, width - 30);
    const y = rng.between(40, height - 20);
    if (!dry(x, y, 30)) continue;
    scene.add
      .image(x, y, rng.pick(BUSH_KEYS))
      .setOrigin(0.5, 0.85)
      .setScale(rng.realInRange(0.8, 1.2))
      .setFlipX(rng.frac() < 0.5)
      .setDepth(ySortDepth(y));
  }

  // A dark border so the world edge is obvious
  const border = scene.add.graphics().setDepth(DEPTH.GRASS);
  border.lineStyle(16, 0x5c3a1e, 1);
  border.strokeRect(0, 0, width, height);
  border.lineStyle(4, 0x3b2414, 1);
  border.strokeRect(8, 8, width - 16, height - 16);

  return { rocks, rockSteer, trunks, trees, river, water, grass, lilyPads, width, height };
}

/**
 * Fade a tree when someone is standing behind its canopy, so they stay
 * visible. Call every frame with the ground points to check (feet).
 */
export function updateTreeFade(trees, points) {
  for (const tree of trees) {
    const hidden = points.some(
      (p) => p.y < tree.y && p.y > tree.y - tree.canopyTop && Math.abs(p.x - tree.x) < tree.canopyHalfW
    );
    const target = hidden ? 0.45 : 1;
    tree.alpha += (target - tree.alpha) * 0.2; // smooth fade
  }
}
