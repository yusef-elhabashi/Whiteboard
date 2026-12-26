import { beforeEach, describe, expect, it } from 'vitest';
import type { LineElement, StrokeElement, TextElement } from '../../src/shared/types';
import { Editor, resizeTo } from '../../src/renderer/canvas/editor';
import { boundsOf } from '../../src/renderer/canvas/geometry';
import { doc, line, shape, stroke, text } from './helpers';

let ed: Editor;
const xs = () => ed.state.elements.map((e) => e.x);
beforeEach(() => { ed = new Editor(); });

describe('history', () => {
  it('undoes and redoes adds, moves and deletes', () => {
    ed.open(doc([]));
    const a = shape(0, 0);
    ed.add([a]);
    ed.nudge(5, 0);
    ed.remove();
    expect(ed.state.elements).toHaveLength(0);
    ed.undo();
    expect(xs()).toEqual([5]);
    ed.undo();
    expect(xs()).toEqual([0]);
    ed.undo();
    expect(ed.state.elements).toHaveLength(0);
    expect(ed.state.canUndo).toBe(false);
    ed.redo(); ed.redo(); ed.redo();
    expect(ed.state.elements).toHaveLength(0);
    expect(ed.state.canRedo).toBe(false);
  });
  it('turns a whole drag into one step and can cancel it', () => {
    const a = shape(0, 0);
    ed.open(doc([a]));
    ed.beginGesture();
    for (let i = 1; i <= 10; i++) ed.set({ elements: ed.moved(ed.gestureBase, new Set([a.id]), i, 0) });
    ed.endGesture();
    expect(xs()).toEqual([10]);
    ed.undo();
    expect(xs()).toEqual([0]);
    ed.beginGesture();
    ed.set({ elements: ed.moved(ed.gestureBase, new Set([a.id]), 50, 0) });
    ed.cancelGesture();
    expect(xs()).toEqual([0]);
  });
  it('drops an empty new text box without leaving a step', () => {
    ed.open(doc([]));
    const t = text('');
    ed.beginGesture();
    ed.set({ elements: [t] });
    ed.startEdit(t.id);
    ed.finishEdit();
    expect(ed.state.elements).toHaveLength(0);
    expect(ed.state.canUndo).toBe(false);
  });
});

describe('locking', () => {
  it('protects from move, delete and restyle', () => {
    const a = shape(0, 0);
    ed.open(doc([a]));
    ed.select([a.id]);
    ed.setLocked(true);
    ed.nudge(9, 9);
    ed.remove();
    ed.applyProps({ color: '#ff0000' });
    expect(ed.state.elements[0]).toMatchObject({ x: 0, color: 'ink', locked: true });
  });
});

describe('groups', () => {
  it('selects, nests and ungroups', () => {
    const els = [shape(0, 0), shape(200, 0), shape(400, 0)];
    ed.open(doc(els));
    ed.select([els[0].id, els[1].id]);
    ed.group();
    ed.select([els[0].id]);
    expect(ed.state.selected).toHaveLength(2);
    ed.select([els[0].id, els[2].id]);
    ed.group();
    ed.select([els[2].id]);
    expect(ed.state.selected).toHaveLength(3);
    ed.ungroup();
    ed.select([els[2].id]);
    expect(ed.state.selected).toHaveLength(1);
    ed.select([els[1].id]);
    expect(ed.state.selected).toHaveLength(2);
  });
});

describe('arrange', () => {
  it('aligns and distributes', () => {
    const els = [shape(0, 0, 100, 50), shape(130, 40, 50, 50), shape(400, 90, 100, 50)];
    ed.open(doc(els));
    ed.selectAll();
    ed.distribute('x');
    expect(xs()).toEqual([0, 225, 400]);
    ed.align('top');
    expect(ed.state.elements.map((e) => e.y)).toEqual([0, 0, 0]);
    ed.align('right');
    expect(ed.state.elements.map((e) => e.x + e.w)).toEqual([500, 500, 500]);
  });
  it('changes the stacking order past overlapping objects', () => {
    const [a, b, c] = [shape(0, 0), shape(500, 500), shape(10, 10)];
    ed.open(doc([a, b, c]));
    ed.select([a.id]);
    ed.order('forward');
    expect(ed.state.elements.map((e) => e.id)).toEqual([b.id, c.id, a.id]);
    ed.order('back');
    expect(ed.state.elements.map((e) => e.id)).toEqual([a.id, b.id, c.id]);
    ed.order('front');
    expect(ed.state.elements.at(-1)!.id).toBe(a.id);
  });
});

describe('lines attached to shapes', () => {
  const setup = () => {
    const a = shape(0, 0), b = shape(300, 0);
    const l = line({ start: { x: 0, y: 0, bind: { id: a.id, port: 1 } }, end: { x: 0, y: 0, bind: { id: b.id, port: 3 } } });
    ed.open(doc([a, b]));
    ed.add([l]);
    return { a, b, l, get: () => ed.get(l.id) as LineElement };
  };
  it('follow their shapes, survive undo and detach on delete', () => {
    const { b, get } = setup();
    expect([get().start.x, get().end.x]).toEqual([100, 300]);
    ed.select([b.id]);
    ed.nudge(0, 100);
    expect(get().end).toMatchObject({ x: 300, y: 130 });
    ed.undo();
    expect(get().end.y).toBe(30);
    ed.remove(new Set([b.id]));
    expect(get().end.bind).toBeNull();
    expect(get().end.x).toBe(300);
    expect(get().start.bind).not.toBeNull();
  });
  it('are rewired to the copies when duplicated together', () => {
    const { a, b, l } = setup();
    ed.select([a.id, b.id, l.id]);
    ed.duplicate();
    const copy = ed.selection().find((e) => e.type === 'line') as LineElement;
    const ids = ed.state.selected;
    expect(ids).toContain(copy.start.bind!.id);
    expect(ids).toContain(copy.end.bind!.id);
    expect(copy.start.x).toBe(120);
  });
});

describe('resizing', () => {
  it('scales ink points and keeps text proportional on corners', () => {
    const s = stroke([0, 0, 0.5, 100, 50, 0.5]);
    const r = resizeTo(s, { x: 0, y: 0, w: 200, h: 100 }, true) as StrokeElement;
    expect(r.points).toEqual([0, 0, 0.5, 200, 100, 0.5]);
    const t = resizeTo(text('hello', { fontSize: 20, w: 51, h: 27 }), { x: 0, y: 0, w: 102, h: 54 }, true) as TextElement;
    expect(t.fontSize).toBe(40);
    const wrapped = resizeTo(text('hello world', { fontSize: 20, w: 111, h: 27 }), { x: 0, y: 0, w: 60, h: 27 }, false) as TextElement;
    expect(wrapped.autoWidth).toBe(false);
    expect(wrapped.h).toBeCloseTo(54);
  });
  it('rotates around the selection centre', () => {
    const a = shape(0, 0, 100, 50);
    ed.open(doc([a]));
    ed.select([a.id]);
    ed.rotateSelection(Math.PI / 2);
    const b = boundsOf(ed.state.elements[0]);
    expect([b.w, b.h].map(Math.round)).toEqual([50, 100]);
    for (let i = 0; i < 3; i++) ed.rotateSelection(Math.PI / 2);
    expect(ed.state.elements[0]).toMatchObject({ x: 0, y: 0, rotation: 0 });
  });
});

describe('view', () => {
  it('keeps the point under the pointer while zooming', () => {
    ed.open(doc([]));
    const at = { x: 300, y: 200 };
    const before = ed.toBoard(at);
    ed.zoomAt(3.3, at);
    const after = ed.toBoard(at);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
});
