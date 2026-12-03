import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the built game works from any folder. GitHub
  // Pages serves it from /RotShot/ (https://banukajanith2.github.io/RotShot/).
  base: './',
  build: {
    outDir: 'dist',
    // Phaser alone is about 1.2 MB, so raise the warning limit to keep the
    // build output quiet.
    chunkSizeWarningLimit: 2000,
  },
});
