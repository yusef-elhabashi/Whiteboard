import type { BoardElement, PortableBoard } from '../../shared/types';
import { BOARD_BG, type ThemeName } from '../canvas/colors';
import { lineMiddle } from '../canvas/connectors';
import { editor } from '../canvas/editor';
import { boundsOf, inflate, type Rect, unionRects } from '../canvas/geometry';
import { paintElement } from '../canvas/painter';
import { headLength } from '../canvas/primitives';
import { toSvg } from '../canvas/svg';
import { layoutText } from '../canvas/text';
import { assets, toBase64 } from './assets';
import { toast } from './store';

export type PageSize = 'fit' | 'A4' | 'A3' | 'Letter';
export interface ExportOptions {
  format: 'png' | 'pdf' | 'svg' | 'wboard';
  scope: 'board' | 'selection';
  theme: ThemeName;
  background: boolean;
  scale: number;
  page: PageSize;
}
const PAGES: Record<Exclude<PageSize, 'fit'>, [number, number]> = { A4: [8.27, 11.69], A3: [11.69, 16.54], Letter: [8.5, 11] };
const MAX_SIDE = 14000;
const MAX_PIXELS = 120e6;

/** Area covered by ink, without the generous margins used for repainting. */
export function tightBounds(els: readonly BoardElement[]): Rect | null {
  return unionRects(els.flatMap((e) => {
    const b = boundsOf(e);
    if (e.type === 'stroke') return [inflate(b, e.size / 2)];
    if (e.type === 'line') {
      const out = [inflate(b, Math.max(e.strokeWidth, headLength(e.strokeWidth) / 2))];
      if (e.text) {
        const l = layoutText(e, 180), m = lineMiddle(e);
        out.push({ x: m.x - l.width / 2 - 5, y: m.y - l.height / 2, w: l.width + 10, h: l.height });
      }
      return out;
    }
    if (e.type === 'shape') {
      const out = [inflate(b, e.strokeWidth / 2)];
      if (e.text) {
        const l = layoutText(e, e.w);
        if (l.height > b.h) out.push({ x: b.x, y: b.y + (b.h - l.height) / 2, w: b.w, h: l.height });
      }
      return out;
    }
    return [e.type === 'note' ? inflate(b, 4) : b];
  }));
}

const imageIds = (els: readonly BoardElement[]) => els.flatMap((e) => (e.type === 'image' ? [e.assetId] : []));

export async function renderPng(els: readonly BoardElement[], o: { theme: ThemeName; background: boolean; scale: number }): Promise<{ png: Uint8Array; scale: number } | null> {
  const box = tightBounds(els);
  if (!box) return null;
  const area = inflate(box, 24);
  const scale = Math.min(o.scale, MAX_SIDE / area.w, MAX_SIDE / area.h, Math.sqrt(MAX_PIXELS / (area.w * area.h)));
  await assets.ready(imageIds(els));
  const c = new OffscreenCanvas(Math.max(1, Math.round(area.w * scale)), Math.max(1, Math.round(area.h * scale)));
  paint(c.getContext('2d')!, els, area, scale, o.theme, o.background);
  const blob = await c.convertToBlob({ type: 'image/png' });
  return { png: new Uint8Array(await blob.arrayBuffer()), scale };
}

