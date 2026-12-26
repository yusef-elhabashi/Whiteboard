import { useEffect, useRef } from 'react';
import { editor } from '../canvas/editor';
import { Interaction } from '../canvas/interaction';
import { Renderer } from '../canvas/renderer';
import { LIBRARY } from '../canvas/shapes';
import { assets } from '../services/assets';
import { installClipboard } from '../services/clipboard';
import { filesToImages, insertImages } from '../services/images';
import { session } from '../services/session';
import { toast, ui } from '../services/store';
import { SYMBOL_MIME } from './SymbolPanel';

/** Live objects behind the canvas, used by the keyboard handler and the tests. */
export const live: { interaction: Interaction | null; renderer: Renderer | null } = { interaction: null, renderer: null };

export function Canvas() {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const r = new Renderer(editor, scene.current!, top.current!, assets);
    const i = new Interaction(editor, r, top.current!, {
      contextMenu: (p) => ui.set({ menu: p }),
      wheelMode: () => ui.state.settings.wheel,
    });
    live.interaction = i;
    live.renderer = r;
    assets.onLoad = r.invalidate;
    let first = true;
    const fit = () => {
      const b = host.current!.getBoundingClientRect();
      editor.viewport = { w: b.width, h: b.height };
      r.resize(b.width, b.height, devicePixelRatio);
      if (first && !editor.state.elements.length) {
        const v = editor.state.view;
        // New boards start with the origin in the middle of the window.
        if (v.x === 0 && v.y === 0) editor.set({ view: { x: -b.width / 2, y: -b.height / 2, zoom: v.zoom } });
      }
      first = false;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(host.current!);
    fit();
    // Moving the window to a screen with another scale factor changes the pixel ratio only.
    let mq: MediaQueryList;
    const ratio = () => {
      mq?.removeEventListener('change', ratio);
      mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      mq.addEventListener('change', ratio);
      fit();
    };
    ratio();
    const uninstall = installClipboard(() => i.cursor);
    top.current!.focus({ preventScroll: true });
    return () => {
      ro.disconnect();
      mq.removeEventListener('change', ratio);
      uninstall();
      i.destroy();
      r.destroy();
      assets.onLoad = () => {};
      live.interaction = live.renderer = null;
    };
  }, []);

  const drop = async (e: React.DragEvent) => {
    e.preventDefault();
    const b = host.current!.getBoundingClientRect();
    const s = { x: e.clientX - b.left, y: e.clientY - b.top };
    const key = e.dataTransfer.getData(SYMBOL_MIME);
    if (key) {
      const item = LIBRARY.flatMap((g) => g.items).find((x) => x.key === key);
      if (item) {
        editor.setTool('symbol', item);
        live.interaction?.dropSymbol(s);
      }
      return;
    }
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    const board = files.find((f) => /\.wboard$/i.test(f.name));
    if (board) return void session.importJson(await board.text());
    const at = editor.toBoard(s);
    const imgs = await filesToImages(files);
    if (imgs.length) await insertImages(imgs, at).catch((x) => toast(String(x), 'error'));
  };

  return (
    <div className="canvas" ref={host} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }} onDrop={(e) => void drop(e)}>
      <canvas ref={scene} />
      <canvas ref={top} tabIndex={-1} aria-label="Board" className="top" />
    </div>
  );
}
