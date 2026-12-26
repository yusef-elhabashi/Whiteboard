import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type {
  AppSettings,
  BackupInfo,
  BoardMeta,
  LoadResult,
  PortableBoard,
} from '../shared/types';

const BACKUP_INTERVAL = 5 * 60 * 1000;
const MAX_BACKUPS = 12;
const ID_RE = /^[a-zA-Z0-9-]{8,64}$/;
const ASSET_RE = /^[a-f0-9]{40}\.(png|jpg|gif|webp|bmp|svg)$/;

export const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
};
export const EXT_MIME: Record<string, string> = {
  ...Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m])),
  jpeg: 'image/jpeg',
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  wheel: 'pan',
  lastBoardId: null,
  tools: {},
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Windows virus scanners and indexers briefly lock files; retry before giving up. */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) throw e;
      await sleep(25 * 2 ** i);
    }
  }
}

/** Write to a temp file, flush it to disk, then swap it in. A crash leaves the old or new file, never half of one. */
export async function atomicWrite(file: string, data: string | Uint8Array): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    const h = await fs.open(tmp, 'w');
    try {
      await h.writeFile(data);
      await h.sync();
    } finally {
      await h.close();
    }
    await withRetry(() => fs.rename(tmp, file));
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

const exists = (f: string) =>
  fs.access(f).then(
    () => true,
    () => false,
  );

export function parseBoard(json: string): PortableBoard {
  const doc = JSON.parse(json);
  if (!doc || typeof doc !== 'object' || doc.format !== 'whiteboard-board' || !Array.isArray(doc.elements)) {
    throw new Error('This is not a Whiteboard board file.');
  }
  if (typeof doc.version !== 'number' || doc.version > 1) {
    throw new Error('This board was made with a newer version of Whiteboard.');
  }
  return doc;
}

/** Reads the name from the header without parsing the whole board. */
function nameOf(json: string): string | null {
  const m = /"name":("(?:[^"\\]|\\.)*")/.exec(json.slice(0, 4000));
  return m && JSON.parse(m[1]);
}

/** File-based library of boards. Every board is its own JSON file; images are stored once, by content hash. */
export class Library {
  private index: Record<string, BoardMeta> = {};
  private settings: AppSettings = { ...DEFAULT_SETTINGS };
  private queues = new Map<string, Promise<unknown>>();
  readonly uncleanExit: { value: boolean } = { value: false };

  constructor(private root: string) {}

  private p = (...s: string[]) => path.join(this.root, ...s);
  private boardFile(id: string) {
    if (!ID_RE.test(id)) throw new Error('Invalid board id.');
    return this.p('boards', `${id}.json`);
  }

  /** Runs jobs with the same key one after another. */
  private queue<T>(key: string, job: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(job);
    this.queues.set(key, next);
    void next
      .catch(() => {})
      .finally(() => {
        if (this.queues.get(key) === next) this.queues.delete(key);
      });
    return next;
  }

  async idle(): Promise<void> {
    while (this.queues.size) await Promise.allSettled([...this.queues.values()]);
  }

  async open(): Promise<void> {
    for (const d of ['boards', 'backups', 'thumbs', 'assets']) await fs.mkdir(this.p(d), { recursive: true });
    this.uncleanExit.value = await exists(this.p('session.lock'));
    await fs.writeFile(this.p('session.lock'), String(Date.now()));
    try {
      const s = JSON.parse(await fs.readFile(this.p('settings.json'), 'utf8'));
      if (s && typeof s === 'object') this.settings = { ...DEFAULT_SETTINGS, ...s };
    } catch {
      /* first run or unreadable settings: defaults are fine */
    }
    await this.loadIndex();
  }

  async close(): Promise<void> {
    await this.idle();
    await fs.rm(this.p('session.lock'), { force: true });
  }

