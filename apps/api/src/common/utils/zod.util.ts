import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export function validateWithZod<T extends z.ZodTypeAny>(
  schema: T,
  data: unknown,
): z.output<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Données invalides',
      errors: parsed.error.flatten().fieldErrors,
    });
  }
  return parsed.data as z.output<T>;
}
