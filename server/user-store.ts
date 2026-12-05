import crypto from 'crypto';
import { createPool, type Pool, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  passwordHash?: string;
  avatarUrl?: string;
  googleLinked?: boolean;
  googleUid?: string;
  createdAt: string;
  updatedAt?: string;
}

interface UserRow extends RowDataPacket {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  password_hash: string | null;
  avatar_url: string | null;
  google_linked: number;
  google_uid: string | null;
  created_at: Date | string;
  updated_at: Date | string | null;
}

export interface RecoveryCodeRecord {
  accountId: string;
  email: string;
  code: string;
  expiresAt: number;
  attempts: number;
  verified?: boolean;
  resetToken?: string;
  deliveryChannel?: string;
}

interface RecoveryCodeRow extends RowDataPacket {
  account_id: string;
  email: string;
  code: string;
  expires_at: number;
  attempts: number;
  verified: number;
  reset_token: string | null;
  delivery_channel: string | null;
}

let pool: Pool | null = null;
let ready: Promise<boolean> | null = null;

function getPool(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!pool) {
    const parsed = new URL(url);
    pool = createPool({
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 3306,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, ''),
      connectionLimit: 5,
      ssl: { ...(process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA } : {}), rejectUnauthorized: true },
      timezone: 'Z',
    });
  }
  return pool;
}

export function hasManagedUserStore(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function fromRow(row: UserRow): StoredUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    role: row.role,
    ...(row.password_hash ? { passwordHash: row.password_hash } : {}),
    ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
    googleLinked: Boolean(row.google_linked),
    ...(row.google_uid ? { googleUid: row.google_uid } : {}),
    createdAt: toIso(row.created_at),
    ...(row.updated_at ? { updatedAt: toIso(row.updated_at) } : {}),
  };
}

function sqlDate(iso: string): string {
  return iso.replace('T', ' ').replace(/\.\d{3}Z$/, '');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(storedHash: string | undefined, password: string): boolean {
  if (!storedHash) return false;
  if (!storedHash.startsWith('scrypt$')) return false;
  const [, salt, expected] = storedHash.split('$');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  const actualBuffer = Buffer.from(actual, 'hex');
  return expectedBuffer.length === actualBuffer.length && crypto.timingSafeEqual(expectedBuffer, actualBuffer);
}

export function normalizePhoneDigits(value: unknown): string {
  return String(value || '').replace(/\D/g, '');
}

function normalizeUser(user: any): StoredUser {
  const now = new Date().toISOString();
  return {
    id: String(user.id),
    name: String(user.name || 'Cliente Área VIP'),
    email: String(user.email || '').trim().toLowerCase(),
    phone: String(user.phone || ''),
    role: String(user.role || 'CLIENT'),
    ...(user.passwordHash ? { passwordHash: String(user.passwordHash) } : {}),
    ...(user.avatarUrl ? { avatarUrl: String(user.avatarUrl) } : {}),
    googleLinked: Boolean(user.googleLinked),
    ...(user.googleUid ? { googleUid: String(user.googleUid) } : {}),
    createdAt: String(user.createdAt || now),
    ...(user.updatedAt ? { updatedAt: String(user.updatedAt) } : {}),
  };
}

async function migrateFileUsers(fileUsers: any[]): Promise<void> {
  const db = getPool();
  if (!db || !Array.isArray(fileUsers) || fileUsers.length === 0) return;
  for (const rawUser of fileUsers) {
    const user = normalizeUser(rawUser);
    const passwordHash = user.passwordHash && !user.passwordHash.startsWith('scrypt$')
      ? hashPassword(user.passwordHash)
      : user.passwordHash || null;
    await db.execute(
      `INSERT INTO areavip_users
        (id, name, email, phone, role, password_hash, avatar_url, google_linked, google_uid, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        name = COALESCE(NULLIF(VALUES(name), ''), name),
        phone = COALESCE(VALUES(phone), phone),
        role = COALESCE(VALUES(role), role),
        password_hash = COALESCE(VALUES(password_hash), password_hash),
        avatar_url = COALESCE(VALUES(avatar_url), avatar_url),
        google_linked = GREATEST(google_linked, VALUES(google_linked)),
        google_uid = COALESCE(VALUES(google_uid), google_uid),
        updated_at = COALESCE(VALUES(updated_at), updated_at)`,
      [user.id, user.name, user.email, user.phone, user.role, passwordHash, user.avatarUrl || null, user.googleLinked ? 1 : 0, user.googleUid || null, sqlDate(user.createdAt), user.updatedAt ? sqlDate(user.updatedAt) : null],
    );
  }
}

export async function ensureUserStore(fileUsers: any[] = []): Promise<boolean> {
  if (!hasManagedUserStore()) return false;
  if (!ready) {
    ready = (async () => {
      const db = getPool();
      if (!db) return false;
      await db.execute(`
        CREATE TABLE IF NOT EXISTS areavip_users (
          id VARCHAR(191) NOT NULL PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          email VARCHAR(320) NOT NULL UNIQUE,
          phone VARCHAR(64) NOT NULL DEFAULT '',
          role VARCHAR(32) NOT NULL DEFAULT 'CLIENT',
          password_hash TEXT NULL,
          avatar_url TEXT NULL,
          google_linked TINYINT(1) NOT NULL DEFAULT 0,
          google_uid VARCHAR(191) NULL UNIQUE,
          created_at DATETIME(3) NOT NULL,
          updated_at DATETIME(3) NULL,
          INDEX idx_areavip_users_phone (phone)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await db.execute(`
        CREATE TABLE IF NOT EXISTS areavip_recovery_codes (
          email VARCHAR(320) NOT NULL PRIMARY KEY,
          account_id VARCHAR(191) NOT NULL,
          code CHAR(6) NOT NULL,
          expires_at BIGINT NOT NULL,
          attempts INT NOT NULL DEFAULT 0,
          verified TINYINT(1) NOT NULL DEFAULT 0,
          reset_token VARCHAR(128) NULL,
          delivery_channel VARCHAR(32) NULL,
          updated_at DATETIME(3) NOT NULL,
          INDEX idx_areavip_recovery_expiry (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await migrateFileUsers(fileUsers);
      return true;
    })().catch((error) => {
      console.error('Managed user database unavailable; using local fallback:', error?.message || error);
      ready = null;
      return false;
    });
  }
  return ready;
}

export async function listUsers(): Promise<StoredUser[]> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return [];
  const [rows] = await db.query<UserRow[]>('SELECT * FROM areavip_users ORDER BY created_at ASC');
  return rows.map(fromRow);
}

export async function findUserByEmail(email: string): Promise<StoredUser | null> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return null;
  const [rows] = await db.execute<UserRow[]>('SELECT * FROM areavip_users WHERE email = ? LIMIT 1', [email.trim().toLowerCase()]);
  return rows[0] ? fromRow(rows[0]) : null;
}

export async function findUserByIdentifier(identifier: string): Promise<StoredUser | null> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return null;
  const email = identifier.trim().toLowerCase();
  if (email.includes('@')) {
    const [rows] = await db.execute<UserRow[]>('SELECT * FROM areavip_users WHERE email = ? LIMIT 1', [email]);
    return rows[0] ? fromRow(rows[0]) : null;
  }
  const digits = normalizePhoneDigits(email);
  const [rows] = await db.execute<UserRow[]>(
    digits.length >= 8
      ? 'SELECT * FROM areavip_users WHERE email = ? OR REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(phone, \'-\', \'\'), \'(\', \'\'), \')\', \'\'), \' \', \'\'), \'+\', \'\'), \'.\', \'\'), \'/\', \'\') = ? LIMIT 1'
      : 'SELECT * FROM areavip_users WHERE email = ? LIMIT 1',
    digits.length >= 8 ? [email, digits] : [email],
  );
  return rows[0] ? fromRow(rows[0]) : null;
}

export async function upsertUser(rawUser: any): Promise<StoredUser | null> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return null;
  const user = normalizeUser(rawUser);
  const passwordHash = user.passwordHash && !user.passwordHash.startsWith('scrypt$') ? hashPassword(user.passwordHash) : user.passwordHash || null;
  await db.execute<ResultSetHeader>(
    `INSERT INTO areavip_users
      (id, name, email, phone, role, password_hash, avatar_url, google_linked, google_uid, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      name = VALUES(name), phone = VALUES(phone), role = VALUES(role),
      password_hash = COALESCE(VALUES(password_hash), password_hash),
      avatar_url = COALESCE(VALUES(avatar_url), avatar_url),
      google_linked = GREATEST(google_linked, VALUES(google_linked)),
      google_uid = COALESCE(VALUES(google_uid), google_uid),
      updated_at = VALUES(updated_at)`,
    [user.id, user.name, user.email, user.phone, user.role, passwordHash, user.avatarUrl || null, user.googleLinked ? 1 : 0, user.googleUid || null, sqlDate(user.createdAt), user.updatedAt ? sqlDate(user.updatedAt) : null],
  );
  return findUserByEmail(user.email);
}

