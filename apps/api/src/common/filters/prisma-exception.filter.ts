import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';

/**
 * Filtre global Prisma (Audit H8) :
 * Transforme proprement les erreurs connues Prisma en codes HTTP 4xx
 * sans exposer de details internes de schema SQL ou de stack traces.
 */
@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientValidationError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(
    exception:
      | Prisma.PrismaClientKnownRequestError
      | Prisma.PrismaClientValidationError,
    host: ArgumentsHost,
  ) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof Prisma.PrismaClientValidationError) {
      this.logger.warn(`PrismaValidationError: ${exception.message.split('\n')[0]}`);
      return response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        code: 'INVALID_REQUEST_DATA',
        message: 'Paramètres de requête invalides',
      });
    }

    switch (exception.code) {
      case 'P2002':
        return response.status(HttpStatus.CONFLICT).json({
          statusCode: HttpStatus.CONFLICT,
          code: 'DUPLICATE_RECORD',
          message: 'Un enregistrement identique existe déjà',
        });
      case 'P2003':
        return response.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          code: 'INVALID_REFERENCE',
          message: 'Référence liée introuvable ou invalide',
        });
      case 'P2004':
        return response.status(HttpStatus.CONFLICT).json({
          statusCode: HttpStatus.CONFLICT,
          code: 'CONSTRAINT_VIOLATION',
          message:
            'Opération refusée par une règle d’intégrité comptable (solde disponible insuffisant ou contrainte métier).',
        });
      case 'P2025':
        return response.status(HttpStatus.NOT_FOUND).json({
          statusCode: HttpStatus.NOT_FOUND,
          code: 'RECORD_NOT_FOUND',
          message: 'Enregistrement introuvable',
        });
      case 'P2023':
        return response.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          code: 'INVALID_IDENTIFIER',
          message: 'Identifiant invalide',
        });
      case 'P1001':
      case 'P1017':
      case 'P2028':
        this.logger.warn(`PrismaTransientError ${exception.code}: ${exception.message.split('\n')[0]}`);
        return response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          code: 'DATABASE_TEMPORARILY_UNAVAILABLE',
          message: 'Connexion base de données temporairement interrompue. Veuillez réessayer dans un instant.',
        });
      default:
        this.logger.error(`PrismaKnownError ${exception.code}: ${exception.message}`);
        return response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          code: 'DATABASE_ERROR',
          message: 'Erreur interne lors du traitement de la demande',
        });
    }
  }
}
