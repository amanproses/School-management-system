import { createRequire } from 'node:module';
import { amountInWords } from '../../shared/amount-words.ts';

const require = createRequire(import.meta.url);
const face = (name: string) => require.resolve(`dejavu-fonts-ttf/ttf/${name}.ttf`);
const fonts = { regular: face('DejaVuSansCondensed'), bold: face('DejaVuSansCondensed-Bold'), italic: face('DejaVuSansCondensed-Oblique'), title: face('DejaVuSerifCondensed-Bold') };

export interface ReceiptView {
  school: { name: string; address: string; contact: string; brandColor: string; currency: string; locale: string; /** PNG or JPEG */ logo: Buffer | null };
  receiptNumber: string; paidOn: string; method: string; reference: string | null; receivedBy: string | null;
  student: { name: string; admissionNumber: string; className: string | null; session: string | null };
  lines: { title: string; invoiceNumber: string; amount: string }[];
  advance: string; amount: string; refunded: string;
}
type Doc = PDFKit.PDFDocument;
const [ink, muted, hairline, gold] = ['#0F172A', '#56657B', '#DDE3EE', '#F2B134'];
const margin = 28;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Blends a colour towards another. 0 keeps it, 1 replaces it. */
const mix = (hex: string, to: string, share: number) => `#${rgb(hex).map((v, i) => Math.round(v + (rgb(to)[i]! - v) * share).toString(16).padStart(2, '0')).join('')}`;
const brightness = (hex: string) => { const [r, g, b] = rgb(hex); return (r! * 299 + g! * 587 + b! * 114) / 255_000; };

/** Outline drawings on a 100 by 100 field. */
const drawings = {
  cap: ['M0 38 L50 14 L100 38 L50 62 Z', 'M22 50 L22 74 Q50 92 78 74 L78 50', 'M100 38 L100 72'],
  book: ['M50 22 Q30 8 2 14 L2 80 Q30 74 50 90 Q70 74 98 80 L98 14 Q70 8 50 22 Z', 'M50 22 L50 90', 'M14 32 Q28 30 40 37', 'M14 48 Q28 46 40 53', 'M86 32 Q72 30 60 37', 'M86 48 Q72 46 60 53'],
  pencil: ['M14 72 L70 16 L86 32 L30 88 L8 94 Z', 'M58 28 L74 44', 'M14 72 L30 88'],
  globe: ['M50 8 A42 42 0 1 0 50.1 8 Z', 'M50 8 A20 42 0 1 0 50.1 8 Z', 'M8 50 L92 50', 'M15 28 L85 28', 'M15 72 L85 72'],
};
function draw(doc: Doc, name: keyof typeof drawings, x: number, y: number, size: number, color: string, opacity = 1, angle = 0) {
  const scale = size / 100;
  doc.save().translate(x, y).rotate(angle, { origin: [size / 2, size / 2] }).scale(scale).lineWidth(1.1 / scale).lineJoin('round').lineCap('round').strokeColor(color, opacity);
  for (const line of drawings[name]) doc.path(line).stroke();
  doc.restore();
}

