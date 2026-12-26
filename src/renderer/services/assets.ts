import type { ImageSource } from '../canvas/painter';

interface Entry { img: HTMLImageElement; ready: boolean; failed: boolean; done: Promise<void>; small: HTMLCanvasElement | null }

const SMALL = 1024;

/** Loads board images from disk once and keeps them decoded while a board is open. */
class Assets implements ImageSource {
  private map = new Map<string, Entry>();
  onLoad: () => void = () => {};

  image(id: string, px: number): CanvasImageSource | null {
    const e = this.entry(id);
    if (!e.ready) return null;
    const { naturalWidth: w, naturalHeight: h } = e.img;
    // Large photos shown small are drawn from a reduced copy, which is far cheaper.
    if (w > SMALL * 1.5 && px < SMALL * 0.9) {
      if (!e.small) {
        e.small = document.createElement('canvas');
        e.small.width = SMALL;
        e.small.height = Math.max(1, Math.round((h * SMALL) / w));
        const c = e.small.getContext('2d')!;
        c.imageSmoothingQuality = 'high';
        c.drawImage(e.img, 0, 0, e.small.width, e.small.height);
      }
      return e.small;
    }
    return e.img;
  }

  private entry(id: string): Entry {
    let e = this.map.get(id);
    if (!e) {
      e = { img: new Image(), ready: false, failed: false, done: Promise.resolve(), small: null };
      this.map.set(id, e);
      const it = e;
      it.done = window.api.assets.get(id).then(async (a) => {
        if (!a) throw new Error('missing');
        it.img = await decode(a.bytes, a.mime);
        it.ready = true;
      }).catch(() => { it.failed = true; }).then(() => this.onLoad());
    }
    return e;
  }
  /** Waits until all given images are available; returns how many are missing. */
  async ready(ids: Iterable<string>): Promise<number> {
    const list = [...new Set(ids)].map((id) => this.entry(id));
    await Promise.all(list.map((e) => e.done));
    return list.filter((e) => e.failed).length;
  }
  clear() {
    for (const e of this.map.values()) if (e.img.src) URL.revokeObjectURL(e.img.src);
    this.map.clear();
  }
}
export const assets = new Assets();

export async function decode(bytes: Uint8Array, mime: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  await img.decode();
  return img;
}

export async function toBase64(bytes: Uint8Array): Promise<string> {
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => no(r.error);
    r.readAsDataURL(new Blob([bytes as BlobPart]));
  });
  return url.slice(url.indexOf(',') + 1);
}
