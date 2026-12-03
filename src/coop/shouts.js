// Shouts from downed players: "Save Me!", "Keep Going!", "Watch Out!".
//
// - A downed player sees a "..." speech bubble over their own body. Clicking
//   it opens the three shout options; picking one sends it to the team.
// - A shout is a bouncing cream bubble with a red outline over the body,
//   gone after COOP.SHOUT_MS.
// - If the body is off this screen, a pointer at the screen edge shows the
//   shout and points towards the body.
import Phaser from 'phaser';
import { DEPTH } from '../scenes/depth.js';
import { HUD_TEXT } from '../solo/effects.js';
import { t } from '../i18n.js';

export const SHOUTS = ['shout.save', 'shout.keepGoing', 'shout.watchOut'];
export const SAVE_ME = 0; // only while you can still be revived
// Each shout has its own sound (same order as SHOUTS); everyone hears it
export const SHOUT_SOUNDS = ['shoutSave', 'shoutKeepGoing', 'shoutWatchOut'];

/** Which shouts a player can use: all while down; once out, Save Me! is gone. */
export function shoutsFor(life) {
  return SHOUTS.map((_, i) => i).filter((i) => i !== SAVE_ME || life !== 'out');
}

const CREAM = 0xfff3dc;
const BROWN = 0x3b2414;
// Shouts stand out: cream with a red outline (the "..." bubble has a brown one)
export const SHOUT_LOOK = { fill: CREAM, border: 0xd23a26 };
const TEXT_STYLE = { ...HUD_TEXT, fontSize: '15px', color: '#3b2414', stroke: '#fff3dc', strokeThickness: 0 };

/** A speech bubble (rounded box with a tail pointing down) in world space. */
export class Bubble {
  constructor(scene, { depth = DEPTH.EFFECT_HIGH + 3, fixed = false } = {}) {
    this.scene = scene;
    this.c = scene.add.container(0, 0).setDepth(depth).setVisible(false);
    if (fixed) this.c.setScrollFactor(0);
    this.g = scene.add.graphics();
    this.text = scene.add.text(0, 0, '', TEXT_STYLE).setOrigin(0.5, 0.5);
    this.c.add([this.g, this.text]);
    this.w = 0;
    this.h = 28;
  }

  /**
   * Draw the bubble. `tail` = the little tail under the box; `fill` and
   * `border` are colours (cream and brown by default, SHOUT_LOOK for shouts).
   */
  draw(text, { tail = true, fill = CREAM, border = BROWN } = {}) {
    if (this.text.text !== text) this.text.setText(text);
    const w = Math.max(40, Math.ceil(this.text.width) + 22);
    const h = this.h;
    this.w = w;
    const g = this.g;
    g.clear();
    g.fillStyle(fill, 1).lineStyle(3, border, 1);
    g.fillRoundedRect(-w / 2, -h, w, h, 9).strokeRoundedRect(-w / 2, -h, w, h, 9);
    if (tail) {
      g.fillTriangle(-7, -1.5, 7, -1.5, 0, 9);
      g.lineStyle(3, border, 1).beginPath();
      g.moveTo(-7, 0).lineTo(0, 9).lineTo(7, 0).strokePath();
    }
    this.text.setPosition(0, -h / 2);
    // Keep the click area matching the box
    if (this.c.input) this.c.input.hitArea.setTo(-w / 2, -h, w, h);
    return this;
  }

  /** Make the bubble clickable. */
  clickable(onClick) {
    this.c.setInteractive(new Phaser.Geom.Rectangle(-20, -this.h, 40, this.h), Phaser.Geom.Rectangle.Contains);
    this.c.input.cursor = 'pointer';
    this.c.on('pointerdown', (pointer, x, y, event) => {
      event?.stopPropagation?.();
      onClick();
    });
    return this;
  }

  at(x, y) {
    this.c.setPosition(x, y);
    return this;
  }

  show(visible) {
    this.c.setVisible(visible);
    return this;
  }

  destroy() {
    this.c.destroy();
  }
}

