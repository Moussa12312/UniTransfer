import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const logger = new Logger('UniTransferAPI');

  // Faire confiance au 1er reverse-proxy (Next.js / ngrok / Nginx) pour IP reelle et Throttler (Audit H5)
  app.set('trust proxy', 1);
  app.enableShutdownHooks();

  app.use(helmet());
  app.use(cookieParser());
  app.useGlobalFilters(new PrismaExceptionFilter());

  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) return callback(null, true);
      if (corsOrigins.includes(origin)) return callback(null, true);
      if (
        process.env.NODE_ENV !== 'production' &&
        /^https:\/\/[a-z0-9-]+\.ngrok(-free)?\.(app|dev|io)$/i.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(new Error('Origine CORS non autorisée'), false);
    },
    credentials: true,
  });

  const prefix = process.env.API_PREFIX || 'api/v1';
  app.setGlobalPrefix(prefix);

  // Documentation OpenAPI / Swagger desactivee par defaut en production (Audit H11)
  const swaggerEnabled =
    process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true';
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('UniTransfer API')
      .setDescription(
        'API REST sécurisée pour la plateforme internationale de transferts d’argent UniTransfer (v2.0)',
      )
      .setVersion('2.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.API_PORT || 4000);
  const server = await app.listen(port);
  // Eviter ECONNRESET / socket hang up entre le proxy Next.js et Express (timeout > 60s)
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  logger.log(`UniTransfer API listening on http://localhost:${port}/${prefix}`);
  if (swaggerEnabled) {
    logger.log(`Swagger docs available at http://localhost:${port}/api/docs`);
  }
}

bootstrap();
