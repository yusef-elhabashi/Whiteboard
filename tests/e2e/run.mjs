// Runs the suites side by side: node tests/e2e/run.mjs [suite…]   (WB_EXE=path tests a built app)
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { root, shots } from './lib.mjs';

const dir = import.meta.dirname;
const wanted = process.argv.slice(2);
const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.suite.mjs') && (!wanted.length || wanted.some((w) => f.startsWith(w))));
// The timing suite runs on its own so the others cannot distort its numbers.
const batches = [files.filter((f) => !f.startsWith('performance')), files.filter((f) => f.startsWith('performance'))].filter((b) => b.length);
const LIMIT = 3;
const all = [];

const run = (file) => new Promise((done) => {
  let out = '', err = '';
  const p = spawn(process.execPath, [path.join(dir, file)], { cwd: root, env: process.env });
  const timer = setTimeout(() => p.kill(), 90000);
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (err += d));
  p.on('close', () => {
    clearTimeout(timer);
    try { all.push(...JSON.parse(out.trim().split('\n').at(-1))); }
    catch { all.push({ suite: file, title: 'suite finished', ok: false, ms: 0, error: (err || out || 'killed after 90 s').slice(-2000) }); }
    done();
  });
});
for (const batch of batches) {
  const q = [...batch];
  await Promise.all(Array.from({ length: LIMIT }, async () => { while (q.length) await run(q.shift()); }));
}
await fs.mkdir(shots, { recursive: true });
await fs.writeFile(path.join(shots, process.env.WB_EXE ? 'results-packaged.json' : 'results.json'), JSON.stringify(all, null, 1));
for (const r of all) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.suite}: ${r.title}${r.note ? `  [${r.note}]` : ''}${r.ok ? '' : `\n      ${r.error.replace(/\n/g, '\n      ')}`}`);
const bad = all.filter((r) => !r.ok).length;
console.log(`\n${all.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
