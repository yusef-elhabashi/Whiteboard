import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Library } from '../../src/main/storage';

let dir: string;
let lib: Library;
const reopen = async () => { lib = new Library(dir); await lib.open(); return lib; };
const content = (id: string, n: number, name = 'Board') =>
  JSON.stringify({ format: 'whiteboard-board', version: 1, id, name, createdAt: 1, updatedAt: 2, view: {}, settings: {}, elements: Array.from({ length: n }, (_, i) => ({ id: `e${i}` })) });
const file = (id: string) => path.join(dir, 'boards', `${id}.json`);
const count = async (id: string) => JSON.parse((await lib.load(id)).json).elements.length;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-'));
  await reopen();
});
afterEach(async () => {
  await lib.idle();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('library', () => {
  it('saves, lists, renames and duplicates boards across restarts', async () => {
    const id = await lib.create('First');
    await lib.save(id, content(id, 3, 'First'), 3);
    await lib.rename(id, 'لوحة ١');
    const copy = await lib.duplicate(id);
    await lib.close();
    await reopen();
    expect(lib.list().map((b) => b.name).sort()).toEqual(['لوحة ١', 'لوحة ١ (copy)'].sort());
    expect(await count(copy)).toBe(3);
    expect(lib.uncleanExit.value).toBe(false);
  });
  it('notices an unexpected shutdown', async () => {
    await reopen(); // without close()
    expect(lib.uncleanExit.value).toBe(true);
  });
  it('recovers from a damaged file with the previous save, and does not lose that copy later', async () => {
    const id = await lib.create('A');
    await lib.save(id, content(id, 2), 2);
    await lib.save(id, content(id, 5), 5);
    await fs.writeFile(file(id), '{"format":"whiteboard-board","elem');
    const r = await lib.load(id);
    expect(r.source).toBe('previous');
    expect(JSON.parse(r.json).elements).toHaveLength(2);
    expect((await lib.load(id)).source).toBe('main');
    expect(await fs.readFile(`${file(id)}.damaged`, 'utf8')).toContain('elem');
  });
  it('falls back to a snapshot and reports when nothing is left', async () => {
    const id = await lib.create('A');
    await lib.save(id, content(id, 4), 4);
    await lib.save(id, content(id, 6), 6); // snapshots the version with 4
    await fs.writeFile(file(id), 'x');
    await fs.writeFile(`${file(id)}.bak`, 'x');
    const r = await lib.load(id);
    expect(r.source).toBe('backup');
    expect(JSON.parse(r.json).elements).toHaveLength(4);
    await fs.writeFile(file(id), 'x');
    await fs.rm(`${file(id)}.bak`, { force: true });
    await fs.rm(path.join(dir, 'backups', id), { recursive: true });
    await expect(lib.load(id)).rejects.toThrow(/damaged/);
  });
  it('restores an earlier version', async () => {
    const id = await lib.create('A');
    await lib.save(id, content(id, 4), 4);
    await lib.save(id, content(id, 6), 6);
    const [b] = await lib.backups(id);
    await lib.restoreBackup(id, b.file);
    expect(await count(id)).toBe(4);
    expect((await lib.backups(id)).length).toBe(2);
  });
  it('rebuilds a lost index from the board files', async () => {
    const id = await lib.create('A');
    await lib.save(id, content(id, 1, 'Named'), 1);
    await lib.close();
    await fs.writeFile(path.join(dir, 'index.json'), 'broken');
    await reopen();
    expect(lib.list()).toMatchObject([{ id, name: 'Named', count: 1 }]);
  });
  it('uses the bin and only deletes forever from there', async () => {
    const id = await lib.create('A');
    await expect(lib.deleteForever(id)).rejects.toThrow();
    await lib.setDeleted(id, true);
    await lib.setDeleted(id, false);
    await lib.setDeleted(id, true);
    await lib.deleteForever(id);
    expect(lib.list()).toEqual([]);
    await expect(fs.access(file(id))).rejects.toThrow();
  });
  it('rejects path tricks, foreign content and newer versions', async () => {
    await expect(lib.load('../../secret')).rejects.toThrow(/Invalid/);
    expect(await lib.getAsset('../index.json')).toBeNull();
    const id = await lib.create('A');
    await expect(lib.save(id, 'garbage', 0)).rejects.toThrow();
    await expect(lib.importPortable('nope')).rejects.toThrow(/damaged/);
    await expect(lib.importPortable('{"a":1}')).rejects.toThrow(/not a Whiteboard/);
    await expect(lib.importPortable('{"format":"whiteboard-board","version":9,"elements":[]}')).rejects.toThrow(/newer/);
  });
  it('imports a portable board with its images', async () => {
    const png = Buffer.from('89504e47', 'hex');
    const json = JSON.stringify({ ...JSON.parse(content('x', 0, 'Shared')), elements: [{ id: 'i', type: 'image', assetId: 'old.png' }], assets: { 'old.png': { mime: 'image/png', data: png.toString('base64') } } });
    const id = await lib.importPortable(json);
    const el = JSON.parse((await lib.load(id)).json).elements[0];
    expect(Buffer.from((await lib.getAsset(el.assetId))!.bytes)).toEqual(png);
  });
  it('handles many quick saves in order', async () => {
    const id = await lib.create('A');
    await Promise.all(Array.from({ length: 25 }, (_, i) => lib.save(id, content(id, i + 1), i + 1)));
    expect(await count(id)).toBe(25);
  });
});
