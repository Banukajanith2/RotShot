// Teammates in the HUD: a small rounded box on the right, under Kills and the
// Rot Streak meter. One row per teammate: name in their colour and a health
// bar (with DOWN / OUT written on it). The ping sits in the bottom left.
import Phaser from 'phaser';
import { DEPTH } from '../scenes/depth.js';
import { HUD_TEXT } from '../solo/effects.js';
import { MP_COLORS, playerLabel } from '../ui.js';
import { t } from '../i18n.js';

const TOP = 94; // below the Rot Streak meter (see Hud: it ends at y = 82)
const RIGHT = 16; // same right margin as Kills
const PAD = 9;
const ROW = 24;
const BAR_W = 90;
const BAR_H = 10;
const GAP = 10; // between the name and the bar
const MAX_ROWS = 2;

export class TeamHud {
  constructor(scene) {
    this.scene = scene;
    const fix = (o) => o.setScrollFactor(0).setDepth(DEPTH.HUD);
    this.g = fix(scene.add.graphics());
    this.names = [];
    this.tags = [];
    for (let i = 0; i < MAX_ROWS; i++) {
      this.names.push(fix(scene.add.text(0, 0, '', { ...HUD_TEXT, fontSize: '14px', strokeThickness: 4 }).setOrigin(0, 0.5)));
      this.tags.push(fix(scene.add.text(0, 0, '', { ...HUD_TEXT, fontSize: '10px', strokeThickness: 3 }).setOrigin(0.5, 0.5)));
    }
    this.ping = fix(scene.add.text(16, 0, '', { ...HUD_TEXT, fontSize: '13px', strokeThickness: 3, color: '#fff3dc' }).setOrigin(0, 1));
  }

  /**
   * @param {Array<{info:object, hp:number, maxHp:number, life:string}>} mates
   * @param {number|null} ping  round trip in ms (null = hidden)
   */
  update(mates, ping) {
    const { g } = this;
    g.clear();
    const rows = mates.slice(0, MAX_ROWS);
    this.names.forEach((n, i) => n.setVisible(i < rows.length));
    this.tags.forEach((tag, i) => tag.setVisible(i < rows.length && rows[i].life !== 'alive'));

    if (rows.length) {
      // Size the box to the longest name so the bars line up on the right
      rows.forEach((m, i) => this.names[i].setText(playerLabel(m.info)).setColor(MP_COLORS[m.info.color]?.css ?? '#fff3dc'));
      const nameW = Math.max(...rows.map((_, i) => this.names[i].width));
      const boxW = PAD * 2 + nameW + GAP + BAR_W;
      const boxH = PAD * 2 + rows.length * ROW - 6;
      const x = this.scene.scale.width - RIGHT - boxW;
      g.fillStyle(0x2b1a0e, 0.55).fillRoundedRect(x, TOP, boxW, boxH, 10);
      g.lineStyle(2, 0xfff3dc, 0.35).strokeRoundedRect(x, TOP, boxW, boxH, 10);

      rows.forEach((m, i) => {
        const y = TOP + PAD + i * ROW + (ROW - 6) / 2;
        this.names[i].setPosition(x + PAD, y);
        const bx = x + boxW - PAD - BAR_W;
        const frac = m.life === 'alive' ? Phaser.Math.Clamp(m.hp / m.maxHp, 0, 1) : 0;
        g.fillStyle(0x3b2414, 1).fillRoundedRect(bx - 2, y - BAR_H / 2 - 2, BAR_W + 4, BAR_H + 4, 5);
        g.fillStyle(0x6b2a1e, 1).fillRoundedRect(bx, y - BAR_H / 2, BAR_W, BAR_H, 4);
        if (frac > 0) {
          const c = frac > 0.5 ? 0x6cc24a : frac > 0.25 ? 0xf2b33d : 0xe0482f;
          g.fillStyle(c, 1).fillRoundedRect(bx, y - BAR_H / 2, Math.max(8, BAR_W * frac), BAR_H, 4);
        }
        // DOWN / OUT written on the empty bar
        this.tags[i]
          .setPosition(bx + BAR_W / 2, y)
          .setText(m.life === 'down' ? t('coop.downTag') : t('coop.outTag'))
          .setColor(m.life === 'down' ? '#ffb0a0' : '#c9b89a');
      });
    }

    this.ping.setVisible(ping !== null);
    if (ping !== null) this.ping.setPosition(16, this.scene.scale.height - 14).setText(t('hud.ping', { n: ping }));
  }
}