  private async loadIndex(): Promise<void> {
    let stored: Record<string, BoardMeta> = {};
    try {
      const raw = JSON.parse(await fs.readFile(this.p('index.json'), 'utf8'));
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) stored = raw;
    } catch {
      /* rebuilt below from the board files */
    }
    const files = await fs.readdir(this.p('boards'));
    const ids = new Set(
      files
        .filter((f) => /\.json(\.bak)?$/.test(f))
        .map((f) => f.replace(/\.json(\.bak)?$/, ''))
        .filter((id) => ID_RE.test(id)),
    );
    for (const f of files) if (f.endsWith('.tmp')) await fs.rm(this.p('boards', f), { force: true }).catch(() => {});
    let changed = false;
    for (const id of ids) {
      const m = stored[id];
      if (m && typeof m.name === 'string' && typeof m.updatedAt === 'number') {
        this.index[id] = {
          id,
          name: m.name,
          createdAt: Number(m.createdAt) || m.updatedAt,
          updatedAt: m.updatedAt,
          openedAt: Number(m.openedAt) || m.updatedAt,
          deletedAt: typeof m.deletedAt === 'number' ? m.deletedAt : null,
          count: Number(m.count) || 0,
        };
        continue;
      }
      changed = true;
      const now = Date.now();
      try {
        const doc = parseBoard((await this.load(id)).json);
        this.index[id] = {
          id,
          name: String(doc.name || 'Recovered board'),
          createdAt: doc.createdAt || now,
          updatedAt: doc.updatedAt || now,
          openedAt: doc.updatedAt || now,
          deletedAt: null,
          count: doc.elements.length,
        };
      } catch {
        this.index[id] = {
          id, name: 'Damaged board', createdAt: now, updatedAt: now, openedAt: now, deletedAt: null, count: 0,
        };
      }
    }
    if (changed) await this.saveIndex();
  }

  private saveIndex() {
    return this.queue('index', () => atomicWrite(this.p('index.json'), JSON.stringify(this.index, null, 1)));
  }

  getSettings(): AppSettings {
    return this.settings;
  }

  setSettings(patch: Partial<AppSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    return this.queue('settings', () =>
      atomicWrite(this.p('settings.json'), JSON.stringify(this.settings, null, 1)),
    );
  }

  list(): BoardMeta[] {
    return Object.values(this.index);
  }

  private meta(id: string): BoardMeta {
    const m = this.index[id];
    if (!m) throw new Error('This board no longer exists.');
    return m;
  }

  private async write(doc: Omit<PortableBoard, 'assets'>, openedAt: number): Promise<void> {
    await this.queue(doc.id, () => atomicWrite(this.boardFile(doc.id), JSON.stringify(doc)));
    this.index[doc.id] = {
      id: doc.id,
      name: doc.name,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      openedAt,
      deletedAt: null,
      count: doc.elements.length,
    };
    await this.saveIndex();
  }

  async create(name: string): Promise<string> {
    const now = Date.now();
    const id = randomUUID();
    await this.write(
      {
        format: 'whiteboard-board',
        version: 1,
        id,
        name,
        createdAt: now,
        updatedAt: now,
        view: { x: 0, y: 0, zoom: 1 },
        settings: { grid: 'dots', gridSize: 20, snapToGrid: false, guides: true },
        elements: [],
      },
      now,
    );
    return id;
  }

  /** Reads a board, falling back to the previous save and then the newest snapshot if the file is damaged. */
  async load(id: string): Promise<LoadResult> {
    const file = this.boardFile(id);
    const tryRead = async (f: string) => {
      const json = await fs.readFile(f, 'utf8');
      parseBoard(json);
      return json;
    };
    let firstError: unknown;
    const finish = async (json: string, source: LoadResult['source']): Promise<LoadResult> => {
      if (this.index[id]) {
        this.index[id].openedAt = Date.now();
        await this.saveIndex();
      }
      return { json, source };
    };
    try {
      return await finish(await tryRead(file), 'main');
    } catch (e) {
      firstError = e;
    }
    // Keep the unreadable file so nothing is destroyed by the next save.
    if (await exists(file)) await fs.copyFile(file, `${file}.damaged`).catch(() => {});
    const heal = async (json: string, source: LoadResult['source']) => {
      // Put the good copy back in place so the next save cannot overwrite it with the damaged one.
      await this.queue(id, () => atomicWrite(file, json));
      return finish(json, source);
    };
    try {
      return await heal(await tryRead(`${file}.bak`), 'previous');
    } catch {
      /* try snapshots */
    }
    for (const b of await this.backups(id)) {
      try {
        return await heal(await tryRead(this.p('backups', id, b.file)), 'backup');
      } catch {
        /* try the next one */
      }
    }
    throw firstError instanceof Error && !(firstError instanceof SyntaxError)
      ? firstError
      : new Error('The board file is damaged and no backup could be read.');
  }

  async save(id: string, json: string, count: number, updatedAt = Date.now()): Promise<void> {
    const file = this.boardFile(id);
    const meta = this.meta(id);
    if (!json.startsWith('{"format":"whiteboard-board"')) throw new Error('Refusing to save invalid content.');
    await this.queue(id, async () => {
      await this.snapshot(id, file);
      if (await exists(file)) await withRetry(() => fs.copyFile(file, `${file}.bak`));
      await atomicWrite(file, json);
    });
    meta.updatedAt = updatedAt;
    meta.count = count;
    meta.name = nameOf(json) ?? meta.name;
    await this.saveIndex();
  }

  /** Copies the current file into backups/ at most once every few minutes. */
  private async snapshot(id: string, file: string, force = false): Promise<void> {
    const list = await this.backups(id);
    if (!force && list.length && Date.now() - list[0].savedAt < BACKUP_INTERVAL) return;
    if (!(await exists(file))) return;
    const doc = await fs.readFile(file, 'utf8').catch(() => '');
    try {
      if (parseBoard(doc).elements.length === 0) return;
    } catch {
      return; // never snapshot something unreadable
    }
    await atomicWrite(this.p('backups', id, `${Date.now()}.json`), doc);
    for (const old of list.slice(MAX_BACKUPS - 1)) await fs.rm(this.p('backups', id, old.file), { force: true });
  }

  async backups(id: string): Promise<BackupInfo[]> {
    if (!ID_RE.test(id)) return [];
    const dir = this.p('backups', id);
    const files = await fs.readdir(dir).catch(() => [] as string[]);
    const out: BackupInfo[] = [];
    for (const f of files) {
      if (!/^\d+\.json$/.test(f)) continue;
      const st = await fs.stat(path.join(dir, f)).catch(() => null);
      if (st) out.push({ file: f, savedAt: parseInt(f, 10), size: st.size });
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  async restoreBackup(id: string, file: string): Promise<void> {
    if (!/^\d+\.json$/.test(file)) throw new Error('Invalid backup.');
    const doc = parseBoard(await fs.readFile(this.p('backups', id, file), 'utf8'));
    const meta = this.meta(id);
    await this.queue(id, () => this.snapshot(id, this.boardFile(id), true));
    await this.write({ ...doc, id, name: meta.name, updatedAt: Date.now() }, Date.now());
  }

  async rename(id: string, name: string): Promise<void> {
    const meta = this.meta(id);
    await this.queue(id, async () => {
      const file = this.boardFile(id);
      const doc = parseBoard(await fs.readFile(file, 'utf8'));
      doc.name = name;
      await atomicWrite(file, JSON.stringify(doc));
    });
    meta.name = name;
    await this.saveIndex();
  }

  async duplicate(id: string): Promise<string> {
    const { name } = this.meta(id);
    const doc = parseBoard((await this.load(id)).json);
    const now = Date.now();
    const copy = { ...doc, id: randomUUID(), name: `${name} (copy)`, createdAt: now, updatedAt: now };
    await this.write(copy, now);
    const thumb = await this.thumb(id);
    if (thumb) await this.saveThumb(copy.id, thumb);
    return copy.id;
  }

  async setDeleted(id: string, deleted: boolean): Promise<void> {
    this.meta(id).deletedAt = deleted ? Date.now() : null;
    await this.saveIndex();
  }

  async deleteForever(id: string): Promise<void> {
    if (this.meta(id).deletedAt === null) throw new Error('Move the board to the bin first.');
    const file = this.boardFile(id);
    await this.queue(id, async () => {
      for (const f of [file, `${file}.bak`, `${file}.damaged`, this.p('thumbs', `${id}.png`)]) {
        await fs.rm(f, { force: true });
      }
      await fs.rm(this.p('backups', id), { recursive: true, force: true });
    });
    delete this.index[id];
    await this.saveIndex();
    await this.collectAssets();
  }

  /** Removes images no board, previous save or snapshot mentions. Skipped entirely if anything is unreadable. */
  private async collectAssets(): Promise<void> {
    try {
      const used = new Set<string>();
      const scan = async (dir: string) => {
        for (const e of await fs.readdir(dir, { withFileTypes: true })) {
          const f = path.join(dir, e.name);
          if (e.isDirectory()) await scan(f);
          else for (const m of (await fs.readFile(f, 'utf8')).matchAll(/[a-f0-9]{40}\.[a-z]{3,4}/g)) used.add(m[0]);
        }
      };
      await scan(this.p('boards'));
      await scan(this.p('backups'));
      const dayAgo = Date.now() - 24 * 3600 * 1000;
      for (const f of await fs.readdir(this.p('assets'))) {
        if (used.has(f)) continue;
        const full = this.p('assets', f);
        // Recently added images may still be reachable through undo or the clipboard.
        if ((await fs.stat(full)).mtimeMs < dayAgo) await fs.rm(full, { force: true });
      }
    } catch {
      /* leaving unused images behind is harmless */
    }
  }

  async saveThumb(id: string, bytes: Uint8Array): Promise<void> {
    if (!ID_RE.test(id)) return;
    await this.queue(`thumb-${id}`, () => atomicWrite(this.p('thumbs', `${id}.png`), bytes));
  }

  async thumb(id: string): Promise<Uint8Array | null> {
    if (!ID_RE.test(id)) return null;
    return fs.readFile(this.p('thumbs', `${id}.png`)).catch(() => null);
  }

  async putAsset(bytes: Uint8Array, mime: string): Promise<string> {
    const ext = MIME_EXT[mime];
    if (!ext) throw new Error('This image format is not supported.');
    const id = `${createHash('sha1').update(bytes).digest('hex')}.${ext}`;
    const file = this.p('assets', id);
    await this.queue(`asset-${id}`, async () => {
      if (await exists(file)) await fs.utimes(file, new Date(), new Date()).catch(() => {});
      else await atomicWrite(file, bytes);
    });
    return id;
  }

  async getAsset(id: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
    if (!ASSET_RE.test(id)) return null;
    const bytes = await fs.readFile(this.p('assets', id)).catch(() => null);
    return bytes && { mime: EXT_MIME[id.split('.')[1]], bytes };
  }

  /** Adds a *.wboard file to the library as a new board. */
  async importPortable(json: string): Promise<string> {
    let doc: PortableBoard;
    try {
      doc = parseBoard(json);
    } catch (e) {
      throw e instanceof SyntaxError ? new Error('The file is damaged and cannot be read.') : e;
    }
    const remap = new Map<string, string>();
    for (const [key, a] of Object.entries(doc.assets ?? {})) {
      if (a && typeof a.data === 'string' && MIME_EXT[a.mime]) {
        remap.set(key, await this.putAsset(Buffer.from(a.data, 'base64'), a.mime));
      }
    }
    const { assets: _assets, ...rest } = doc;
    const now = Date.now();
    const id = randomUUID();
    const elements = rest.elements.map((el) =>
      el && el.type === 'image' && remap.has(el.assetId) ? { ...el, assetId: remap.get(el.assetId)! } : el,
    );
    const name = typeof rest.name === 'string' && rest.name.trim() ? rest.name : 'Imported board';
    await this.write({ ...rest, id, name, elements, createdAt: Number(rest.createdAt) || now, updatedAt: now }, now);
    return id;
  }
}