/**
 * Off-screen pointer: a small bubble pinned to the screen edge with an arrow
 * pointing towards a body somewhere else on the map.
 */
export class EdgePointer {
  constructor(scene) {
    this.scene = scene;
    this.bubble = new Bubble(scene, { depth: DEPTH.HUD + 0.5, fixed: true });
    this.arrow = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH.HUD + 0.5).setVisible(false);
    this.name = scene.add
      .text(0, 0, '', { ...HUD_TEXT, fontSize: '13px', strokeThickness: 3 })
      .setOrigin(0.5, 1)
      .setScrollFactor(0)
      .setDepth(DEPTH.HUD + 0.5)
      .setVisible(false);
  }

  /**
   * Point at world position (wx, wy). Hidden when that point is on screen.
   * `bounce` = extra upward offset in pixels (the shout's bounce).
   * @returns true if shown
   */
  update(wx, wy, text, name, color, bounce = 0) {
    const cam = this.scene.cameras.main;
    const view = cam.worldView;
    const margin = 30;
    const onScreen = wx > view.x + margin && wx < view.right - margin && wy > view.y + margin && wy < view.bottom - margin;
    this.bubble.show(!onScreen);
    this.arrow.setVisible(!onScreen);
    this.name.setVisible(!onScreen);
    if (onScreen) return false;

    // Clamp the body's screen position inside the screen (below the HUD rows)
    const w = this.scene.scale.width;
    const h = this.scene.scale.height;
    const sx = wx - view.x;
    const sy = wy - view.y;
    // Stay clear of the HUD at the top and the corner buttons at the bottom
    const x = Phaser.Math.Clamp(sx, 90, w - 90);
    const y = Phaser.Math.Clamp(sy, 140, h - 110);
    const angle = Math.atan2(sy - y, sx - x);

    this.bubble.draw(text, { tail: false, ...SHOUT_LOOK }).at(x, y + 14 - bounce);
    this.name.setText(name).setColor(color).setPosition(x, y - 16 - bounce);
    // Arrow just outside the bubble, pointing at the body
    const g = this.arrow;
    g.clear();
    const r = Math.max(this.bubble.w / 2, 18) + 10;
    const ax = x + Math.cos(angle) * r;
    const ay = y + Math.sin(angle) * Math.min(r, 30);
    g.fillStyle(Phaser.Display.Color.HexStringToColor(color).color, 1).lineStyle(2, BROWN, 1);
    const p = (len, a) => ({ x: ax + Math.cos(angle + a) * len, y: ay + Math.sin(angle + a) * len });
    const tip = p(12, 0);
    const l = p(8, 2.4);
    const rr = p(8, -2.4);
    g.fillTriangle(tip.x, tip.y, l.x, l.y, rr.x, rr.y).strokeTriangle(tip.x, tip.y, l.x, l.y, rr.x, rr.y);
    return true;
  }

  hide() {
    this.bubble.show(false);
    this.arrow.setVisible(false);
    this.name.setVisible(false);
  }

  destroy() {
    this.bubble.destroy();
    this.arrow.destroy();
    this.name.destroy();
  }
}

/** The three shout options, stacked above a body; for the local downed player. */
export class ShoutMenu {
  constructor(scene, onPick) {
    this.options = SHOUTS.map((key, i) => new Bubble(scene, { depth: DEPTH.EFFECT_HIGH + 4 }).clickable(() => onPick(i)));
    this.open = false;
  }

  /**
   * Lay the options out above (x, y) = the top of the "..." bubble.
   * `allowed` = indexes of the shouts to offer (see shoutsFor).
   */
  update(x, y, allowed) {
    let row = 0;
    this.options.forEach((b, i) => {
      const show = this.open && allowed.includes(i);
      b.show(show);
      if (show) b.draw(t(SHOUTS[i]), { tail: false }).at(x, y - 8 - row++ * 34);
    });
  }

  destroy() {
    this.options.forEach((b) => b.destroy());
  }
}

export function shoutText(index) {
  return SHOUTS[index] ? t(SHOUTS[index]) : '';
}
