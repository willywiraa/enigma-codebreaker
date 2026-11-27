// Runs the Devvit CLI with its login token kept on D: (D:\Claude\Devvit\.devvit)
// instead of the user profile on C:. The npm scripts use it:
//   npm run login · npm run playtest · npm run upload
// Set DEVVIT_ROOT_DIR yourself to keep the token somewhere else.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = process.env.DEVVIT_ROOT_DIR || 'D:\\Claude\\Devvit';
mkdirSync(root, { recursive: true });
const cli = fileURLToPath(new URL('../node_modules/devvit/bin/devvit.js', import.meta.url));
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: 'inherit',
  // the CLI runs `npm install` itself in places (e.g. `devvit init`): keep npm's cache on D: too
  env: { ...process.env, DEVVIT_ROOT_DIR: root, npm_config_cache: process.env.npm_config_cache || 'D:\\Claude\\npm-cache' },
});
child.on('exit', (code) => process.exit(code ?? 1));
