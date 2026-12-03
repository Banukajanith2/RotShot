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
  WORLD_SIDE_MARGIN: 30, // zombies' outstretched arms reach ~40px past their feet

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
  BEST_STREAK: 'rotshot.bestStreak',
  TOP_RUNS: 'rotshot.topRuns',
};

// ---------------------------------------------------------------------------
// Rot Streak: quick kills build a streak with reward tiers
// ---------------------------------------------------------------------------
export const STREAK = {
  WINDOW_MS: 2600, // time allowed between kills to keep the streak alive
  WINDOW_SHRINK_PER_TIER_MS: 300, // the window gets shorter at each tier
  HIT_PENALTY: 0.5, // getting hurt removes this share of the full window
  MIN_TO_SHOW: 2, // the HUD meter appears from this many kills
  MIN_TO_ANNOUNCE: 5, // "Rot Streak N!" is shown when a streak this long ends
  EXPLOSIVE_RADIUS: 55, // ROT GOD explosive bullets
  EXPLOSIVE_DAMAGE_MULT: 0.6,
  TIERS: [
    { at: 5, key: 'rotten', name: 'Rotten', color: '#a6d84a', coinMult: 1.5, fireRateMult: 1, pierce: 0, explosive: false },
    { at: 12, key: 'putrid', name: 'Putrid', color: '#f2b33d', coinMult: 2, fireRateMult: 1.25, pierce: 0, explosive: false },
    { at: 25, key: 'feral', name: 'Feral', color: '#ff7a3a', coinMult: 2, fireRateMult: 1.25, pierce: 1, explosive: false },
    { at: 40, key: 'rotgod', name: 'ROT GOD', color: '#ff4a4a', coinMult: 3, fireRateMult: 1.25, pierce: 1, explosive: true },
  ],
};

// ---------------------------------------------------------------------------
// Dodge roll (Space)
// ---------------------------------------------------------------------------
export const DODGE = {
  SPEED: 560,
  DURATION_MS: 220,
  COOLDOWN_MS: 900,
  EXTRA_IFRAMES_MS: 60, // still untouchable for a moment after the roll
};

// ---------------------------------------------------------------------------
// Elite zombies (any type except bosses and golden zombies can be elite)
// ---------------------------------------------------------------------------
export const ELITE = {
  START_LEVEL: 2,
  BASE_CHANCE: 0.05,
  CHANCE_PER_LEVEL: 0.012,
  MAX_CHANCE: 0.25,
  HP_MULT: 2,
  COIN_MULT: 2,
  BLOOD_MOON_EVERY: 8, // every Nth level all zombies are elites
  BLAZING: { TRAIL_EVERY_MS: 260, FIRE_LIFE_MS: 2600, FIRE_RADIUS: 18, FIRE_DAMAGE: 4, FIRE_TICK_MS: 450 },
  FROSTY: { SLOW_MULT: 0.55, SLOW_MS: 1600 },
  SPARKY: { RADIUS: 110, DAMAGE: 12, DELAY_MS: 450 },
};

// ---------------------------------------------------------------------------
// Power-ups (dropped by elites and special zombies)
// ---------------------------------------------------------------------------
export const POWERUP = {
  LIFETIME_MS: 10000, // how long a dropped power-up waits on the ground
  BLINK_MS: 3000, // it blinks for this long before vanishing
  PICKUP_RADIUS: 28,
  DROP_CHANCE_NORMAL: 0.02, // chance for a plain zombie to drop one
  ROT_SHOT_MS: 8000, // one-hit kills
  COIN_RAIN_MS: 12000, // x2 coins and every coin is pulled to you
  OVERCLOCK_MS: 8000, // x2 fire rate
  APPLE_HEAL: 0.35, // share of max health
  LEAF_STORM_SPECIAL_DAMAGE: 0.5, // share of max HP taken from tough zombies
  LEAF_STORM_BOSS_DAMAGE: 0.15,
};

