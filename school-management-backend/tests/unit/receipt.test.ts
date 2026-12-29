import { buffer } from 'node:stream/consumers';
import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { drawReceipt, type ReceiptView } from '../../src/modules/fees/receipt.pdf.ts';
import { amountInWords } from '../../src/shared/amount-words.ts';

const view: ReceiptView = {
  school: { name: 'Test School', address: 'Pune', contact: '', brandColor: '#172554', currency: 'INR', locale: 'en-IN', logo: null },
  receiptNumber: 'RCT00001', paidOn: '2026-05-01', method: 'Cash', reference: null, receivedBy: null,
  student: { name: 'A Student', admissionNumber: 'ADM1', className: null, session: null },
  lines: [{ title: 'Term 1', invoiceNumber: 'INV00001', amount: '100.00' }], advance: '0.00', amount: '100.00', refunded: '0.00',
};
const pages = async (v: ReceiptView) => {
  const doc = new PDFDocument({ size: 'A5', margin: 0, compress: false });
  drawReceipt(doc, v);
  doc.end();
  return (await buffer(doc)).toString('latin1').match(/\/Type \/Page\b/g)!.length;
};
describe('fee receipt', () => {
  it.each([['0', 'Zero rupees only'], ['1.00', 'One rupee only'], ['0.50', 'Fifty paise only'], ['100.00', 'One hundred rupees only'], ['21.05', 'Twenty-one rupees and five paise only'], ['1234567.50', 'Twelve lakh thirty-four thousand five hundred sixty-seven rupees and fifty paise only'], ['99999999.99', 'Nine crore ninety-nine lakh ninety-nine thousand nine hundred ninety-nine rupees and ninety-nine paise only']])('writes %s as words', (amount, expected) => expect(amountInWords(amount, 'INR')).toBe(expected));
  it('leaves words out for other currencies', () => expect(amountInWords('5.00', 'USD')).toBeNull());
  it('stays on one page for a usual payment and continues for a long one', async () => {
    expect(await pages(view)).toBe(1);
    expect(await pages({ ...view, lines: Array.from({ length: 50 }, (_, i) => ({ ...view.lines[0]!, title: `Term ${i}` })) })).toBeGreaterThan(3);
  });
  it('is still drawn when the logo is damaged or the school colour is light', async () => {
    expect(await pages({ ...view, school: { ...view.school, logo: Buffer.from('not a picture'), brandColor: '#FFFFFF' }, refunded: '100.00' })).toBe(1);
  });
});
