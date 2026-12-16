import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { DeliveryStatus, NotificationChannel } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface WhatsAppMessageInput {
  recipientPhone: string;
  templateCode: string;
  /** Reference metier (stockee de maniere anonymisee dans le journal — Re-Audit N11) */
  reference?: string;
  /** Nom du template Meta approuve (utilise si Meta + WHATSAPP_USE_TEMPLATES=true) */
  metaTemplateName?: string;
  /** Parametres ordonnes du corps du template Meta */
  templateParams?: string[];
  /** Message texte complet (utilise par Green-API, Meta mode texte) */
  textBody: string;
}

/**
 * Nettoie un champ texte saisi par un operateur avant interpolation WhatsApp (Re-Audit N11).
 * Supprime les URLs, retours a la ligne et caracteres de controle pour empecher tout phishing/spam.
 */
export function sanitizeWhatsAppField(raw: string, maxLen = 60): string {
  return String(raw ?? '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export type ActiveWhatsAppProvider = 'meta' | 'greenapi' | 'none';

/**
 * Normalise un numero de telephone en chiffres E.164 purs attendus par Meta et Green-API.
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
    const preferred = (process.env.WHATSAPP_PROVIDER || 'auto').trim().toLowerCase();

    // Meta WhatsApp Cloud API
    const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
    const apiVersion = (process.env.WHATSAPP_API_VERSION || 'v21.0').trim();
    const useTemplates =
      String(process.env.WHATSAPP_USE_TEMPLATES || 'false').toLowerCase() === 'true';
    const templateLang = (process.env.WHATSAPP_TEMPLATE_LANG || 'fr').trim();
    const metaReady = Boolean(phoneNumberId && accessToken);

    // Green-API (WhatsApp par QR Code sans SMS Meta)
    const greenApiUrl = (
      process.env.GREENAPI_API_URL || 'https://api.green-api.com'
    )
      .trim()
      .replace(/\/+$/, '');
    const greenIdInstance = (process.env.GREENAPI_ID_INSTANCE || '').trim();
    const greenApiToken = (process.env.GREENAPI_API_TOKEN || '').trim();
    const greenReady = Boolean(greenIdInstance && greenApiToken);

    let activeProvider: ActiveWhatsAppProvider = 'none';
    if (preferred === 'greenapi') {
      activeProvider = greenReady ? 'greenapi' : 'none';
    } else if (preferred === 'meta') {
      activeProvider = metaReady ? 'meta' : 'none';
    } else {
      // Mode auto : priorite a Meta s'il est configure, sinon Green-API
      if (metaReady) activeProvider = 'meta';
      else if (greenReady) activeProvider = 'greenapi';
    }

    return {
      configured: activeProvider !== 'none',
      provider: activeProvider,
      phoneNumberId,
      accessToken,
      apiVersion,
      useTemplates,
      templateLang,
      greenApiUrl,
      greenIdInstance,
      greenApiToken,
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
      provider: cfg.provider,
      mode: cfg.provider === 'meta' && cfg.useTemplates ? 'template' : 'text',
      apiVersion: cfg.provider === 'greenapi' ? 'Green-API' : cfg.apiVersion,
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
   * Envoie un message WhatsApp via Meta Cloud API ou Green-API (post-commit, jamais bloquant).
   */
  async sendMessage(input: WhatsAppMessageInput): Promise<{
    status: DeliveryStatus;
    providerRef?: string | null;
    error?: string | null;
  }> {
    const anonymizedSummary = input.reference
      ? `${input.templateCode} | ref=${input.reference}`
      : `${input.templateCode}`;

    const normalizedPhone = normalizeWhatsAppPhone(input.recipientPhone);
    if (!normalizedPhone) {
      const error =
        'Numéro de téléphone destinataire invalide (format international requis, ex: +223...)';
      await this.prisma.notificationDeliveryLog.create({
        data: {
          channel: NotificationChannel.WHATSAPP,
          recipient: 'INVALID_PHONE',
          templateCode: input.templateCode,
          payloadSummary: anonymizedSummary,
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
        'WhatsApp non configuré (renseignez GREENAPI_ID_INSTANCE + GREENAPI_API_TOKEN ou WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_ACCESS_TOKEN dans .env)';
      await this.prisma.notificationDeliveryLog.create({
        data: {
          channel: NotificationChannel.WHATSAPP,
          recipient: maskedRecipient,
          templateCode: input.templateCode,
          payloadSummary: anonymizedSummary,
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
        payloadSummary: anonymizedSummary,
        status: DeliveryStatus.PENDING,
        attempts: 1,
      },
    });

    try {
      if (cfg.provider === 'greenapi') {
        const endpoint = `${cfg.greenApiUrl}/waInstance${cfg.greenIdInstance}/sendMessage/${cfg.greenApiToken}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chatId: `${normalizedPhone}@c.us`,
            message: input.textBody,
          }),
          signal: AbortSignal.timeout(10_000),
        });

        const body = (await res.json().catch(() => ({}))) as {
          idMessage?: string;
          message?: string;
          correspondentsStatus?: unknown;
        };

        if (!res.ok || !body.idMessage) {
          const errMsg =
            body?.message || `Erreur Green-API (HTTP ${res.status})`;
          this.logger.warn(
            `Green-API FAILED (${input.templateCode} -> ${maskedRecipient}): ${errMsg}`,
          );
          await this.prisma.notificationDeliveryLog.update({
            where: { id: logEntry.id },
            data: { status: DeliveryStatus.FAILED, errorMessage: errMsg },
          });
          return { status: DeliveryStatus.FAILED, error: errMsg };
        }

        this.logger.log(
          `Green-API SENT (${input.templateCode} -> ${maskedRecipient}) id=${body.idMessage}`,
        );
        await this.prisma.notificationDeliveryLog.update({
          where: { id: logEntry.id },
          data: {
            status: DeliveryStatus.SENT,
            providerRef: body.idMessage,
            errorMessage: null,
          },
        });
        return { status: DeliveryStatus.SENT, providerRef: body.idMessage };
      }

      // Provider Meta WhatsApp Cloud API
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
    const safeSender = sanitizeWhatsAppField(params.senderName) || 'Client';
    const safeBenef = sanitizeWhatsAppField(params.beneficiaryName) || 'Bénéficiaire';
    const safeRef = sanitizeWhatsAppField(params.reference, 32);

    const senderBody = [
      `UniTransfer — Transfert enregistré`,
      `Bonjour ${safeSender},`,
      `Votre transfert a bien été enregistré.`,
      `• Référence : ${safeRef}`,
      `• Bénéficiaire : ${safeBenef}`,
      `• Total payé : ${params.totalPaidFormatted}`,
      `• Net à recevoir : ${params.netPayoutFormatted}`,
      `Merci de votre confiance.`,
    ].join('\n');

    const beneficiaryBody = [
      `UniTransfer — Vous avez reçu un transfert`,
      `Bonjour ${safeBenef},`,
      `${safeSender} vous a envoyé un transfert via UniTransfer.`,
      `• Référence : ${safeRef}`,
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
          reference: safeRef,
          metaTemplateName: 'unitransfer_transfer_created_sender',
          templateParams: [
            safeSender,
            safeRef,
            safeBenef,
            params.totalPaidFormatted,
            params.netPayoutFormatted,
          ],
          textBody: senderBody,
        }),
        this.sendMessage({
          recipientPhone: params.beneficiaryPhone,
          templateCode: 'TRANSFER_CREATED_BENEFICIARY',
          reference: safeRef,
          metaTemplateName: 'unitransfer_transfer_created_beneficiary',
          templateParams: [
            safeBenef,
            safeSender,
            safeRef,
            params.netPayoutFormatted,
          ],
          textBody: beneficiaryBody,
        }),
      ]);
    }, 50);
  }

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
    const safeSender = sanitizeWhatsAppField(params.senderName) || 'Client';
    const safeBenef = sanitizeWhatsAppField(params.beneficiaryName) || 'Bénéficiaire';
    const safeRef = sanitizeWhatsAppField(params.reference, 32);
    const safePayoutRef = sanitizeWhatsAppField(params.payoutReference, 32);
    const safeMethod = sanitizeWhatsAppField(params.paymentMethodName, 40);

    const beneficiaryBody = [
      `UniTransfer — Paiement confirmé`,
      `Bonjour ${safeBenef},`,
      `Votre retrait a été confirmé.`,
      `• Référence transfert : ${safeRef}`,
      `• Référence paiement : ${safePayoutRef}`,
      `• Montant remis : ${params.paidFormatted} (${safeMethod})`,
      `Merci d'avoir utilisé UniTransfer.`,
    ].join('\n');

    const senderBody = [
      `UniTransfer — Transfert retiré`,
      `Bonjour ${safeSender},`,
      `Votre transfert ${safeRef} a bien été remis à ${safeBenef}.`,
      `• Montant payé : ${params.paidFormatted} (${safeMethod})`,
      `• Référence paiement : ${safePayoutRef}`,
    ].join('\n');

    setTimeout(() => {
      void Promise.allSettled([
        this.sendMessage({
          recipientPhone: params.beneficiaryPhone,
          templateCode: 'TRANSFER_PAID_BENEFICIARY',
          reference: safeRef,
          metaTemplateName: 'unitransfer_transfer_paid_beneficiary',
          templateParams: [
            safeBenef,
            safeRef,
            params.paidFormatted,
            safeMethod,
          ],
          textBody: beneficiaryBody,
        }),
        this.sendMessage({
          recipientPhone: params.senderPhone,
          templateCode: 'TRANSFER_PAID_SENDER',
          reference: safeRef,
          metaTemplateName: 'unitransfer_transfer_paid_sender',
          templateParams: [
            safeSender,
            safeRef,
            safeBenef,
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
        'UniTransfer — Test WhatsApp réussi ! Vos notifications automatiques aux expéditeurs et bénéficiaires sont actives.',
    });
  }
}