// ---------------------------------------------------------------------------
// Special zombies. HP and speed are multipliers on the level's normal values.
// ---------------------------------------------------------------------------
export const SPECIAL = {
  SPRINTER: {
    START_LEVEL: 3, CHANCE: 0.14, HP_MULT: 0.6, SPEED_MULT: 1.15, SCALE: 1.15,
    TRIGGER_DIST: 300, WINDUP_MS: 520, DASH_SPEED: 600, DASH_MS: 480, COOLDOWN_MS: 2600,
    DAMAGE_MULT: 1.5, POWERUP_CHANCE: 0.15,
  },
  BLOATER: {
    START_LEVEL: 4, CHANCE: 0.1, HP_MULT: 2.6, SPEED_MULT: 0.6, SCALE: 1.5,
    PUDDLE_RADIUS: 70, PUDDLE_MS: 6000, SLOW_MULT: 0.5, BURST_RADIUS: 70, BURST_DAMAGE: 12,
    POWERUP_CHANCE: 0.25,
  },
  DIGGER: {
    START_LEVEL: 6, CHANCE: 0.1, HP_MULT: 1, SPEED_MULT: 1.35, SCALE: 1.3,
    SURFACE_DIST: 85, POWERUP_CHANCE: 0.25,
  },
  GOLDEN: {
    START_LEVEL: 3, CHANCE_PER_LEVEL: 0.35, HP_MULT: 3, SPEED: 205, SCALE: 1.2,
    ESCAPE_MS: 12000, SPAWN_DELAY_MIN_MS: 4000, SPAWN_DELAY_MAX_MS: 12000, COINS: 12,
  },
  BRUTE: {
    EVERY: 5, HP_MULT: 28, SPEED_MULT: 0.7, SCALE: 2.3, RADIUS: 26, CONTACT_DAMAGE_MULT: 2,
    SLAM_RANGE: 140, SLAM_RADIUS: 150, SLAM_WINDUP_MS: 750, SLAM_DAMAGE: 25, SLAM_COOLDOWN_MS: 2600,
    THROW_MIN_DIST: 280, THROW_WINDUP_MS: 550, THROW_FLIGHT_MS: 900, THROW_RADIUS: 55,
    THROW_DAMAGE: 20, THROW_COOLDOWN_MS: 3800, COINS: 15,
    // Only the boss's killing blow gets a freeze frame and a screen shake
    DEATH_FREEZE_MS: 70, // about 4 frames
    DEATH_SHAKE_MS: 300,
    DEATH_SHAKE_INTENSITY: 0.012,
  },
};

// ---------------------------------------------------------------------------
// Temporary special guns (ammo based). Damage is a multiplier on gun damage.
// ---------------------------------------------------------------------------
export const SPECIAL_GUNS = {
  PICKUP_LIFETIME_MS: 15000,
  ELITE_DROP_CHANCE: 0.12,
  pumpkin: { label: 'Pumpkin Launcher', ammo: 12, fireMs: 560, damageMult: 5, radius: 85, flightSpeed: 520 },
  blower: { label: 'Leaf Blower', ammo: 100, tickMs: 100, range: 180, coneDeg: 70, damageMult: 0.45, push: 380, pushMs: 260 },
  pinecone: { label: 'Pinecone Ricochet', ammo: 45, fireMs: 170, damageMult: 1.3, bounces: 3, speed: 700 },
};

// ---------------------------------------------------------------------------
// Multiplayer (co-op against zombies). Shared by the server and the client.
// ---------------------------------------------------------------------------
export const MP = {
  SERVER_PORT: 3000,
  MAX_PLAYERS: 3,
  MIN_PLAYERS: 2, // the host needs at least this many players to start
  CODE_LENGTH: 6, // invite codes look like "ABC DEF"
  // No 0/O or 1/I, so codes are easy to read out loud and type
  CODE_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  NAME_MAX: 16,
  COLORS: 4, // number of player colours (blue, red, green, purple)
  CONNECT_TIMEOUT_MS: 75000, // a sleeping free server can take about a minute to wake
  WAKING_HINT_MS: 2500, // show "waking up the server" after this long
};

/** Turn any typed invite code into the bare 6 characters ("abc def" -> "ABCDEF"). */
export function normalizeCode(text) {
  return String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** "ABCDEF" -> "ABC DEF" for display. */
export function formatCode(code) {
  return code.length === MP.CODE_LENGTH ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

// ---------------------------------------------------------------------------
// Co-op game (host-authoritative: the host's browser runs the zombies)
// ---------------------------------------------------------------------------
export const COOP = {
  WORLD_SNAPSHOT_MS: 66, // host sends zombie positions about 15 times a second
  PLAYER_STATE_MS: 50, // every player sends their own position 20 times a second
  SMOOTHING: 14, // how fast other players and zombies glide to their latest position
  SNAP_DISTANCE: 180, // further off than this: jump straight there
  START_SPACING: 60, // players start side by side, this far apart
  // Down and revive
  REVIVE_RADIUS: 75, // revive area around a downed body (drawn on the ground; squashed to 0.7 high)
  REVIVE_MS: 5000, // stand in the area this long to revive (you can keep shooting)
  BLEED_OUT_MS: 20000, // a downed player who is not revived in time is out until the next level
  REVIVE_HP_FRACTION: 0.35, // health after being revived
  RESPAWN_HP_FRACTION: 0.5, // health for players who were out when the next level starts
  REVIVE_INVULN_MS: 1500, // safe moment after getting up
  GHOST_CAMERA_SPEED: 650, // a downed or out player looks around the map with WASD at this speed
  SHOUT_MS: 5000, // a shout (Help Me! ...) bounces over the body this long
  NEXT_LEVEL_COUNTDOWN_MS: 5000, // once everyone pressed Ready, the next level starts after this
  // Other players' sounds get quieter with distance and are silent beyond this
  HEARING_DISTANCE: 1300,
};
