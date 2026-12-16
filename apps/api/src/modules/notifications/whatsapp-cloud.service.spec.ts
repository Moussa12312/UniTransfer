import { DeliveryStatus } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeWhatsAppPhone,
  WhatsAppCloudService,
} from './whatsapp-cloud.service';

describe('WhatsAppCloudService — Meta WhatsApp Cloud API', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('normalise les numéros internationaux vers le format E.164 Meta (chiffres uniquement)', () => {
    expect(normalizeWhatsAppPhone('+223 70 00 00 01')).toBe('22370000001');
    expect(normalizeWhatsAppPhone('0033 (6) 10-00-00-03')).toBe('33610000003');
    expect(normalizeWhatsAppPhone('+221777658700')).toBe('221777658700');
    expect(normalizeWhatsAppPhone('abc123')).toBeNull();
    expect(normalizeWhatsAppPhone('12345')).toBeNull();
  });

  it('journalise SKIPPED sans bloquer lorsque ni Meta ni Green-API ne sont renseignés', async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.GREENAPI_ID_INSTANCE;
    delete process.env.GREENAPI_API_TOKEN;

    const createLog = vi.fn().mockResolvedValue({ id: 'log-1' });
    const service = new WhatsAppCloudService({
      notificationDeliveryLog: { create: createLog },
    } as never);

    const res = await service.sendMessage({
      recipientPhone: '+22370000001',
      templateCode: 'TRANSFER_CREATED_SENDER',
      textBody: 'Bonjour, transfert enregistré',
    });

    expect(res.status).toBe(DeliveryStatus.SKIPPED);
    expect(createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.SKIPPED,
          recipient: '223****0001',
        }),
      }),
    );
  });

  it('envoie via Green-API (chatId @c.us) et enregistre idMessage en SENT', async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    process.env.WHATSAPP_PROVIDER = 'greenapi';
    process.env.GREENAPI_API_URL = 'https://7103.api.greenapi.com';
    process.env.GREENAPI_ID_INSTANCE = '7103999999';
    process.env.GREENAPI_API_TOKEN = 'secret_green_token';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ idMessage: 'BAE5F12345GREEN' }),
    } as Response);

    const createLog = vi.fn().mockResolvedValue({ id: 'log-g1' });
    const updateLog = vi.fn().mockResolvedValue({ id: 'log-g1' });
    const service = new WhatsAppCloudService({
      notificationDeliveryLog: { create: createLog, update: updateLog },
    } as never);

    const res = await service.sendMessage({
      recipientPhone: '+223 73 34 34 93',
      templateCode: 'TRANSFER_CREATED_SENDER',
      textBody: 'Test Green-API',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://7103.api.greenapi.com/waInstance7103999999/sendMessage/secret_green_token',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          chatId: '22373343493@c.us',
          message: 'Test Green-API',
        }),
      }),
    );
    expect(res.status).toBe(DeliveryStatus.SENT);
    expect(res.providerRef).toBe('BAE5F12345GREEN');
  });

  it('appelle Meta Graph API avec Bearer token et enregistre wamid en SENT', async () => {
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123456789012345';
    process.env.WHATSAPP_ACCESS_TOKEN = 'EAAG_TEST_TOKEN';
    process.env.WHATSAPP_API_VERSION = 'v21.0';
    process.env.WHATSAPP_USE_TEMPLATES = 'false';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: 'wamid.HBgLMjIzNzAwMDAwMDE=' }] }),
    } as Response);

    const createLog = vi.fn().mockResolvedValue({ id: 'log-2' });
    const updateLog = vi.fn().mockResolvedValue({ id: 'log-2' });
    const service = new WhatsAppCloudService({
      notificationDeliveryLog: { create: createLog, update: updateLog },
    } as never);

    const res = await service.sendMessage({
      recipientPhone: '+223 70 00 00 01',
      templateCode: 'TRANSFER_CREATED_BENEFICIARY',
      textBody: 'Transfert disponible',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://graph.facebook.com/v21.0/123456789012345/messages',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer EAAG_TEST_TOKEN',
        }),
      }),
    );
    expect(res.status).toBe(DeliveryStatus.SENT);
    expect(res.providerRef).toBe('wamid.HBgLMjIzNzAwMDAwMDE=');
    expect(updateLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DeliveryStatus.SENT,
          providerRef: 'wamid.HBgLMjIzNzAwMDAwMDE=',
        }),
      }),
    );
  });
});
