// Builds the installer. All downloads are cached inside the project (.cache).
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const cli = path.join(path.dirname(createRequire(import.meta.url).resolve('electron-builder/package.json')), 'cli.js');
const r = spawnSync(process.execPath, [cli, '--win', '--x64', '--publish', 'never', ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_BUILDER_CACHE: path.join(root, '.cache', 'electron-builder'),
    electron_config_cache: path.join(root, '.cache', 'electron'),
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  },
});
process.exit(r.status ?? 1);
