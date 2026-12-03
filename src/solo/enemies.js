// The zombie family: type definitions, elite variants and the special
// behaviours (sprinter dash, digger tunnelling, golden zombie fleeing and the
// Brute boss). Functions here take the SoloScene and work on its zombies.
//
// Every zombie is an Arcade image in scene.zombies with extra fields:
//   kind, def, elite, hp, maxHp, speed, damage, height, bonus (golden),
//   state + timers for specials.
import Phaser from 'phaser';
import { SOLO, LEVEL, ELITE, SPECIAL, POWERUP } from '../../shared/constants.js';
import { CHAR_ORIGIN_X, CHAR_ORIGIN_Y } from '../textures.js';
import { DEPTH, ySortDepth } from '../scenes/depth.js';
import { audio } from '../audio.js';
import { dirtBurst, ring, floatText, sparkleBurst } from './effects.js';
import { t } from '../i18n.js';

const S = SPECIAL;
const CHAR_HEIGHT = 50; // height of a character texture above the feet

export const ZOMBIE_TYPES = {
  zombie: { texture: 'zombie', scale: SOLO.ZOMBIE_SCALE, hpMult: 1, speedMult: 1, radius: SOLO.ZOMBIE_RADIUS, powerupChance: POWERUP.DROP_CHANCE_NORMAL },
  sprinter: { texture: 'sprinter', scale: S.SPRINTER.SCALE, hpMult: S.SPRINTER.HP_MULT, speedMult: S.SPRINTER.SPEED_MULT, radius: 12, powerupChance: S.SPRINTER.POWERUP_CHANCE, special: true },
  bloater: { texture: 'bloater', scale: S.BLOATER.SCALE, hpMult: S.BLOATER.HP_MULT, speedMult: S.BLOATER.SPEED_MULT, radius: 18, powerupChance: S.BLOATER.POWERUP_CHANCE, special: true },
  digger: { texture: 'digger', scale: S.DIGGER.SCALE, hpMult: S.DIGGER.HP_MULT, speedMult: S.DIGGER.SPEED_MULT, radius: SOLO.ZOMBIE_RADIUS, powerupChance: S.DIGGER.POWERUP_CHANCE, special: true },
  golden: { texture: 'golden', scale: S.GOLDEN.SCALE, hpMult: S.GOLDEN.HP_MULT, speedMult: 1, radius: 13, powerupChance: 0, special: true, bonus: true },
  brute: { texture: 'brute', scale: S.BRUTE.SCALE, hpMult: S.BRUTE.HP_MULT, speedMult: S.BRUTE.SPEED_MULT, radius: S.BRUTE.RADIUS, powerupChance: 1, special: true, boss: true },
};

// Each elite has a body tint, a glow colour, and particles it gives off
// (embers rise, frost flakes drift down, sparks jump around).
export const ELITES = {
  blazing: { label: 'Blazing', tint: 0xffd2b8, glow: 0xff5a1a, particle: 0xff8a2a, rise: -40 },
  frosty: { label: 'Frosty', tint: 0xc4e8ff, glow: 0x3aa8ff, particle: 0xffffff, rise: 18 },
  sparky: { label: 'Sparky', tint: 0xfff6c0, glow: 0xffd000, particle: 0xfff59a, rise: 0 },
};

// ---------------------------------------------------------------------------
// Choosing what to spawn
// ---------------------------------------------------------------------------
/** Pick a zombie kind for a regular spawn at this level. */
export function chooseKind(level) {
  const r = Math.random();
  let acc = 0;
  for (const [kind, cfg] of [['sprinter', S.SPRINTER], ['bloater', S.BLOATER], ['digger', S.DIGGER]]) {
    if (level < cfg.START_LEVEL) continue;
    acc += cfg.CHANCE;
    if (r < acc) return kind;
  }
  return 'zombie';
}

/** Elite variant for a new zombie, or null. */
export function rollElite(level, bloodMoon) {
  if (level < ELITE.START_LEVEL && !bloodMoon) return null;
  const chance = bloodMoon ? 1 : Math.min(ELITE.MAX_CHANCE, ELITE.BASE_CHANCE + ELITE.CHANCE_PER_LEVEL * level);
  return Math.random() < chance ? Phaser.Utils.Array.GetRandom(Object.keys(ELITES)) : null;
}

