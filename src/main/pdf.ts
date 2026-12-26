import { app, BrowserWindow } from 'electron';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { PdfRequest } from '../shared/types';

/** Prints an SVG through Chromium, so shapes and (Arabic) text stay vector in the PDF. */
export async function renderPdf(req: PdfRequest): Promise<Uint8Array> {
  const { pageWidth: w, pageHeight: h } = req;
  const html = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>@page{size:${w}in ${h}in;margin:0}html,body{margin:0;padding:0;background:${/^#[0-9a-f]{6}$/i.test(req.background) ? req.background : '#ffffff'}}
svg{display:block;width:${w}in;height:${h}in;break-inside:avoid;max-height:${h - 0.005}in}</style>${req.svg.replace('<svg ', '<svg preserveAspectRatio="none" ')}`;
  const file = path.join(app.getPath('temp'), `whiteboard-${randomUUID()}.html`);
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, javascript: false, spellcheck: false },
  });
  try {
    await fs.writeFile(file, html, 'utf8');
    await win.loadFile(file);
    return await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: { width: w, height: h },
    });
  } finally {
    win.destroy();
    await fs.rm(file, { force: true });
  }
}
