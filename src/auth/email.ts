const EMAIL_RE = /^[^@]+@[^@]+\.[^@]+$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().normalize('NFC').toLowerCase();
}

export function isEmail(normalized: string): boolean {
  if (normalized.length === 0 || normalized.length > 254) {
    return false;
  }
  return EMAIL_RE.test(normalized);
}
