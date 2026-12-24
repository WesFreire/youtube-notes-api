import { hashPassword, verifyPassword } from './password';

describe('password', () => {
  it('AUTH-11 hashes with Argon2id and AUTH-12 does not keep plaintext', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).not.toContain('correct horse');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'correct horse')).toBe(true);
    expect(await verifyPassword(hash, 'wrong password')).toBe(false);
  });
});
