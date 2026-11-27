import { defineConfig } from 'vite';

// The client is a self-contained webview so it can drop into a Devvit Web
// app's src/client later. Relative base keeps asset URLs working there.
export default defineConfig({
  root: 'src/client',
  base: './',
  publicDir: false,
  build: { outDir: '../../dist/client', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  // /api goes to `npm run dev:api` (the local stand-in for the Devvit server);
  // when that isn't running, the game falls back to plain local play.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:5174' } },
});
