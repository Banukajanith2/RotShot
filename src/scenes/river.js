// A river that winds across the world from left to right, with wooden bridges.
//
// The river is described by a wavy centre line and a half width, both
// functions of x. Water blocks walking (but not bullets); the bridges are gaps
// in that blocking where characters can cross.
import Phaser from 'phaser';
import { DEPTH } from './depth.js';

export const BRIDGE_HALF_WALK = 36; // half the walkable width of a bridge
const BRIDGE_RAIL = 8; // rail thickness on each side of the walkway
const BRIDGE_OVERHANG = 24; // how far a bridge reaches onto each bank
const EDGE_STEP = 16; // spacing of the points that trace the banks
const BLOCK_COLUMN = 24; // width of each invisible blocking rectangle

/**
 * Work out the river's shape for a world of this size.
 * @param {number} width
 * @param {number} height
 * @param {Phaser.Math.RandomDataGenerator} rng
 */
export function makeRiver(width, height, rng) {
  const base = height * 0.3;
  const p1 = rng.realInRange(0, Math.PI * 2);
  const p2 = rng.realInRange(0, Math.PI * 2);
  const center = (x) => base + 60 * Math.sin(x * 0.0023 + p1) + 28 * Math.sin(x * 0.0061 + p2);
  const half = (x) => 50 + 8 * Math.sin(x * 0.004 + p2);
  const top = (x) => center(x) - half(x);
  const bottom = (x) => center(x) + half(x);

  const bridges = [0.18, 0.5, 0.82].map((f) => ({
    x: Math.round(width * f + rng.between(-60, 60)),
    half: BRIDGE_HALF_WALK,
  }));

  // Lowest top edge and highest bottom edge between x0 and x1
  const extent = (x0, x1) => {
    let t = Infinity;
    let b = -Infinity;
    for (let x = x0; x <= x1; x += 4) {
      t = Math.min(t, top(x));
      b = Math.max(b, bottom(x));
    }
    return { top: Math.min(t, top(x1)), bottom: Math.max(b, bottom(x1)) };
  };

  return {
    width,
    center,
    half,
    top,
    bottom,
    bridges,

    /** -1 if (x, y) is north of the river's centre line, +1 if south. */
    side(x, y) {
      return y < center(x) ? -1 : 1;
    },

    /** True if a circle at (x, y) with radius r touches the river band. */
    isWater(x, y, r = 0) {
      return Math.abs(y - center(x)) < half(x) + r;
    },

    /** Bridge whose walkway contains x (with optional padding), or undefined. */
    bridgeAt(x, pad = 0) {
      return bridges.find((b) => Math.abs(x - b.x) < b.half - pad);
    },

    /** Rectangles {x, y, w, h} (centre + size) covering the water, minus bridges. */
    blockRects() {
      const spans = bridges.map((b) => [b.x - b.half, b.x + b.half]).sort((a, b) => a[0] - b[0]);
      const rects = [];
      let x = 0;
      while (x < width) {
        let x1 = Math.min(x + BLOCK_COLUMN, width);
        const span = spans.find((s) => x < s[1] && x1 > s[0]);
        if (span) {
          if (x >= span[0]) {
            x = span[1]; // skip the walkway
            continue;
          }
          x1 = span[0]; // stop exactly at the walkway edge
        }
        const e = extent(x, x1);
        rects.push({ x: (x + x1) / 2, y: (e.top + e.bottom) / 2, w: x1 - x, h: e.bottom - e.top });
        x = x1;
      }
      return rects;
    },

    extent,
  };
}

/**
 * Draw the river: sandy banks, masked scrolling water, foam lines and bridges.
 * Returns the water tile sprite so the scene can scroll it.
 */
