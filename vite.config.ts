import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        // Single chunk: the whole game is well under the size where splitting helps,
        // and one request is the fastest path to interactive on a mid-tier phone.
        manualChunks: undefined,
      },
    },
  },
  server: { port: 5173 },
});
