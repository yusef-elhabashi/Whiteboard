import { useSyncExternalStore } from 'react';
import type { AppSettings } from '../../shared/types';

/** Interface state that is not part of a board. */
export interface UiState {
  ready: boolean;
  screen: 'boards' | 'canvas';
  dialog: 'export' | 'shortcuts' | null;
  exportScope: 'board' | 'selection';
  symbols: boolean;
  menu: { x: number; y: number } | null;
  save: 'saved' | 'saving' | 'error';
  saveError: string;
  settings: AppSettings;
  toasts: Toast[];
  confirm: Confirm | null;
}
export interface Toast { id: number; text: string; kind: 'info' | 'error'; action?: { label: string; run: () => void } }
export interface Confirm { title: string; body: string; action: string; danger?: boolean; done: (yes: boolean) => void }

let state: UiState = {
  ready: false, screen: 'boards', dialog: null, exportScope: 'board', symbols: false, menu: null,
  save: 'saved', saveError: '',
  settings: { theme: 'system', wheel: 'pan', lastBoardId: null, tools: {} },
  toasts: [], confirm: null,
};
const listeners = new Set<() => void>();

export const ui = {
  get state() { return state; },
  set(patch: Partial<UiState>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
export function useUi<T>(pick: (s: UiState) => T): T {
  return useSyncExternalStore(ui.subscribe, () => pick(state));
}

let next = 1;
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const t: Toast = { id: next++, text, kind, action };
  ui.set({ toasts: [...state.toasts.slice(-2), t] });
  setTimeout(() => dismissToast(t.id), kind === 'error' || action ? 8000 : 3500);
}
export const dismissToast = (id: number) => ui.set({ toasts: state.toasts.filter((t) => t.id !== id) });

export const ask = (c: Omit<Confirm, 'done'>) =>
  new Promise<boolean>((resolve) => ui.set({ confirm: { ...c, done: (y) => { ui.set({ confirm: null }); resolve(y); } } }));

export function setSettings(patch: Partial<AppSettings>) {
  ui.set({ settings: { ...state.settings, ...patch } });
  void window.api.settings.set(patch);
}
