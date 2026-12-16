import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function getKeyBuffer(): Buffer {
  const hex =
    process.env.ENCRYPTION_KEY_HEX ||
    createHash('sha256')
      .update(process.env.JWT_ACCESS_SECRET || 'dev-fallback-key')
      .digest('hex');
  return Buffer.from(hex.slice(0, 64), 'hex');
}

export function encryptAesGcm(plaintext: string): string {
  const key = getKeyBuffer();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptAesGcm(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split('.');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Format chiffré invalide');
  }
  const key = getKeyBuffer();
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

// ---------------- RFC 6238 TOTP (Google Authenticator / Apple Passwords) ----------------

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(str: string): Buffer {
  const cleaned = str.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Base32 invalide');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

export function computeTotpAt(secretBase32: string, timestampMs: number): string {
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const key = decodeBase32(secretBase32);
  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  codeInput: string,
  nowMs = Date.now(),
): boolean {
  const code = String(codeInput ?? '').trim();
  if (!/^\d{6}$/.test(code)) return false;
  for (const stepOffset of [-1, 0, 1]) {
    const expected = computeTotpAt(secretBase32, nowMs + stepOffset * 30_000);
    if (timingSafeEqual(Buffer.from(code), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secretBase32: string): string {
  const label = encodeURIComponent(`UniTransfer:${email}`);
  const issuer = encodeURIComponent('UniTransfer');
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// ---------------- HMAC Quote Token (H2 + Re-Audit N20 : cle HMAC dediee/derivee) ----------------

function getQuoteHmacKeyBuffer(): Buffer {
  const dedicated = process.env.QUOTE_SIGNING_SECRET?.trim();
  if (dedicated && dedicated.length >= 16) {
    return createHash('sha256').update(dedicated).digest();
  }
  // Separation de domaine cryptographique pour ne jamais reutiliser la cle AES brute en HMAC
  return createHash('sha256')
    .update('unitransfer-quote-hmac-v1:')
    .update(getKeyBuffer())
    .digest();
}

export interface SignedQuotePayload {
  corridorId: string;
  principalOriginMinor: string;
  rateVersionId: string;
  feeRuleVersionId: string;
  netPayoutDestinationMinor: string;
  exp: number;
}

export function signQuoteToken(payload: SignedQuotePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getQuoteHmacKeyBuffer())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyQuoteToken(token: string): SignedQuotePayload | null {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = createHmac('sha256', getQuoteHmacKeyBuffer())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SignedQuotePayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
