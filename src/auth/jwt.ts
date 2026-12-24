// SPEC_DEVIATION: design named @nestjs/jwt
// Reason: @nestjs/jwt 12 is ESM-only and this repo's Jest cannot load it. jsonwebtoken is the library it wraps; sign and verify stay synchronous HS256.
import { randomBytes } from 'node:crypto';
import { sign, verify, type JwtPayload } from 'jsonwebtoken';
import { ACCESS_TTL_SEC } from '../config/app-config';

export function signAccessToken(userId: string, secret: string): string {
  return sign({ sub: userId, jti: randomBytes(8).toString('hex') }, secret, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TTL_SEC,
  });
}

export function verifyAccessToken(
  token: string,
  secret: string,
): string | null {
  try {
    const payload = verify(token, secret, {
      algorithms: ['HS256'],
    }) as JwtPayload;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      return null;
    }
    return payload.sub;
  } catch {
    return null;
  }
}
