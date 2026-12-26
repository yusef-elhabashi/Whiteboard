# Testing report

Version 1.0.0, 23 December 2026. Windows 11 Pro (build 26300), 12 threads, 16 GB RAM, 1920 × 1080 at 125%.

## Result

| Test set | What was tested | Passed |
| --- | --- | --- |
| End-to-end | The **installed** application, driven with mouse, keyboard, pen and touch input | 76 of 76 |
| Unit | Editing, geometry, routing, text layout, storage | 41 of 41 |
| Installer | Install, update over an existing copy, uninstall | passed |
| Offline | Network connections while the installed app was in use | none |

The end-to-end tests check the board files on disk as well as the screen. They ran in temporary data folders.

## Requested checks

| # | Check | Result | How |
| --- | --- | --- | --- |
| 1 | Launches | Pass | Installed app started from its own folder |
| 2 | Create and save a board | Pass | New board appears as a file |
| 3 | Draw, write, add shapes | Pass | Pen, highlighter, eraser, shapes, lines, text, notes, all 94 library symbols |
| 4 | Move, resize, delete | Pass | Single and multiple objects; also rotate, group, align, distribute, lock, order |
| 5 | Undo and redo | Pass | 40 steps back to an empty board and forward to an identical one |
| 6 | Arabic and English | Pass | Typed, mixed in one line, and checked by eye on the board and in PNG and PDF; shortcuts with an Arabic layout |
| 7 | Images | Pass | File, drop and clipboard; move, resize, rotate, replace; damaged file refused |
| 8 | Autosave | Pass | Every test above waits for the automatic save |
| 9 | Close and reopen | Pass | Closed straight after an edit and while typing |
| 10 | PNG and PDF | Pass | PDFs also opened with Windows' own PDF engine; SVG and board files too |
| 11 | Large boards | Pass | See below |
| 12 | No critical runtime errors | Pass | No page or console errors in any suite |

Recovery: the app process was killed while a board was open and nothing was lost; a half-destroyed board file was replaced by the last good copy; when saving was made impossible the app showed the error, kept the work and saved once it could.

## Large board (6,000 objects)

| Action | Average | 95% of frames within |
| --- | --- | --- |
| Open | 0.3 s | – |
| Move around | 144 fps | 7 ms |
| Zoom | 134 fps | 8 ms |
| Draw | 144 fps | 7 ms |
| Move selected objects | 144 fps | 7 ms |
| Move around with all 6,000 visible | 144 fps | 7 ms |

Measured with the installed app on this computer. Slower computers will show lower numbers.

## Problems found and fixed

* A click right after a drag was taken for a double-click.
* A new text box could lose the keyboard for a moment, so the first letters switched tools.
* The window could reopen off-screen after a monitor was unplugged.
* Zooming a very large board dropped frames.
* A see-through connector showed through its own label.
* Old "Undo" messages stayed visible after changing screens.
* Updating and then uninstalling left a file-type entry behind.

## Not tested

Physical pens, touchscreens and touchpads (input was simulated), other computers, and several monitors with different scaling. The installer's wizard pages were not clicked through; installation was tested in silent mode.
