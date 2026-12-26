import { editor, type ToolId } from '../canvas/editor';
import { copyAsImage } from './exporter';
import { pickImages } from './images';
import { session } from './session';
import { ui } from './store';

export interface Command {
  /** Physical keys (KeyboardEvent.code), so shortcuts work with an Arabic layout too. */
  keys: string[];
  label: string;
  group: string;
  run: () => void;
}
const tool = (t: ToolId) => () => editor.setTool(t);
const step = () => (editor.state.settings.snapToGrid ? editor.state.settings.gridSize : 1);
const nudge = (x: number, y: number, k = 1) => () => editor.nudge(x * step() * k, y * step() * k);
export const openExport = () => {
  editor.finishEdit();
  ui.set({ dialog: 'export', menu: null, exportScope: editor.state.selected.length ? 'selection' : 'board' });
};

export const COMMANDS: Command[] = [
  { keys: ['KeyV'], label: 'Select', group: 'Tools', run: tool('select') },
  { keys: ['KeyH'], label: 'Hand (move around)', group: 'Tools', run: tool('hand') },
  { keys: ['KeyP'], label: 'Pen', group: 'Tools', run: tool('pen') },
  { keys: ['KeyM'], label: 'Highlighter', group: 'Tools', run: tool('highlighter') },
  { keys: ['KeyE'], label: 'Eraser', group: 'Tools', run: tool('eraser') },
  { keys: ['KeyR'], label: 'Rectangle', group: 'Tools', run: tool('rect') },
  { keys: ['KeyO'], label: 'Ellipse', group: 'Tools', run: tool('ellipse') },
  { keys: ['KeyL'], label: 'Line', group: 'Tools', run: tool('line') },
  { keys: ['KeyA'], label: 'Arrow', group: 'Tools', run: tool('arrow') },
  { keys: ['KeyC'], label: 'Connector', group: 'Tools', run: tool('connector') },
  { keys: ['KeyT'], label: 'Text', group: 'Tools', run: tool('text') },
  { keys: ['KeyN'], label: 'Sticky note', group: 'Tools', run: tool('note') },
  { keys: ['KeyI'], label: 'Add image', group: 'Tools', run: () => void pickImages() },
  { keys: ['KeyS'], label: 'Shapes and symbols', group: 'Tools', run: () => ui.set({ symbols: !ui.state.symbols }) },

  { keys: ['Ctrl+KeyZ'], label: 'Undo', group: 'Edit', run: () => editor.undo() },
  { keys: ['Ctrl+KeyY', 'Ctrl+Shift+KeyZ'], label: 'Redo', group: 'Edit', run: () => editor.redo() },
  { keys: ['Ctrl+KeyA'], label: 'Select all', group: 'Edit', run: () => editor.selectAll() },
  { keys: ['Ctrl+KeyD'], label: 'Duplicate', group: 'Edit', run: () => editor.duplicate() },
  { keys: ['Ctrl+Shift+KeyC'], label: 'Copy as image', group: 'Edit', run: () => void copyAsImage() },
  { keys: ['Delete', 'Backspace'], label: 'Delete', group: 'Edit', run: () => editor.remove() },
  { keys: ['Enter', 'F2'], label: 'Edit text of selected object', group: 'Edit', run: () => { if (editor.state.selected.length === 1) editor.startEdit(editor.state.selected[0]); } },

  { keys: ['Ctrl+KeyG'], label: 'Group', group: 'Arrange', run: () => editor.group() },
  { keys: ['Ctrl+Shift+KeyG'], label: 'Ungroup', group: 'Arrange', run: () => editor.ungroup() },
  { keys: ['Ctrl+KeyL'], label: 'Lock / unlock', group: 'Arrange', run: () => editor.setLocked(!editor.selection().every((e) => e.locked)) },
  { keys: ['BracketRight'], label: 'Bring forward', group: 'Arrange', run: () => editor.order('forward') },
  { keys: ['BracketLeft'], label: 'Send backward', group: 'Arrange', run: () => editor.order('backward') },
  { keys: ['Ctrl+BracketRight'], label: 'Bring to front', group: 'Arrange', run: () => editor.order('front') },
  { keys: ['Ctrl+BracketLeft'], label: 'Send to back', group: 'Arrange', run: () => editor.order('back') },
  { keys: ['Ctrl+KeyR'], label: 'Rotate 90°', group: 'Arrange', run: () => editor.rotateSelection(Math.PI / 2) },
  { keys: ['ArrowLeft'], label: 'Nudge left', group: 'Arrange', run: nudge(-1, 0) },
  { keys: ['ArrowRight'], label: 'Nudge right', group: 'Arrange', run: nudge(1, 0) },
  { keys: ['ArrowUp'], label: 'Nudge up', group: 'Arrange', run: nudge(0, -1) },
  { keys: ['ArrowDown'], label: 'Nudge down', group: 'Arrange', run: nudge(0, 1) },
  { keys: ['Shift+ArrowLeft'], label: 'Nudge left ×10', group: 'Arrange', run: nudge(-1, 0, 10) },
  { keys: ['Shift+ArrowRight'], label: 'Nudge right ×10', group: 'Arrange', run: nudge(1, 0, 10) },
  { keys: ['Shift+ArrowUp'], label: 'Nudge up ×10', group: 'Arrange', run: nudge(0, -1, 10) },
  { keys: ['Shift+ArrowDown'], label: 'Nudge down ×10', group: 'Arrange', run: nudge(0, 1, 10) },

  { keys: ['Ctrl+Equal', 'Ctrl+NumpadAdd'], label: 'Zoom in', group: 'View', run: () => editor.zoomAt(editor.state.view.zoom * 1.25) },
  { keys: ['Ctrl+Minus', 'Ctrl+NumpadSubtract'], label: 'Zoom out', group: 'View', run: () => editor.zoomAt(editor.state.view.zoom / 1.25) },
  { keys: ['Ctrl+Digit0', 'Ctrl+Numpad0'], label: 'Zoom to 100%', group: 'View', run: () => editor.resetZoom() },
  { keys: ['Ctrl+Digit1'], label: 'Fit everything', group: 'View', run: () => editor.zoomToFit() },
  { keys: ['Ctrl+Digit2'], label: 'Fit selection', group: 'View', run: () => editor.zoomToSelection() },
  { keys: ['KeyG'], label: 'Snap to grid on / off', group: 'View', run: () => editor.set({ settings: { ...editor.state.settings, snapToGrid: !editor.state.settings.snapToGrid } }) },

  { keys: ['Ctrl+KeyS'], label: 'Save now (boards also save by themselves)', group: 'Board', run: () => void session.save() },
  { keys: ['Ctrl+KeyE'], label: 'Export', group: 'Board', run: openExport },
  { keys: ['Ctrl+KeyO'], label: 'All boards', group: 'Board', run: () => void session.toBoards() },
  { keys: ['F1'], label: 'Keyboard shortcuts', group: 'Board', run: () => ui.set({ dialog: 'shortcuts' }) },
];