// ---------------------------------------------------------------------------
// Creating zombies
// ---------------------------------------------------------------------------
/**
 * Create a zombie of `kind` at (x, y) in scene.zombies and return it.
 * The caller decides how it appears (rise from the ground, tunnel, ...).
 */
export function createZombie(scene, kind, x, y, elite = null) {
  const def = ZOMBIE_TYPES[kind];
  const level = scene.level;
  const z = scene.zombies.create(x, y, `${def.texture}_0`);
  z.setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y).setScale(def.scale);
  scene.setCircleBody(z, def.radius);
  z.setCollideWorldBounds(true);
  z.setFlipX(scene.targetFor(z).x < x);
  z.shadow = scene.add.image(x, y, 'shadow').setDepth(DEPTH.SHADOW).setScale(def.scale);

  z.kind = kind;
  z.def = def;
  z.elite = elite;
  z.bonus = !!def.bonus;
  z.boss = !!def.boss;
  z.height = CHAR_HEIGHT * def.scale;
  z.hp = Math.round(LEVEL.zombieHealth(level) * def.hpMult * (elite ? ELITE.HP_MULT : 1));
  z.maxHp = z.hp;
  // A little speed variety stops them moving in perfect lockstep
  z.speed = LEVEL.zombieSpeed(level) * def.speedMult * Phaser.Math.FloatBetween(0.9, 1.1);
  z.damage = LEVEL.zombieDamage(level) * (z.boss ? S.BRUTE.CONTACT_DAMAGE_MULT : 1);
  z.nextBiteAt = 0;
  z.wobble = Phaser.Math.FloatBetween(0, 1000);
  z.state = 'chase';
  z.knockUntil = 0;

  if (elite) {
    // A bright coloured ring on the ground under the elite (plus a light
    // body tint). Normal blending so it shows up on light sand too.
    z.aura = scene.add
      .image(x, y, 'eliteRing')
      .setTint(ELITES[elite].glow)
      .setScale(def.scale)
      .setDepth(DEPTH.SHADOW + 0.5);
    z.nextTrailAt = 0;
    z.nextParticleAt = 0;
  }
  restoreTint(z);
  return z;
}

/** Put back the zombie's normal colouring after a hit flash. */
export function restoreTint(z) {
  if (z.elite) z.setTint(ELITES[z.elite].tint);
  else z.clearTint();
}

/** Remove a zombie and everything attached to it. */
export function destroyZombie(z) {
  z.shadow?.destroy();
  z.aura?.destroy();
  z.mound?.destroy();
  z.telegraph?.destroy();
  z.heldRock?.destroy();
  z.destroy();
}

// ---------------------------------------------------------------------------
// Per-frame behaviours. Each returns true if it already set the velocity.
// ---------------------------------------------------------------------------
export function updateSpecial(scene, z, time, delta) {
  switch (z.kind) {
    case 'sprinter':
      return updateSprinter(scene, z, time);
    case 'golden':
      return updateGolden(scene, z, time);
    case 'brute':
      return updateBrute(scene, z, time);
    default:
      return false;
  }
}

// Sprinter: crouches (telegraph), then dashes in a straight line.
function updateSprinter(scene, z, time) {
  const cfg = S.SPRINTER;
  const p = scene.targetFor(z);
  if (z.state === 'windup') {
    z.body.setVelocity(0, 0);
    if (time >= z.stateEnds) {
      const a = Math.atan2(p.y - z.y, p.x - z.x);
      z.dashVx = Math.cos(a) * cfg.DASH_SPEED;
      z.dashVy = Math.sin(a) * cfg.DASH_SPEED;
      z.state = 'dash';
      z.stateEnds = time + cfg.DASH_MS;
      z.setScale(cfg.SCALE);
      z.setFlipX(z.dashVx < 0);
    }
    return true;
  }
  if (z.state === 'dash') {
    z.body.setVelocity(z.dashVx, z.dashVy);
    const bumped = !z.body.touching.none || !z.body.blocked.none;
    if (time >= z.stateEnds || (bumped && time > z.stateEnds - cfg.DASH_MS + 80)) {
      z.state = 'chase';
      z.nextDashAt = time + cfg.COOLDOWN_MS;
    }
    return true;
  }
  const d = Math.hypot(p.x - z.x, p.y - z.y);
  const sameSide = scene.river.side(z.x, z.y) === scene.river.side(p.x, p.y);
  if (d < cfg.TRIGGER_DIST && sameSide && time >= (z.nextDashAt || 0)) {
    z.state = 'windup';
    z.stateEnds = time + cfg.WINDUP_MS;
    z.setFlipX(p.x < z.x);
    z.body.setVelocity(0, 0);
    sprintWarnFx(scene, z);
    scene.fx('sprint', { id: z.netId });
    return true;
  }
  return false;
}

