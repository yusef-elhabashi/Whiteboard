import type { FontFamily, TextProps } from '../../shared/types';

export const FONTS: Record<FontFamily, { name: string; css: string }> = {
  sans: { name: 'Sans', css: '"Segoe UI", Tahoma, Arial, sans-serif' },
  serif: { name: 'Serif', css: '"Times New Roman", "Traditional Arabic", serif' },
  mono: { name: 'Mono', css: 'Consolas, "Courier New", monospace' },
  hand: { name: 'Hand', css: '"Segoe Print", "Segoe UI", cursive' },
};
export const LINE_HEIGHT = 1.35;

export interface TextLine { text: string; width: number; rtl: boolean }
export interface TextLayout { lines: TextLine[]; width: number; height: number; ascent: number; lineHeight: number }

type FontProps = Pick<TextProps, 'fontSize' | 'fontFamily' | 'bold' | 'italic'>;

export const fontCss = (p: FontProps) =>
  `${p.italic ? 'italic ' : ''}${p.bold ? '700 ' : ''}${p.fontSize}px ${FONTS[p.fontFamily].css}`;

export interface Measurer { (font: string, text: string): { width: number; ascent: number; descent: number } }

let ctx: OffscreenCanvasRenderingContext2D | null = null;
let measure: Measurer = (font, text) => {
  ctx ??= new OffscreenCanvas(1, 1).getContext('2d')!;
  if (ctx.font !== font) ctx.font = font;
  const m = ctx.measureText(text);
  return { width: m.width, ascent: m.fontBoundingBoxAscent, descent: m.fontBoundingBoxDescent };
};
/** Tests run without a browser and supply their own metrics. */
export const setMeasurer = (m: Measurer) => (measure = m);

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const STRONG = /[A-Za-z\u00c0-\u02b8\u0370-\u058f\u0590-\u08ff\u0900-\u1fff\u2c00-\ud7ff\uf900-\ufdff\ufe70-\ufefc]/;

/** Paragraph direction from its first strong character, like dir="auto". */
export function isRtl(text: string): boolean {
  const m = STRONG.exec(text);
  return !!m && RTL.test(m[0]);
}

function wrapParagraph(text: string, font: string, max: number): string[] {
  const width = (s: string) => measure(font, s).width;
  if (width(text) <= max) return [text];
  const lines: string[] = [];
  let line = '';
  for (const word of text.match(/\s*\S+|\s+$/g) ?? [text]) {
    if (width(line + word) <= max) {
      line += word;
      continue;
    }
    if (line) lines.push(line);
    let rest = line ? word.trimStart() : word;
    // A single word wider than the box is broken between characters.
    while (rest && width(rest) > max) {
      const chars = [...new Intl.Segmenter().segment(rest)].map((s) => s.segment);
      let lo = 1;
      let hi = chars.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (width(chars.slice(0, mid).join('')) <= max) lo = mid;
        else hi = mid - 1;
      }
      if (lo >= chars.length) break;
      lines.push(chars.slice(0, lo).join(''));
      rest = chars.slice(lo).join('');
    }
    line = rest;
  }
  lines.push(line);
  return lines;
}

export function layoutText(p: FontProps & { text: string }, maxWidth: number | null): TextLayout {
  const font = fontCss(p);
  const { ascent, descent } = measure(font, 'x');
  const lineHeight = p.fontSize * LINE_HEIGHT;
  const lines: TextLine[] = [];
  let width = 0;
  for (const para of p.text.split('\n')) {
    const rtl = isRtl(para);
    for (const t of maxWidth === null ? [para] : wrapParagraph(para, font, Math.max(4, maxWidth))) {
      const w = measure(font, t).width;
      width = Math.max(width, w);
      lines.push({ text: t, width: w, rtl });
    }
  }
  return {
    lines,
    width,
    height: lines.length * lineHeight,
    ascent: (lineHeight - (ascent + descent)) / 2 + ascent,
    lineHeight,
  };
}
