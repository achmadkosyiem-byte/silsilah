import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type AppRoleCode = 'super_admin' | 'admin' | 'koordinator' | 'anggota';

export interface RoleRow {
  code: AppRoleCode;
  name: string;
  level: number;
  description: string;
  can_manage_roles: number;
  can_manage_all_members: number;
  can_approve_requests: number;
  can_manage_settings: number;
  can_moderate_content: number;
  sort_order: number;
}

const DEFAULT_DB_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(DEFAULT_DB_DIR, 'sanak.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function getDbPath(): string {
  return DB_PATH;
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      level INTEGER NOT NULL,
      description TEXT NOT NULL,
      can_manage_roles INTEGER NOT NULL DEFAULT 0,
      can_manage_all_members INTEGER NOT NULL DEFAULT 0,
      can_approve_requests INTEGER NOT NULL DEFAULT 0,
      can_manage_settings INTEGER NOT NULL DEFAULT 0,
      can_moderate_content INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS users (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      nickname TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'anggota' REFERENCES roles(code),
      board_role_title TEXT NOT NULL DEFAULT '',
      managed_branch TEXT NOT NULL DEFAULT '',
      member_id TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      occupation TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      created_at_ms INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_private_contacts (
      uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      emergency_contact TEXT NOT NULL DEFAULT '',
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS family_members (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      nickname TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL CHECK(gender IN ('L','P')),
      generation INTEGER NOT NULL DEFAULT 1,
      branch TEXT NOT NULL DEFAULT '',
      birth_date TEXT NOT NULL DEFAULT '',
      death_date TEXT NOT NULL DEFAULT '',
      birth_place TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      occupation TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      anniversary_date TEXT NOT NULL DEFAULT '',
      parent_id TEXT NOT NULL DEFAULT '',
      spouse_id TEXT NOT NULL DEFAULT '',
      relation_label TEXT NOT NULL DEFAULT '',
      linked_uid TEXT NOT NULL DEFAULT '',
      is_alive INTEGER NOT NULL DEFAULT 1,
      board_role TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS member_requests (
      id TEXT PRIMARY KEY,
      submitted_by TEXT NOT NULL,
      submitted_by_name TEXT NOT NULL DEFAULT '',
      full_name TEXT NOT NULL,
      nickname TEXT NOT NULL DEFAULT '',
      gender TEXT NOT NULL CHECK(gender IN ('L','P')),
      generation INTEGER NOT NULL DEFAULT 1,
      branch TEXT NOT NULL DEFAULT '',
      birth_date TEXT NOT NULL DEFAULT '',
      death_date TEXT NOT NULL DEFAULT '',
      is_alive INTEGER NOT NULL DEFAULT 1,
      birth_place TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      occupation TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      anniversary_date TEXT NOT NULL DEFAULT '',
      target_member_id TEXT NOT NULL DEFAULT '',
      target_member_name TEXT NOT NULL DEFAULT '',
      relation_type TEXT NOT NULL DEFAULT 'child',
      verification_code_hash TEXT NOT NULL DEFAULT '',
      security_answer TEXT NOT NULL DEFAULT '',
      verification_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      reviewed_by TEXT NOT NULL DEFAULT '',
      review_note TEXT NOT NULL DEFAULT '',
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS board_contacts (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      division TEXT NOT NULL DEFAULT '',
      period TEXT NOT NULL DEFAULT '',
      work_phone TEXT NOT NULL DEFAULT '',
      work_email TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      order_index INTEGER NOT NULL DEFAULT 10,
      visibility TEXT NOT NULL DEFAULT 'family',
      created_by TEXT NOT NULL DEFAULT '',
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS albums (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cover_url TEXT NOT NULL DEFAULT '',
      year INTEGER NOT NULL DEFAULT 2026,
      visibility TEXT NOT NULL DEFAULT 'family',
      created_by TEXT NOT NULL DEFAULT '',
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      album_id TEXT NOT NULL,
      title TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL,
      taken_date TEXT NOT NULL DEFAULT '',
      uploader_id TEXT NOT NULL DEFAULT '',
      uploader_name TEXT NOT NULL DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'family',
      created_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'lainnya',
      date TEXT NOT NULL,
      time TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      organizer_name TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_rsvps (
      event_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('hadir','mungkin','tidak')),
      guest_count INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      updated_at_ms INTEGER NOT NULL,
      PRIMARY KEY (event_id, uid)
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL CHECK(channel IN ('umum','acara','pengurus')),
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      key_hint TEXT NOT NULL DEFAULT '',
      sender_id TEXT NOT NULL DEFAULT '',
      sender_name TEXT NOT NULL DEFAULT '',
      sender_is_admin INTEGER NOT NULL DEFAULT 0,
      created_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'announcement',
      target_scope TEXT NOT NULL DEFAULT 'all',
      target_uid TEXT NOT NULL DEFAULT '',
      related_tab TEXT NOT NULL DEFAULT 'tree',
      created_by TEXT NOT NULL DEFAULT '',
      created_at_ms INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      code_hash TEXT NOT NULL DEFAULT '',
      security_question TEXT NOT NULL DEFAULT '',
      chat_key_hint TEXT NOT NULL DEFAULT '',
      family_name TEXT NOT NULL DEFAULT 'Silsilah Keluarga',
      origin_city TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at_ms INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_family_members_parent ON family_members(parent_id);
    CREATE INDEX IF NOT EXISTS idx_family_members_branch ON family_members(branch);
    CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid);
    CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at_ms);
    CREATE INDEX IF NOT EXISTS idx_chat_channel ON chat_messages(channel);
    CREATE INDEX IF NOT EXISTS idx_rsvps_event ON event_rsvps(event_id);
    CREATE INDEX IF NOT EXISTS idx_requests_status ON member_requests(status);
    CREATE INDEX IF NOT EXISTS idx_notifications_scope ON notifications(target_scope, target_uid);
  `);

  const upsertRole = db.prepare(`
    INSERT INTO roles (
      code, name, level, description,
      can_manage_roles, can_manage_all_members, can_approve_requests,
      can_manage_settings, can_moderate_content, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      name = excluded.name,
      level = excluded.level,
      description = excluded.description,
      can_manage_roles = excluded.can_manage_roles,
      can_manage_all_members = excluded.can_manage_all_members,
      can_approve_requests = excluded.can_approve_requests,
      can_manage_settings = excluded.can_manage_settings,
      can_moderate_content = excluded.can_moderate_content,
      sort_order = excluded.sort_order
  `);

  const roles: Array<Omit<RoleRow, never>> = [
    {
      code: 'super_admin',
      name: 'Super Admin',
      level: 100,
      description: 'Otoritas tertinggi: atur semua role & hirarki, reset kata sandi, cadangan database, dan seluruh data keluarga.',
      can_manage_roles: 1,
      can_manage_all_members: 1,
      can_approve_requests: 1,
      can_manage_settings: 1,
      can_moderate_content: 1,
      sort_order: 1,
    },
    {
      code: 'admin',
      name: 'Pengurus Inti',
      level: 80,
      description: 'Kelola pohon silsilah, setujui pengajuan anggota, atur kontak pengurus, moderasi galeri, acara, dan obrolan.',
      can_manage_roles: 1,
      can_manage_all_members: 1,
      can_approve_requests: 1,
      can_manage_settings: 0,
      can_moderate_content: 1,
      sort_order: 2,
    },
    {
      code: 'koordinator',
      name: 'Koordinator Cabang',
      level: 50,
      description: 'Tambah & sunting anggota serta verifikasi pengajuan pada cabang yang dikelola, plus kelola acara dan album.',
      can_manage_roles: 0,
      can_manage_all_members: 0,
      can_approve_requests: 1,
      can_manage_settings: 0,
      can_moderate_content: 0,
      sort_order: 3,
    },
    {
      code: 'anggota',
      name: 'Anggota Keluarga',
      level: 10,
      description: 'Lihat silsilah, kelola profil pribadi, ajukan anggota baru untuk diverifikasi, unggah foto, RSVP, dan obrolan.',
      can_manage_roles: 0,
      can_manage_all_members: 0,
      can_approve_requests: 0,
      can_manage_settings: 0,
      can_moderate_content: 0,
      sort_order: 4,
    },
  ];

  const tx = db.transaction(() => {
    for (const r of roles) {
      upsertRole.run(
        r.code,
        r.name,
        r.level,
        r.description,
        r.can_manage_roles,
        r.can_manage_all_members,
        r.can_approve_requests,
        r.can_manage_settings,
        r.can_moderate_content,
        r.sort_order
      );
    }

    db.prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES ('data_version', '1')`).run();

    const sec = db.prepare(`SELECT id FROM security_settings WHERE id = 1`).get();
    if (!sec) {
      const defaultHash = crypto.createHash('sha256').update('194508').digest('hex');
      db.prepare(`
        INSERT INTO security_settings (id, code_hash, security_question, chat_key_hint, family_name, origin_city, updated_by, updated_at_ms)
        VALUES (1, ?, ?, ?, ?, ?, '', ?)
      `).run(
        defaultHash,
        'Di kota mana rumah joglo leluhur keluarga besar berada?',
        'joglo + tahun kemerdekaan (segera ubah di Pengaturan)',
        'Keluarga Besar Wiryosudarmo',
        'Yogyakarta',
        Date.now()
      );
    }
  });
  tx();
}

export function bumpDataVersion(): number {
  const row = db.prepare(`SELECT value FROM meta WHERE key = 'data_version'`).get() as { value: string } | undefined;
  const next = (Number(row?.value) || 0) + 1;
  db.prepare(`
    INSERT INTO meta (key, value) VALUES ('data_version', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(String(next));
  return next;
}

export function getDataVersion(): number {
  const row = db.prepare(`SELECT value FROM meta WHERE key = 'data_version'`).get() as { value: string } | undefined;
  return Number(row?.value) || 1;
}

export function hashPasswordScrypt(password: string): { saltHex: string; hashHex: string } {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return {
    saltHex: salt.toString('hex'),
    hashHex: hash.toString('hex'),
  };
}

export function verifyPasswordScrypt(password: string, saltHex: string, hashHex: string): boolean {
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const derived = crypto.scryptSync(password, salt, expected.length);
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function getRoleLevel(code: AppRoleCode): number {
  const row = db.prepare(`SELECT level FROM roles WHERE code = ?`).get(code) as { level: number } | undefined;
  return row?.level ?? 10;
}

export function getAllRoles(): RoleRow[] {
  return db.prepare(`SELECT * FROM roles ORDER BY sort_order ASC`).all() as RoleRow[];
}

export function makeId(prefix: string): string {
  const clean = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${clean}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}
