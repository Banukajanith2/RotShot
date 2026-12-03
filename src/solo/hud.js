// In-game HUD for single player, drawn in Phaser and fixed to the camera.
// Layout:
//   top left:    health bar, coins, dodge cooldown, active power-ups
//   top centre:  level, zombies left, boss health bar
//   top right:   kills, Rot Streak meter
//   bottom:      special gun name and ammo
import Phaser from 'phaser';
import { DEPTH } from '../scenes/depth.js';
import { HUD_TEXT } from './effects.js';
import { POWERUPS } from './powerups.js';
import { t } from '../i18n.js';

const MAX_POWERUP_ICONS = 5;
const PAUSE_BUTTON_RIGHT = 13 + 30; // right edge of #pause-btn (see style.css)

export class Hud {
  constructor(scene) {
    this.scene = scene;
    const fix = (o) => o.setScrollFactor(0).setDepth(DEPTH.HUD);
    const text = (style, ox = 0, oy = 0) => fix(scene.add.text(0, 0, '', { ...HUD_TEXT, ...style }).setOrigin(ox, oy));

    this.g = fix(scene.add.graphics()); // all bars are drawn here every frame
    this.hpText = text({ fontSize: '16px', strokeThickness: 4 }, 0.5, 0.5);
    this.coinIcon = fix(scene.add.image(0, 0, 'coin').setScale(1.3));
    this.coinText = text({}, 0, 0.5);
    this.dodgeText = text({ fontSize: '13px', strokeThickness: 3 }, 0, 0.5);
    this.levelText = text({ fontSize: '26px', color: '#f2b33d' }, 0.5, 0);
    this.leftText = text({ fontSize: '17px' }, 0.5, 0);
    this.killsText = text({}, 1, 0);
    this.streakText = text({ fontSize: '18px' }, 1, 0);
    this.bossText = text({ fontSize: '16px', color: '#ffb0a0' }, 0.5, 0.5);
    this.weaponIcon = fix(scene.add.image(0, 0, 'gun').setScale(1.6));
    this.weaponText = text({ fontSize: '16px' }, 0, 0.5);
    this.powerIcons = [];
    for (let i = 0; i < MAX_POWERUP_ICONS; i++) {
      this.powerIcons.push(fix(scene.add.image(0, 0, 'pu_rotshot').setScale(0.9).setVisible(false)));
    }
  }

