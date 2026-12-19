import { eq } from 'drizzle-orm';
import type { DB } from '../db/client';
import { users, sessions } from '../db/schema';

export const SESSION_COOKIE_NAME = 'session';
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

const PBKDF2_ITERATIONS = 100_000;
const KEY_LENGTH_BITS = 256;

export type UserRole = 'ADMIN' | 'TEACHER';

export interface SessionUser {
  id: string;
  username: string;
  displayName: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface CreateUserOptions {
  displayName?: string | null;
  role?: UserRole;
  isActive?: boolean;
  mustChangePassword?: boolean;
}

export function bufferToHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBuffer(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Constant-time UTF-8 string comparison using a byte-XOR loop (no Node crypto).
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Hash a password using PBKDF2-SHA256 with a unique random salt via Web Crypto API.
 */
export async function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = bufferToHex(saltBytes);

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_LENGTH_BITS,
  );

  const hash = bufferToHex(derivedBits);
  return { hash, salt };
}

/**
 * Verify a candidate password against an existing PBKDF2 hash and salt.
 */
export async function verifyPassword(
  password: string,
  expectedHash: string,
  saltHex: string,
): Promise<boolean> {
  const saltBytes = hexToBuffer(saltHex);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    KEY_LENGTH_BITS,
  );

  const derivedHash = bufferToHex(derivedBits);
  return constantTimeEqual(derivedHash, expectedHash);
}

/**
 * Create a new user with hashed credentials.
 */
export async function createUser(
  username: string,
  password: string,
  db: DB,
  options: CreateUserOptions = {},
): Promise<SessionUser> {
  const { hash, salt } = await hashPassword(password);
  const id = crypto.randomUUID();
  const displayName = options.displayName ?? null;
  const role: UserRole = options.role ?? 'TEACHER';
  const isActive = options.isActive ?? true;
  const mustChangePassword = options.mustChangePassword ?? false;

  await db.insert(users).values({
    id,
    username,
    password_hash: hash,
    salt,
    created_at: Date.now(),
    display_name: displayName,
    role,
    is_active: isActive,
    must_change_password: mustChangePassword,
  });

  return {
    id,
    username,
    displayName,
    role,
    isActive,
    mustChangePassword,
  };
}

/**
 * Create a new session in D1 with a 30-day expiration.
 */
export async function createSession(userId: string, db: DB): Promise<string> {
  const rawBytes = crypto.getRandomValues(new Uint8Array(32));
  const sessionId = bufferToHex(rawBytes);
  const expiresAt = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;

  await db.insert(sessions).values({
    id: sessionId,
    user_id: userId,
    expires_at: expiresAt,
  });

  return sessionId;
}

/**
 * Validate a session token against D1.
 * Returns the associated user record if valid, active, and not expired; null otherwise.
 */
export async function validateSession(
  sessionId: string,
  db: DB,
): Promise<{ user: SessionUser } | null> {
  if (!sessionId) return null;

  const result = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.user_id, users.id))
    .where(eq(sessions.id, sessionId))
    .get();

  if (!result) return null;

  if (result.session.expires_at < Date.now()) {
    // Session is expired - remove it
    try {
      await db.delete(sessions).where(eq(sessions.id, sessionId));
    } catch {
      // Ignore background cleanup errors
    }
    return null;
  }

  if (!result.user.is_active) {
    return null;
  }

  return {
    user: {
      id: result.user.id,
      username: result.user.username,
      displayName: result.user.display_name ?? null,
      role: result.user.role === 'ADMIN' ? 'ADMIN' : 'TEACHER',
      isActive: Boolean(result.user.is_active),
      mustChangePassword: Boolean(result.user.must_change_password),
    },
  };
}

/**
 * Destroy a session in D1 upon logout.
 */
export async function destroySession(sessionId: string, db: DB): Promise<void> {
  if (!sessionId) return;
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}
