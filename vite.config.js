import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    // Phaser alone is about 1.2 MB, so raise the warning limit to keep the
    // build output quiet.
    chunkSizeWarningLimit: 2000,
  },
});
