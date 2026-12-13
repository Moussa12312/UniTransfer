import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { DeliveryStatus, NotificationChannel } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface WhatsAppMessageInput {
  recipientPhone: string;
  templateCode: string;
  /** Nom du template Meta approuve (utilise si WHATSAPP_USE_TEMPLATES=true) */
  metaTemplateName?: string;
  /** Parametres ordonnes du corps du template Meta */
  templateParams?: string[];
  /** Message texte complet (utilise en mode texte ou resume dans les logs) */
  textBody: string;
}

/**
 * Normalise un numero de telephone en chiffres E.164 purs attendus par Meta WhatsApp Cloud API.
 * Exemple : "+223 70 00 00 01" -> "22370000001", "0033 6 10 00 00 03" -> "33610000003".
 */
export function normalizeWhatsAppPhone(raw: string): string | null {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[\s().-]+/g, '');
  const withoutPrefix = cleaned.startsWith('+')
    ? cleaned.slice(1)
    : cleaned.startsWith('00')
      ? cleaned.slice(2)
      : cleaned;
  if (!/^\d{8,15}$/.test(withoutPrefix)) {
    return null;
  }
  return withoutPrefix;
}

function maskPhoneForLog(normalized: string): string {
  if (normalized.length <= 4) return '****';
  return `${normalized.slice(0, 3)}****${normalized.slice(-4)}`;
}

@Injectable()
export class WhatsAppCloudService {
  private readonly logger = new Logger(WhatsAppCloudService.name);

  constructor(private readonly prisma: PrismaService) {}

  getConfig() {
    const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
    const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();
    const useTemplates =
      String(process.env.WHATSAPP_USE_TEMPLATES || 'false').toLowerCase() === 'true';
    const templateLang = (process.env.WHATSAPP_TEMPLATE_LANG || 'fr').trim();

    return {
      configured: Boolean(phoneNumberId && accessToken),
      phoneNumberId,
      accessToken,
      apiVersion,
      useTemplates,
      templateLang,
    };
  }

