import type { BoardElement } from '../../shared/types';
import { css, type ThemeName } from './colors';
import { type Prim, primFont, primsOf } from './primitives';

export interface ImageSource { image(assetId: string, pixelWidth: number): CanvasImageSource | null }

export interface PaintOptions {
  theme: ThemeName;
  /** CSS colour behind the drawing, or null when exporting with transparency. */
  board: string | null;
  images: ImageSource;
  /** Device pixels per board unit; used to pick image resolution. */
  scale: number;
  /** Text of this element is hidden while it is edited in place. */
  hideTextOf?: string | null;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function paintElement(ctx: Ctx, el: BoardElement, o: PaintOptions) {
  ctx.save();
  if (el.rotation) {
    ctx.translate(el.x + el.w / 2, el.y + el.h / 2);
    ctx.rotate(el.rotation);
    ctx.translate(-el.w / 2, -el.h / 2);
  } else ctx.translate(el.x, el.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const hide = o.hideTextOf === el.id;
  for (const p of primsOf(el)) {
    if (hide && (p.k === 'text' || (p.k === 'path' && p.fill === 'board'))) continue;
    paintPrim(ctx, p, el.opacity, o);
  }
  ctx.restore();
}

function paintPrim(ctx: Ctx, p: Prim, opacity: number, o: PaintOptions) {
  // The patch behind a line's label always hides the line, even if the line is see-through.
  ctx.globalAlpha = p.k !== 'path' ? opacity : p.fill === 'board' ? 1 : opacity * (p.alpha ?? 1);
  if (p.k === 'path') {
    const path = (p.p2d ??= new Path2D(p.d));
    if (p.fill) {
      const c = css(p.fill, o.theme, o.board);
      if (c !== 'none') { ctx.fillStyle = c; ctx.fill(path); }
    }
    if (p.stroke && p.width) {
      ctx.strokeStyle = css(p.stroke, o.theme, o.board);
      ctx.lineWidth = p.width;
      ctx.setLineDash(p.dash ?? []);
      ctx.stroke(path);
    }
  } else if (p.k === 'text') {
    if (p.p.fontSize * o.scale < 1.5) return; // too small to see
    ctx.font = primFont(p.p);
    ctx.fillStyle = css(p.color, o.theme, o.board);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    for (const l of p.lines) {
      ctx.direction = l.rtl ? 'rtl' : 'ltr';
      ctx.fillText(l.text, l.x, l.y);
    }
  } else {
    const img = o.images.image(p.assetId, p.w * o.scale);
    if (img) ctx.drawImage(img, 0, 0, p.w, p.h);
    else {
      ctx.fillStyle = o.theme === 'dark' ? '#2a332f' : '#e6ebe8';
      ctx.fillRect(0, 0, p.w, p.h);
    }
  }
}
