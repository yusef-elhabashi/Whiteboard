import type { Pt } from './geometry';

/** fill: 'shape' uses the element's fill, 'solid' is filled with the line colour, 'none' is an open line. */
export interface ShapePart { d: string; fill: 'shape' | 'solid' | 'none' }
/** Normalised position on the box plus the direction a connector leaves in. */
export type Port = [x: number, y: number, dx: number, dy: number];

export interface ShapeDef {
  parts: (w: number, h: number) => ShapePart[];
  ports?: Port[];
  /** Normalised outline used for picking and for automatic connector ends. */
  outline?: [number, number][] | 'ellipse';
  /** Inset of the text area as fractions: left, top, right, bottom. */
  inset?: [number, number, number, number];
  /** Keep proportions while resizing unless Shift is held. */
  symbol?: boolean;
}

export interface LibraryItem { key: string; name: string; shape: string; w: number; h: number; text?: string }
export interface LibraryGroup { name: string; items: LibraryItem[] }

const n = (v: number) => Math.round(v * 100) / 100;
/** Tagged template that rounds every number, to keep path strings short. */
const p = (s: TemplateStringsArray, ...v: number[]) => s.reduce((o, part, i) => o + part + (i < v.length ? n(v[i]) : ''), '');

const S = (d: string): ShapePart => ({ d, fill: 'shape' });
const L = (d: string): ShapePart => ({ d, fill: 'none' });
const F = (d: string): ShapePart => ({ d, fill: 'solid' });