  async getStatusOverview(superAdminPrivacyMode = false) {
    const cfg = this.getConfig();
    const [recentLogs, sentCount, failedCount, skippedCount] = await Promise.all([
      this.prisma.notificationDeliveryLog.findMany({
        where: {
          channel: NotificationChannel.WHATSAPP,
          ...(superAdminPrivacyMode ? { templateCode: 'WHATSAPP_TEST' } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
      this.prisma.notificationDeliveryLog.count({
        where: { channel: NotificationChannel.WHATSAPP, status: DeliveryStatus.SENT },
      }),
      this.prisma.notificationDeliveryLog.count({
        where: { channel: NotificationChannel.WHATSAPP, status: DeliveryStatus.FAILED },
      }),
      this.prisma.notificationDeliveryLog.count({
        where: { channel: NotificationChannel.WHATSAPP, status: DeliveryStatus.SKIPPED },
      }),
    ]);

    return {
      configured: cfg.configured,
      mode: cfg.useTemplates ? 'template' : 'text',
      apiVersion: cfg.apiVersion,
      templateLang: cfg.templateLang,
      counts: {
        sent: sentCount,
        failed: failedCount,
        skipped: skippedCount,
      },
      recentLogs,
    };
  }

  /**
   * Envoie un message WhatsApp via Meta Cloud API (post-commit, jamais bloquant pour le metier).
   * Enregistre systematiquement le resultat reel (SENT / FAILED / SKIPPED) dans NotificationDeliveryLog.
   */
  async sendMessage(input: WhatsAppMessageInput): Promise<{
    status: DeliveryStatus;
    providerRef?: string | null;
    error?: string | null;
  }> {
    const normalizedPhone = normalizeWhatsAppPhone(input.recipientPhone);
    if (!normalizedPhone) {
      const error = 'Numéro de téléphone destinataire invalide (format international requis, ex: +223...)';
      await this.prisma.notificationDeliveryLog.create({
        data: {
          channel: NotificationChannel.WHATSAPP,
          recipient: 'INVALID_PHONE',
          templateCode: input.templateCode,
          payloadSummary: input.textBody.slice(0, 240),
          status: DeliveryStatus.FAILED,
          errorMessage: error,
          attempts: 1,
        },
      });
      return { status: DeliveryStatus.FAILED, error };
    }

    const maskedRecipient = maskPhoneForLog(normalizedPhone);
    const cfg = this.getConfig();

    if (!cfg.configured) {
      const error =
        'Meta WhatsApp Cloud API non configurée (ajoutez WHATSAPP_PHONE_NUMBER_ID et WHATSAPP_ACCESS_TOKEN dans .env)';
      await this.prisma.notificationDeliveryLog.create({
        data: {
          channel: NotificationChannel.WHATSAPP,
          recipient: maskedRecipient,
          templateCode: input.templateCode,
          payloadSummary: input.textBody.slice(0, 240),
          status: DeliveryStatus.SKIPPED,
          errorMessage: error,
          attempts: 0,
        },
      });
      return { status: DeliveryStatus.SKIPPED, error };
    }

    const logEntry = await this.prisma.notificationDeliveryLog.create({
      data: {
        channel: NotificationChannel.WHATSAPP,
        recipient: maskedRecipient,
        templateCode: input.templateCode,
        payloadSummary: input.textBody.slice(0, 240),
        status: DeliveryStatus.PENDING,
        attempts: 1,
      },
    });

    const endpoint = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;

    const payload =
      cfg.useTemplates && input.metaTemplateName
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: normalizedPhone,
            type: 'template',
            template: {
              name: input.metaTemplateName,
              language: { code: cfg.templateLang },
              ...(input.templateParams && input.templateParams.length > 0
                ? {
                    components: [
                      {
                        type: 'body',
                        parameters: input.templateParams.map((text) => ({
                          type: 'text',
                          text,
                        })),
                      },
                    ],
                  }
                : {}),
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: normalizedPhone,
            type: 'text',
            text: {
              preview_url: false,
              body: input.textBody,
            },
          };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });

      const body = (await res.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string; code?: number };
      };

      if (!res.ok) {
        const errMsg =
          body?.error?.message || `Erreur Meta Cloud API (HTTP ${res.status})`;
        this.logger.warn(
          `WhatsApp FAILED (${input.templateCode} -> ${maskedRecipient}): ${errMsg}`,
        );
        await this.prisma.notificationDeliveryLog.update({
          where: { id: logEntry.id },
          data: { status: DeliveryStatus.FAILED, errorMessage: errMsg },
        });
        return { status: DeliveryStatus.FAILED, error: errMsg };
      }

      const messageId = body?.messages?.[0]?.id ?? `META-${Date.now()}`;
      this.logger.log(
        `WhatsApp SENT (${input.templateCode} -> ${maskedRecipient}) id=${messageId}`,
      );
      await this.prisma.notificationDeliveryLog.update({
        where: { id: logEntry.id },
        data: {
          status: DeliveryStatus.SENT,
          providerRef: messageId,
          errorMessage: null,
        },
      });
      return { status: DeliveryStatus.SENT, providerRef: messageId };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `WhatsApp EXCEPTION (${input.templateCode} -> ${maskedRecipient}): ${errMsg}`,
      );
      await this.prisma.notificationDeliveryLog.update({
        where: { id: logEntry.id },
        data: { status: DeliveryStatus.FAILED, errorMessage: errMsg },
      });
      return { status: DeliveryStatus.FAILED, error: errMsg };
    }
  }

  /**
   * Dispatch post-commit asynchrone pour la creation d'un transfert (Expediteur + Beneficiaire).
   */
  dispatchTransferCreated(params: {
    reference: string;
    corridorName: string;
    senderName: string;
    senderPhone: string;
    beneficiaryName: string;
    beneficiaryPhone: string;
    totalPaidFormatted: string;
    netPayoutFormatted: string;
    isImmediatelyAvailable: boolean;
  }): void {
    const senderBody = [
      `UniTransfer — Transfert enregistré`,
      `Bonjour ${params.senderName},`,
      `Votre transfert a bien été enregistré.`,
      `• Référence : ${params.reference}`,
      `• Bénéficiaire : ${params.beneficiaryName}`,
      `• Total payé : ${params.totalPaidFormatted}`,
      `• Net à recevoir : ${params.netPayoutFormatted}`,
      `Merci de votre confiance.`,
    ].join('\n');

    const beneficiaryBody = [
      `UniTransfer — Vous avez reçu un transfert`,
      `Bonjour ${params.beneficiaryName},`,
      `${params.senderName} vous a envoyé un transfert via UniTransfer.`,
      `• Référence : ${params.reference}`,
      `• Montant net à recevoir : ${params.netPayoutFormatted}`,
      params.isImmediatelyAvailable
        ? `• Statut : Disponible immédiatement pour retrait (munissez-vous de votre pièce d'identité et de la référence).`
        : `• Statut : En cours de mise à disposition à destination.`,
    ].join('\n');

    setTimeout(() => {
      void Promise.allSettled([
        this.sendMessage({
          recipientPhone: params.senderPhone,
          templateCode: 'TRANSFER_CREATED_SENDER',
          metaTemplateName: 'unitransfer_transfer_created_sender',
          templateParams: [
            params.senderName,
            params.reference,
            params.beneficiaryName,
            params.totalPaidFormatted,
            params.netPayoutFormatted,
          ],
          textBody: senderBody,
        }),
        this.sendMessage({
          recipientPhone: params.beneficiaryPhone,
          templateCode: 'TRANSFER_CREATED_BENEFICIARY',
          metaTemplateName: 'unitransfer_transfer_created_beneficiary',
          templateParams: [
            params.beneficiaryName,
            params.senderName,
            params.reference,
            params.netPayoutFormatted,
          ],
          textBody: beneficiaryBody,
        }),
      ]);
    }, 50);
  }

  /**
   * Dispatch post-commit asynchrone pour la confirmation de paiement (Beneficiaire + Expediteur).
   */
  dispatchTransferPaid(params: {
    reference: string;
    payoutReference: string;
    senderName: string;
    senderPhone: string;
    beneficiaryName: string;
    beneficiaryPhone: string;
    paidFormatted: string;
    paymentMethodName: string;
  }): void {
    const beneficiaryBody = [
      `UniTransfer — Paiement confirmé`,
      `Bonjour ${params.beneficiaryName},`,
      `Votre retrait a été confirmé.`,
      `• Référence transfert : ${params.reference}`,
      `• Référence paiement : ${params.payoutReference}`,
      `• Montant remis : ${params.paidFormatted} (${params.paymentMethodName})`,
      `Merci d'avoir utilisé UniTransfer.`,
    ].join('\n');

    const senderBody = [
      `UniTransfer — Transfert retiré`,
      `Bonjour ${params.senderName},`,
      `Votre transfert ${params.reference} a bien été remis à ${params.beneficiaryName}.`,
      `• Montant payé : ${params.paidFormatted} (${params.paymentMethodName})`,
      `• Référence paiement : ${params.payoutReference}`,
    ].join('\n');

    setTimeout(() => {
      void Promise.allSettled([
        this.sendMessage({
          recipientPhone: params.beneficiaryPhone,
          templateCode: 'TRANSFER_PAID_BENEFICIARY',
          metaTemplateName: 'unitransfer_transfer_paid_beneficiary',
          templateParams: [
            params.beneficiaryName,
            params.reference,
            params.paidFormatted,
            params.paymentMethodName,
          ],
          textBody: beneficiaryBody,
        }),
        this.sendMessage({
          recipientPhone: params.senderPhone,
          templateCode: 'TRANSFER_PAID_SENDER',
          metaTemplateName: 'unitransfer_transfer_paid_sender',
          templateParams: [
            params.senderName,
            params.reference,
            params.beneficiaryName,
            params.paidFormatted,
          ],
          textBody: senderBody,
        }),
      ]);
    }, 50);
  }

  async sendTestMessage(recipientPhone: string) {
    if (!normalizeWhatsAppPhone(recipientPhone)) {
      throw new BadRequestException(
        'Numéro WhatsApp invalide. Utilisez le format international (ex: +22370000001).',
      );
    }
    return this.sendMessage({
      recipientPhone,
      templateCode: 'WHATSAPP_TEST',
      metaTemplateName: 'hello_world',
      textBody:
        'UniTransfer — Test WhatsApp Cloud API réussi. Vos notifications automatiques aux expéditeurs et bénéficiaires sont actives.',
    });
  }
}
