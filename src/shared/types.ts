/** Types shared by the main process, the preload bridge and the renderer. */

export type ColorToken = string; // 'ink' (adapts to the theme) or a CSS hex colour

export interface BaseElement {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Radians, clockwise, around the centre of the box. */
  rotation: number;
  opacity: number;
  locked: boolean;
  /** Group ids, innermost first. */
  groups: string[];
}

export interface StrokeElement extends BaseElement {
  type: 'stroke';
  /** Flat list: x, y, pressure, x, y, pressure… relative to (x, y). */
  points: number[];
  color: ColorToken;
  size: number;
  highlighter: boolean;
  /** True when the points carry real stylus pressure. */
  pressure: boolean;
}

export type DashStyle = 'solid' | 'dashed' | 'dotted';
export type TextAlign = 'auto' | 'left' | 'center' | 'right';
export type FontFamily = 'sans' | 'serif' | 'mono' | 'hand';

export interface TextProps {
  text: string;
  fontSize: number;
  fontFamily: FontFamily;
  bold: boolean;
  italic: boolean;
  align: TextAlign;
  textColor: ColorToken;
}

export interface ShapeElement extends BaseElement, TextProps {
  type: 'shape';
  shape: string;
  color: ColorToken;
  fill: ColorToken | 'none';
  strokeWidth: number;
  dash: DashStyle;
}

export interface TextElement extends BaseElement, TextProps {
  type: 'text';
  /** When true the box hugs the text; when false text wraps at w. */
  autoWidth: boolean;
}

export interface NoteElement extends BaseElement, TextProps {
  type: 'note';
  noteColor: string;
}

export interface ImageElement extends BaseElement {
  type: 'image';
  assetId: string;
}

export type Routing = 'straight' | 'elbow' | 'curve';
export type ArrowHead = 'none' | 'arrow' | 'triangle' | 'dot';

export interface Binding {
  id: string;
  /** Port index on the target, or -1 to follow the outline automatically. */
  port: number;
}

export interface LineEnd {
  x: number;
  y: number;
  bind: Binding | null;
}

export interface LineElement extends BaseElement, TextProps {
  type: 'line';
  start: LineEnd;
  end: LineEnd;
  routing: Routing;
  /** Resolved path in board coordinates: flat x, y list. */
  path: number[];
  headStart: ArrowHead;
  headEnd: ArrowHead;
  color: ColorToken;
  strokeWidth: number;
  dash: DashStyle;
}

export type BoardElement =
  | StrokeElement
  | ShapeElement
  | TextElement
  | NoteElement
  | ImageElement
  | LineElement;

export type GridStyle = 'none' | 'dots' | 'lines';

export interface BoardSettings {
  grid: GridStyle;
  gridSize: number;
  snapToGrid: boolean;
  guides: boolean;
}

export interface View {
  x: number;
  y: number;
  zoom: number;
}

export interface BoardDoc {
  format: 'whiteboard-board';
  version: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  view: View;
  settings: BoardSettings;
  elements: BoardElement[];
}

export interface PortableAsset {
  mime: string;
  data: string; // base64
}

/** The single-file native format (*.wboard): a board plus its images. */
export interface PortableBoard extends BoardDoc {
  assets: Record<string, PortableAsset>;
}

export interface BoardMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  openedAt: number;
  deletedAt: number | null;
  count: number;
}

export interface BackupInfo {
  file: string;
  savedAt: number;
  size: number;
}

export type ThemeSetting = 'light' | 'dark' | 'system';

export interface AppSettings {
  theme: ThemeSetting;
  wheel: 'pan' | 'zoom';
  lastBoardId: string | null;
  tools: Record<string, unknown>;
}

export interface LoadResult {
  json: string;
  /** Where the content came from when the main file was unusable. */
  source: 'main' | 'previous' | 'backup';
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface StartupInfo {
  settings: AppSettings;
  uncleanExit: boolean;
  openFile: string | null;
  version: string;
}

export interface SaveRequest {
  kind: 'png' | 'svg' | 'wboard' | 'pdf';
  name: string;
  data: string | Uint8Array;
}

export interface PdfRequest {
  name: string;
  svg: string;
  /** Page size in inches. */
  pageWidth: number;
  pageHeight: number;
  /** CSS colour of the page. */
  background: string;
}

export interface PickedImage {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export interface WhiteboardApi {
  startup(): Promise<StartupInfo>;
  settings: { set(patch: Partial<AppSettings>): Promise<void> };
  boards: {
    list(): Promise<BoardMeta[]>;
    create(name: string): Promise<Result<string>>;
    load(id: string): Promise<Result<LoadResult>>;
    save(id: string, json: string, count: number, updatedAt: number): Promise<Result<null>>;
    saveThumb(id: string, bytes: Uint8Array): Promise<void>;
    thumb(id: string): Promise<Uint8Array | null>;
    rename(id: string, name: string): Promise<Result<null>>;
    duplicate(id: string): Promise<Result<string>>;
    trash(id: string): Promise<Result<null>>;
    restore(id: string): Promise<Result<null>>;
    deleteForever(id: string): Promise<Result<null>>;
    backups(id: string): Promise<BackupInfo[]>;
    restoreBackup(id: string, file: string): Promise<Result<null>>;
    importPortable(json: string): Promise<Result<string>>;
  };
  assets: {
    put(bytes: Uint8Array, mime: string): Promise<Result<string>>;
    get(id: string): Promise<{ mime: string; bytes: Uint8Array } | null>;
  };
  files: {
    save(req: SaveRequest): Promise<Result<string | null>>;
    savePdf(req: PdfRequest): Promise<Result<string | null>>;
    pickImages(multiple: boolean): Promise<Result<PickedImage[]>>;
    pickBoard(): Promise<Result<string | null>>;
    readBoard(path: string): Promise<Result<string>>;
    reveal(path: string): Promise<void>;
  };
  clipboard: {
    exec(cmd: 'copy' | 'cut' | 'paste'): Promise<void>;
  };
  setChrome(dark: boolean): Promise<void>;
  /** Called before the window closes; resolves to an error text when saving failed. */
  onFlush(cb: () => Promise<string | null>): void;
  onOpenFile(cb: (path: string) => void): void;
}