const poly = (pts: [number, number][]) => (w: number, h: number) =>
  pts.map(([x, y], i) => (i ? 'L' : 'M') + n(x * w) + ' ' + n(y * h)).join('') + 'Z';
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  p`M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`;
const round = (w: number, h: number, r: number) =>
  p`M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
const rect = (w: number, h: number) => p`M0 0H${w}V${h}H0Z`;

const SIDES: Port[] = [[0.5, 0, 0, -1], [1, 0.5, 1, 0], [0.5, 1, 0, 1], [0, 0.5, -1, 0]];
const ENDS: Port[] = [[0, 0.5, -1, 0], [1, 0.5, 1, 0]];
const GATE2: Port[] = [[0, 0.25, -1, 0], [0, 0.75, -1, 0], [1, 0.5, 1, 0]];

const polygon = (pts: [number, number][], ports = SIDES, inset?: ShapeDef['inset']): ShapeDef => ({
  parts: (w, h) => [S(poly(pts)(w, h))],
  outline: pts,
  ports,
  inset,
});

/** Two-terminal part: a body between 25% and 75% of the width with leads on both sides. */
const inline = (body: (a: number, b: number, m: number, h: number, w: number) => ShapePart[], a = 0.25, b = 0.75): ShapeDef => ({
  symbol: true,
  ports: ENDS,
  parts: (w, h) => [L(p`M0 ${h / 2}H${a * w}M${b * w} ${h / 2}H${w}`), ...body(a * w, b * w, h / 2, h, w)],
});
/** Round symbol with leads left and right. */
const round2t = (inner: (cx: number, cy: number, r: number) => ShapePart[]): ShapeDef => ({
  symbol: true,
  ports: ENDS,
  parts: (w, h) => {
    const r = Math.min(h / 2, w * 0.3);
    return [
      L(p`M0 ${h / 2}H${w / 2 - r}M${w / 2 + r} ${h / 2}H${w}`),
      S(ellipse(w / 2, h / 2, r, r)),
      ...inner(w / 2, h / 2, r),
    ];
  },
});

const diode = (extra: (b: number, m: number, h: number) => ShapePart[]): ShapeDef =>
  inline((a, b, m, h) => [S(p`M${a} ${m - h * 0.35}L${b} ${m}L${a} ${m + h * 0.35}Z`), ...extra(b, m, h)], 0.32, 0.66);

const arrowTip = (x: number, y: number, dx: number, dy: number, s: number) => {
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  return F(p`M${x} ${y}L${x - ux * s - uy * s * 0.45} ${y - uy * s + ux * s * 0.45}L${x - ux * s + uy * s * 0.45} ${y - uy * s - ux * s * 0.45}Z`);
};

const transistor = (pnp: boolean): ShapeDef => ({
  symbol: true,
  ports: [[0, 0.5, -1, 0], [0.7, 0, 0, -1], [0.7, 1, 0, 1]],
  outline: 'ellipse',
  parts: (w, h) => {
    const bx = w * 0.4, ex = w * 0.7;
    const e1: Pt = { x: bx, y: h * 0.6 }, e2: Pt = { x: ex, y: h * 0.8 };
    const dx = e2.x - e1.x, dy = e2.y - e1.y;
    const mid = 0.72;
    const tip = pnp
      ? arrowTip(e1.x + dx * 0.25, e1.y + dy * 0.25, -dx, -dy, h * 0.14)
      : arrowTip(e1.x + dx * (mid + 0.2), e1.y + dy * (mid + 0.2), dx, dy, h * 0.14);
    return [
      S(ellipse(w * 0.55, h / 2, w * 0.42, h * 0.42)),
      L(p`M0 ${h / 2}H${bx}M${bx} ${h * 0.28}V${h * 0.72}M${bx} ${h * 0.4}L${ex} ${h * 0.2}V0M${bx} ${h * 0.6}L${ex} ${h * 0.8}V${h}`),
      tip,
    ];
  },
});

const mosfet = (pch: boolean): ShapeDef => ({
  symbol: true,
  ports: [[0, 0.7, -1, 0], [0.75, 0, 0, -1], [0.75, 1, 0, 1]],
  parts: (w, h) => [
    L(p`M0 ${h * 0.7}H${w * 0.35}V${h * 0.3}M${w * 0.45} ${h * 0.24}V${h * 0.36}M${w * 0.45} ${h * 0.44}V${h * 0.56}M${w * 0.45} ${h * 0.64}V${h * 0.76}M${w * 0.45} ${h * 0.3}H${w * 0.75}V0M${w * 0.45} ${h * 0.7}H${w * 0.75}V${h}M${w * 0.45} ${h * 0.5}H${w * 0.75}V${h * 0.7}`),
    pch ? arrowTip(w * 0.72, h * 0.5, 1, 0, h * 0.13) : arrowTip(w * 0.47, h * 0.5, -1, 0, h * 0.13),
  ],
});

const gate = (kind: 'and' | 'or' | 'xor' | 'buf', inv: boolean): ShapeDef => ({
  symbol: true,
  ports: kind === 'buf' ? ENDS : GATE2,
  parts: (w, h) => {
    const x0 = w * 0.2;
    const bub = inv ? h * 0.07 : 0;
    const x1 = w * 0.82 - bub * 2;
    const m = h / 2;
    const out: ShapePart[] = [];
    let inX = x0;
    if (kind === 'and') {
      const r = Math.min(m, x1 - x0);
      out.push(S(p`M${x0} 0H${x1 - r}A${r} ${m} 0 0 1 ${x1 - r} ${h}H${x0}Z`));
    } else if (kind === 'buf') {
      out.push(S(p`M${x0} 0L${x1} ${m}L${x0} ${h}Z`));
    } else {
      const s = kind === 'xor' ? w * 0.07 : 0;
      const a = x0 + s;
      out.push(S(p`M${a} 0Q${a + (x1 - a) * 0.65} 0 ${x1} ${m}Q${a + (x1 - a) * 0.65} ${h} ${a} ${h}Q${a + w * 0.16} ${m} ${a} 0Z`));
      if (s) out.push(L(p`M${x0} 0Q${x0 + w * 0.16} ${m} ${x0} ${h}`));
      inX = x0 + w * 0.06;
    }
    if (inv) out.push(S(ellipse(x1 + bub, m, bub, bub)));
    out.push(L(kind === 'buf' ? p`M0 ${m}H${x0}` : p`M0 ${h * 0.25}H${inX}M0 ${h * 0.75}H${inX}`));
    out.push(L(p`M${x1 + bub * 2} ${m}H${w}`));
    return out;
  },
});

const sumJunction = (signs: (cx: number, cy: number, r: number) => string): ShapeDef => ({
  symbol: true,
  outline: 'ellipse',
  ports: SIDES,
  parts: (w, h) => {
    const k = Math.SQRT1_2;
    return [
      S(ellipse(w / 2, h / 2, w / 2, h / 2)),
      L(p`M${w / 2 - (w / 2) * k} ${h / 2 - (h / 2) * k}L${w / 2 + (w / 2) * k} ${h / 2 + (h / 2) * k}M${w / 2 + (w / 2) * k} ${h / 2 - (h / 2) * k}L${w / 2 - (w / 2) * k} ${h / 2 + (h / 2) * k}`),
      L(signs(w / 2, h / 2, Math.min(w, h) / 2)),
    ];
  },
});
const plus = (x: number, y: number, s: number) => p`M${x - s} ${y}H${x + s}M${x} ${y - s}V${y + s}`;
const minus = (x: number, y: number, s: number) => p`M${x - s} ${y}H${x + s}`;

const contact = (nc: boolean): ShapeDef =>
  inline((a, b, m, h) => [
    L(p`M${a} ${m - h * 0.4}V${m + h * 0.4}M${b} ${m - h * 0.4}V${m + h * 0.4}`),
    ...(nc ? [L(p`M${a - h * 0.12} ${m + h * 0.4}L${b + h * 0.12} ${m - h * 0.4}`)] : []),
  ], 0.38, 0.62);

const plotBlock = (curve: (w: number, h: number) => string): ShapeDef => ({
  ports: SIDES,
  parts: (w, h) => [S(rect(w, h)), L(p`M${w * 0.5} ${h * 0.15}V${h * 0.85}M${w * 0.12} ${h * 0.5}H${w * 0.88}`), L(curve(w, h))],
});

export const SHAPES: Record<string, ShapeDef> = {
  rect: { parts: (w, h) => [S(rect(w, h))], ports: SIDES },
  round: { parts: (w, h) => [S(round(w, h, Math.min(16, w / 4, h / 4)))], ports: SIDES },
  ellipse: { parts: (w, h) => [S(ellipse(w / 2, h / 2, w / 2, h / 2))], ports: SIDES, outline: 'ellipse', inset: [0.13, 0.13, 0.13, 0.13] },
  triangle: polygon([[0.5, 0], [1, 1], [0, 1]], [[0.5, 0, 0, -1], [0.75, 0.5, 1, 0], [0.5, 1, 0, 1], [0.25, 0.5, -1, 0]], [0.25, 0.45, 0.25, 0.04]),
  rtriangle: polygon([[0, 0], [1, 1], [0, 1]], [[0.5, 0.5, 0, -1], [0.5, 1, 0, 1], [0, 0.5, -1, 0]], [0.05, 0.5, 0.4, 0.04]),
  diamond: polygon([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], SIDES, [0.22, 0.22, 0.22, 0.22]),
  parallelogram: polygon([[0.18, 0], [1, 0], [0.82, 1], [0, 1]], [[0.5, 0, 0, -1], [0.91, 0.5, 1, 0], [0.5, 1, 0, 1], [0.09, 0.5, -1, 0]], [0.16, 0, 0.16, 0]),
  trapezoid: polygon([[0.2, 0], [0.8, 0], [1, 1], [0, 1]], [[0.5, 0, 0, -1], [0.9, 0.5, 1, 0], [0.5, 1, 0, 1], [0.1, 0.5, -1, 0]], [0.15, 0, 0.15, 0]),
  pentagon: polygon([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]], [[0.5, 0, 0, -1], [1, 0.38, 1, 0], [0.5, 1, 0, 1], [0, 0.38, -1, 0]], [0.15, 0.2, 0.15, 0.05]),
  hexagon: polygon([[0.22, 0], [0.78, 0], [1, 0.5], [0.78, 1], [0.22, 1], [0, 0.5]], SIDES, [0.12, 0, 0.12, 0]),
  star: polygon(
    Array.from({ length: 10 }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 0.2 : 0.5;
      return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r] as [number, number];
    }),
    [[0.5, 0, 0, -1], [0.975, 0.345, 1, 0], [0.5, 0.7, 0, 1], [0.025, 0.345, -1, 0]],
    [0.28, 0.3, 0.28, 0.28],
  ),
  blockarrow: polygon([[0, 0.28], [0.62, 0.28], [0.62, 0], [1, 0.5], [0.62, 1], [0.62, 0.72], [0, 0.72]], [[0.31, 0.28, 0, -1], [1, 0.5, 1, 0], [0.31, 0.72, 0, 1], [0, 0.5, -1, 0]], [0.02, 0.28, 0.15, 0.28]),
  callout: polygon([[0, 0], [1, 0], [1, 0.76], [0.42, 0.76], [0.2, 1], [0.22, 0.76], [0, 0.76]], [[0.5, 0, 0, -1], [1, 0.38, 1, 0], [0.2, 1, 0, 1], [0, 0.38, -1, 0]], [0, 0, 0, 0.24]),
  cylinder: {
    ports: SIDES,
    inset: [0, 0.22, 0, 0.05],
    parts: (w, h) => {
      const r = Math.min(h * 0.14, 24);
      return [
        S(p`M0 ${r}A${w / 2} ${r} 0 0 1 ${w} ${r}V${h - r}A${w / 2} ${r} 0 0 1 0 ${h - r}Z`),
        L(p`M0 ${r}A${w / 2} ${r} 0 0 0 ${w} ${r}`),
      ];
    },
  },

  // Flowchart
  terminator: { parts: (w, h) => [S(round(w, h, Math.min(w, h) / 2))], ports: SIDES, inset: [0.08, 0, 0.08, 0] },
  document: {
    ports: [[0.5, 0, 0, -1], [1, 0.45, 1, 0], [0.5, 0.88, 0, 1], [0, 0.45, -1, 0]],
    inset: [0, 0, 0, 0.16],
    parts: (w, h) => [S(p`M0 0H${w}V${h * 0.86}C${w * 0.7} ${h * 0.68} ${w * 0.32} ${h * 1.12} 0 ${h * 0.9}Z`)],
  },
  subprocess: { ports: SIDES, inset: [0.1, 0, 0.1, 0], parts: (w, h) => [S(rect(w, h)), L(p`M${w * 0.1} 0V${h}M${w * 0.9} 0V${h}`)] },
  manualinput: polygon([[0, 0.24], [1, 0], [1, 1], [0, 1]], [[0.5, 0.12, 0, -1], [1, 0.5, 1, 0], [0.5, 1, 0, 1], [0, 0.6, -1, 0]], [0, 0.2, 0, 0]),
  delay: { ports: SIDES, inset: [0, 0, 0.15, 0], parts: (w, h) => [S(p`M0 0H${w - Math.min(h / 2, w / 2)}A${Math.min(h / 2, w / 2)} ${h / 2} 0 0 1 ${w - Math.min(h / 2, w / 2)} ${h}H0Z`)] },
  display: { ports: SIDES, inset: [0.12, 0, 0.1, 0], parts: (w, h) => [S(p`M${w * 0.16} 0H${w * 0.84}Q${w * 1.0} ${h * 0.18} ${w} ${h / 2}Q${w} ${h * 0.82} ${w * 0.84} ${h}H${w * 0.16}L0 ${h / 2}Z`)] },

  // Control systems
  sum: sumJunction((x, y, r) => plus(x - r * 0.62, y, r * 0.16) + minus(x, y + r * 0.62, r * 0.16)),
  sumplus: sumJunction((x, y, r) => plus(x - r * 0.62, y, r * 0.16) + plus(x, y + r * 0.62, r * 0.16)),
  sumplain: sumJunction(() => ''),
  gain: polygon([[0, 0], [1, 0.5], [0, 1]], [[0.5, 0.25, 0, -1], [1, 0.5, 1, 0], [0.5, 0.75, 0, 1], [0, 0.5, -1, 0]], [0.02, 0.15, 0.38, 0.15]),
  junction: { symbol: true, outline: 'ellipse', ports: SIDES, parts: (w, h) => [F(ellipse(w / 2, h / 2, w / 2, h / 2))] },
  saturation: plotBlock((w, h) => p`M${w * 0.15} ${h * 0.78}H${w * 0.34}L${w * 0.66} ${h * 0.22}H${w * 0.85}`),
  step: plotBlock((w, h) => p`M${w * 0.15} ${h * 0.5}H${w * 0.5}V${h * 0.24}H${w * 0.85}`),
  ramp: plotBlock((w, h) => p`M${w * 0.15} ${h * 0.5}H${w * 0.5}L${w * 0.82} ${h * 0.2}`),
  sine: plotBlock((w, h) => p`M${w * 0.15} ${h * 0.5}C${w * 0.27} ${h * 0.05} ${w * 0.38} ${h * 0.05} ${w * 0.5} ${h * 0.5}S${w * 0.73} ${h * 0.95} ${w * 0.85} ${h * 0.5}`),
  relay: plotBlock((w, h) => p`M${w * 0.15} ${h * 0.75}H${w * 0.5}V${h * 0.25}H${w * 0.85}`),
  scope: { ports: SIDES, parts: (w, h) => [S(rect(w, h)), S(p`M${w * 0.14} ${h * 0.14}H${w * 0.86}V${h * 0.62}H${w * 0.14}Z`), L(p`M${w * 0.2} ${h * 0.5}C${w * 0.35} ${h * 0.1} ${w * 0.45} ${h * 0.2} ${w * 0.55} ${h * 0.38}S${w * 0.72} ${h * 0.36} ${w * 0.8} ${h * 0.3}`)], inset: [0, 0.62, 0, 0] },

  // Electronics
  resistor: inline((a, b, m, h) => {
    const s = (b - a) / 12;
    let d = p`M${a} ${m}`;
    for (let i = 0; i < 6; i++) d += p`L${a + s * (2 * i + 1)} ${m + (i % 2 ? 1 : -1) * h * 0.42}`;
    return [L(d + p`L${b} ${m}`)];
  }, 0.2, 0.8),
  resistoriec: inline((a, b, m, h) => [S(p`M${a} ${m - h * 0.35}H${b}V${m + h * 0.35}H${a}Z`)], 0.2, 0.8),
  potentiometer: {
    symbol: true,
    ports: [[0, 0.7, -1, 0], [1, 0.7, 1, 0], [0.5, 0, 0, -1]],
    parts: (w, h) => [
      L(p`M0 ${h * 0.7}H${w * 0.2}M${w * 0.8} ${h * 0.7}H${w}M${w * 0.5} 0V${h * 0.4}`),
      S(p`M${w * 0.2} ${h * 0.5}H${w * 0.8}V${h * 0.9}H${w * 0.2}Z`),
      arrowTip(w * 0.5, h * 0.48, 0, 1, h * 0.2),
    ],
  },
  capacitor: inline((a, b, m, h) => [L(p`M${a} ${m - h * 0.42}V${m + h * 0.42}M${b} ${m - h * 0.42}V${m + h * 0.42}`)], 0.44, 0.56),
  capacitorpol: inline((a, b, m, h) => [L(p`M${a} ${m - h * 0.42}V${m + h * 0.42}M${b + h * 0.12} ${m - h * 0.42}Q${b - h * 0.12} ${m} ${b + h * 0.12} ${m + h * 0.42}`), L(plus(a - h * 0.22, m - h * 0.28, h * 0.08))], 0.44, 0.56),
  inductor: inline((a, b, m) => {
    const r = (b - a) / 8;
    return [L(p`M${a} ${m}` + Array.from({ length: 4 }, (_, i) => p`A${r} ${r * 1.25} 0 0 1 ${a + r * 2 * (i + 1)} ${m}`).join(''))];
  }, 0.2, 0.8),
  transformer: {
    symbol: true,
    ports: [[0, 0.1, -1, 0], [0, 0.9, -1, 0], [1, 0.1, 1, 0], [1, 0.9, 1, 0]],
    parts: (w, h) => {
      const r = h * 0.1;
      const coil = (x: number, sweep: number) =>
        p`M${sweep ? 0 : w} ${r}H${x}` + Array.from({ length: 4 }, (_, i) => p`A${r * 1.2} ${r} 0 0 ${sweep} ${x} ${r + r * 2 * (i + 1)}`).join('') + p`H${sweep ? 0 : w}`;
      return [L(coil(w * 0.3, 1)), L(coil(w * 0.7, 0)), L(p`M${w * 0.47} ${r}V${h - r}M${w * 0.53} ${r}V${h - r}`)];
    },
  },
  diode: diode((b, m, h) => [L(p`M${b} ${m - h * 0.35}V${m + h * 0.35}`)]),
  zener: diode((b, m, h) => [L(p`M${b - h * 0.14} ${m - h * 0.42}L${b} ${m - h * 0.32}V${m + h * 0.32}L${b + h * 0.14} ${m + h * 0.42}`)]),
  led: diode((b, m, h) => [
    L(p`M${b} ${m - h * 0.35}V${m + h * 0.35}M${b - h * 0.2} ${m - h * 0.32}L${b} ${m - h * 0.5}M${b + h * 0.02} ${m - h * 0.26}L${b + h * 0.22} ${m - h * 0.44}`),
    arrowTip(b + h * 0.04, m - h * 0.54, 1, -0.9, h * 0.13),
    arrowTip(b + h * 0.26, m - h * 0.48, 1, -0.9, h * 0.13),
  ]),
  battery: inline((a, b, m, h) => {
    const s = (b - a) / 3;
    return [L(p`M${a} ${m - h * 0.45}V${m + h * 0.45}M${a + s} ${m - h * 0.22}V${m + h * 0.22}M${a + 2 * s} ${m - h * 0.45}V${m + h * 0.45}M${b} ${m - h * 0.22}V${m + h * 0.22}`)];
  }, 0.38, 0.62),
  sourcedc: round2t((x, y, r) => [L(plus(x - r * 0.5, y, r * 0.2) + minus(x + r * 0.5, y, r * 0.2))]),
  sourceac: round2t((x, y, r) => [L(p`M${x - r * 0.55} ${y}C${x - r * 0.3} ${y - r * 0.7} ${x - r * 0.1} ${y - r * 0.5} ${x} ${y}S${x + r * 0.3} ${y + r * 0.7} ${x + r * 0.55} ${y}`)]),
  sourcei: round2t((x, y, r) => [L(p`M${x - r * 0.6} ${y}H${x + r * 0.3}`), arrowTip(x + r * 0.65, y, 1, 0, r * 0.45)]),
  lamp: round2t((x, y, r) => [L(p`M${x - r * 0.707} ${y - r * 0.707}L${x + r * 0.707} ${y + r * 0.707}M${x + r * 0.707} ${y - r * 0.707}L${x - r * 0.707} ${y + r * 0.707}`)]),
  meter: round2t(() => []),
  ground: {
    symbol: true,
    ports: [[0.5, 0, 0, -1]],
    parts: (w, h) => [L(p`M${w / 2} 0V${h * 0.45}M0 ${h * 0.45}H${w}M${w * 0.2} ${h * 0.7}H${w * 0.8}M${w * 0.38} ${h * 0.95}H${w * 0.62}`)],
  },
  switch: inline((a, b, m, h) => {
    const r = h * 0.07;
    return [L(p`M${a + r} ${m - r}L${b - r} ${m - h * 0.42}`), S(ellipse(a, m, r, r)), S(ellipse(b, m, r, r))];
  }, 0.3, 0.7),
  pushbutton: inline((a, b, m, h) => {
    const r = h * 0.07;
    return [L(p`M${a - r} ${m - h * 0.22}H${b + r}M${(a + b) / 2} ${m - h * 0.22}V${m - h * 0.45}M${(a + b) / 2 - h * 0.14} ${m - h * 0.45}H${(a + b) / 2 + h * 0.14}`), S(ellipse(a, m, r, r)), S(ellipse(b, m, r, r))];
  }, 0.32, 0.68),
  fuse: inline((a, b, m, h) => [S(p`M${a} ${m - h * 0.3}H${b}V${m + h * 0.3}H${a}Z`), L(p`M${a} ${m}H${b}`)]),
  npn: transistor(false),
  pnp: transistor(true),
  nmos: mosfet(false),
  pmos: mosfet(true),
  opamp: {
    symbol: true,
    ports: [[0, 0.28, -1, 0], [0, 0.72, -1, 0], [1, 0.5, 1, 0]],
    parts: (w, h) => [
      S(p`M${w * 0.15} 0L${w * 0.87} ${h / 2}L${w * 0.15} ${h}Z`),
      L(p`M0 ${h * 0.28}H${w * 0.15}M0 ${h * 0.72}H${w * 0.15}M${w * 0.87} ${h / 2}H${w}`),
      L(minus(w * 0.25, h * 0.28, w * 0.045) + plus(w * 0.25, h * 0.72, w * 0.045)),
    ],
  },

  // Logic
  and: gate('and', false),
  nand: gate('and', true),
  or: gate('or', false),
  nor: gate('or', true),
  xor: gate('xor', false),
  xnor: gate('xor', true),
  buffer: gate('buf', false),
  not: gate('buf', true),

  // Automation
  contactno: contact(false),
  contactnc: contact(true),
  coil: inline((a, b, m, h) => [L(p`M${a + h * 0.16} ${m - h * 0.4}Q${a - h * 0.16} ${m} ${a + h * 0.16} ${m + h * 0.4}M${b - h * 0.16} ${m - h * 0.4}Q${b + h * 0.16} ${m} ${b - h * 0.16} ${m + h * 0.4}`)], 0.3, 0.7),
  fblock: {
    ports: [[0, 0.35, -1, 0], [0, 0.75, -1, 0], [1, 0.35, 1, 0], [1, 0.75, 1, 0]],
    inset: [0.16, 0, 0.16, 0],
    parts: (w, h) => [S(p`M${w * 0.14} 0H${w * 0.86}V${h}H${w * 0.14}Z`), L(p`M0 ${h * 0.35}H${w * 0.14}M0 ${h * 0.75}H${w * 0.14}M${w * 0.86} ${h * 0.35}H${w}M${w * 0.86} ${h * 0.75}H${w}`)],
  },
  valve: {
    symbol: true,
    ports: [[0, 0.65, -1, 0], [1, 0.65, 1, 0], [0.5, 0, 0, -1]],
    parts: (w, h) => [S(p`M0 ${h * 0.3}L${w} ${h}V${h * 0.3}L0 ${h}Z`), L(p`M${w / 2} ${h * 0.65}V${h * 0.12}M${w * 0.3} ${h * 0.12}H${w * 0.7}`)],
  },
  controlvalve: {
    symbol: true,
    ports: [[0, 0.72, -1, 0], [1, 0.72, 1, 0], [0.5, 0, 0, -1]],
    parts: (w, h) => [
      S(p`M0 ${h * 0.44}L${w} ${h}V${h * 0.44}L0 ${h}Z`),
      L(p`M${w / 2} ${h * 0.72}V${h * 0.24}`),
      S(p`M${w * 0.22} ${h * 0.24}A${w * 0.28} ${h * 0.24} 0 0 1 ${w * 0.78} ${h * 0.24}Z`),
    ],
  },
  pump: {
    symbol: true,
    outline: 'ellipse',
    ports: SIDES,
    parts: (w, h) => [S(ellipse(w / 2, h / 2, w / 2, h / 2)), L(p`M${w * 0.29} ${h * 0.05}L${w} ${h / 2}L${w * 0.29} ${h * 0.95}`)],
  },
  tank: {
    ports: SIDES,
    parts: (w, h) => {
      const r = Math.min(h * 0.16, w / 2);
      return [S(p`M0 ${r}Q0 0 ${w / 2} 0Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w / 2} ${h}Q0 ${h} 0 ${h - r}Z`)];
    },
  },
  instrument: { symbol: true, outline: 'ellipse', ports: SIDES, inset: [0.05, 0.05, 0.05, 0.05], parts: (w, h) => [S(ellipse(w / 2, h / 2, w / 2, h / 2))] },
  instrumentpanel: { symbol: true, outline: 'ellipse', ports: SIDES, inset: [0.05, 0.02, 0.05, 0.5], parts: (w, h) => [S(ellipse(w / 2, h / 2, w / 2, h / 2)), L(p`M0 ${h / 2}H${w}`)] },
};

const it = (name: string, shape: string, w: number, h: number, text?: string): LibraryItem => ({
  key: `${shape}:${name}`, name, shape, w, h, text,
});

export const LIBRARY: LibraryGroup[] = [
  {
    name: 'Basic shapes',
    items: [
      it('Rectangle', 'rect', 160, 100), it('Rounded rectangle', 'round', 160, 100), it('Ellipse', 'ellipse', 160, 100),
      it('Circle', 'ellipse', 120, 120), it('Triangle', 'triangle', 130, 110), it('Right triangle', 'rtriangle', 130, 110),
      it('Diamond', 'diamond', 140, 110), it('Parallelogram', 'parallelogram', 160, 90), it('Trapezoid', 'trapezoid', 160, 90),
      it('Pentagon', 'pentagon', 120, 116), it('Hexagon', 'hexagon', 150, 110), it('Star', 'star', 130, 130),
      it('Block arrow', 'blockarrow', 160, 90), it('Callout', 'callout', 170, 120), it('Cylinder', 'cylinder', 110, 130),
    ],
  },
  {
    name: 'Flowchart',
    items: [
      it('Start / End', 'terminator', 150, 60, 'Start'), it('Process', 'rect', 160, 80, 'Process'), it('Decision', 'diamond', 160, 120, 'Yes / No?'),
      it('Input / Output', 'parallelogram', 170, 80, 'Input'), it('Subprocess', 'subprocess', 170, 80, 'Subprocess'), it('Document', 'document', 150, 100, 'Document'),
      it('Database', 'cylinder', 110, 120, 'Data'), it('Manual input', 'manualinput', 150, 80, 'Manual'), it('Delay', 'delay', 140, 80, 'Delay'),
      it('Display', 'display', 160, 80, 'Display'), it('Connector point', 'ellipse', 50, 50, 'A'),
    ],
  },
  {
    name: 'Control systems',
    items: [
      it('Transfer function', 'rect', 140, 80, 'G(s)'), it('Controller', 'rect', 140, 80, 'C(s)'), it('Feedback element', 'rect', 140, 80, 'H(s)'),
      it('Summing junction (+ −)', 'sum', 60, 60), it('Summing junction (+ +)', 'sumplus', 60, 60), it('Summing junction', 'sumplain', 60, 60),
      it('Gain', 'gain', 100, 90, 'K'), it('Take-off point', 'junction', 12, 12), it('PID controller', 'rect', 140, 80, 'PID'),
      it('Integrator', 'rect', 90, 80, '1/s'), it('Derivative', 'rect', 90, 80, 's'), it('Time delay', 'rect', 110, 80, 'e⁻ᵀˢ'),
      it('Step input', 'step', 90, 80), it('Ramp input', 'ramp', 90, 80), it('Sine input', 'sine', 90, 80),
      it('Saturation', 'saturation', 90, 80), it('Relay', 'relay', 90, 80), it('Scope', 'scope', 90, 90),
    ],
  },
  {
    name: 'Electronics',
    items: [
      it('Resistor', 'resistor', 120, 36), it('Resistor (IEC)', 'resistoriec', 120, 36), it('Potentiometer', 'potentiometer', 120, 70),
      it('Capacitor', 'capacitor', 100, 50), it('Polarised capacitor', 'capacitorpol', 100, 50), it('Inductor', 'inductor', 120, 40),
      it('Transformer', 'transformer', 100, 110), it('Diode', 'diode', 100, 50), it('Zener diode', 'zener', 100, 50),
      it('LED', 'led', 100, 60), it('Battery', 'battery', 100, 56), it('DC source', 'sourcedc', 110, 60),
      it('AC source', 'sourceac', 110, 60), it('Current source', 'sourcei', 110, 60), it('Ground', 'ground', 44, 40),
      it('Switch', 'switch', 110, 50), it('Push button', 'pushbutton', 110, 50), it('Fuse', 'fuse', 100, 40),
      it('Lamp', 'lamp', 110, 60), it('Voltmeter', 'meter', 110, 60, 'V'), it('Ammeter', 'meter', 110, 60, 'A'),
      it('NPN transistor', 'npn', 90, 90), it('PNP transistor', 'pnp', 90, 90), it('N-MOSFET', 'nmos', 90, 100),
      it('P-MOSFET', 'pmos', 90, 100), it('Op-amp', 'opamp', 130, 100), it('Junction', 'junction', 12, 12),
    ],
  },
  {
    name: 'Logic gates',
    items: [
      it('AND', 'and', 110, 70), it('OR', 'or', 110, 70), it('NOT', 'not', 100, 60), it('NAND', 'nand', 110, 70),
      it('NOR', 'nor', 110, 70), it('XOR', 'xor', 110, 70), it('XNOR', 'xnor', 110, 70), it('Buffer', 'buffer', 100, 60),
    ],
  },
  {
    name: 'Automation',
    items: [
      it('NO contact', 'contactno', 100, 50), it('NC contact', 'contactnc', 100, 50), it('Coil', 'coil', 100, 50),
      it('Function block', 'fblock', 160, 120, 'FB'), it('On-delay timer', 'fblock', 160, 120, 'TON'), it('Counter', 'fblock', 160, 120, 'CTU'),
      it('PLC', 'rect', 140, 180, 'PLC'), it('HMI', 'round', 150, 100, 'HMI'), it('Motor', 'instrument', 70, 70, 'M'),
      it('Pump', 'pump', 70, 70), it('Valve', 'valve', 90, 60), it('Control valve', 'controlvalve', 90, 90),
      it('Tank', 'tank', 120, 160, 'Tank'), it('Field instrument', 'instrument', 64, 64, 'TT'), it('Panel instrument', 'instrumentpanel', 64, 64, 'TIC'),
    ],
  },
];

export const shapeDef = (id: string): ShapeDef => SHAPES[id] ?? SHAPES.rect;
export const shapePorts = (id: string): Port[] => shapeDef(id).ports ?? SIDES;
export const BOX_PORTS = SIDES;
