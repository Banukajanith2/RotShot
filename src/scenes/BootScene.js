// BootScene: starts loading sounds, generates all textures, then moves on to
// the main menu.
import Phaser from 'phaser';
import { generateTextures } from '../textures.js';
import { audio } from '../audio.js';

export default class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload() {
    // Sounds load in the background; the menu does not wait for them.
    // Missing files are reported once and simply stay silent.
    audio.loadAll();
  }

  create() {
    generateTextures(this);
    this.scene.start('MenuScene');
  }
}
