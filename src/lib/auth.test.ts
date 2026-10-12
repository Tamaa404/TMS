import { describe, test, expect } from 'vitest';
import { hashPassword, verifyPassword } from './auth';

describe('Auth Utility (Password Hashing & Verification)', () => {
  test('correctly hashes and verifies a valid password', async () => {
    const password = 'SuperSecretPassword!@#123';
    const { hash, salt } = await hashPassword(password);

    expect(hash).toBeDefined();
    expect(typeof hash).toBe('string');
    expect(hash.length).toBe(64); // 256 bits = 64 hex characters
    expect(salt).toBeDefined();
    expect(typeof salt).toBe('string');
    expect(salt.length).toBe(32); // 16 bytes = 32 hex characters

    const isValid = await verifyPassword(password, hash, salt);
    expect(isValid).toBe(true);
  });

  test('rejects an incorrect password', async () => {
    const password = 'CorrectPassword';
    const wrongPassword = 'WrongPassword';
    const { hash, salt } = await hashPassword(password);

    const isValid = await verifyPassword(wrongPassword, hash, salt);
    expect(isValid).toBe(false);
  });

  test('generates different salts and hashes for the same password', async () => {
    const password = 'IdenticalPassword';
    const cred1 = await hashPassword(password);
    const cred2 = await hashPassword(password);

    expect(cred1.salt).not.toBe(cred2.salt);
    expect(cred1.hash).not.toBe(cred2.hash);

    expect(await verifyPassword(password, cred1.hash, cred1.salt)).toBe(true);
    expect(await verifyPassword(password, cred2.hash, cred2.salt)).toBe(true);
  });
});
