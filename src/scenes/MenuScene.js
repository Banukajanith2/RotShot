// MenuScene: a slowly drifting view of the autumn world behind the main menu.
import Phaser from 'phaser';
import { buildWorld, ySortDepth, DEPTH } from './world.js';
import { Ambience } from './nature.js';
import {
  showMainMenu, showMultiplayerMenu, showMultiplayerSettings, showAchievements,
  showSettings, showControls, isCapturingKey,
} from '../ui.js';
import { settings } from '../settings.js';
import { loadTopRuns, clearRuns } from '../runs.js';
import { load, save } from '../storage.js';
import { audio } from '../audio.js';
import { STORAGE_KEYS, SOLO } from '../../shared/constants.js';
import { CHAR_ORIGIN_X, CHAR_ORIGIN_Y, WALK_FRAMES } from '../textures.js';

const MENU_WORLD_W = 2000;
const MENU_WORLD_H = 1400;
const WALK_SPEED = 40;

export default class MenuScene extends Phaser.Scene {
  constructor() {
    super('MenuScene');
  }

  create() {
    const world = buildWorld(this, MENU_WORLD_W, MENU_WORLD_H, { seed: 'menu' });
    this.blockers = [...world.rocks, ...world.trunks];
    this.river = world.river;
    this.ambience = new Ambience(this, world);
    this.cameras.main.setBounds(0, 0, MENU_WORLD_W, MENU_WORLD_H);
    this.time0 = this.time.now;

    // A few zombies shuffling around in the background for atmosphere
    this.walkers = [];
    for (let i = 0; i < 7; i++) {
      let x;
      let y;
      do {
        x = Phaser.Math.Between(200, MENU_WORLD_W - 200);
        y = Phaser.Math.Between(200, MENU_WORLD_H - 200);
      } while (this.blocked(x, y));
      const z = this.add.image(x, y, 'zombie_0').setOrigin(CHAR_ORIGIN_X, CHAR_ORIGIN_Y).setScale(SOLO.ZOMBIE_SCALE);
      z.shadow = this.add.image(x, y, 'shadow').setDepth(DEPTH.SHADOW).setScale(SOLO.ZOMBIE_SCALE);
      z.heading = Phaser.Math.FloatBetween(0, Math.PI * 2);
      z.wobble = Phaser.Math.FloatBetween(0, 1000);
      this.walkers.push(z);
    }

    // Starts after the first click or key press if the browser blocks autoplay
    audio.playMusic('musicMenu');
    this.showView('main');

    // Esc goes back one menu. (While Settings > Controls waits for a key, the
    // rebind handler swallows Esc first, so it only cancels the rebind.)
    const onKey = (e) => {
      if (e.code === 'Escape' && !isCapturingKey()) this.goBack();
    };
    window.addEventListener('keydown', onKey);
    // Changing the language re-draws the current menu in the new language
    const stopListening = settings.onChange((key) => {
      if (key === 'language' || key === 'keys') this.showView(this.view, false);
    });
    this.events.once('shutdown', () => {
      window.removeEventListener('keydown', onKey);
      stopListening();
    });
  }

  blocked(x, y) {
    return this.river.isWater(x, y, 16) || this.blockers.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 16);
  }

  // -------------------------------------------------------------------------
  // Menu navigation
  //   main -> multiplayer -> mpSettings
  //   main -> achievements
  //   main -> settings -> controls
  // Every sub-menu has a Back button; Esc also goes back one step.
  // -------------------------------------------------------------------------
  showView(view, animate = true) {
    this.view = view;
    const go = (next) => () => this.showView(next);
    switch (view) {
      case 'multiplayer':
        return showMultiplayerMenu({
          animate,
          lobbiesEnabled: false, // lobbies arrive in Phase 3
          onSettings: go('mpSettings'),
          onBack: go('main'),
        });
      case 'mpSettings':
        return showMultiplayerSettings({ animate, onBack: go('multiplayer') });
      case 'achievements':
        return showAchievements({ animate, runs: loadTopRuns(), onBack: go('main') });
      case 'settings':
        return showSettings({
          animate,
          onControls: go('controls'),
          onBack: go('main'),
          onReset: () => {
            save(STORAGE_KEYS.BEST_LEVEL, 0);
            save(STORAGE_KEYS.BEST_STREAK, 0);
            clearRuns();
          },
        });
      case 'controls':
        return showControls({ animate, onBack: go('settings') });
      default:
        this.view = 'main';
        return showMainMenu({
          animate,
          name: load(STORAGE_KEYS.NAME, ''),
          onNameChange: (name) => save(STORAGE_KEYS.NAME, name.slice(0, 16)),
          onSolo: () => this.scene.start('SoloScene'),
          onMultiplayer: go('multiplayer'),
          onAchievements: go('achievements'),
          onSettings: go('settings'),
        });
    }
  }

  // Where Back (and Esc) leads from each view
  goBack() {
    const parent = { multiplayer: 'main', achievements: 'main', settings: 'main', controls: 'settings', mpSettings: 'multiplayer' };
    if (parent[this.view]) {
      audio.play('uiClick');
      this.showView(parent[this.view]);
    }
  }

  update(time, delta) {
    // Drift the camera in a slow loop
    const t = (time - this.time0) / 1000;
    const cam = this.cameras.main;
    cam.centerOn(MENU_WORLD_W / 2 + Math.cos(t * 0.08) * 500, MENU_WORLD_H / 2 + Math.sin(t * 0.11) * 300);
    this.ambience.update(time, delta);

    // Zombies wander, turning now and then, and turn around at obstacles
    const dt = delta / 1000;
    for (const z of this.walkers) {
      z.heading += Phaser.Math.FloatBetween(-1.5, 1.5) * dt;
      const nx = z.x + Math.cos(z.heading) * WALK_SPEED * dt;
      const ny = z.y + Math.sin(z.heading) * WALK_SPEED * dt;
      const atEdge = nx <= 50 || nx >= MENU_WORLD_W - 50 || ny <= 80 || ny >= MENU_WORLD_H - 30;
      if (atEdge || this.blocked(nx, ny)) {
        z.heading += Math.PI; // turn around
      } else {
        z.x = nx;
        z.y = ny;
      }
      const frame = Math.floor((time + z.wobble) / (SOLO.WALK_FRAME_MS * 1.6)) % WALK_FRAMES;
      z.setTexture(`zombie_${frame}`);
      z.setFlipX(Math.cos(z.heading) < 0);
      z.rotation = Math.sin((time + z.wobble) * 0.006) * 0.08;
      z.setDepth(ySortDepth(z.y));
      z.shadow.setPosition(z.x, z.y);
    }
  }
}