/** The sprinter crouches with a "!" before dashing. */
export function sprintWarnFx(scene, z) {
  z.setScale(S.SPRINTER.SCALE * 1.12, S.SPRINTER.SCALE * 0.85); // crouch
  floatText(scene, z.x, z.y - z.height - 6, '!', '#ff5a4a', 26);
  audio.play('sprintWarn');
}

// Golden zombie: flees from the player, leaves sparkles, escapes in time.
function updateGolden(scene, z, time) {
  if (time >= z.escapeAt) {
    digAway(scene, z);
    return true;
  }
  if (time >= (z.nextSparkleAt || 0)) {
    z.nextSparkleAt = time + 140;
    const s = scene.add.image(z.x + Phaser.Math.Between(-8, 8), z.y - Phaser.Math.Between(5, 40), 'mote')
      .setTint(0xffd970).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.EFFECT_HIGH);
    scene.tweens.add({ targets: s, y: s.y - 14, alpha: 0, duration: 600, onComplete: () => s.destroy() });
  }
  return false; // movement handled by the scene using fleeTarget()
}

/** Where a fleeing golden zombie wants to go: straight away from the nearest player. */
export function fleeTarget(scene, z) {
  const p = scene.targetFor(z);
  const d = Math.hypot(z.x - p.x, z.y - p.y) || 1;
  return {
    x: Phaser.Math.Clamp(z.x + ((z.x - p.x) / d) * 200, 60, SOLO.WORLD_WIDTH - 60),
    y: Phaser.Math.Clamp(z.y + ((z.y - p.y) / d) * 200, SOLO.WORLD_TOP_MARGIN + 30, SOLO.WORLD_HEIGHT - 40),
  };
}

// The golden zombie sinks back into the ground and is gone.
export function digAway(scene, z) {
  if (z.leaving) return;
  z.leaving = true;
  z.body.enable = false;
  dirtBurst(scene, z.x, z.y, true);
  floatText(scene, z.x, z.y - z.height - 10, t('float.gotAway'), '#ffd970', 18);
  const groundY = z.y;
  const fullH = z.frame.height;
  const feetRow = CHAR_ORIGIN_Y * fullH;
  const sink = { t: 1 };
  scene.tweens.add({
    targets: sink,
    t: 0,
    duration: 600,
    ease: 'Sine.easeIn',
    onUpdate: () => {
      const h = Math.max(1, Math.round(fullH * sink.t));
      z.setCrop(0, 0, z.frame.width, h);
      z.y = groundY + Math.max(0, feetRow - h) * z.scaleY;
      z.shadow.setScale(z.def.scale * sink.t);
    },
    onComplete: () => destroyZombie(z),
  });
}

// ---------------------------------------------------------------------------
// Digger: travels underground as a moving mound, then pops up near you
// ---------------------------------------------------------------------------
export function startTunnelling(scene, z) {
  z.underground = true;
  z.body.enable = false;
  z.setVisible(false);
  z.shadow.setVisible(false);
  z.aura?.setVisible(false);
  z.mound = scene.add.image(z.x, z.y, 'dot').setTint(0x6b4220).setScale(2.6, 1.1).setDepth(DEPTH.EFFECT_LOW + 0.5);
  z.nextClodAt = 0;
}