  /**
   * @param {object} s  everything the HUD shows (see SoloScene.hudState)
   */
  update(s) {
    const { g } = this;
    const w = this.scene.scale.width;
    const h = this.scene.scale.height;
    g.clear();

    // --- Health bar (top left). The DOM pause button (#pause-btn, 30x30 at
    // 13,13) sits before it on the same line, so the bar starts after it.
    const bx = 16; // left edge for the rows below the bar
    const by = 16;
    const hx = PAUSE_BUTTON_RIGHT + 9; // bar x (its 3px outline starts 6px after the button)
    const bw = 230;
    const bh = 24;
    const frac = Phaser.Math.Clamp(s.hp / s.maxHp, 0, 1);
    g.fillStyle(0x3b2414, 1).fillRoundedRect(hx - 3, by - 3, bw + 6, bh + 6, 10);
    g.fillStyle(0x6b2a1e, 1).fillRoundedRect(hx, by, bw, bh, 8);
    if (frac > 0) {
      const color = frac > 0.5 ? 0x6cc24a : frac > 0.25 ? 0xf2b33d : 0xe0482f;
      g.fillStyle(color, 1).fillRoundedRect(hx, by, Math.max(bw * frac, 16), bh, 8);
    }
    this.hpText.setPosition(hx + bw / 2, by + bh / 2).setText(`${Math.ceil(s.hp)} / ${s.maxHp}`);

    // --- Coins
    this.coinIcon.setPosition(bx + 11, by + bh + 24);
    this.coinText.setPosition(bx + 28, by + bh + 24).setText(String(s.coins));

    // --- Dodge cooldown (small bar)
    const dy = by + bh + 50;
    this.dodgeText.setPosition(bx, dy).setText(t('hud.dodge')).setColor(s.dodgeFrac >= 1 ? '#a6d84a' : '#c9b89a');
    g.fillStyle(0x3b2414, 1).fillRoundedRect(bx + 52, dy - 5, 76, 10, 4);
    g.fillStyle(s.dodgeFrac >= 1 ? 0xa6d84a : 0x8a7a5a, 1).fillRoundedRect(bx + 54, dy - 3, 72 * s.dodgeFrac, 6, 3);

    // --- Active power-ups: icon with a shrinking timer bar under it
    this.powerIcons.forEach((icon, i) => {
      const p = s.powerups[i];
      icon.setVisible(!!p);
      if (!p) return;
      const x = bx + 14 + i * 36;
      const y = dy + 30;
      icon.setTexture(POWERUPS[p.key].texture).setPosition(x, y);
      // Flash when nearly over
      icon.setAlpha(p.frac < 0.25 && Math.floor(this.scene.time.now / 150) % 2 ? 0.4 : 1);
      g.fillStyle(0x3b2414, 1).fillRect(x - 13, y + 16, 26, 5);
      g.fillStyle(0xfff3dc, 1).fillRect(x - 12, y + 17, 24 * p.frac, 3);
    });

    // --- Level, zombies left and boss bar (top centre)
    this.levelText.setPosition(w / 2, 12).setText(s.bloodMoon ? `${t('hud.level', { n: s.level })}  ${t('hud.bloodMoon')}` : t('hud.level', { n: s.level }));
    this.levelText.setColor(s.bloodMoon ? '#ff6a5a' : '#f2b33d');
    this.leftText.setPosition(w / 2, 46).setText(t('hud.left', { n: s.remaining }));
    this.bossText.setVisible(!!s.boss);
    if (s.boss) {
      const ww = Math.min(420, w - 360);
      const x = w / 2 - ww / 2;
      const y = 78;
      g.fillStyle(0x3b2414, 1).fillRoundedRect(x - 3, y - 3, ww + 6, 22, 9);
      g.fillStyle(0x4a1a12, 1).fillRoundedRect(x, y, ww, 16, 7);
      g.fillStyle(0xd23a26, 1).fillRoundedRect(x, y, Math.max(10, ww * s.boss.frac), 16, 7);
      this.bossText.setPosition(w / 2, y + 8).setText(t('hud.boss'));
    }

    // --- Kills and Rot Streak (top right)
    this.killsText.setPosition(w - 16, 16).setText(t('hud.kills', { n: s.kills }));
    const st = s.streak;
    const showStreak = st.count >= 2;
    this.streakText.setVisible(showStreak);
    if (showStreak) {
      const color = st.tier ? st.tier.color : '#fff3dc';
      this.streakText
        .setPosition(w - 16, 46)
        .setText(st.tier ? `${t('hud.streak', { n: st.count })}  ${t(`tier.${st.tier.key}`)}` : t('hud.streak', { n: st.count }))
        .setColor(color);
      const mw = 170;
      g.fillStyle(0x3b2414, 1).fillRoundedRect(w - 16 - mw, 72, mw, 10, 4);
      g.fillStyle(Phaser.Display.Color.HexStringToColor(color).color, 1).fillRoundedRect(w - 14 - mw, 74, (mw - 4) * st.frac, 6, 3);
    }

    // --- Special gun and ammo (bottom centre)
    const showWeapon = !!s.weapon;
    this.weaponIcon.setVisible(showWeapon);
    this.weaponText.setVisible(showWeapon);
    if (showWeapon) {
      const y = h - 34;
      const aw = 200;
      const x = w / 2 - aw / 2 + 30;
      this.weaponIcon.setTexture(`gun_${s.weapon.key}`).setPosition(x - 36, y);
      this.weaponText.setPosition(x, y - 12).setText(t(`gun.${s.weapon.key}`));
      g.fillStyle(0x3b2414, 1).fillRoundedRect(x - 2, y + 2, aw, 12, 5);
      g.fillStyle(0xffc95e, 1).fillRoundedRect(x, y + 4, (aw - 4) * s.weapon.frac, 8, 4);
    }
  }

  // Big centred banner ("Level 3", "Level complete!")
  banner(title, subtitle, color = '#f2b33d') {
    const scene = this.scene;
    if (this.bannerParts) this.bannerParts.forEach((o) => o.destroy());
    const cx = scene.scale.width / 2;
    const cy = scene.scale.height * 0.32;
    const big = scene.add.text(cx, cy, title, { ...HUD_TEXT, fontSize: '56px', color, strokeThickness: 9 }).setOrigin(0.5);
    const small = scene.add.text(cx, cy + 48, subtitle, { ...HUD_TEXT, fontSize: '22px' }).setOrigin(0.5);
    this.bannerParts = [big, small];
    for (const o of this.bannerParts) o.setScrollFactor(0).setDepth(DEPTH.HUD + 1);
    big.setScale(0.5);
    scene.tweens.add({ targets: big, scale: 1, duration: 350, ease: 'Back.easeOut' });
    scene.tweens.add({
      targets: this.bannerParts,
      alpha: 0,
      delay: 1500,
      duration: 450,
      onComplete: () => {
        big.destroy();
        small.destroy();
      },
    });
  }

  // Smaller popup for streak tiers and streak endings (under the banner area)
  popup(text, color) {
    const scene = this.scene;
    const t = scene.add
      .text(scene.scale.width / 2, scene.scale.height * 0.2, text, { ...HUD_TEXT, fontSize: '34px', color, strokeThickness: 7 })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH.HUD + 1)
      .setScale(0.4);
    scene.tweens.add({ targets: t, scale: 1, duration: 260, ease: 'Back.easeOut' });
    scene.tweens.add({ targets: t, alpha: 0, y: t.y - 20, delay: 1000, duration: 400, onComplete: () => t.destroy() });
  }
}