/** Handled by the browser or by the pointer code, listed for reference. */
export const EXTRA_KEYS: { keys: string; label: string; group: string }[] = [
  { keys: 'Ctrl+C / Ctrl+X / Ctrl+V', label: 'Copy, cut, paste', group: 'Edit' },
  { keys: 'Esc', label: 'Cancel, or leave text editing', group: 'Edit' },
  { keys: 'Space + drag', label: 'Move around the board', group: 'View' },
  { keys: 'Right or middle drag', label: 'Move around the board', group: 'View' },
  { keys: 'Ctrl + wheel / pinch', label: 'Zoom at the pointer', group: 'View' },
  { keys: 'Shift', label: 'Straight lines, equal proportions, 15° steps', group: 'While dragging' },
  { keys: 'Alt', label: 'Drag a copy', group: 'While dragging' },
  { keys: 'Ctrl', label: 'Ignore snapping and connections', group: 'While dragging' },
  { keys: 'Ctrl+B / Ctrl+I', label: 'Bold, italic (while editing text)', group: 'Edit' },
];

const NAMES: Record<string, string> = {
  BracketRight: ']', BracketLeft: '[', Equal: '+', Minus: '−', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Del',
};
export const keyLabel = (k: string) =>
  k.split('+').map((p) => NAMES[p] ?? p.replace(/^(Key|Digit)/, '')).join('+');
export const shortcutFor = (label: string) => {
  const c = COMMANDS.find((x) => x.label === label);
  return c ? keyLabel(c.keys[0]) : '';
};

const table = new Map(COMMANDS.flatMap((c) => c.keys.map((k) => [k, c] as const)));
export function commandFor(e: KeyboardEvent): Command | undefined {
  if (e.altKey || e.metaKey) return undefined;
  return table.get(`${e.ctrlKey ? 'Ctrl+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.code}`);
}