/** Move a tunnelling digger. Returns true while it is still underground. */
export function updateTunnel(scene, z, time, delta) {
  const p = scene.targetFor(z);
  const dx = p.x - z.x;
  const dy = p.y - z.y;
  const d = Math.hypot(dx, dy) || 1;
  const step = (z.speed * delta) / 1000;
  z.x += (dx / d) * Math.min(step, d);
  z.y += (dy / d) * Math.min(step, d);
  z.mound.setPosition(z.x, z.y);
  if (time >= z.nextClodAt) {
    z.nextClodAt = time + 220;
    dirtBurst(scene, z.x, z.y, false, 3);
  }
  // Surface once close, on dry open ground
  if (d < S.DIGGER.SURFACE_DIST && !scene.hitsBlocker(z.x, z.y, z.def.radius + 4)) {
    z.underground = false;
    z.mound.destroy();
    z.mound = null;
    z.setVisible(true);
    z.shadow.setVisible(true);
    z.aura?.setVisible(true);
    scene.riseFromGround(z, 420);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Brute boss: ground slam up close, rock throw from range
// ---------------------------------------------------------------------------
function updateBrute(scene, z, time) {
  const B = S.BRUTE;
  const p = scene.targetFor(z);
  const d = Math.hypot(p.x - z.x, p.y - z.y);

  if (z.state === 'slam') {
    z.body.setVelocity(0, 0);
    // Telegraph: a red circle growing to the slam size
    drawSlamFx(z, 1 - (z.stateEnds - time) / B.SLAM_WINDUP_MS);
    if (time >= z.stateEnds) {
      slamFx(scene, z);
      // Same squashed-circle shape as the telegraph
      scene.areaDamage(z.x, z.y, B.SLAM_RADIUS, B.SLAM_RADIUS * 0.6, B.SLAM_DAMAGE);
      scene.fx('slam', { id: z.netId });
      z.state = 'chase';
      z.nextSlamAt = time + B.SLAM_COOLDOWN_MS;
    }
    return true;
  }

  if (z.state === 'throw') {
    z.body.setVelocity(0, 0);
    z.heldRock.setPosition(z.x, z.y - z.height - 12);
    if (time >= z.stateEnds) {
      z.heldRock.destroy();
      z.heldRock = null;
      z.setScale(B.SCALE);
      throwRock(scene, z);
      z.state = 'chase';
      z.nextThrowAt = time + B.THROW_COOLDOWN_MS;
    }
    return true;
  }

  if (d < B.SLAM_RANGE && time >= (z.nextSlamAt || 0)) {
    z.state = 'slam';
    z.stateEnds = time + B.SLAM_WINDUP_MS;
    startSlamFx(scene, z);
    scene.fx('slamStart', { id: z.netId });
    return true;
  }
  const onScreen = scene.canSee(z.x, z.y - 40);
  if (d > B.THROW_MIN_DIST && onScreen && time >= (z.nextThrowAt || 0)) {
    z.state = 'throw';
    z.stateEnds = time + B.THROW_WINDUP_MS;
    holdRockFx(scene, z);
    z.setFlipX(p.x < z.x);
    scene.fx('hold', { id: z.netId });
    return true;
  }
  return false;
}

// Lob a rock at where the target player is now. A red marker shows where it lands.
function throwRock(scene, z) {
  const B = S.BRUTE;
  const p = scene.targetFor(z);
  scene.fx('throw', { x: Math.round(z.x), y: Math.round(z.y), h: Math.round(z.height), tx: Math.round(p.x), ty: Math.round(p.y) });
  rockFlightFx(scene, z.x, z.y, z.height, p.x, p.y, (x, y) => scene.areaDamage(x, y, B.THROW_RADIUS, B.THROW_RADIUS * 0.6, B.THROW_DAMAGE));
}

// ---------------------------------------------------------------------------
// Brute visuals (also played by co-op guests, who only watch the host's boss)
// ---------------------------------------------------------------------------
/** The slam's warning circle starts growing (drawn by updateBrute / co-op). */
export function startSlamFx(scene, z) {
  z.telegraph?.destroy();
  z.telegraph = scene.add.graphics().setDepth(DEPTH.EFFECT_LOW + 0.5);
  z.setScale(S.BRUTE.SCALE * 0.95, S.BRUTE.SCALE * 1.08); // rear up
}

/** Draw the slam warning at progress k (0..1). */
export function drawSlamFx(z, k) {
  const B = S.BRUTE;
  z.telegraph.clear();
  z.telegraph.fillStyle(0xd23a26, 0.12 + 0.18 * k);
  z.telegraph.fillEllipse(z.x, z.y, B.SLAM_RADIUS * 2 * k, B.SLAM_RADIUS * 1.2 * k);
  z.telegraph.lineStyle(3, 0xff5a4a, 0.8);
  z.telegraph.strokeEllipse(z.x, z.y, B.SLAM_RADIUS * 2, B.SLAM_RADIUS * 1.2);
}

/** The slam lands: shock ring, dirt and sound. */
export function slamFx(scene, z) {
  const B = S.BRUTE;
  z.telegraph?.destroy();
  z.telegraph = null;
  z.setScale(B.SCALE);
  ring(scene, z.x, z.y, B.SLAM_RADIUS, 0xffe0b0, 420, 10);
  dirtBurst(scene, z.x, z.y, true, 14);
  audio.play('bossSlam');
}

/** The Brute lifts a rock over its head. */
export function holdRockFx(scene, z) {
  z.heldRock?.destroy();
  z.heldRock = scene.add.image(z.x, z.y - z.height - 12, 'rockBall').setScale(1.4).setDepth(DEPTH.EFFECT_HIGH);
}

/** A thrown rock flies from the Brute (fx, fy) to (tx, ty); onHit runs where it lands. */
export function rockFlightFx(scene, fx, fy, height, tx, ty, onHit) {
  const B = S.BRUTE;
  const marker = scene.add.graphics().setDepth(DEPTH.EFFECT_LOW + 0.5);
  marker.lineStyle(3, 0xff5a4a, 0.9).strokeEllipse(tx, ty, B.THROW_RADIUS * 2, B.THROW_RADIUS * 1.2);
  marker.fillStyle(0xd23a26, 0.18).fillEllipse(tx, ty, B.THROW_RADIUS * 2, B.THROW_RADIUS * 1.2);
  scene.lob({
    texture: 'rockBall',
    scale: 1.4,
    fromX: fx,
    fromY: fy,
    startHeight: height + 12,
    toX: tx,
    toY: ty,
    duration: B.THROW_FLIGHT_MS,
    arc: 160,
    spin: 8,
    onLand: (x, y) => {
      marker.destroy();
      ring(scene, x, y, B.THROW_RADIUS, 0xd8cbb5, 300, 6);
      dirtBurst(scene, x, y, true, 10);
      audio.play('bossSlam', { volume: 0.6, rate: 1.3 });
      onHit?.(x, y);
    },
  });
}

// ---------------------------------------------------------------------------
// Elite effects while alive
// ---------------------------------------------------------------------------
export function updateElite(scene, z, time) {
  const look = ELITES[z.elite];
  z.aura.setPosition(z.x, z.y);
  z.aura.setAlpha(0.75 + 0.25 * Math.sin(time * 0.01 + z.wobble));
  // Give off particles so elites stand out at a glance
  if (time >= z.nextParticleAt) {
    z.nextParticleAt = time + 110;
    const px = z.x + Phaser.Math.Between(-12, 12) * z.def.scale;
    const py = z.y - Phaser.Math.Between(6, Math.round(z.height));
    const m = scene.add.image(px, py, 'mote').setTint(look.particle).setBlendMode(Phaser.BlendModes.ADD)
      .setScale(Phaser.Math.FloatBetween(0.6, 1.1)).setDepth(z.depth + 0.4);
    scene.tweens.add({
      targets: m,
      x: px + (z.elite === 'sparky' ? Phaser.Math.Between(-16, 16) : Phaser.Math.Between(-4, 4)),
      y: py + look.rise + (z.elite === 'sparky' ? Phaser.Math.Between(-12, 12) : 0),
      alpha: 0,
      duration: z.elite === 'sparky' ? 220 : 650,
      onComplete: () => m.destroy(),
    });
  }
  if (z.elite === 'blazing' && time >= z.nextTrailAt) {
    z.nextTrailAt = time + ELITE.BLAZING.TRAIL_EVERY_MS;
    scene.addFire(z.x, z.y);
  }
}

// Sparky elites release a shock burst a moment after dying.
export function sparkyBurst(scene, x, y) {
  const cfg = ELITE.SPARKY;
  ring(scene, x, y, cfg.RADIUS, 0xffe040, cfg.DELAY_MS, 3);
  sparkleBurst(scene, x, y - 20, 0xfff59a, 8);
  scene.time.delayedCall(cfg.DELAY_MS, () => {
    if (scene.state === 'dead') return;
    audio.play('sparkZap');
    ring(scene, x, y, cfg.RADIUS, 0xffffff, 220, 8);
    sparkleBurst(scene, x, y - 10, 0xffe040, 16);
    scene.areaDamage(x, y, cfg.RADIUS, cfg.RADIUS * 0.6, cfg.DAMAGE);
  });
}
