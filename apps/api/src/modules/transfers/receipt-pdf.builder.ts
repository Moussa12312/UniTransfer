import * as fs from 'fs';
import * as path from 'path';
import { TransferStatus, WithdrawalMode } from '@prisma/client';
import { formatMoneyDisplay } from '@unitransfer/shared';
import PDFDocument from 'pdfkit';
import * as QRCode from 'qrcode';

export interface ReceiptTransferData {
  reference: string;
  status: TransferStatus;
  withdrawalMode: WithdrawalMode;
  createdAt: Date;
  corridor: {
    name: string;
    originCountry: { name: string; code: string };
    destinationCountry: { name: string; code: string };
  };
  originAgency: { name: string; city: string; code: string };
  originOperator: { firstName: string; lastName: string; operatorCode?: string | null };
  sender: { firstName: string; lastName: string; phone: string };
  beneficiary: { firstName: string; lastName: string; phone: string };
  originPaymentMethod: { name: string };
  financialSnapshot: {
    originCurrencyCode: string;
    destinationCurrencyCode: string;
    principalOriginMinor: bigint;
    feeOriginMinor: bigint;
    totalPaidOriginMinor: bigint;
    exchangeRate: { toString(): string };
    netPayoutDestMinor: bigint;
  };
  payout?: {
    reference: string;
    paidAt: Date;
    paymentMethod: { name: string };
    agency: { name: string; city?: string };
    operator: { firstName: string; lastName: string };
  } | null;
}

export interface TicketPdfData {
  code: string;
  status: string;
  expiresAt: Date;
  createdAt: Date;
  qrPayload: string;
  issuerName: string;
  transfer: ReceiptTransferData;
}

interface CurrencyMeta {
  code: string;
  symbol: string;
  decimals: number;
}

const STATUS_LABELS_FR: Record<string, string> = {
  DRAFT: 'Brouillon',
  FUNDS_RECEIVED_ORIGIN: 'Fonds reçus à l’origine',
  PENDING_DESTINATION_SETTLEMENT: 'En attente de règlement destination',
  AVAILABLE_FOR_PAYOUT: 'Disponible pour retrait',
  TICKET_ISSUED: 'Ticket de retrait émis',
  TICKET_VALIDATED: 'Ticket validé (prêt pour paiement)',
  PAYOUT_IN_PROGRESS: 'Paiement en cours',
  PAID: 'Payé au bénéficiaire',
  UNDER_REVIEW: 'En cours de vérification',
  CANCELLED: 'Annulé',
  EXPIRED: 'Expiré',
};

function findFontPair(): { regular: string; bold: string } | null {
  const pairs = [
    {
      regular: 'C:\\Windows\\Fonts\\segoeui.ttf',
      bold: 'C:\\Windows\\Fonts\\segoeuib.ttf',
    },
    {
      regular: 'C:\\Windows\\Fonts\\arial.ttf',
      bold: 'C:\\Windows\\Fonts\\arialbd.ttf',
    },
    {
      regular: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      bold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    },
    {
      regular: '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
      bold: '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
    },
  ];
  for (const p of pairs) {
    if (fs.existsSync(p.regular)) {
      return {
        regular: p.regular,
        bold: fs.existsSync(p.bold) ? p.bold : p.regular,
      };
    }
  }
  return null;
}

