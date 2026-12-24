import { isEmail, normalizeEmail } from './email';

describe('email', () => {
  it('AUTH-02 normalizes trim NFC and lowercase', () => {
    expect(normalizeEmail('  A\u0308@B.COM  ')).toBe('ä@b.com');
  });

  it('AUTH-04 rejects length over 254 before the pattern', () => {
    const long = `${'a'.repeat(251)}@b.c`;
    expect(long.length).toBeGreaterThan(254);
    expect(isEmail(long)).toBe(false);
  });

  it('AUTH-04 accepts a simple local@domain.tld', () => {
    expect(isEmail('user@example.com')).toBe(true);
  });
});
