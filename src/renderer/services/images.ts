import type { ImageElement } from '../../shared/types';
import { editor } from '../canvas/editor';
import type { Pt } from '../canvas/geometry';
import { base } from '../canvas/model';
import { decode } from './assets';
import { toast } from './store';

export interface ImageInput { name: string; mime: string; bytes: Uint8Array }

async function store(i: ImageInput): Promise<{ id: string; w: number; h: number } | null> {
  try {
    const img = await decode(i.bytes, i.mime);
    const size = { w: img.naturalWidth || 300, h: img.naturalHeight || 300 };
    URL.revokeObjectURL(img.src);
    const r = await window.api.assets.put(i.bytes, i.mime);
    if (!r.ok) throw new Error(r.error);
    return { id: r.value, ...size };
  } catch (e) {
    const why = e instanceof DOMException ? 'The file is damaged or not a supported image.' : e instanceof Error ? e.message : '';
    toast(`“${i.name}” could not be added. ${why}`, 'error');
    return null;
  }
}

/** Adds images centred on a board position, sized to fit comfortably in the window. */
export async function insertImages(list: ImageInput[], at?: Pt) {
  const board = editor.state.board?.id;
  const out: ImageElement[] = [];
  const v = editor.visibleRect();
  const c = at ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
  for (const i of list) {
    const s = await store(i);
    if (!s) continue;
    const k = Math.min(1, (v.w * 0.6) / s.w, (v.h * 0.6) / s.h);
    const o = out.length * (24 / editor.state.view.zoom);
    out.push({ ...base(c.x - (s.w * k) / 2 + o, c.y - (s.h * k) / 2 + o, s.w * k, s.h * k), type: 'image', assetId: s.id });
  }
  if (!out.length || editor.state.board?.id !== board) return;
  editor.set({ tool: 'select' });
  editor.add(out);
}
export async function pickImages() {
  const r = await window.api.files.pickImages(true);
  if (!r.ok) toast(r.error, 'error');
  else if (r.value.length) await insertImages(r.value);
}
/** Swaps the picture but keeps position, width and rotation. */
export async function replaceImage(id: string) {
  const r = await window.api.files.pickImages(false);
  if (!r.ok) return toast(r.error, 'error');
  if (!r.value[0]) return;
  const s = await store(r.value[0]);
  const e = editor.get(id);
  if (!s || e?.type !== 'image') return;
  const h = (e.w * s.h) / s.w;
  editor.replace(id, { ...e, assetId: s.id, y: e.y + (e.h - h) / 2, h });
}

const TYPES = /^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/;
export async function filesToImages(files: Iterable<File>): Promise<ImageInput[]> {
  const out: ImageInput[] = [];
  let other = 0;
  for (const f of files) {
    if (TYPES.test(f.type)) out.push({ name: f.name || 'Image', mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) });
    else other++;
  }
  if (other) toast('Only PNG, JPG, GIF, WebP, BMP and SVG images can be added.', 'error');
  return out;
}
