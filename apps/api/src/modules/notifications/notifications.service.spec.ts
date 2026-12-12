import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  assertAllowedPushEndpoint,
  NotificationsService,
} from './notifications.service';

describe('NotificationsService — Non-régression H6 (Anti-SSRF & isolation Push)', () => {
  it('bloque les endpoints internes, HTTP ou hors liste blanche (SSRF)', () => {
    expect(() => assertAllowedPushEndpoint('http://127.0.0.1:4000/api')).toThrow(
      BadRequestException,
    );
    expect(() =>
      assertAllowedPushEndpoint('https://169.254.169.254/latest/meta-data'),
    ).toThrow(BadRequestException);
    expect(() =>
      assertAllowedPushEndpoint('https://evil.example.com/push/abc123456'),
    ).toThrow(BadRequestException);
  });

  it('autorise les endpoints officiels FCM, Apple et Mozilla en HTTPS', () => {
    const fcm = 'https://fcm.googleapis.com/fcm/send/example-token-12345';
    const apple = 'https://web.push.apple.com/QBSx-example-endpoint-12345';
    const moz = 'https://updates.push.services.mozilla.com/wpush/v2/example-123';

    expect(assertAllowedPushEndpoint(fcm)).toBe(fcm);
    expect(assertAllowedPushEndpoint(apple)).toBe(apple);
    expect(assertAllowedPushEndpoint(moz)).toBe(moz);
  });

  it('interdit de réattribuer un endpoint Push appartenant déjà à un autre utilisateur', async () => {
    const service = new NotificationsService({
      pushSubscription: {
        findUnique: vi.fn().mockResolvedValue({
          endpoint: 'https://fcm.googleapis.com/fcm/send/device-token-9999',
          userId: 'other-user-id',
        }),
      },
    } as never);

    await expect(
      service.savePushSubscription('current-user-id', {
        endpoint: 'https://fcm.googleapis.com/fcm/send/device-token-9999',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
