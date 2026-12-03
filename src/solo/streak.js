// Rot Streak: kills in quick succession build a streak. The streak drains
// over time (faster at higher tiers) and getting hurt takes a big bite out
// of it. Reaching a tier grants rewards for as long as the streak lasts.
import { STREAK } from '../../shared/constants.js';
import { audio } from '../audio.js';

export class RotStreak {
  /**
   * @param {object} hooks
   * @param {(tier: object) => void} hooks.onTierUp   a new tier was reached
   * @param {(count: number) => void} hooks.onEnd      a streak worth announcing ended
   */
  constructor(hooks) {
    this.hooks = hooks;
    this.count = 0;
    this.best = 0;
    this.timer = 0; // ms left before the streak ends
    this.tierIndex = -1;
  }

  /** Current tier object, or null below the first tier. */
  get tier() {
    return this.tierIndex >= 0 ? STREAK.TIERS[this.tierIndex] : null;
  }

  /** Full length of the kill window at the current tier. */
  windowMs() {
    return STREAK.WINDOW_MS - STREAK.WINDOW_SHRINK_PER_TIER_MS * (this.tierIndex + 1);
  }

  /** 0..1, how full the meter is (for the HUD). */
  fraction() {
    return this.count > 0 ? Math.max(0, this.timer / this.windowMs()) : 0;
  }

  onKill() {
    this.count++;
    this.best = Math.max(this.best, this.count);
    // Each kill plays a tick one semitone higher (capped) so a streak "climbs"
    const semitones = Math.min(this.count - 1, 15);
    audio.play('streakTick', { rate: Math.pow(2, semitones / 12) });

    const next = STREAK.TIERS[this.tierIndex + 1];
    if (next && this.count >= next.at) {
      this.tierIndex++;
      audio.play('tierUp');
      this.hooks.onTierUp(next);
    }
    this.timer = this.windowMs();
  }

  onHurt() {
    if (this.count > 0) this.timer -= this.windowMs() * STREAK.HIT_PENALTY;
  }

  update(delta) {
    if (this.count === 0) return;
    this.timer -= delta;
    if (this.timer <= 0) this.end();
  }

  end() {
    if (this.count >= STREAK.MIN_TO_ANNOUNCE) this.hooks.onEnd(this.count);
    this.count = 0;
    this.timer = 0;
    this.tierIndex = -1;
  }

  // Rewards of the current tier (neutral values without a tier)
  coinMult() {
    return this.tier ? this.tier.coinMult : 1;
  }
  fireRateMult() {
    return this.tier ? this.tier.fireRateMult : 1;
  }
  pierce() {
    return this.tier ? this.tier.pierce : 0;
  }
  explosive() {
    return this.tier ? this.tier.explosive : false;
  }
}
