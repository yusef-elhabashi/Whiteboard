import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { css } from '../canvas/colors';
import { useEditor } from '../canvas/editor';

/** Keeps the focus (and the text being edited) where it is when a control is pressed. */
export const keepFocus = (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest('input, select, textarea')) e.preventDefault();
};

export function IconButton({ label, keys, active, disabled, danger, onClick, children, className = '' }: {
  label: string; keys?: string; active?: boolean; disabled?: boolean; danger?: boolean; onClick?: () => void; children: ReactNode; className?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-btn ${active ? 'active' : ''} ${danger ? 'danger' : ''} ${className}`}
      aria-label={label}
      aria-pressed={active}
      title={keys ? `${label}  (${keys})` : label}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A button that opens a small panel next to it. Closes on outside press and Escape. */
export function Popover({ label, trigger, children, side = 'bottom', align = 'center', className = '', disabled }: {
  label: string; trigger: ReactNode; children: ReactNode | ((close: () => void) => ReactNode); side?: 'bottom' | 'top' | 'right'; align?: 'start' | 'center' | 'end'; className?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !panel.current) return setShift(0);
    const b = panel.current.getBoundingClientRect();
    if (b.right > innerWidth - 8) setShift(innerWidth - 8 - b.right);
    else if (b.left < 8) setShift(8 - b.left);
  }, [open]);
  return (
    <div className="popover" ref={root}>
      <button type="button" className={`pop-trigger ${open ? 'open' : ''} ${className}`} title={label} aria-label={label} aria-expanded={open} disabled={disabled} onMouseDown={keepFocus} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      {open && (
        <div ref={panel} className={`panel pop-panel ${side} ${align}`} style={{ marginLeft: shift }} onMouseDown={keepFocus}>
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}

export function Swatches({ colors, value, onPick, allowCustom = true }: { colors: [string, string][]; value: string | null; onPick: (c: string) => void; allowCustom?: boolean }) {
  const theme = useEditor((s) => s.theme);
  const custom = value !== null && !colors.some(([c]) => c === value);
  return (
    <div className="swatches" role="group">
      {colors.map(([c, name]) => (
        <button key={c} type="button" title={name} aria-label={name} aria-pressed={value === c} className={`swatch ${value === c ? 'on' : ''} ${c === 'none' ? 'none' : ''}`} style={c === 'none' ? undefined : { background: css(c, theme) }} onMouseDown={keepFocus} onClick={() => onPick(c)} />
      ))}
      {allowCustom && (
        <label className={`swatch custom ${custom ? 'on' : ''}`} title="Custom colour" style={custom ? { background: css(value!, theme) } : undefined}>
          <input type="color" aria-label="Custom colour" value={value && value.startsWith('#') ? value : '#0b7a5b'} onChange={(e) => onPick(e.target.value)} />
        </label>
      )}
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="slider" title={label}>
      <span className="slider-label">{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={Math.min(max, value)} style={{ '--fill': `${((Math.min(max, value) - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{Math.round(value * 10) / 10}{unit}</output>
    </label>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T | null; options: { id: T; name: string; icon?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" title={o.name} aria-label={o.name} aria-pressed={value === o.id} className={value === o.id ? 'on' : ''} onMouseDown={keepFocus} onClick={() => onChange(o.id)}>
          {o.icon ?? o.name}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={value} className="toggle" onClick={() => onChange(!value)}>
      <span>{label}</span>
      <i className={value ? 'on' : ''} />
    </button>
  );
}

export function MenuItem({ label, keys, icon, danger, disabled, checked, onClick }: { label: string; keys?: string; icon?: ReactNode; danger?: boolean; disabled?: boolean; checked?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" className={`menu-item ${danger ? 'danger' : ''}`} disabled={disabled} onMouseDown={keepFocus} onClick={onClick}>
      <span className="menu-icon">{checked ? <Check size={16} /> : icon}</span>
      <span className="menu-label">{label}</span>
      {keys && <kbd>{keys}</kbd>}
    </button>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[autofocus], .primary, button, input')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab') {
        const f = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input, select')];
        const i = f.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0]?.focus(); }
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`panel modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
