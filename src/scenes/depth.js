// Depth layers shared by every scene. Anything that stands up (characters,
// trees, rocks, bushes, reeds) uses ySortDepth(y) instead, which lands between
// SORT_BASE and EFFECT_HIGH, so nearer things cover farther things.
export const DEPTH = {
  GROUND: 0,
  RIVER_BANK: 0.3,
  WATER: 0.4,
  WATER_DETAIL: 0.5, // foam, sparkles, lily pads
  BRIDGE: 0.8,
  GRASS: 1, // grass, flowers, leaf piles
  SHADE: 1.5, // drifting canopy shade
  SHADOW: 2,
  EFFECT_LOW: 3, // blood stains on the ground
  COIN: 4,
  SORT_BASE: 10,
  EFFECT_HIGH: 5000,
  AMBIENT: 5500, // falling leaves, butterflies, light motes
  TEXT: 6000,
  HUD: 10000,
};

/** Depth for something whose feet / base touch the ground at y. */
export function ySortDepth(y) {
  return DEPTH.SORT_BASE + y;
}
