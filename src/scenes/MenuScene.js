// MenuScene: a slowly drifting view of the autumn world behind the main menu.
import Phaser from 'phaser';
import { buildWorld, ySortDepth, DEPTH } from './world.js';
import { Ambience } from './nature.js';
import {
  showMainMenu, showMultiplayerMenu, showMultiplayerSettings, showAchievements,
  showSettings, showControls, isCapturingKey, showConnecting, showJoinLobby, showLobby,
} from '../ui.js';
import { settings } from '../settings.js';
import { loadTopRuns, clearRuns } from '../runs.js';
import { load, save } from '../storage.js';
import { audio } from '../audio.js';
import { net } from '../net.js';
import { t } from '../i18n.js';
import { STORAGE_KEYS, SOLO, MP, normalizeCode, formatCode } from '../../shared/constants.js';
import { CHAR_ORIGIN_X, CHAR_ORIGIN_Y, WALK_FRAMES } from '../textures.js';

const MENU_WORLD_W = 2000;
const MENU_WORLD_H = 1400;
const WALK_SPEED = 40;

export default class MenuScene extends Phaser.Scene {
  constructor() {
    super('MenuScene');
  }

  // data.view: open this menu first (e.g. 'lobby' after a co-op game);
  // data.error: message for the Multiplayer menu (e.g. "the host left")
  init(data) {
    this.startView = data?.view ?? 'main';
    this.startError = data?.error ?? '';
  }

  create() {
    // Multiplayer menu state (errors to show once, the code being typed, ...)
    this.mp = { token: 0, error: this.startError, joinCode: '', joinError: '', waking: false, connectFrom: 'multiplayer' };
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
    this.showView(this.startView);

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

    const stopNet = [
      net.on('lobby:update', () => {
        if (this.view === 'lobby') this.showView('lobby', false);
      }),
      net.on('lobby:closed', (info) => {
        if (this.view !== 'lobby') return;
        this.mp.error = t(info?.reason === 'hostLeft' ? 'err.hostLeft' : 'err.disconnected');
        this.showView('multiplayer');
      }),
      // The host pressed Start: everyone in the lobby goes into the game
      net.on('game:start', () => {
        if (this.view === 'lobby') this.scene.start('CoopScene');
      }),
    ];

    this.events.once('shutdown', () => {
      window.removeEventListener('keydown', onKey);
      stopListening();
      stopNet.forEach((stop) => stop());
    });
  }

  blocked(x, y) {
    return this.river.isWater(x, y, 16) || this.blockers.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 16);
  }

  // -------------------------------------------------------------------------
  // Menu navigation
  //   main -> multiplayer -> mpSettings
  //                       -> (mpConnecting) -> lobby
  //                       -> mpJoin -> (mpConnecting) -> lobby
  //   main -> achievements
  //   main -> settings -> controls
  // Every sub-menu has a Back button; Esc also goes back one step.
  // -------------------------------------------------------------------------
  showView(view, animate = true) {
    this.view = view;
    const go = (next) => () => this.showView(next);
    switch (view) {
      case 'multiplayer': {
        net.wake(); // a sleeping free server starts waking up right away
        const error = this.mp.error;
        this.mp.error = ''; // show each error once
        return showMultiplayerMenu({
          animate,
          lobbiesEnabled: true,
          error,
          onCreateLobby: () => this.createLobby(),
          onJoinLobby: () => {
            this.mp.joinError = '';
            this.showView('mpJoin');
          },
          onSettings: go('mpSettings'),
          onBack: go('main'),
        });
      }
      case 'mpJoin':
        return showJoinLobby({
          animate,
          code: this.mp.joinCode,
          error: this.mp.joinError,
          onInput: (code) => (this.mp.joinCode = code),
          onJoin: (code) => this.joinLobby(code),
          onBack: () => this.goBack(),
        });
      case 'mpConnecting':
        return showConnecting({ animate, waking: this.mp.waking, onBack: () => this.goBack() });
      case 'lobby':
        if (!net.lobby) return this.showView('multiplayer', animate);
        return showLobby({
          animate,
          lobby: net.lobby,
          you: net.id,
          codeText: formatCode(net.lobby.code),
          maxPlayers: MP.MAX_PLAYERS,
          minPlayers: MP.MIN_PLAYERS,
          canStart: true,
          onColor: (color) => {
            settings.set('mpColor', color);
            net.setColor(color);
          },
          onStart: async () => {
            const res = await net.startGame();
            if (!res?.ok && this.view === 'lobby') this.showView('lobby', false);
          },
          onBack: () => this.goBack(),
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
    const parent = {
      multiplayer: 'main',
      achievements: 'main',
      settings: 'main',
      controls: 'settings',
      mpSettings: 'multiplayer',
      mpJoin: 'multiplayer',
      mpConnecting: this.mp.connectFrom,
      lobby: 'multiplayer',
    };
    if (!parent[this.view]) return;
    if (this.view === 'mpConnecting') {
      this.mp.token++; // ignore the result of the request we are cancelling
      net.abortConnect();
    }
    if (this.view === 'lobby') net.leaveLobby();
    audio.play('uiClick');
    this.showView(parent[this.view]);
  }

  // -------------------------------------------------------------------------
  // Multiplayer: connect, then create or join a lobby
  // -------------------------------------------------------------------------
  playerName() {
    return load(STORAGE_KEYS.NAME, '').trim().slice(0, MP.NAME_MAX);
  }

  /**
   * Show "Connecting..." (from `from`), connect, then run `request`.
   * Returns the request's result, or null if cancelled or unreachable.
   */
  async connectThen(from, request) {
    const token = ++this.mp.token;
    this.mp.connectFrom = from;
    this.mp.waking = false;
    this.showView('mpConnecting');
    try {
      await net.connect({
        onSlow: () => {
          if (token !== this.mp.token || this.view !== 'mpConnecting') return;
          this.mp.waking = true;
          this.showView('mpConnecting', false);
        },
      });
    } catch (err) {
      if (token !== this.mp.token || err.message === 'cancelled') return null;
      if (from === 'mpJoin') this.mp.joinError = t('err.connect');
      else this.mp.error = t('err.connect');
      this.showView(from);
      return null;
    }
    if (token !== this.mp.token) return null;
    const res = await request();
    if (token !== this.mp.token || !this.scene.isActive()) {
      if (res?.ok) net.leaveLobby(); // cancelled while it was being created
      return null;
    }
    return res;
  }

  async createLobby() {
    const res = await this.connectThen('multiplayer', () => net.createLobby(this.playerName(), settings.get('mpColor')));
    if (!res) return;
    if (res.ok) return this.showView('lobby');
    this.mp.error = t('err.generic');
    this.showView('multiplayer');
  }

  async joinLobby(typed) {
    const code = normalizeCode(typed);
    if (code.length !== MP.CODE_LENGTH) {
      this.mp.joinError = t('err.badCode');
      return this.showView('mpJoin', false);
    }
    const res = await this.connectThen('mpJoin', () => net.joinLobby(code, this.playerName(), settings.get('mpColor')));
    if (!res) return;
    if (res.ok) {
      this.mp.joinCode = '';
      return this.showView('lobby');
    }
    const known = { badCode: 'err.badCode', notFound: 'err.notFound', full: 'err.full', started: 'err.started' };
    this.mp.joinError = t(known[res.error] ?? 'err.generic');
    this.showView('mpJoin');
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
