import type { BoardElement, LineElement, ShapeElement, StrokeElement, TextElement } from '../../src/shared/types';
import { base, DEFAULT_TEXT, strokeFrom } from '../../src/renderer/canvas/model';
import { setMeasurer } from '../../src/renderer/canvas/text';

// Simple fixed-width metrics: every character is half the font size wide.
setMeasurer((font, text) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  return { width: [...text].length * size * 0.5, ascent: size * 0.9, descent: size * 0.3 };
});

export const shape = (x: number, y: number, w = 100, h = 60, more: Partial<ShapeElement> = {}): ShapeElement => ({
  ...base(x, y, w, h), ...DEFAULT_TEXT, type: 'shape', shape: 'rect', color: 'ink', fill: 'none', strokeWidth: 2, dash: 'solid', ...more,
});
export const line = (more: Partial<LineElement>): LineElement => ({
  ...base(0, 0, 0, 0), ...DEFAULT_TEXT, type: 'line', routing: 'straight', path: [], headStart: 'none', headEnd: 'triangle', color: 'ink', strokeWidth: 2, dash: 'solid',
  start: { x: 0, y: 0, bind: null }, end: { x: 10, y: 10, bind: null }, ...more,
});
export const stroke = (abs: number[], more: Partial<StrokeElement> = {}): StrokeElement => ({
  ...base(0, 0, 0, 0), ...strokeFrom(abs), type: 'stroke', color: 'ink', size: 4, highlighter: false, pressure: false, ...more,
});
export const text = (t: string, more: Partial<TextElement> = {}): TextElement => ({
  ...base(0, 0, 10, 10), ...DEFAULT_TEXT, type: 'text', autoWidth: true, text: t, ...more,
});
export const doc = (elements: BoardElement[]) => ({
  format: 'whiteboard-board' as const, version: 1, id: 'test-board-id', name: 'Test', createdAt: 1, updatedAt: 1,
  view: { x: 0, y: 0, zoom: 1 }, settings: { grid: 'dots' as const, gridSize: 20, snapToGrid: false, guides: true }, elements,
});
