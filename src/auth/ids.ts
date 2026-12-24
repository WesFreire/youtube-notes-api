import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function ulid(now = Date.now()): string {
  let time = now;
  let timePart = '';
  for (let i = 0; i < 10; i += 1) {
    timePart = ALPHABET[time % 32] + timePart;
    time = Math.floor(time / 32);
  }
  const bytes = randomBytes(10);
  let randomPart = '';
  for (let i = 0; i < 16; i += 1) {
    randomPart += ALPHABET[bytes[i % 10]! % 32];
  }
  return `${timePart}${randomPart}`;
}

export const USER_ID_PATTERN = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;

export function createUserId(): string {
  return `usr_${ulid()}`;
}

export function createSessionId(): string {
  return `ses_${ulid()}`;
}