function findLogoPng(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'apps/web/public/icon-192.png'),
    path.resolve(__dirname, '../../../../../web/public/icon-192.png'),
    path.resolve(__dirname, '../../../../web/public/icon-192.png'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function formatDateFr(date: Date): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function registerFonts(doc: PDFKit.PDFDocument): { regular: string; bold: string } {
  const pair = findFontPair();
  if (pair) {
    doc.registerFont('UT-Regular', pair.regular);
    doc.registerFont('UT-Bold', pair.bold);
    return { regular: 'UT-Regular', bold: 'UT-Bold' };
  }
  return { regular: 'Helvetica', bold: 'Helvetica-Bold' };
}

/**
 * Genere un Recu Officiel UniTransfer (Creation ou Paiement) au design bancaire/fintech soigne.
 */
export async function buildTransferReceiptPdf(
  transfer: ReceiptTransferData,
  originCur: CurrencyMeta,
  destCur: CurrencyMeta,
): Promise<Buffer> {
  const snap = transfer.financialSnapshot;
  const isPaid = transfer.status === TransferStatus.PAID && Boolean(transfer.payout);
  const netDisplay = formatMoneyDisplay(
    snap.netPayoutDestMinor,
    destCur.decimals,
    destCur.symbol,
  );
  const principalDisplay = formatMoneyDisplay(
    snap.principalOriginMinor,
    originCur.decimals,
    originCur.symbol,
  );
  const feeDisplay = formatMoneyDisplay(
    snap.feeOriginMinor,
    originCur.decimals,
    originCur.symbol,
  );
  const totalPaidDisplay = formatMoneyDisplay(
    snap.totalPaidOriginMinor,
    originCur.decimals,
    originCur.symbol,
  );

  const qrBuffer = await QRCode.toBuffer(
    JSON.stringify({
      app: 'UniTransfer',
      type: isPaid ? 'PAYOUT_RECEIPT' : 'TRANSFER_RECEIPT',
      ref: transfer.reference,
      payRef: transfer.payout?.reference,
      status: transfer.status,
      net: netDisplay,
    }),
    { width: 180, margin: 1, color: { dark: '#0A2558', light: '#FFFFFF' } },
  );

  const logoPath = findLogoPng();

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const fonts = registerFonts(doc);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width; // 595.28
    const marginX = 40;
    const contentW = pageW - marginX * 2; // 515.28

    // 1. BANDEAU EN-TETE BLEU MARINE + LOGO + BADGE STATUT
    doc.rect(0, 0, pageW, 92).fill('#0A2558');
    doc.rect(0, 92, pageW, 4).fill(isPaid ? '#10B981' : '#1D64F2');

    let titleX = marginX;
    if (logoPath) {
      try {
        doc.image(logoPath, marginX, 20, { width: 52, height: 52 });
        titleX = marginX + 64;
      } catch {
        // ignore logo read error
      }
    }

    doc
      .fillColor('#FFFFFF')
      .font(fonts.bold)
      .fontSize(20)
      .text('UniTransfer', titleX, 24);
    doc
      .fillColor('#BFDBFE')
      .font(fonts.regular)
      .fontSize(9.5)
      .text('Plateforme Internationale de Transferts d’Argent', titleX, 49);

    // Badge document a droite
    const badgeW = 205;
    const badgeX = pageW - marginX - badgeW;
    doc
      .roundedRect(badgeX, 24, badgeW, 44, 10)
      .fill(isPaid ? '#059669' : '#1D64F2');
    doc
      .fillColor('#FFFFFF')
      .font(fonts.bold)
      .fontSize(11)
      .text(
        isPaid ? 'REÇU DE PAIEMENT' : 'REÇU DE TRANSFERT',
        badgeX,
        32,
        { width: badgeW, align: 'center' },
      );
    doc
      .fillColor(isPaid ? '#D1FAE5' : '#DBEAFE')
      .font(fonts.regular)
      .fontSize(8.5)
      .text(
        isPaid ? 'Remise des fonds confirmée' : 'Attestation d’enregistrement origine',
        badgeX,
        49,
        { width: badgeW, align: 'center' },
      );

    // 2. CARTE REFERENCE & QR CODE DE VERIFICATION
    const refCardY = 110;
    const refCardH = 98;
    doc
      .roundedRect(marginX, refCardY, contentW, refCardH, 10)
      .fillAndStroke('#F8FAFC', '#CBD5E1');

    doc
      .fillColor('#64748B')
      .font(fonts.bold)
      .fontSize(8)
      .text('RÉFÉRENCE OFFICIELLE DU TRANSFERT', marginX + 16, refCardY + 12);
    doc
      .fillColor('#0A2558')
      .font(fonts.bold)
      .fontSize(16)
      .text(transfer.reference, marginX + 16, refCardY + 24);

    // Statut pill
    const statusLabel = STATUS_LABELS_FR[transfer.status] ?? transfer.status;
    doc
      .fillColor('#334155')
      .font(fonts.regular)
      .fontSize(9)
      .text(`Date d’émission : ${formatDateFr(transfer.createdAt)}`, marginX + 16, refCardY + 48)
      .text(`Corridor : ${transfer.corridor.name}`, marginX + 16, refCardY + 62)
      .text(
        `Agence origine : ${transfer.originAgency.name} (${transfer.originOperator.firstName} ${transfer.originOperator.lastName})`,
        marginX + 16,
        refCardY + 76,
        { width: contentW - 125 },
      );

    // QR Code integre a droite
    const qrSize = 76;
    const qrX = marginX + contentW - qrSize - 14;
    doc.image(qrBuffer, qrX, refCardY + 11, { width: qrSize, height: qrSize });

    // 3. CARTES EXPEDITEUR & BENEFICIAIRE COTE A COTE
    const partiesY = 222;
    const cardGap = 14;
    const halfW = (contentW - cardGap) / 2;
    const partyH = 104;

    // Carte Expediteur
    doc
      .roundedRect(marginX, partiesY, halfW, partyH, 10)
      .fillAndStroke('#FFFFFF', '#CBD5E1');
    doc
      .roundedRect(marginX, partiesY, halfW, 24, 10)
      .fill('#EFF6FF');
    doc.rect(marginX, partiesY + 14, halfW, 10).fill('#EFF6FF');
    doc
      .fillColor('#1D4ED8')
      .font(fonts.bold)
      .fontSize(9)
      .text('EXPÉDITEUR', marginX + 12, partiesY + 7);

    doc
      .fillColor('#0F172A')
      .font(fonts.bold)
      .fontSize(11)
      .text(
        `${transfer.sender.firstName} ${transfer.sender.lastName}`,
        marginX + 12,
        partiesY + 34,
        { width: halfW - 24 },
      );
    doc
      .fillColor('#475569')
      .font(fonts.regular)
      .fontSize(9)
      .text(`Tél : ${transfer.sender.phone}`, marginX + 12, partiesY + 52)
      .text(
        `Pays : ${transfer.corridor.originCountry.name} (${transfer.corridor.originCountry.code})`,
        marginX + 12,
        partiesY + 67,
      )
      .text(`Collecte : ${transfer.originPaymentMethod.name}`, marginX + 12, partiesY + 82);

    // Carte Beneficiaire
    const benefX = marginX + halfW + cardGap;
    doc
      .roundedRect(benefX, partiesY, halfW, partyH, 10)
      .fillAndStroke('#FFFFFF', '#CBD5E1');
    doc
      .roundedRect(benefX, partiesY, halfW, 24, 10)
      .fill('#ECFDF5');
    doc.rect(benefX, partiesY + 14, halfW, 10).fill('#ECFDF5');
    doc
      .fillColor('#047857')
      .font(fonts.bold)
      .fontSize(9)
      .text('BÉNÉFICIAIRE', benefX + 12, partiesY + 7);

    doc
      .fillColor('#0F172A')
      .font(fonts.bold)
      .fontSize(11)
      .text(
        `${transfer.beneficiary.firstName} ${transfer.beneficiary.lastName}`,
        benefX + 12,
        partiesY + 34,
        { width: halfW - 24 },
      );
    doc
      .fillColor('#475569')
      .font(fonts.regular)
      .fontSize(9)
      .text(`Tél : ${transfer.beneficiary.phone}`, benefX + 12, partiesY + 52)
      .text(
        `Pays : ${transfer.corridor.destinationCountry.name} (${transfer.corridor.destinationCountry.code})`,
        benefX + 12,
        partiesY + 67,
      )
      .text(
        `Retrait : ${transfer.withdrawalMode === WithdrawalMode.TICKET ? 'Par ticket QR' : 'Paiement direct'}`,
        benefX + 12,
        partiesY + 82,
      );

    // 4. TABLEAU FINANCIER (INSTANTANE FIGE)
    const finY = 342;
    doc
      .fillColor('#0A2558')
      .font(fonts.bold)
      .fontSize(10.5)
      .text('DÉTAIL FINANCIER (INSTANTANÉ FIGÉ)', marginX, finY);

    const rows: Array<{ label: string; value: string; bold?: boolean }> = [
      { label: 'Montant principal envoyé', value: principalDisplay },
      { label: 'Frais de transfert', value: feeDisplay },
      { label: 'Total encaissé à l’origine', value: totalPaidDisplay, bold: true },
      {
        label: 'Taux de change garanti',
        value: `1 ${originCur.code} = ${snap.exchangeRate.toString()} ${destCur.code}`,
      },
      { label: 'Statut actuel', value: statusLabel },
    ];

    const tableY = finY + 18;
    const rowH = 24;
    const tableH = rows.length * rowH;

    doc
      .roundedRect(marginX, tableY, contentW, tableH, 8)
      .stroke('#CBD5E1');

    rows.forEach((r, idx) => {
      const y = tableY + idx * rowH;
      if (idx % 2 === 1) {
        doc.rect(marginX + 1, y, contentW - 2, rowH).fill('#F8FAFC');
      }
      if (idx > 0) {
        doc
          .moveTo(marginX, y)
          .lineTo(marginX + contentW, y)
          .strokeColor('#E2E8F0')
          .lineWidth(0.6)
          .stroke();
      }
      doc
        .fillColor(r.bold ? '#0F172A' : '#475569')
        .font(r.bold ? fonts.bold : fonts.regular)
        .fontSize(9.5)
        .text(r.label, marginX + 14, y + 7, { width: contentW * 0.55 });
      doc
        .fillColor(r.bold ? '#0A2558' : '#0F172A')
        .font(r.bold ? fonts.bold : fonts.regular)
        .fontSize(9.5)
        .text(r.value, marginX + contentW * 0.5, y + 7, {
          width: contentW * 0.5 - 14,
          align: 'right',
        });
    });

    // Encadre vert MONTANT NET A RECEVOIR
    const netBoxY = tableY + tableH + 12;
    const netBoxH = 48;
    doc
      .roundedRect(marginX, netBoxY, contentW, netBoxH, 10)
      .fillAndStroke('#ECFDF5', '#10B981');
    doc
      .fillColor('#065F46')
      .font(fonts.bold)
      .fontSize(9.5)
      .text(
        isPaid ? 'MONTANT NET REMIS AU BÉNÉFICIAIRE' : 'MONTANT NET À RECEVOIR PAR LE BÉNÉFICIAIRE',
        marginX + 16,
        netBoxY + 17,
        { width: contentW * 0.58 },
      );
    doc
      .fillColor('#047857')
      .font(fonts.bold)
      .fontSize(17)
      .text(netDisplay, marginX + contentW * 0.55, netBoxY + 12, {
        width: contentW * 0.45 - 16,
        align: 'right',
      });

    // 5. CONFIRMATION DE PAIEMENT OU MENTION LEGALE OBLIGATOIRE
    const blockY = netBoxY + netBoxH + 16;
    if (isPaid && transfer.payout) {
      doc
        .roundedRect(marginX, blockY, contentW, 92, 10)
        .fillAndStroke('#F0FDF4', '#22C55E');
      doc
        .fillColor('#15803D')
        .font(fonts.bold)
        .fontSize(10)
        .text('CONFIRMATION OFFICIELLE DE PAIEMENT', marginX + 14, blockY + 10);

      doc
        .fillColor('#1E293B')
        .font(fonts.regular)
        .fontSize(9)
        .text(`Référence paiement : ${transfer.payout.reference}`, marginX + 14, blockY + 28)
        .text(`Date de remise : ${formatDateFr(transfer.payout.paidAt)}`, marginX + 14, blockY + 43)
        .text(`Moyen de paiement : ${transfer.payout.paymentMethod.name}`, marginX + 14, blockY + 58)
        .text(
          `Agence payeuse : ${transfer.payout.agency.name} — Opérateur : ${transfer.payout.operator.firstName} ${transfer.payout.operator.lastName}`,
          marginX + 14,
          blockY + 73,
          { width: contentW - 28 },
        );
    } else {
      doc
        .roundedRect(marginX, blockY, contentW, 74, 10)
        .fillAndStroke('#FFFBEB', '#F59E0B');
      doc
        .fillColor('#B45309')
        .font(fonts.bold)
        .fontSize(9.5)
        .text('MENTION OBLIGATOIRE', marginX + 14, blockY + 11);
      doc
        .fillColor('#92400E')
        .font(fonts.regular)
        .fontSize(8.8)
        .text(
          'Ce reçu de création atteste uniquement l’enregistrement du transfert et la réception des fonds à l’origine. Il ne constitue en aucun cas une preuve de paiement au bénéficiaire. Pour le retrait, le bénéficiaire devra présenter la référence ci-dessus ainsi qu’une pièce d’identité valide.',
          marginX + 14,
          blockY + 27,
          { width: contentW - 28, lineGap: 2 },
        );
    }

    // 6. ZONE SIGNATURES
    const sigY = 678;
    const sigH = 68;
    const sigW = (contentW - cardGap) / 2;

    doc
      .roundedRect(marginX, sigY, sigW, sigH, 8)
      .strokeColor('#CBD5E1')
      .lineWidth(0.8)
      .stroke();
    doc
      .fillColor('#64748B')
      .font(fonts.bold)
      .fontSize(8)
      .text(
        isPaid ? 'SIGNATURE DU BÉNÉFICIAIRE' : 'SIGNATURE DE L’EXPÉDITEUR',
        marginX + 12,
        sigY + 8,
      );

    doc
      .roundedRect(marginX + sigW + cardGap, sigY, sigW, sigH, 8)
      .strokeColor('#CBD5E1')
      .lineWidth(0.8)
      .stroke();
    doc
      .fillColor('#64748B')
      .font(fonts.bold)
      .fontSize(8)
      .text('CACHET & SIGNATURE DE L’AGENCE', marginX + sigW + cardGap + 12, sigY + 8);

    // 7. PIED DE PAGE HORODATE
    const footerY = 768;
    doc
      .moveTo(marginX, footerY)
      .lineTo(marginX + contentW, footerY)
      .strokeColor('#E2E8F0')
      .lineWidth(0.8)
      .stroke();
    doc
      .fillColor('#64748B')
      .font(fonts.regular)
      .fontSize(8)
      .text(
        `UniTransfer • Document généré le ${formatDateFr(new Date())} • Opération sécurisée, horodatée et tracée en temps réel.`,
        marginX,
        footerY + 8,
        { width: contentW, align: 'center' },
      );

    doc.end();
  });
}

