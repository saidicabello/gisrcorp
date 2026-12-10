import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const logoPath = new URL('../src/restored-assets/logo-oso-gisr.jpg', import.meta.url);
const ink = rgb(0.065, 0.10, 0.17);
const slate = rgb(0.30, 0.36, 0.44);
const teal = rgb(0.08, 0.78, 0.68);
const white = rgb(1, 1, 1);
const mist = rgb(0.94, 0.97, 0.98);
const dateFormat = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Lima',
});
const numberFormat = new Intl.NumberFormat('es-PE');

export function voucherNumber(id) {
  return `GISR-${id.toUpperCase()}`;
}

export function voucherAmount(amountMinor, currency) {
  return new Intl.NumberFormat('es-PE', { style: 'currency', currency }).format(amountMinor / 100);
}

export async function renderVoucher(voucher) {
  const { number, concept, credits, currency, amountMinor, recordedAt, transactionId, mode } = voucher;
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedJpg(await readFile(logoPath));
  const date = new Date(recordedAt);
  doc.setTitle(`Voucher interno ${number}`);
  doc.setAuthor('GISRCORP');
  doc.setSubject('Recarga de créditos');
  doc.setCreationDate(date);
  doc.setModificationDate(date);

  const text = (value, x, y, size, color = ink, face = font) => {
    page.drawText(value.replaceAll('\u00a0', ' '), { x, y, size, color, font: face });
  };
  const rect = (x, y, width, height, color) => page.drawRectangle({ x, y, width, height, color });
  rect(0, 648, 596, 194, ink);
  rect(0, 646, 596, 3, teal);
  page.drawImage(logo, { x: 48, y: 749, width: 51, height: 51 });
  text('GISRCORP', 113, 775, 21, white, bold);
  text('ESTUDIO DE VIDEO', 114, 755, 10, teal, bold);
  text('Voucher interno de recarga', 48, 688, 29, white, bold);

  rect(48, 500, 499, 107, mist);
  text('IMPORTE CONFIRMADO', 68, 576, 10, slate, bold);
  text(voucherAmount(amountMinor, currency), 68, 532, 31, ink, bold);
  text(`Moneda: ${currency}`, 388, 532, 12, slate);

  const fields = [
    ['Identificador', number, 453],
    ['Fecha de confirmación', `${dateFormat.format(date)} (Lima)`, 412],
    ['Concepto', `${concept} · ${numberFormat.format(credits)} créditos`, 371],
    ['Estado', mode === 'demo' ? 'Confirmada · Demostración' : 'Confirmada', 330],
  ];
  for (const [label, value, y] of fields) {
    text(label, 48, y, 11, slate);
    text(value, 212, y, 11, ink, bold);
    rect(48, y - 16, 499, 0.7, mist);
  }
  text('Referencia de transacción', 48, 289, 11, slate);
  for (const [index, line] of transactionId.match(/.{1,34}/g).entries()) {
    text(line, 212, 289 - index * 15, 10, ink, bold);
  }

  rect(48, 74, 499, 76, mist);
  text('Documento interno · Sin validez tributaria', 66, 122, 13, ink, bold);
  text(mode === 'demo' ? 'Operación de demostración sin cobro real.' : 'Constancia interna de acreditación de saldo.', 66, 101, 11, slate);
  return Buffer.from(await doc.save());
}
