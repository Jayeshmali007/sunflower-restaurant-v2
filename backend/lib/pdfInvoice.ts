import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { InvoiceRecord, OrderItem, RestaurantSettings } from '../types.ts';

function formatMoney(amount: number): string {
  return `Rs. ${Number(amount || 0).toFixed(2)}`;
}

function formatMethodLabel(method: string): string {
  const map: Record<string, string> = {
    upi: 'UPI Payment',
    credit_card: 'Credit Card',
    debit_card: 'Debit Card',
    net_banking: 'Net Banking',
    cash: 'Cash',
    pay_at_table: 'Pay at Table (Cash/Counter)',
    gateway_other: 'Online Payment (Gateway)',
    card: 'Card',
  };
  return map[method] ?? method.replace(/_/g, ' ').toUpperCase();
}

function resolveLocalLogoBuffer(logoUrl: string | undefined): Buffer | null {
  try {
    const trimmed = (logoUrl ?? '').trim();
    if (trimmed.startsWith('data:image/png;base64,') || trimmed.startsWith('data:image/jpeg;base64,') || trimmed.startsWith('data:image/jpg;base64,')) {
      const base64 = trimmed.split(',')[1];
      if (base64) return Buffer.from(base64, 'base64');
    }

    const publicDirs = [
      path.resolve(process.cwd(), 'public'),
      path.resolve(process.cwd(), '..', 'public'),
    ];
    for (const publicDir of publicDirs) {
      const candidates = [
        trimmed.startsWith('/assets/') ? path.resolve(publicDir, trimmed.slice(1)) : null,
        path.resolve(publicDir, 'assets/aistudio/WhatsApp_Image_2026-12-13_at_12.23.55_AM_90253414.jpeg'),
        path.resolve(publicDir, 'pwa-192x192.png'),
      ].filter((p): p is string => Boolean(p));

      for (const candidate of candidates) {
        if (candidate.startsWith(publicDir + path.sep) && fs.existsSync(candidate)) {
          return fs.readFileSync(candidate);
        }
      }
    }
  } catch {
    // ignore missing or unsupported logo formats
  }
  return null;
}