export function drawRiver(scene, river) {
  const { width, top, bottom, bridges } = river;
  const xs = [];
  for (let x = -EDGE_STEP; x <= width + EDGE_STEP; x += EDGE_STEP) xs.push(x);
  const edge = (fn, offset) => xs.map((x) => new Phaser.Math.Vector2(x, fn(x) + offset));
  const band = (offTop, offBottom) => [...edge(top, offTop), ...edge(bottom, offBottom).reverse()];

  // Damp sandy banks a little wider than the water
  const banks = scene.add.graphics().setDepth(DEPTH.RIVER_BANK);
  banks.fillStyle(0xc4844a, 1);
  banks.fillPoints(band(-12, 12), true);
  banks.lineStyle(3, 0x8a5a2f, 0.55);
  banks.strokePoints(edge(top, -12), false);
  banks.strokePoints(edge(bottom, 12), false);

  // Water: a tiled texture clipped to the river shape. Scrolling the tile
  // makes the water flow.
  let minY = Infinity;
  let maxY = -Infinity;
  for (const x of xs) {
    minY = Math.min(minY, top(x));
    maxY = Math.max(maxY, bottom(x));
  }
  const water = scene.add
    .tileSprite(0, minY - 4, width, maxY - minY + 8, 'water')
    .setOrigin(0, 0)
    .setDepth(DEPTH.WATER);
  const maskShape = scene.make.graphics({ x: 0, y: 0 }, false);
  maskShape.fillStyle(0xffffff, 1);
  maskShape.fillPoints(band(0, 0), true);
  water.setMask(maskShape.createGeometryMask());

  // Foam along both edges, plus a darker deep channel in the middle
  const detail = scene.add.graphics().setDepth(DEPTH.WATER_DETAIL);
  detail.lineStyle(10, 0x2f86b0, 0.35);
  detail.strokePoints(xs.map((x) => new Phaser.Math.Vector2(x, river.center(x))), false);
  detail.lineStyle(4, 0xffffff, 0.5);
  detail.strokePoints(edge(top, 2), false);
  detail.strokePoints(edge(bottom, -2), false);

  for (const b of bridges) drawBridge(scene, river, b);
  return water;
}

// A wooden plank bridge running north-south across the river.
function drawBridge(scene, river, b) {
  const x0 = b.x - b.half - BRIDGE_RAIL;
  const x1 = b.x + b.half + BRIDGE_RAIL;
  const e = river.extent(x0, x1);
  const y0 = e.top - BRIDGE_OVERHANG;
  const y1 = e.bottom + BRIDGE_OVERHANG;
  const g = scene.add.graphics().setDepth(DEPTH.BRIDGE);

  // Shadow on the water
  g.fillStyle(0x000000, 0.2);
  g.fillRect(x0 + 6, e.top, x1 - x0, e.bottom - e.top);

  // Planks (slightly uneven colours) with dark gaps between them
  g.fillStyle(0x3b2414, 1);
  g.fillRoundedRect(x0 + 2, y0, x1 - x0 - 4, y1 - y0, 4);
  let i = 0;
  for (let y = y0 + 2; y < y1 - 4; y += 12, i++) {
    g.fillStyle(i % 3 === 0 ? 0xa8743f : i % 3 === 1 ? 0x9a6836 : 0xb07b44, 1);
    g.fillRoundedRect(x0 + 4, y, x1 - x0 - 8, 10, 2);
    g.fillStyle(0x5a3416, 1); // nail heads
    g.fillCircle(x0 + 10, y + 5, 1.2);
    g.fillCircle(x1 - 10, y + 5, 1.2);
  }

  // Rails along both sides with posts
  for (const rx of [x0, x1 - BRIDGE_RAIL]) {
    g.fillStyle(0x3b2414, 1);
    g.fillRoundedRect(rx - 1, y0 - 4, BRIDGE_RAIL + 2, y1 - y0 + 8, 3);
    g.fillStyle(0x7a4a26, 1);
    g.fillRoundedRect(rx + 1, y0 - 2, BRIDGE_RAIL - 2, y1 - y0 + 4, 2);
    for (let y = y0; y <= y1; y += 34) {
      g.fillStyle(0x3b2414, 1);
      g.fillRoundedRect(rx - 2, y - 3, BRIDGE_RAIL + 4, 10, 2);
      g.fillStyle(0x8a5a2f, 1);
      g.fillRoundedRect(rx, y - 1, BRIDGE_RAIL, 6, 1.5);
    }
  }
}