function paint(ctx: OffscreenCanvasRenderingContext2D, els: readonly BoardElement[], area: Rect, scale: number, theme: ThemeName, background: boolean) {
  const board = background ? BOARD_BG[theme] : null;
  if (board) {
    ctx.fillStyle = board;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  ctx.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
  ctx.imageSmoothingQuality = 'high';
  for (const e of els) paintElement(ctx, e, { theme, board, images: assets, scale });
}

export async function renderThumb(els: readonly BoardElement[]): Promise<Uint8Array> {
  const W = 560, H = 350;
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const box = tightBounds(els);
  if (box) {
    const s = Math.min(1, (W - 40) / box.w, (H - 40) / box.h);
    const area = { x: box.x + box.w / 2 - W / 2 / s, y: box.y + box.h / 2 - H / 2 / s, w: W / s, h: H / s };
    await assets.ready(imageIds(els));
    paint(ctx, els, area, s, 'light', true);
  } else {
    ctx.fillStyle = BOARD_BG.light;
    ctx.fillRect(0, 0, W, H);
  }
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

async function dataUris(els: readonly BoardElement[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const id of new Set(imageIds(els))) {
    const a = await window.api.assets.get(id);
    if (a) out.set(id, `data:${a.mime};base64,${await toBase64(a.bytes)}`);
  }
  return out;
}

export async function buildSvg(els: readonly BoardElement[], theme: ThemeName, background: boolean): Promise<string | null> {
  const box = tightBounds(els);
  return box && toSvg(els, inflate(box, 24), theme, background ? BOARD_BG[theme] : null, await dataUris(els));
}

async function exportPdf(els: readonly BoardElement[], o: ExportOptions, name: string) {
  let area = inflate(tightBounds(els)!, 24);
  let w: number, h: number;
  if (o.page === 'fit') {
    // PDF pages may be at most 200 inches; very large boards are scaled to fit.
    const k = Math.min(1, 190 / (area.w / 96), 190 / (area.h / 96));
    w = Math.max(1, (area.w / 96) * k);
    h = Math.max(1, (area.h / 96) * k);
  } else {
    [w, h] = PAGES[o.page];
    if (area.w > area.h) [w, h] = [h, w];
    // Never enlarge beyond 100%, and centre the drawing on the page.
    const s = Math.max(1, area.w / (w * 96), area.h / (h * 96));
    const aw = w * 96 * s, ah = h * 96 * s;
    area = { x: area.x + area.w / 2 - aw / 2, y: area.y + area.h / 2 - ah / 2, w: aw, h: ah };
  }
  const bg = o.background ? BOARD_BG[o.theme] : null;
  const svg = toSvg(els, area, o.theme, bg, await dataUris(els));
  return window.api.files.savePdf({ name, svg, pageWidth: w, pageHeight: h, background: bg ?? '#ffffff' });
}

export async function portable(): Promise<string> {
  const st = editor.state;
  const assetsOut: PortableBoard['assets'] = {};
  for (const id of new Set(imageIds(st.elements))) {
    const a = await window.api.assets.get(id);
    if (a) assetsOut[id] = { mime: a.mime, data: await toBase64(a.bytes) };
  }
  const doc: PortableBoard = {
    format: 'whiteboard-board', version: 1, ...st.board!, view: st.view, settings: st.settings, elements: st.elements, assets: assetsOut,
  };
  return JSON.stringify(doc);
}

export async function runExport(o: ExportOptions): Promise<boolean> {
  const st = editor.state;
  const name = st.board!.name;
  const els = o.scope === 'selection' ? editor.inOrder() : st.elements;
  if (!els.length && o.format !== 'wboard') {
    toast('There is nothing to export yet.', 'error');
    return false;
  }
  try {
    let r;
    let note = '';
    if (o.format === 'wboard') r = await window.api.files.save({ kind: 'wboard', name, data: await portable() });
    else if (o.format === 'svg') r = await window.api.files.save({ kind: 'svg', name, data: (await buildSvg(els, o.theme, o.background))! });
    else if (o.format === 'pdf') r = await exportPdf(els, o, name);
    else {
      const p = (await renderPng(els, o))!;
      if (p.scale < o.scale * 0.99) note = ` The board is very large, so it was exported at ${Math.round(p.scale * 100)}% size.`;
      r = await window.api.files.save({ kind: 'png', name, data: p.png });
    }
    if (!r.ok) {
      toast(`Export failed. ${r.error}`, 'error');
      return false;
    }
    if (!r.value) return false; // cancelled
    const file = r.value;
    toast(`Exported ${file.split('\\').pop()}.${note}`, 'info', { label: 'Show in folder', run: () => void window.api.files.reveal(file) });
    return true;
  } catch (e) {
    toast(`Export failed. ${e instanceof Error ? e.message : e}`, 'error');
    return false;
  }
}

export async function copyAsImage() {
  const els = editor.state.selected.length ? editor.inOrder() : editor.state.elements;
  const r = await renderPng(els, { theme: editor.state.theme, background: true, scale: 2 });
  if (!r) return toast('There is nothing to copy yet.', 'error');
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([r.png as BlobPart], { type: 'image/png' }) })]);
    toast('Copied as an image.');
  } catch (e) {
    toast(`The image could not be copied. ${e instanceof Error ? e.message : e}`, 'error');
  }
}
