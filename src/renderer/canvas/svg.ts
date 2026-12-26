import type { BoardElement } from '../../shared/types';
import { css, type ThemeName } from './colors';
import type { Rect } from './geometry';
import { primsOf } from './primitives';
import { FONTS } from './text';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fade = (o: number) => (o < 1 ? ` opacity="${r(o)}"` : '');
const r = (v: number) => Math.round(v * 1000) / 1000;

/** Vector export. `images` maps asset ids to data URIs. */
export function toSvg(els: readonly BoardElement[], area: Rect, theme: ThemeName, background: string | null, images: Map<string, string>): string {
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r(area.x)} ${r(area.y)} ${r(area.w)} ${r(area.h)}" width="${r(area.w)}" height="${r(area.h)}">`,
  ];
  if (background) out.push(`<rect x="${r(area.x)}" y="${r(area.y)}" width="${r(area.w)}" height="${r(area.h)}" fill="${background}"/>`);
  for (const el of els) {
    const rot = el.rotation ? ` rotate(${r((el.rotation * 180) / Math.PI)} ${r(el.w / 2)} ${r(el.h / 2)})` : '';
    out.push(`<g transform="translate(${r(el.x)} ${r(el.y)})${rot}" stroke-linecap="round" stroke-linejoin="round">`);
    for (const p of primsOf(el)) {
      if (p.k === 'path') {
        const fill = p.fill ? css(p.fill, theme, background) : 'none';
        const stroke = p.stroke && p.width ? ` stroke="${css(p.stroke, theme, background)}" stroke-width="${p.width}"` : '';
        if (fill === 'none' && !stroke) continue;
        out.push(`<path d="${p.d}" fill="${fill}"${stroke}${stroke && p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : ''}${fade(p.fill === 'board' ? 1 : el.opacity * (p.alpha ?? 1))}/>`);
      } else if (p.k === 'text') {
        const t = p.p;
        out.push(`<g fill="${css(p.color, theme, background)}" font-family="${esc(FONTS[t.fontFamily].css)}" font-size="${t.fontSize}"${t.bold ? ' font-weight="700"' : ''}${t.italic ? ' font-style="italic"' : ''}${fade(el.opacity)}>`);
        for (const l of p.lines) {
          if (!l.text.trim()) continue;
          // In a right-to-left run, "start" is the right edge.
          const x = l.rtl ? l.x + l.width : l.x;
          out.push(`<text x="${r(x)}" y="${r(l.y)}"${l.rtl ? ' direction="rtl"' : ''} xml:space="preserve">${esc(l.text)}</text>`);
        }
        out.push('</g>');
      } else {
        const uri = images.get(p.assetId);
        if (uri) out.push(`<image width="${r(p.w)}" height="${r(p.h)}" preserveAspectRatio="none"${fade(el.opacity)} href="${uri}"/>`);
      }
    }
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}
