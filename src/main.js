// Entry point: creates the Phaser game and registers all scenes.
import Phaser from 'phaser';
import './style.css';
import BootScene from './scenes/BootScene.js';
import MenuScene from './scenes/MenuScene.js';
import SoloScene from './scenes/SoloScene.js';
import CoopScene from './scenes/CoopScene.js';
import { setupSoundControls } from './ui.js';
import { audio } from './audio.js';

setupSoundControls();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#2a1a0e',
  // RESIZE makes the canvas always fill the browser window.
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  physics: {
    default: 'arcade',
    arcade: { debug: false },
  },
  // Right click should not open the browser menu while playing.
  disableContextMenu: true,
  // All sound goes through our own audio.js, so Phaser's audio is not needed.
  audio: { noAudio: true },
  scene: [BootScene, MenuScene, SoloScene, CoopScene],
});

// Handy for debugging in the browser console and for automated tests.
window.rotshot = { game, audio };