/**
 * Genere un Ticket d'Autorisation de Retrait (QR Code) officiel en PDF imprimable.
 */
export async function buildWithdrawalTicketPdf(
  ticket: TicketPdfData,
  destCur: CurrencyMeta,
): Promise<Buffer> {
  const { transfer } = ticket;
  const snap = transfer.financialSnapshot;
  const netDisplay = formatMoneyDisplay(
    snap.netPayoutDestMinor,
    destCur.decimals,
    destCur.symbol,
  );

  const qrBuffer = await QRCode.toBuffer(ticket.qrPayload, {
    width: 260,
    margin: 1,
    color: { dark: '#0A2558', light: '#FFFFFF' },
  });
  const logoPath = findLogoPng();

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const fonts = registerFonts(doc);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const marginX = 44;
    const contentW = pageW - marginX * 2;

    // En-tete bleu marine + barre orange ticket
    doc.rect(0, 0, pageW, 88).fill('#0A2558');
    doc.rect(0, 88, pageW, 5).fill('#EA580C');

    let titleX = marginX;
    if (logoPath) {
      try {
        doc.image(logoPath, marginX, 18, { width: 50, height: 50 });
        titleX = marginX + 62;
      } catch {
        // ignore logo read error
      }
    }

    doc.fillColor('#FFFFFF').font(fonts.bold).fontSize(19).text('UniTransfer', titleX, 22);
    doc
      .fillColor('#FED7AA')
      .font(fonts.regular)
      .fontSize(9.5)
      .text('Ticket d’autorisation de retrait (QR)', titleX, 46);

    const badgeW = 190;
    doc.roundedRect(pageW - marginX - badgeW, 24, badgeW, 38, 10).fill('#EA580C');
    doc
      .fillColor('#FFFFFF')
      .font(fonts.bold)
      .fontSize(11)
      .text('TICKET DE RETRAIT', pageW - marginX - badgeW, 36, {
        width: badgeW,
        align: 'center',
      });

    // Carte principale centree avec Code + Grand QR Code
    const cardY = 114;
    doc
      .roundedRect(marginX, cardY, contentW, 330, 14)
      .fillAndStroke('#FFFFFF', '#FDBA74');

    doc
      .fillColor('#C2410C')
      .font(fonts.bold)
      .fontSize(9)
      .text('CODE DU TICKET À PRÉSENTER EN AGENCE', marginX, cardY + 20, {
        width: contentW,
        align: 'center',
      });

    doc
      .fillColor('#0A2558')
      .font(fonts.bold)
      .fontSize(24)
      .text(ticket.code, marginX, cardY + 38, {
        width: contentW,
        align: 'center',
      });

    const qrSize = 180;
    doc.image(qrBuffer, (pageW - qrSize) / 2, cardY + 80, {
      width: qrSize,
      height: qrSize,
    });

    doc
      .fillColor('#475569')
      .font(fonts.regular)
      .fontSize(9.5)
      .text(
        `Expire le : ${formatDateFr(ticket.expiresAt)}`,
        marginX,
        cardY + 276,
        { width: contentW, align: 'center' },
      );

    doc
      .fillColor('#64748B')
      .font(fonts.regular)
      .fontSize(8.5)
      .text(
        `Émis le ${formatDateFr(ticket.createdAt)} par ${ticket.issuerName}`,
        marginX,
        cardY + 296,
        { width: contentW, align: 'center' },
      );

    // Resume beneficiaire & montant net
    const infoY = 464;
    doc
      .roundedRect(marginX, infoY, contentW, 118, 12)
      .fillAndStroke('#F8FAFC', '#CBD5E1');

    doc
      .fillColor('#0F172A')
      .font(fonts.bold)
      .fontSize(11)
      .text(
        `Bénéficiaire : ${transfer.beneficiary.firstName} ${transfer.beneficiary.lastName}`,
        marginX + 18,
        infoY + 16,
      );
    doc
      .fillColor('#475569')
      .font(fonts.regular)
      .fontSize(9.5)
      .text(`Téléphone : ${transfer.beneficiary.phone}`, marginX + 18, infoY + 36)
      .text(`Référence transfert : ${transfer.reference}`, marginX + 18, infoY + 52)
      .text(`Corridor : ${transfer.corridor.name}`, marginX + 18, infoY + 68);

    // Pill montant net
    doc
      .roundedRect(marginX + 18, infoY + 86, contentW - 36, 24, 6)
      .fill('#ECFDF5');
    doc
      .fillColor('#047857')
      .font(fonts.bold)
      .fontSize(11)
      .text(`Montant net à remettre : ${netDisplay}`, marginX + 18, infoY + 91, {
        width: contentW - 36,
        align: 'center',
      });

    // Mention obligatoire
    const warnY = 602;
    doc
      .roundedRect(marginX, warnY, contentW, 74, 10)
      .fillAndStroke('#FFF7ED', '#EA580C');
    doc
      .fillColor('#9A3412')
      .font(fonts.bold)
      .fontSize(9.5)
      .text('RÈGLE DE SÉCURITÉ IMPORTANTE', marginX + 16, warnY + 12);
    doc
      .fillColor('#7C2D12')
      .font(fonts.regular)
      .fontSize(9)
      .text(
        'Ce ticket est une autorisation temporaire de retrait uniquement : il ne vaut JAMAIS paiement. La validation du ticket par un opérateur confirme la présentation du bénéficiaire ; les fonds ne sont remis qu’après vérification d’identité et confirmation du paiement.',
        marginX + 16,
        warnY + 28,
        { width: contentW - 32, lineGap: 2 },
      );

    // Pied de page
    const footerY = 760;
    doc
      .moveTo(marginX, footerY)
      .lineTo(marginX + contentW, footerY)
      .strokeColor('#E2E8F0')
      .stroke();
    doc
      .fillColor('#64748B')
      .font(fonts.regular)
      .fontSize(8)
      .text(
        `UniTransfer • Ticket généré le ${formatDateFr(new Date())} • Document sécurisé et vérifiable.`,
        marginX,
        footerY + 8,
        { width: contentW, align: 'center' },
      );

    doc.end();
  });
}
