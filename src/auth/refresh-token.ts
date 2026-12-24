import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;

export function createRefreshToken(): { raw: string; hash: string } {
  const bytes = randomBytes(TOKEN_BYTES);
  return {
    raw: bytes.toString('base64url'),
    hash: hashRefreshBytes(bytes),
  };
}

export function hashRefreshToken(raw: string): string | null {
  let bytes: Buffer;
  try {
    bytes = Buffer.from(raw, 'base64url');
  } catch {
    return null;
  }
  if (bytes.length !== TOKEN_BYTES) {
    return null;
  }
  return hashRefreshBytes(bytes);
}

function hashRefreshBytes(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