export function drawReceipt(doc: Doc, v: ReceiptView) {
  const [width, height] = [doc.page.width, doc.page.height];
  const [left, right] = [margin, width - margin];
  const inner = right - left;
  const brand = v.school.brandColor;
  const light = brightness(brand) > 0.62;
  const [onBrand, strong, tint] = [light ? ink : '#FFFFFF', light ? mix(brand, '#000000', 0.55) : brand, mix(brand, '#FFFFFF', 0.94)];
  const format = new Intl.NumberFormat(v.school.locale, { style: 'currency', currency: v.school.currency, minimumFractionDigits: 2 });
  const money = (amount: string) => format.format(Number(amount));
  const date = new Intl.DateTimeFormat(v.school.locale, { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${v.paidOn}T00:00:00Z`));
  const font = (kind: keyof typeof fonts, size: number, color: string) => doc.font(fonts[kind]).fontSize(size).fillColor(color, 1);
  const label = (text: string, x: number, y: number, w: number, color = muted, align: 'left' | 'right' = 'left') => font('bold', 6.5, color).text(text.toUpperCase(), x, y, { width: w, characterSpacing: 0.7, align, lineBreak: false });
  /** Shrinks a value that is too long for its line, so an amount is never cut. */
  const fitted = (kind: keyof typeof fonts, size: number, color: string, text: string, w: number) => { let s = size; while (font(kind, s, color).widthOfString(text) > w && s > 6.6) s -= 0.4; };

  const pageFooter = () => {
    const y = height - 40;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(hairline).stroke();
    font('regular', 6.8, muted).text('This receipt was created by computer and needs no signature.', left, y + 9, { width: inner - 90, lineBreak: false });
    font('bold', 6.8, muted).text(v.receiptNumber, right - 90, y + 9, { width: 90, align: 'right', lineBreak: false });
    doc.rect(0, height - 8, width, 8).fill(brand);
    doc.rect(0, height - 10, width, 2).fill(gold);
  };

  // Letterhead
  doc.rect(0, 0, width, 102).fill(brand);
  doc.save().rect(0, 0, width, 102).clip();
  draw(doc, 'globe', width - 78, -22, 92, onBrand, 0.14);
  draw(doc, 'book', width - 150, 50, 66, onBrand, 0.12, -10);
  draw(doc, 'pencil', width - 70, 62, 46, onBrand, 0.14, 8);
  doc.restore();
  doc.rect(0, 102, width, 3).fill(gold);
  doc.roundedRect(left, 24, 54, 54, 10).fill('#FFFFFF');
  let hasLogo = false;
  if (v.school.logo) {
    try {
      doc.save().roundedRect(left + 5, 29, 44, 44, 6).clip().image(v.school.logo, left + 5, 29, { fit: [44, 44], align: 'center', valign: 'center' });
      hasLogo = true;
    } catch {
      // A damaged picture must not stop a receipt. The drawn emblem below takes its place.
      hasLogo = false;
    }
    doc.restore();
  }
  if (!hasLogo) draw(doc, 'cap', left + 11, 35, 32, strong);
  const nameWidth = inner - 68;
  font('title', 15, onBrand);
  const nameHeight = Math.min(doc.heightOfString(v.school.name, { width: nameWidth }), 38);
  const detailHeight = [v.school.address, v.school.contact].filter(Boolean).length * 11;
  let top = 51 - (nameHeight + 4 + detailHeight) / 2;
  doc.text(v.school.name, left + 68, top, { width: nameWidth, height: 38, ellipsis: true });
  top += nameHeight + 4;
  for (const line of [v.school.address, v.school.contact].filter(Boolean)) {
    font('regular', 7.4, light ? ink : mix(brand, '#FFFFFF', 0.85)).text(line, left + 68, top, { width: nameWidth, height: 10, ellipsis: true });
    top += 11;
  }

  // Title and state
  label('Fee receipt', left, 120, 180);
  font('title', 16, ink).text(v.receiptNumber, left, 130, { width: 220, lineBreak: false });
  const [paid, refunded] = [Number(v.amount), Number(v.refunded)];
  const [state, stateColor] = refunded >= paid ? ['REFUNDED', '#B4233C'] : refunded > 0 ? ['PARTLY REFUNDED', '#A34F08'] : ['PAID', '#0B7A55'];
  font('bold', 8, stateColor);
  const pill = doc.widthOfString(state, { characterSpacing: 0.8 }) + 32;
  doc.roundedRect(right - pill, 126, pill, 21, 10.5).fillAndStroke(mix(stateColor, '#FFFFFF', 0.9), mix(stateColor, '#FFFFFF', 0.55));
  doc.circle(right - pill + 13, 136.5, 2.6).fill(stateColor);
  font('bold', 8, stateColor).text(state, right - pill + 20, 131.5, { characterSpacing: 0.8, lineBreak: false });

  // Amount
  let y = 160;
  const inWords = amountInWords(v.amount, v.school.currency);
  font('italic', 7.8, muted);
  const wordsHeight = inWords ? doc.heightOfString(inWords, { width: inner - 100 }) : 0;
  const amountBox = 44 + wordsHeight + (inWords ? 10 : 4);
  doc.save().roundedRect(left, y, inner, amountBox, 8).clip();
  doc.rect(left, y, inner, amountBox).fill(tint);
  doc.rect(left, y, 4, amountBox).fill(gold);
  draw(doc, 'cap', right - 76, y + amountBox / 2 - 32, 62, strong, 0.18, -6);
  doc.restore();
  label('Amount received', left + 16, y + 11, 200);
  fitted('bold', 21, strong, money(v.amount), inner - 110);
  doc.text(money(v.amount), left + 16, y + 20, { lineBreak: false });
  if (inWords) font('italic', 7.8, muted).text(inWords, left + 16, y + 48, { width: inner - 100 });
  y += amountBox + 14;

  // Student and payment, side by side
  const gap = 12;
  const half = (inner - gap) / 2;
  const facts = (title: string, items: [string, string | null][], x: number, start: number) => {
    label(title, x + 10, start + 10, half - 20, strong);
    let at = start + 25;
    for (const [name, value] of items) {
      if (!value) continue;
      font('regular', 7.4, muted).text(name, x + 10, at + 0.6, { width: 50, lineBreak: false });
      fitted('bold', 8.2, ink, value, half - 70);
      doc.text(value, x + 60, at, { width: half - 69 });
      at = Math.max(doc.y, at + 10) + 4;
    }
    return at + 5;
  };
  const cards: [string, [string, string | null][]][] = [
    ['Student', [['Name', v.student.name], ['Admission', v.student.admissionNumber], ['Class', v.student.className], ['Session', v.student.session]]],
    ['Payment', [['Date', date], ['Method', v.method], ['Reference', v.reference], ['Received by', v.receivedBy]]],
  ];
  const ends = cards.map(([title, items], i) => facts(title, items, left + i * (half + gap), y));
  const cardHeight = Math.max(...ends) - y;
  cards.forEach((_, i) => doc.roundedRect(left + i * (half + gap), y, half, cardHeight, 8).lineWidth(0.7).strokeColor(hairline).stroke());
  y += cardHeight + 14;

  // What the money was for
  const bottom = height - 52;
  const tableHead = () => {
    doc.roundedRect(left, y, inner, 20, 5).fill(brand);
    label('No.', left + 10, y + 6.5, 24, onBrand);
    label('Paid for', left + 36, y + 6.5, 160, onBrand);
    label('Amount', right - 110, y + 6.5, 100, onBrand, 'right');
    y += 22;
  };
  const nextPage = () => {
    pageFooter();
    doc.addPage();
    doc.rect(0, 0, width, 8).fill(brand);
    doc.rect(0, 8, width, 2).fill(gold);
    fitted('title', 11, ink, v.school.name, inner - 104);
    doc.text(v.school.name, left, 24, { width: inner - 100, height: 14, ellipsis: true });
    font('bold', 8, muted).text(v.receiptNumber, right - 100, 27, { width: 100, align: 'right', lineBreak: false });
    y = 50;
  };
  tableHead();
  const rows = [...v.lines.map((l) => ({ title: l.title, detail: `Invoice ${l.invoiceNumber}`, amount: l.amount })), ...(Number(v.advance) ? [{ title: 'Paid in advance', detail: 'Kept for later fees', amount: v.advance }] : [])];
  rows.forEach((r, i) => {
    font('bold', 8.6, ink);
    const titleHeight = doc.heightOfString(r.title, { width: inner - 156 });
    const rowHeight = titleHeight + 20;
    if (y + rowHeight > bottom) { nextPage(); tableHead(); }
    if (i % 2) doc.rect(left, y, inner, rowHeight).fill(tint);
    font('regular', 8.2, muted).text(String(i + 1), left + 10, y + 6, { width: 22, lineBreak: false });
    font('bold', 8.6, ink).text(r.title, left + 36, y + 5, { width: inner - 156 });
    font('regular', 7, muted).text(r.detail, left + 36, y + 6 + titleHeight, { width: inner - 156, lineBreak: false });
    font('bold', 8.8, ink).text(money(r.amount), right - 110, y + 6, { width: 100, align: 'right', lineBreak: false });
    y += rowHeight;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(hairline).stroke();
  });

  // Totals
  const totals: [string, string][] = refunded ? [['Received', money(v.amount)], ['Refunded since', `– ${money(v.refunded)}`]] : [];
  const totalsHeight = totals.length * 15 + 42;
  if (y + totalsHeight > bottom) nextPage();
  y += 8;
  const boxLeft = left + inner * 0.42;
  for (const [name, value] of totals) {
    font('regular', 8.2, muted).text(name, boxLeft + 12, y, { lineBreak: false });
    font('bold', 8.4, ink).text(value, right - 130, y, { width: 120, align: 'right', lineBreak: false });
    y += 15;
  }
  doc.roundedRect(boxLeft, y, right - boxLeft, 28, 6).fill(brand);
  font('bold', 8.6, onBrand).text(refunded ? 'Amount kept' : 'Total received', boxLeft + 12, y + 9, { lineBreak: false });
  const kept = money((paid - refunded).toFixed(2));
  fitted('bold', 12, onBrand, kept, 110);
  doc.text(kept, right - 122, y + 7, { width: 112, align: 'right', lineBreak: false });
  font('italic', 8, muted).text('Thank you for your payment.', left, y + 9, { width: inner * 0.4, lineBreak: false });
  y += 40;
  // A quiet row of drawings, only where the page has room for it.
  if (bottom - y > 46) {
    const names = ['book', 'pencil', 'cap', 'globe', 'book', 'pencil', 'cap'] as const;
    names.forEach((name, i) => draw(doc, name, left + 6 + i * ((inner - 40) / (names.length - 1)), bottom - 34, 28, strong, 0.13, i % 2 ? 8 : -8));
  }
  pageFooter();
}
