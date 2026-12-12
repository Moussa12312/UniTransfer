import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';

function serializeValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Buffer.isBuffer(value) || value instanceof StreamableFile) {
    return value;
  }
  if (typeof value === 'object') {
    // Prisma Decimal objects expose toFixed / toString and d/s/e fields
    if (
      'toFixed' in value &&
      typeof (value as { toFixed?: unknown }).toFixed === 'function' &&
      's' in value &&
      'e' in value &&
      'd' in value
    ) {
      return (value as { toString(): string }).toString();
    }
    if (Array.isArray(value)) {
      return value.map(serializeValue);
    }
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      result[k] = serializeValue(v);
    }
    return result;
  }
  return value;
}

@Injectable()
export class BigIntSerializerInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((data) => {
        if (Buffer.isBuffer(data) || data instanceof StreamableFile) {
          return data;
        }
        return serializeValue(data);
      }),
    );
  }
}
