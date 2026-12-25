import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';

const require = createRequire(import.meta.url);
const font = (name: string) => require.resolve(`dejavu-fonts-ttf/ttf/${name}.ttf`);

export const zl = (grosze: number) => `${(grosze / 100).toFixed(2).replace('.', ',')} zł`;

/** CSV dla polskiego Excela; komórki zaczynające się od =+-@ są unieszkodliwiane. */
export function csv(rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?( zł)?$/.test(s)) s = `'${s}`;
    return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return `﻿${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}

export function pdf(title: string, sections: { heading: string; rows: [string, string][]; total: string }[]) {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.font(font('DejaVuSans-Bold')).fontSize(16).text(title);
    doc.font(font('DejaVuSans')).fontSize(9).text('Zestawienie wewnętrzne – nie jest fakturą ani dokumentem podatkowym.');
    for (const s of sections) {
      doc.moveDown().font(font('DejaVuSans-Bold')).fontSize(12).text(s.heading);
      doc.font(font('DejaVuSans')).fontSize(10);
      for (const [name, amount] of s.rows) {
        const y = doc.y;
        doc.text(name, 48, y, { width: 380 });
        const after = doc.y;
        doc.text(amount, 440, y, { width: 107, align: 'right' });
        doc.y = Math.max(after, doc.y);
        doc.x = 48;
      }
      doc.moveDown(0.3).font(font('DejaVuSans-Bold')).text(s.total, 48, doc.y, { width: 499, align: 'right' });
    }
    doc.end();
  });
}
