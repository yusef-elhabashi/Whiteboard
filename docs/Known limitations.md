# Known limitations

**Installing**

* The installer is not signed with a paid certificate, so Windows SmartScreen may warn about an unknown publisher.
* It was tested on one computer (Windows 11 Pro, 64-bit). Windows on ARM is not covered.

**Drawing**

* Pen pressure, touch and pinch were tested with simulated browser input, not with a physical pen or touchscreen. A real touchpad was not tested by hand either.
* *Parts of ink* erases pen and highlighter strokes only. Shapes, lines and text are always erased whole. Notes and images are never erased; delete them with Del.
* Connectors choose their own route. You can switch between straight, right-angled and curved, but not drag single bends.
* Symbols can be rotated but not mirrored.
* Formatting applies to a whole text object, not to single words. There is no equation editor; the Ω button offers common technical characters.

**Saving**

* If the power fails or Windows crashes, up to about two seconds of the latest work can be lost. A normal close saves everything.
* Undo history ends when a board is closed. Earlier versions cover that case.
* One board is open at a time. Opening a `.wboard` file adds a copy to your library; the original file is not changed.

**Import and export**

* Images: PNG, JPG, GIF (first frame), WebP, BMP and SVG. HEIC and TIFF are not supported.
* PNG exports are limited to 14,000 pixels per side and 120 megapixels. Larger boards are scaled down, and the app says so.
* A PDF is always one page. *Fit drawing* pages are limited to 190 inches; larger boards are scaled down.
* SVG files refer to Windows fonts such as Segoe UI, so text can look different on systems without them. PDF files contain their fonts.
* There is no direct printing. Export a PDF and print that.