export async function generateInvoicePdfBuffer(params: {
  invoice: InvoiceRecord;
  items: OrderItem[];
  settings: Partial<RestaurantSettings> | null;
  orderCode: string;
  orderType: string;
}): Promise<Buffer> {
  const { invoice, items, settings, orderCode, orderType } = params;
  const restaurantName = settings?.restaurantName || 'Sunflower Restaurant';
  const address = settings?.address || 'Main Road, Karvand Naka, Shirpur, Dhule, Maharashtra 425405';
  const phone = settings?.phone || '+91 98234 56789';
  const email = settings?.email || 'hello@sunflowerrestaurant.in';
  const logoBuffer = resolveLocalLogoBuffer(settings?.logoUrl);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 46 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - 92;
    const left = 46;
    let y = 46;

    // Header Band
    doc.rect(left, y, pageWidth, 88).fill('#111111');

    if (logoBuffer) {
      try {
        doc.image(logoBuffer, left + 16, y + 16, { width: 54, height: 54 });
      } catch {
        // skip unsupported image buffer
      }
    }

    const textX = logoBuffer ? left + 82 : left + 18;
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18).text(restaurantName, textX, y + 16);
    doc.fillColor('#FDBA74').font('Helvetica').fontSize(9).text(address, textX, y + 40, { width: 290 });
    doc.fillColor('#D1D5DB').fontSize(8.5).text(`Phone: ${phone}  |  Email: ${email}`, textX, y + 64);

    // TAX INVOICE badge on right
    doc.fillColor('#EA580C').font('Helvetica-Bold').fontSize(13).text('TAX INVOICE', left + pageWidth - 140, y + 20, {
      width: 124,
      align: 'right',
    });
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text(invoice.invoiceNumber, left + pageWidth - 160, y + 40, {
      width: 144,
      align: 'right',
    });
    const issuedDate = invoice.issuedAt ? new Date(invoice.issuedAt) : new Date();
    doc
      .fillColor('#D1D5DB')
      .font('Helvetica')
      .fontSize(8.5)
      .text(issuedDate.toLocaleString('en-IN'), left + pageWidth - 160, y + 58, {
        width: 144,
        align: 'right',
      });

    y += 108;

    // Metadata Grid (Order & Customer Details)
    doc.roundedRect(left, y, pageWidth, 82, 6).fillAndStroke('#F9FAFB', '#E5E7EB');

    const col1 = left + 14;
    const col2 = left + pageWidth / 2 + 8;

    doc.fillColor('#6B7280').font('Helvetica-Bold').fontSize(8).text('BILL TO', col1, y + 12);
    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(11).text(invoice.customerName || 'Guest', col1, y + 25);
    doc
      .fillColor('#4B5563')
      .font('Helvetica')
      .fontSize(9)
      .text(invoice.customerPhone ? `Phone: ${invoice.customerPhone}` : 'Walk-in / Online Guest', col1, y + 42);
    doc.text(
      invoice.tableNumber ? `Table: ${invoice.tableNumber}` : `Service: ${orderType.replace(/_/g, ' ').toUpperCase()}`,
      col1,
      y + 57,
    );

    doc.fillColor('#6B7280').font('Helvetica-Bold').fontSize(8).text('ORDER & PAYMENT SUMMARY', col2, y + 12);
    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(10).text(`Order #: ${orderCode}`, col2, y + 25);
    doc
      .fillColor('#4B5563')
      .font('Helvetica')
      .fontSize(9)
      .text(`Method: ${formatMethodLabel(invoice.paymentMethod)}`, col2, y + 42);
    const statusLabel = (invoice.paymentStatus || 'pending').toUpperCase();
    doc
      .fillColor(statusLabel === 'PAID' ? '#047857' : statusLabel === 'FAILED' ? '#DC2626' : '#C2410C')
      .font('Helvetica-Bold')
      .text(`Status: ${statusLabel}${invoice.transactionRef ? `  |  Ref: ${invoice.transactionRef}` : ''}`, col2, y + 57, {
        width: pageWidth / 2 - 20,
      });

    y += 102;

    // Line Items Header
    doc.rect(left, y, pageWidth, 24).fill('#111111');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5);
    doc.text('#', left + 10, y + 8, { width: 22 });
    doc.text('ITEM DESCRIPTION', left + 34, y + 8, { width: 240 });
    doc.text('QTY', left + 280, y + 8, { width: 45, align: 'right' });
    doc.text('UNIT PRICE', left + 335, y + 8, { width: 80, align: 'right' });
    doc.text('AMOUNT', left + 420, y + 8, { width: pageWidth - 432, align: 'right' });
    y += 26;

    items.forEach((item, idx) => {
      if (y > doc.page.height - 170) {
        doc.addPage();
        y = 46;
      }
      if (idx % 2 === 1) {
        doc.rect(left, y, pageWidth, 24).fill('#F9FAFB');
      }
      doc.fillColor('#4B5563').font('Helvetica').fontSize(9).text(String(idx + 1), left + 10, y + 7, { width: 22 });
      doc.fillColor('#111111').font('Helvetica-Bold').text(item.itemName, left + 34, y + 7, { width: 240 });
      doc.font('Helvetica').text(String(item.quantity), left + 280, y + 7, { width: 45, align: 'right' });
      doc.text(formatMoney(item.unitPrice), left + 335, y + 7, { width: 80, align: 'right' });
      doc.font('Helvetica-Bold').text(formatMoney(item.lineTotal), left + 420, y + 7, {
        width: pageWidth - 432,
        align: 'right',
      });
      y += 24;
      doc.moveTo(left, y).lineTo(left + pageWidth, y).strokeColor('#E5E7EB').lineWidth(0.5).stroke();
    });

    y += 16;
    if (y > doc.page.height - 140) {
      doc.addPage();
      y = 46;
    }

    // Totals Box
    const totalsBoxW = 240;
    const totalsX = left + pageWidth - totalsBoxW;
    doc.roundedRect(totalsX, y, totalsBoxW, 102, 6).fillAndStroke('#F9FAFB', '#E5E7EB');

    let ty = y + 12;
    const row = (label: string, val: string, bold = false, color = '#111111') => {
      doc
        .fillColor('#4B5563')
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(bold ? 11 : 9)
        .text(label, totalsX + 12, ty, { width: 120 });
      doc
        .fillColor(color)
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(bold ? 11 : 9)
        .text(val, totalsX + 125, ty, { width: 103, align: 'right' });
      ty += bold ? 22 : 17;
    };

    row('Subtotal', formatMoney(invoice.subtotal));
    row('Discount', invoice.discountAmount > 0 ? `- ${formatMoney(invoice.discountAmount)}` : formatMoney(0), false, invoice.discountAmount > 0 ? '#047857' : '#4B5563');
    row(`GST (${invoice.taxPercent}%)`, formatMoney(invoice.taxAmount));
    doc.moveTo(totalsX + 12, ty - 2).lineTo(totalsX + totalsBoxW - 12, ty - 2).strokeColor('#D1D5DB').stroke();
    ty += 6;
    row('Total Payable', formatMoney(invoice.totalAmount), true, '#EA580C');

    // Footer
    const footerY = Math.max(y + 126, doc.page.height - 90);
    doc
      .moveTo(left, footerY)
      .lineTo(left + pageWidth, footerY)
      .strokeColor('#E5E7EB')
      .lineWidth(0.75)
      .stroke();
    doc
      .fillColor('#6B7280')
      .font('Helvetica')
      .fontSize(8.5)
      .text(
        `Thank you for dining with ${restaurantName}! This is a computer-generated invoice.`,
        left,
        footerY + 10,
        { width: pageWidth, align: 'center' },
      );

    doc.end();
  });
}

