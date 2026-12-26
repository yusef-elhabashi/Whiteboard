import { useLayoutEffect, useRef } from 'react';
import type { BoardElement } from '../../shared/types';
import { css } from '../canvas/colors';
import { editor, useEditor } from '../canvas/editor';
import { textBox, textColorOf } from '../canvas/primitives';
import { FONTS, layoutText, LINE_HEIGHT } from '../canvas/text';

export function TextEditor() {
  const id = useEditor((s) => s.editing);
  return id ? <Active key={id} id={id} /> : null;
}

function Active({ id }: { id: string }) {
  useEditor((s) => s.elements);
  useEditor((s) => s.view);
  const theme = useEditor((s) => s.theme);
  const ref = useRef<HTMLTextAreaElement>(null);
  const el = editor.get(id) as Extract<BoardElement, { text: string }> | undefined;

  // Before the next input event, so that no keystroke can slip past the text box.
  useLayoutEffect(() => {
    const t = ref.current!;
    t.focus({ preventScroll: true });
    t.select();
    // Give the focus back after a slider or list in the options bar was used.
    const back = () => setTimeout(() => {
      const a = document.activeElement;
      if (editor.state.editing === id && a?.tagName !== 'SELECT' && !(a instanceof HTMLInputElement && a.type === 'color')) ref.current?.focus({ preventScroll: true });
    });
    window.addEventListener('pointerup', back);
    window.addEventListener('change', back);
    return () => {
      window.removeEventListener('pointerup', back);
      window.removeEventListener('change', back);
    };
  }, []);
  const box = el && textBox(el);
  const free = el?.type === 'text' && el.autoWidth;
  const l = el && box && layoutText({ ...el, text: el.text || ' ' }, free ? null : box.w);
  useLayoutEffect(() => { ref.current!.scrollTop = 0; });
  if (!el || !box || !l) return <textarea ref={ref} hidden />;

  const { zoom } = editor.state.view;
  const at = editor.toScreen({ x: el.x, y: el.y });
  const align = el.align === 'auto' ? (el.type === 'shape' || el.type === 'line' ? 'center' : 'start') : el.align;
  const slack = free ? 6 : 0;
  // Room for the caret must grow away from the aligned edge.
  const rtl = align === 'right' || (align === 'start' && l.lines[0]?.rtl);
  const left = box.x - (align === 'center' ? slack / 2 : rtl ? slack : 0);
  return (
    <div className="text-host" style={{ left: at.x, top: at.y, width: el.w, height: el.h, transform: `scale(${zoom})` }}>
      <div style={{ position: 'absolute', inset: 0, transform: el.rotation ? `rotate(${el.rotation}rad)` : undefined }}>
        <textarea
          ref={ref}
          className="text-edit"
          aria-label="Text"
          spellCheck={false}
          value={el.text}
          onChange={(e) => editor.setText(id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); editor.finishEdit(); }
            else if (e.ctrlKey && e.code === 'KeyB') { e.preventDefault(); editor.applyProps({ bold: !el.bold }); }
            else if (e.ctrlKey && e.code === 'KeyI') { e.preventDefault(); editor.applyProps({ italic: !el.italic }); }
            else if (e.key === 'Tab') { e.preventDefault(); editor.finishEdit(); }
            e.stopPropagation();
          }}
          style={{
            left,
            top: box.middle ? box.y + (box.h - l.height) / 2 : box.y,
            width: box.w + slack,
            height: Math.max(l.height, el.fontSize * LINE_HEIGHT) + 1,
            fontFamily: FONTS[el.fontFamily].css,
            fontSize: el.fontSize,
            fontWeight: el.bold ? 700 : 400,
            fontStyle: el.italic ? 'italic' : 'normal',
            lineHeight: LINE_HEIGHT,
            textAlign: align,
            whiteSpace: free ? 'pre' : 'pre-wrap',
            color: css(textColorOf(el), theme),
            caretColor: css(textColorOf(el), theme),
          }}
        />
      </div>
    </div>
  );
}
