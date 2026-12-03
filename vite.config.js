import { defineConfig } from 'vite';

// In development the multiplayer server runs separately on port 3000 (see
// `npm run dev`). Vite forwards its traffic there, so the game can always
// connect to the page's own address.
const proxy = {
  '/socket.io': { target: 'http://localhost:3000', ws: true },
  '/health': { target: 'http://localhost:3000' },
};

export default defineConfig({
  server: { proxy },
  preview: { proxy },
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
