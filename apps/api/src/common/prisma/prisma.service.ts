import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    // Delais transactionnels adaptes a Supabase (latence reseau / PgBouncer — Audit H9)
    super({
      transactionOptions: {
        maxWait: 10_000,
        timeout: 25_000,
      },
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Reconnexion transparente en cas de coupure TCP idle PgBouncer (Prisma P1017 / P1001).
   */
  async runWithReconnect<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'P1017' || code === 'P1001') {
        this.logger.warn(`Connexion PostgreSQL fermée (${code}) — reconnexion automatique...`);
        await this.$disconnect().catch(() => {});
        await this.$connect();
        return await operation();
      }
      throw err;
    }
  }
}
