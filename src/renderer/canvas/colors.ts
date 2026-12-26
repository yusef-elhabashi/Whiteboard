export type ThemeName = 'light' | 'dark';

export const BOARD_BG: Record<ThemeName, string> = { light: '#fbfcfb', dark: '#151a18' };
export const INK = { light: '#1d2623', dark: '#e9efec' };
const PAPER = { light: '#ffffff', dark: '#222a27' };

export const LINE_COLORS: [string, string][] = [
  ['ink', 'Ink'],
  ['#74827d', 'Grey'],
  ['#d93a2f', 'Red'],
  ['#e87a1d', 'Orange'],
  ['#dca800', 'Yellow'],
  ['#1f9d55', 'Green'],
  ['#0e9aa7', 'Teal'],
  ['#2466d8', 'Blue'],
  ['#7c4ddb', 'Purple'],
  ['#d6408f', 'Pink'],
];
export const HIGHLIGHT_COLORS: [string, string][] = [
  ['#ffd60a', 'Yellow'],
  ['#4ade80', 'Green'],
  ['#38bdf8', 'Blue'],
  ['#fb7185', 'Pink'],
  ['#fb923c', 'Orange'],
  ['#c084fc', 'Purple'],
];
export const FILL_COLORS: [string, string][] = [
  ['none', 'No fill'],
  ['paper', 'Paper'],
  ['#dde3e0', 'Grey'],
  ['#fbd5d0', 'Red'],
  ['#fde3c8', 'Orange'],
  ['#fff0b8', 'Yellow'],
  ['#cfebd6', 'Green'],
  ['#cbe9ec', 'Teal'],
  ['#d2e1fa', 'Blue'],
  ['#e2d8f8', 'Purple'],
];
export const NOTE_COLORS: [string, string][] = [
  ['#ffe88a', 'Yellow'],
  ['#ffcf9e', 'Orange'],
  ['#ffc2c7', 'Pink'],
  ['#dccbfb', 'Purple'],
  ['#bcdcff', 'Blue'],
  ['#b5ead7', 'Mint'],
  ['#d5edaa', 'Green'],
  ['#e6eae8', 'Grey'],
];

export const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export function luminance(hex: string): number {
  const f = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(1) + 0.7152 * f(3) + 0.0722 * f(5);
}

/** 'ink' on top of a coloured fill must contrast with the fill, not with the board. */
export function inkOn(fill: string): string {
  return isHex(fill) ? (luminance(fill) > 0.3 ? INK.light : INK.dark) : 'ink';
}

/** Turns a colour token into CSS. `board` is the background behind the drawing, or null if transparent. */
export function css(token: string, theme: ThemeName, board: string | null = BOARD_BG[theme]): string {
  if (token === 'ink') return INK[theme];
  if (token === 'paper') return PAPER[theme];
  if (token === 'board') return board ?? 'none';
  return token;
}