export async function updateUserPassword(email: string, password: string): Promise<StoredUser | null> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return null;
  await db.execute('UPDATE areavip_users SET password_hash = ?, updated_at = UTC_TIMESTAMP(3) WHERE email = ?', [hashPassword(password), email.trim().toLowerCase()]);
  return findUserByEmail(email);
}

function fromRecoveryRow(row: RecoveryCodeRow): RecoveryCodeRecord {
  return {
    accountId: row.account_id,
    email: row.email,
    code: row.code,
    expiresAt: Number(row.expires_at),
    attempts: Number(row.attempts || 0),
    verified: Boolean(row.verified),
    ...(row.reset_token ? { resetToken: row.reset_token } : {}),
    ...(row.delivery_channel ? { deliveryChannel: row.delivery_channel } : {}),
  };
}

export async function upsertRecoveryCode(record: RecoveryCodeRecord): Promise<boolean> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return false;
  await db.execute(
    `INSERT INTO areavip_recovery_codes
      (email, account_id, code, expires_at, attempts, verified, reset_token, delivery_channel, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))
     ON DUPLICATE KEY UPDATE
      account_id = VALUES(account_id), code = VALUES(code), expires_at = VALUES(expires_at),
      attempts = VALUES(attempts), verified = VALUES(verified), reset_token = VALUES(reset_token),
      delivery_channel = VALUES(delivery_channel), updated_at = UTC_TIMESTAMP(3)`,
    [record.email, record.accountId, record.code, record.expiresAt, record.attempts, record.verified ? 1 : 0, record.resetToken || null, record.deliveryChannel || null],
  );
  return true;
}

export async function findRecoveryCode(email: string): Promise<RecoveryCodeRecord | null> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return null;
  const [rows] = await db.execute<RecoveryCodeRow[]>('SELECT * FROM areavip_recovery_codes WHERE email = ? LIMIT 1', [email.trim().toLowerCase()]);
  return rows[0] ? fromRecoveryRow(rows[0]) : null;
}

export async function deleteRecoveryCode(email: string): Promise<void> {
  const db = getPool();
  if (!db || !(await ensureUserStore())) return;
  await db.execute('DELETE FROM areavip_recovery_codes WHERE email = ?', [email.trim().toLowerCase()]);
}

export function stripPassword(user: StoredUser | null): any {
  if (!user) return null;
  const { passwordHash: _passwordHash, ...safeUser } = user;
  return safeUser;
}
