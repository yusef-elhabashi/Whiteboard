# Architecture

## Stack

* **Electron** – chosen over Tauri because Rust and its Windows toolchain were not installed and would have to be added system-wide. Electron also ships its own Chromium, so Arabic shaping, PDF output and pen input behave the same on every PC.
* **React + TypeScript + Vite** for the interface.
* **Own Canvas 2D engine** for the board. Existing whiteboard kits either restrict production use or bring their own look and data model. The only drawing dependency is `perfect-freehand` (pressure-sensitive outlines). `lucide-react` supplies the icons.

## Layers

| Folder | Responsibility |
| --- | --- |
| `src/main` | Window, file dialogs, `storage.ts` (library on disk), `pdf.ts`. The only code with file access. |
| `src/preload` | The narrow, typed bridge `window.api`. The page itself is sandboxed. |
| `src/shared` | Types for documents and the bridge. |
| `src/renderer/canvas` | The engine; no React and no file access except the `useEditor` hook in `editor.ts`. |
| `src/renderer/services` | Autosave session, export, clipboard, images, commands and shortcuts. |
| `src/renderer/ui` | React components. |

## Engine

* **Document**: an ordered list of immutable elements (`stroke`, `shape`, `line`, `text`, `note`, `image`). Editing replaces only the elements that change, so undo steps share memory and comparing two states is cheap.
* **Editor** (`editor.ts`): state, selection, history (300 steps) and all commands. A drag runs as a *gesture*, which becomes a single undo step.
* **Primitives** (`primitives.ts`): every element becomes a short list of paths, text lines and images. The canvas painter and the SVG/PDF exporter paint the same list, so exports match the screen.
* **Renderer** (`renderer.ts`): one canvas for the board and one for handles and live ink. Only changed areas are repainted, and panning shifts existing pixels. On very heavy boards zooming scales the last picture and sharpens it when the gesture ends.
* **Connectors** (`connectors.ts`): line ends store the element and port they are attached to. After each change the affected lines are resolved again. Right-angled routes are chosen by scoring a small set of candidate paths.
* **Symbols** (`shapes.ts`): each symbol is a function from size to SVG path data plus connection ports. To add one, add it to `SHAPES` and list it in `LIBRARY`.

## Saving

1. Changes are written 0.5 s after the last edit, and at least every 2 s during continuous work. Unchanged elements reuse their cached JSON.
2. Files are written to a temporary file, flushed to disk and renamed over the old one. The previous save is kept as `.bak`; snapshots go to `backups`.
3. Loading falls back from the file to `.bak` to the newest snapshot. Every element is validated, and unreadable ones are skipped with a message.
4. A lock file reveals an unexpected shutdown, and the last board is reopened with a notice.
5. The window only closes once the last save succeeded, or after you confirm.

## Board file format (`.wboard`)

UTF-8 JSON: `format`, `version`, `id`, `name`, `createdAt`, `updatedAt`, `view`, `settings`, `elements` and `assets` (images as base64). `src/shared/types.ts` documents every field. Coordinates are in pixels at 100% zoom, rotation is in radians, and stroke points are `x, y, pressure` relative to the element.

## Security and privacy

Every request that is not a local resource is blocked in the main process, a content security policy forbids remote code, navigation and new windows are refused, and spell checking is off because it would download dictionaries.
