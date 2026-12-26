// Writes "Keyboard shortcuts.md" from the same list the app uses, so the two cannot drift apart.
import { build } from 'vite';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, '.cache', 'shortcuts');
await build({ configFile: false, root, logLevel: 'error', build: { ssr: path.join(root, 'src/renderer/services/commands.ts'), outDir: out, emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'commands.mjs' } } } });
globalThis.window = { api: {}, setTimeout, addEventListener() {} };
const { COMMANDS, EXTRA_KEYS, keyLabel } = await import(pathToFileURL(path.join(out, 'commands.mjs')));
const rows = [
  ...COMMANDS.filter((c) => !c.label.startsWith('Nudge')).map((c) => ({ g: c.group, l: c.label, k: c.keys.map(keyLabel).join(' or ') })),
  { g: 'Arrange', l: 'Nudge (with Shift: ten times as far)', k: 'Arrow keys' },
  ...EXTRA_KEYS.map((e) => ({ g: e.group, l: e.label, k: e.keys })),
];
let md = '# Whiteboard keyboard shortcuts\n\nShortcuts follow the position of the keys, so they also work while an Arabic keyboard layout is active. Press F1 in the app to see this list.\n';
for (const g of new Set(rows.map((r) => r.g))) {
  md += `\n## ${g}\n\n| Action | Keys |\n| --- | --- |\n`;
  for (const r of rows.filter((x) => x.g === g)) md += `| ${r.l} | ${r.k.replace(/\|/g, '\\|')} |\n`;
}
await fs.writeFile(path.join(root, 'docs', 'Keyboard shortcuts.md'), md);
process.exit(0);
