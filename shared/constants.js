// All tunable numbers for RotShot live in this file.
// Change values here to make the game easier, harder, faster or slower.

// ---------------------------------------------------------------------------
// Single player (zombies)
// ---------------------------------------------------------------------------
export const SOLO = {
  WORLD_WIDTH: 2800,
  WORLD_HEIGHT: 2000,
  // Characters are drawn standing UP from their feet, so their feet must stay
  // this far from the top edge (and a little from the sides) to keep the
  // whole body inside the map.
  WORLD_TOP_MARGIN: 72,
  WORLD_SIDE_MARGIN: 18,

  // Player. Radii are the footprint on the ground (characters are drawn
  // standing up, so collisions happen at their feet).
  PLAYER_RADIUS: 12,
  PLAYER_BASE_SPEED: 185,
  PLAYER_BASE_HP: 100,
  GUN_BASE_DAMAGE: 10,
  FIRE_RATE_MS: 130, // time between shots while holding the mouse
  BULLET_SPEED: 760,
  BULLET_LIFETIME_MS: 900,
  BULLET_SPREAD: 0.04, // small random angle (radians) so the stream looks lively
  GUN_HEIGHT: 17, // how far above the ground the gun (and its bullets) are drawn
  WALK_FRAME_MS: 140, // how fast the 2-frame walk animation flips

  // Zombies
  ZOMBIE_RADIUS: 14,
  ZOMBIE_SCALE: 1.3, // zombies are drawn a bit bigger than the player
  ZOMBIE_HIT_COOLDOWN_MS: 700, // each zombie can only bite this often
  ZOMBIE_SEPARATION: 0.9, // how strongly zombies push away from each other (0 = blob)
  SPAWN_INTERVAL_MS: 1100, // a new batch of zombies spawns this often
  SPAWN_MARGIN: 70, // how far outside the camera view zombies appear
  SPAWN_IN_VIEW_CHANCE: 0.35, // share of zombies that rise from the ground on screen
  SPAWN_IN_VIEW_MIN_DIST: 240, // ...but never closer than this to the player
  ZOMBIE_RISE_MS: 750, // how long a zombie takes to climb out of the ground

  // Coins
  COIN_MAGNET_RADIUS: 150, // coins start flying to the player inside this distance
  COIN_MAGNET_SPEED: 480,
  COIN_PICKUP_RADIUS: 24,

  // Between levels
  LEVEL_END_HEAL_FRACTION: 0.3, // heal this share of max health when a level ends
};

// Level formulas. Each takes the level number (starting at 1).
export const LEVEL = {
  zombieCount: (level) => 6 + (level - 1) * 4,
  zombieHealth: (level) => Math.round(30 * (1 + 0.25 * (level - 1))),
  zombieSpeed: (level) => Math.min(70 + level * 4, 135),
  zombieDamage: (level) => 8 + level,
  coinValue: (level) => 2 + Math.floor(level / 2),
  maxAlive: (level) => Math.min(12 + level * 2, 40),
  spawnBatch: (level) => 1 + Math.floor(level / 3),
};

// Upgrade shop. Cost = round(baseCost * costGrowth ^ currentUpgradeLevel).
export const UPGRADES = {
  speed: { label: 'Running speed', perLevel: 14, unit: 'speed', baseCost: 20, max: 10 },
  damage: { label: 'Gun damage', perLevel: 3, unit: 'damage', baseCost: 30, max: 10 },
  health: { label: 'Max health', perLevel: 20, unit: 'max HP', baseCost: 25, max: 10 },
};
export const UPGRADE_COST_GROWTH = 1.4;

export function upgradeCost(key, currentLevel) {
  return Math.round(UPGRADES[key].baseCost * Math.pow(UPGRADE_COST_GROWTH, currentLevel));
}

// localStorage keys used by the client
export const STORAGE_KEYS = {
  BEST_LEVEL: 'rotshot.bestLevel',
  NAME: 'rotshot.name',
  MUTED: 'rotshot.muted',
};
