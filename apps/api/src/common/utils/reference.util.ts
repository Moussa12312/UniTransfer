import { randomBytes } from 'crypto';

/**
 * Genere une reference metier a haute entropie (48 bits / 12 caracteres hex)
 * pour eviter toute collision a fort volume (Audit M5).
 */
export function generateReference(prefix: string): string {
  const now = new Date();
  const y = now.getUTCFullYear().toString().slice(-2);
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = randomBytes(6).toString('hex').toUpperCase();
  return `${prefix}-${y}${m}${d}-${rand}`;
}

export function generateOperatorCode(): string {
  const rand = randomBytes(4).toString('hex').toUpperCase();
  return `OP-${rand}`;
}

export function generateTicketCode(): string {
  // Code difficile a deviner (12 caracteres alphanumeriques majuscules sans caracteres ambigus)
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  let code = '';
  for (let i = 0; i < bytes.length; i++) {
    code += alphabet[bytes[i] % alphabet.length];
    if (i === 3 || i === 7) code += '-';
  }
  return `TKT-${code}`;
}
