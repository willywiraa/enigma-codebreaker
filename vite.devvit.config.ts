// Builds the Reddit app: the webview (src/client → dist/client) and the
// server (src/server → dist/server/index.cjs), driven by devvit.json.
// Used by `devvit playtest` / `devvit upload` (see devvit.json "scripts").
// Local play in the browser uses vite.config.ts instead: this plugin only builds.
import { devvit } from '@devvit/start/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    devvit({
      client: { build: { chunkSizeWarningLimit: 2000 } },
    }),
  ],
});
