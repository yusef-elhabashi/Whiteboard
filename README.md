# Whiteboard

A personal, offline whiteboard for Windows 11: an endless canvas for handwriting, notes and engineering diagrams. No account, no cloud, no internet connection.

![A control loop drawn in Whiteboard](docs/screenshot.png)

## Install

1. Download `Whiteboard Setup.exe` from this repository's **Releases** page and run it. No installer there yet? Build it yourself, see [For developers](#for-developers).
2. Windows SmartScreen may say the publisher is unknown, because the installer is not signed with a paid certificate. Choose **More info**, then **Run anyway**.
3. Pick a folder (or keep the suggested one) and finish. Administrator rights are not needed when installing just for you.

Start **Whiteboard** from the Start menu or the desktop. To remove it, use *Settings > Apps > Installed apps*. Your boards are kept when you uninstall.

## Using it

| You want to | Do this |
| --- | --- |
| Draw | Pick the pen or highlighter. The bar at the top sets colour, thickness and opacity. |
| Erase | *Whole objects* removes what you touch. *Parts of ink* cuts through pen strokes only. Notes and images are never erased by accident; delete those with <kbd>Del</kbd>. |
| Add a shape | Pick a tool and drag, or click for the standard size. The last toolbar button opens 90+ flowchart, control, electronics, logic and automation symbols. |
| Write | Text tool, or double-click an empty spot. Double-click a shape, note or line to label it. Arabic and English are detected automatically, line by line. The Ω button inserts technical characters while you type. |
| Connect shapes | Use Line, Arrow or Connector and start or end on a shape. You can also select a shape and drag one of the four dots around it. Connections stay attached when shapes move. |
| Bend, curve or re-head a connector | Select it and open *Connector style*. |
| Align, distribute, group, lock | Select several objects; the buttons appear in the top bar. |
| Add pictures | Image button, drag files in, or paste with <kbd>Ctrl</kbd>+<kbd>V</kbd>. |
| Move around | Two-finger scroll, mouse wheel, right- or middle-drag, or hold <kbd>Space</kbd> and drag. <kbd>Ctrl</kbd>+wheel or pinch zooms. *Settings* can make the plain wheel zoom instead. |
| Use the grid | *Settings* (gear): dots or lines, spacing, snapping and alignment guides. |
| Export | *Export*: PNG, PDF, SVG or an editable `.wboard` file, for the whole board or the selection. |

All shortcuts: press <kbd>F1</kbd> or see [Keyboard shortcuts](docs/Keyboard%20shortcuts.md).

## Your data

Boards save themselves about half a second after each change, and always when you close the window. They live in

    %APPDATA%\Whiteboard\library

* `boards` – one JSON file per board, with the previous save next to it (`.bak`)
* `backups` – up to 12 earlier versions per board, taken at most every five minutes while you work (*Boards > ⋯ > Earlier versions*)
* `assets` – images; `thumbs` – previews

If a file is damaged, Whiteboard opens the last good copy and keeps the damaged one as `.damaged`. Deleted boards go to a bin first. To back everything up, copy the `library` folder; to move one board to another computer, export it as a board file.

## For developers

Run these in the project folder. Requirements: Windows and Node.js 22.12 or newer. Everything else is installed inside the project folder.

    npm install
    npx install-electron    downloads the Electron runtime
    npm start               build and run
    npm test                unit tests
    npm run test:e2e        end-to-end tests in the real app (npm run build first)
    npm run dist            build the installer into release/

`WB_EXE=<path to Whiteboard.exe> npm run test:e2e` tests a packaged or installed copy. The tests use temporary data folders and never touch your boards.

More: [Architecture](docs/ARCHITECTURE.md) · [Known limitations](docs/Known%20limitations.md) · [Testing report](docs/Testing%20report.md)

## License

[MIT](LICENSE)