export async function generateBillingReportPdfBuffer(params: {
  restaurantName: string;
  periodLabel: string;
  summary: {
    totalSales: number;
    onlinePayments: number;
    cashPayments: number;
    pendingPayments: number;
    failedTransactions: number;
    totalGeneratedBills: number;
    refundAmount: number;
  };
  invoices: InvoiceRecord[];
}): Promise<Buffer> {
  const { restaurantName, periodLabel, summary, invoices } = params;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - 72;
    const left = 36;
    let y = 36;

    doc.rect(left, y, pageWidth, 56).fill('#111111');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(`${restaurantName} — Billing & Payments Report`, left + 16, y + 12);
    doc.fillColor('#FDBA74').font('Helvetica').fontSize(9.5).text(`Report Window: ${periodLabel}   |   Generated: ${new Date().toLocaleString('en-IN')}`, left + 16, y + 34);
    y += 70;

    // Summary row
    doc.roundedRect(left, y, pageWidth, 42, 4).fillAndStroke('#F9FAFB', '#E5E7EB');
    doc.fillColor('#111111').font('Helvetica-Bold').fontSize(9);
    doc.text(`Total Sales: ${formatMoney(summary.totalSales)}`, left + 12, y + 15);
    doc.text(`Online: ${formatMoney(summary.onlinePayments)}`, left + 170, y + 15);
    doc.text(`Cash: ${formatMoney(summary.cashPayments)}`, left + 310, y + 15);
    doc.text(`Pending: ${formatMoney(summary.pendingPayments)}`, left + 440, y + 15);
    doc.text(`Refunds: ${formatMoney(summary.refundAmount)}`, left + 575, y + 15);
    doc.text(`Bills: ${summary.totalGeneratedBills}`, left + 700, y + 15);
    y += 56;

    // Table header
    const drawHeader = () => {
      doc.rect(left, y, pageWidth, 22).fill('#EA580C');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      doc.text('INVOICE #', left + 8, y + 7, { width: 105 });
      doc.text('ORDER #', left + 116, y + 7, { width: 65 });
      doc.text('TABLE', left + 185, y + 7, { width: 65 });
      doc.text('CUSTOMER', left + 255, y + 7, { width: 120 });
      doc.text('DATE / TIME', left + 380, y + 7, { width: 115 });
      doc.text('METHOD', left + 500, y + 7, { width: 95 });
      doc.text('STATUS', left + 600, y + 7, { width: 65 });
      doc.text('AMOUNT', left + 670, y + 7, { width: pageWidth - 678, align: 'right' });
      y += 24;
    };

    drawHeader();
    invoices.forEach((inv, idx) => {
      if (y > doc.page.height - 56) {
        doc.addPage();
        y = 36;
        drawHeader();
      }
      if (idx % 2 === 1) {
        doc.rect(left, y, pageWidth, 20).fill('#F9FAFB');
      }
      doc.fillColor('#111111').font('Helvetica').fontSize(8);
      doc.text(inv.invoiceNumber, left + 8, y + 6, { width: 105 });
      doc.text(inv.orderCode || `#${inv.orderId}`, left + 116, y + 6, { width: 65 });
      doc.text(inv.tableNumber || 'Takeaway/Del', left + 185, y + 6, { width: 65 });
      doc.text(inv.customerName, left + 255, y + 6, { width: 120 });
      doc.text(inv.issuedAt ? new Date(inv.issuedAt).toLocaleString('en-IN') : '', left + 380, y + 6, { width: 115 });
      doc.text(formatMethodLabel(inv.paymentMethod), left + 500, y + 6, { width: 95 });
      doc.font('Helvetica-Bold').text(inv.paymentStatus.toUpperCase(), left + 600, y + 6, { width: 65 });
      doc.text(formatMoney(inv.totalAmount), left + 670, y + 6, { width: pageWidth - 678, align: 'right' });
      y += 20;
    });

    doc.end();
  });
}
