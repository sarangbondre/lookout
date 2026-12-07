// Saves a WhatsApp login QR code as qr.html (an SVG you can open and scan).
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const QRCode = require("qrcode-terminal/vendor/QRCode");
const QRErrorCorrectLevel = require("qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel");

export const QR_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "qr.html");

export function qrSvg(text, cell = 8, quiet = 4) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.L);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const size = (n + quiet * 2) * cell;
  let rects = "";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c))
        rects += `<rect x="${(c + quiet) * cell}" y="${(r + quiet) * cell}" width="${cell}" height="${cell}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
}

export function writeQrFile(text) {
  const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="20"><title>GroupWatch – link WhatsApp</title>
<body style="font-family:system-ui;text-align:center;padding:24px">
<h2>Scan with the company phone</h2>
<p>WhatsApp › Linked devices › Link a device. The code changes about every 20 seconds; this page reloads itself.</p>
${qrSvg(text)}
<p style="color:#666">Saved ${new Date().toLocaleTimeString()}</p></body>`;
  writeFileSync(QR_FILE, html);
  return QR_FILE;
}

export function clearQrFile() {
  writeFileSync(QR_FILE, `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;text-align:center;padding:24px"><h2>Linked. You can close this page.</h2></body>`);
}
