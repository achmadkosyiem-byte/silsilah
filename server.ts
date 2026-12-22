import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  bumpDataVersion,
  db,
  getAllRoles,
  getDataVersion,
  getRoleLevel,
  hashPasswordScrypt,
  hashSessionToken,
  initSchema,
  makeId,
  verifyPasswordScrypt,
  type AppRoleCode,
} from './server/db.ts';

initSchema();

const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const VALID_ROLES = new Set<AppRoleCode>(['super_admin', 'admin', 'koordinator', 'anggota']);
const VALID_CHANNELS = new Set(['umum', 'acara', 'pengurus']);
const VALID_EVENTS_CAT = new Set(['arisan', 'reuni', 'rapat', 'syukuran', 'lainnya']);
const VALID_RSVP = new Set(['hadir', 'mungkin', 'tidak']);

interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: AppRoleCode;
  roleLevel: number;
  boardRoleTitle: string;
  managedBranch: string;
}

interface AuthedRequest extends Request {
  authUser?: AuthUser;
  sessionTokenHash?: string;
}

function clip(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return true;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function mapRole(row: Record<string, unknown>) {
  return {
    code: row.code as AppRoleCode,
    name: String(row.name || ''),
    level: Number(row.level || 10),
    description: String(row.description || ''),
    canManageRoles: Boolean(row.can_manage_roles),
    canManageAllMembers: Boolean(row.can_manage_all_members),
    canApproveRequests: Boolean(row.can_approve_requests),
    canManageSettings: Boolean(row.can_manage_settings),
    canModerateContent: Boolean(row.can_moderate_content),
    sortOrder: Number(row.sort_order || 0),
  };
}

function mapUserProfile(row: Record<string, unknown>) {
  const role = (VALID_ROLES.has(row.role as AppRoleCode) ? row.role : 'anggota') as AppRoleCode;
  return {
    uid: String(row.uid),
    displayName: String(row.display_name || ''),
    nickname: String(row.nickname || ''),
    photoUrl: String(row.photo_url || ''),
    memberId: String(row.member_id || ''),
    city: String(row.city || ''),
    occupation: String(row.occupation || ''),
    bio: String(row.bio || ''),
    role,
    roleLevel: Number(row.role_level ?? getRoleLevel(role)),
    boardRoleTitle: String(row.board_role_title || ''),
    managedBranch: String(row.managed_branch || ''),
    isActive: row.is_active === undefined ? true : Boolean(row.is_active),
    createdAt: Number(row.created_at_ms || Date.now()),
    updatedAt: Number(row.updated_at_ms || Date.now()),
  };
}

function mapMember(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    fullName: String(row.full_name || ''),
    nickname: String(row.nickname || ''),
    gender: row.gender === 'P' ? 'P' : 'L',
    generation: Number(row.generation || 1),
    branch: String(row.branch || ''),
    birthDate: String(row.birth_date || ''),
    deathDate: String(row.death_date || ''),
    birthPlace: String(row.birth_place || ''),
    city: String(row.city || ''),
    occupation: String(row.occupation || ''),
    bio: String(row.bio || ''),
    photoUrl: String(row.photo_url || ''),
    anniversaryDate: String(row.anniversary_date || ''),
    parentId: String(row.parent_id || ''),
    spouseId: String(row.spouse_id || ''),
    relationLabel: String(row.relation_label || ''),
    linkedUid: String(row.linked_uid || ''),
    isAlive: Boolean(row.is_alive),
    boardRole: String(row.board_role || ''),
    createdBy: String(row.created_by || ''),
    createdAt: Number(row.created_at_ms || Date.now()),
    updatedAt: Number(row.updated_at_ms || Date.now()),
  };
}

function mapRequest(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    submittedBy: String(row.submitted_by || ''),
    submittedByName: String(row.submitted_by_name || ''),
    fullName: String(row.full_name || ''),
    nickname: String(row.nickname || ''),
    gender: row.gender === 'P' ? 'P' : 'L',
    generation: Number(row.generation || 1),
    branch: String(row.branch || ''),
    birthDate: String(row.birth_date || ''),
    deathDate: String(row.death_date || ''),
    isAlive: Boolean(row.is_alive),
    birthPlace: String(row.birth_place || ''),
    city: String(row.city || ''),
    occupation: String(row.occupation || ''),
    bio: String(row.bio || ''),
    anniversaryDate: String(row.anniversary_date || ''),
    targetMemberId: String(row.target_member_id || ''),
    targetMemberName: String(row.target_member_name || ''),
    relationType: String(row.relation_type || 'child'),
    verificationCodeHash: String(row.verification_code_hash || ''),
    securityAnswer: String(row.security_answer || ''),
    verificationNote: String(row.verification_note || ''),
    status: String(row.status || 'pending'),
    reviewedBy: String(row.reviewed_by || ''),
    reviewNote: String(row.review_note || ''),
    createdAt: Number(row.created_at_ms || Date.now()),
    updatedAt: Number(row.updated_at_ms || Date.now()),
  };
}

function mapBoardContact(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    memberId: String(row.member_id || ''),
    name: String(row.name || ''),
    roleTitle: String(row.role_title || ''),
    division: String(row.division || ''),
    period: String(row.period || ''),
    workPhone: String(row.work_phone || ''),
    workEmail: String(row.work_email || ''),
    region: String(row.region || ''),
    orderIndex: Number(row.order_index || 10),
    visibility: 'family',
    createdBy: String(row.created_by || ''),
    createdAt: Number(row.created_at_ms || Date.now()),
    updatedAt: Number(row.updated_at_ms || Date.now()),
  };
}

function mapAlbum(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    title: String(row.title || ''),
    description: String(row.description || ''),
    coverUrl: String(row.cover_url || ''),
    year: Number(row.year || new Date().getFullYear()),
    visibility: 'family',
    createdBy: String(row.created_by || ''),
    createdByName: String(row.created_by_name || ''),
    createdAt: Number(row.created_at_ms || Date.now()),
    updatedAt: Number(row.updated_at_ms || Date.now()),
  };
}

function mapPhoto(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    albumId: String(row.album_id || ''),
    title: String(row.title || ''),
    caption: String(row.caption || ''),
    imageUrl: String(row.image_url || ''),
    takenDate: String(row.taken_date || ''),
    uploaderId: String(row.uploader_id || ''),
    uploaderName: String(row.uploader_name || ''),
    visibility: 'family',
    createdAt: Number(row.created_at_ms || Date.now()),
  };
}

function mapEvent(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    title: String(row.title || ''),
    category: String(row.category || 'lainnya'),
    date: String(row.date || ''),
    time: String(row.time || ''),
    location: String(row.location || ''),
    description: String(row.description || ''),
    organizerName: String(row.organizer_name || ''),
    createdBy: String(row.created_by || ''),
    createdAt: Number(row.created_at_ms || Date.now()),
    updatedAt: Number(row.updated_at_ms || Date.now()),
  };
}

function mapRsvp(row: Record<string, unknown>) {
  return {
    uid: String(row.uid || ''),
    eventId: String(row.event_id || ''),
    userName: String(row.user_name || ''),
    status: String(row.status || 'hadir'),
    guestCount: Number(row.guest_count || 1),
    note: String(row.note || ''),
    updatedAt: Number(row.updated_at_ms || Date.now()),
  };
}

function mapChat(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    channel: String(row.channel || 'umum'),
    ciphertext: String(row.ciphertext || ''),
    iv: String(row.iv || ''),
    keyHint: String(row.key_hint || ''),
    senderId: String(row.sender_id || ''),
    senderName: String(row.sender_name || ''),
    senderIsAdmin: Boolean(row.sender_is_admin),
    createdAt: Number(row.created_at_ms || Date.now()),
  };
}

function mapNotification(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    title: String(row.title || ''),
    body: String(row.body || ''),
    type: String(row.type || 'announcement'),
    targetScope: String(row.target_scope || 'all'),
    targetUid: String(row.target_uid || ''),
    relatedTab: String(row.related_tab || 'tree'),
    createdBy: String(row.created_by || ''),
    createdAt: Number(row.created_at_ms || Date.now()),
  };
}

function createNotification(params: {
  title: string;
  body: string;
  type: string;
  targetScope: string;
  targetUid?: string;
  relatedTab: string;
  createdBy: string;
}): void {
  const id = makeId('notif');
  db.prepare(`
    INSERT INTO notifications (id, title, body, type, target_scope, target_uid, related_tab, created_by, created_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    clip(params.title, 120),
    clip(params.body, 300),
    clip(params.type, 30),
    clip(params.targetScope, 20),
    params.targetScope === 'user' ? clip(params.targetUid || '', 128) : '',
    clip(params.relatedTab, 30),
    params.createdBy,
    Date.now()
  );
}

function issueSession(uid: string): string {
  const now = Date.now();
  // Clean up expired sessions periodically
  db.prepare(`DELETE FROM sessions WHERE expires_at_ms < ?`).run(now);
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  db.prepare(`
    INSERT INTO sessions (token_hash, uid, created_at_ms, expires_at_ms)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, uid, now, now + SESSION_TTL_MS);
  return rawToken;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi masuk diperlukan. Silakan masuk terlebih dahulu.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token || token.length < 32) {
    res.status(401).json({ error: 'Token sesi tidak valid.' });
    return;
  }
  const tokenHash = hashSessionToken(token);
  const row = db
    .prepare(`
      SELECT u.uid, u.email, u.display_name, u.photo_url, u.role, u.board_role_title, u.managed_branch, u.is_active,
             r.level AS role_level, s.expires_at_ms
      FROM sessions s
      JOIN users u ON u.uid = s.uid
      JOIN roles r ON r.code = u.role
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row || Number(row.expires_at_ms) < Date.now() || !row.is_active) {
    if (row) db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    res.status(401).json({ error: 'Sesi Anda sudah berakhir. Silakan masuk kembali.' });
    return;
  }

  req.authUser = {
    uid: String(row.uid),
    email: String(row.email),
    displayName: String(row.display_name),
    photoURL: String(row.photo_url || ''),
    role: row.role as AppRoleCode,
    roleLevel: Number(row.role_level || 10),
    boardRoleTitle: String(row.board_role_title || ''),
    managedBranch: String(row.managed_branch || ''),
  };
  req.sessionTokenHash = tokenHash;
  next();
}

function requireMinLevel(minLevel: number) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Belum terautentikasi.' });
      return;
    }
    if (req.authUser.roleLevel < minLevel) {
      res.status(403).json({ error: 'Akses ditolak: peran akun Anda tidak memiliki izin untuk tindakan ini.' });
      return;
    }
    next();
  };
}

function shiftGenerationDown(targetId: string, now: number): void {
  const allRows = db.prepare(`SELECT id, parent_id, spouse_id, generation FROM family_members`).all() as Array<{
    id: string;
    parent_id: string;
    spouse_id: string;
    generation: number;
  }>;
  const byId = new Map(allRows.map((m) => [m.id, m]));
  const childrenByParent = new Map<string, typeof allRows>();
  for (const m of allRows) {
    if (m.parent_id) {
      const list = childrenByParent.get(m.parent_id) || [];
      list.push(m);
      childrenByParent.set(m.parent_id, list);
    }
  }
  const target = byId.get(targetId);
  if (!target || target.generation !== 1) return;

  const queue: string[] = [targetId];
  const visited = new Set<string>();
  const updateStmt = db.prepare(`UPDATE family_members SET generation = ?, updated_at_ms = ? WHERE id = ?`);

  while (queue.length > 0) {
    const curId = queue.shift()!;
    if (visited.has(curId)) continue;
    visited.add(curId);
    const node = byId.get(curId);
    if (!node) continue;
    const nextGen = Math.min(12, node.generation + 1);
    if (nextGen !== node.generation) {
      updateStmt.run(nextGen, now, node.id);
    }
    if (node.spouse_id && !visited.has(node.spouse_id)) {
      const sp = byId.get(node.spouse_id);
      if (sp && sp.generation === node.generation) queue.push(sp.id);
    }
    for (const kid of childrenByParent.get(node.id) || []) {
      if (!visited.has(kid.id)) queue.push(kid.id);
    }
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Security headers friendly to AI Studio iframe & PWA
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ============================================================================
// Health & Public Auth Endpoints
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: 'SQLite', version: getDataVersion() });
});

app.get('/api/auth/status', (_req, res) => {
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number };
  res.json({ hasUsers: row.cnt > 0, dbEngine: 'SQLite' });
});

app.post('/api/auth/register', (req, res) => {
  const displayName = clip(req.body?.displayName, 100);
  const email = clip(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!displayName) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
    return;
  }
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  const existing = db.prepare(`SELECT uid FROM users WHERE email = ?`).get(email);
  if (existing) {
    res.status(409).json({ error: 'Email ini sudah terdaftar. Silakan masuk menggunakan kata sandi Anda.' });
    return;
  }

  const { saltHex, hashHex } = hashPasswordScrypt(password);
  const uid = makeId('u');
  const now = Date.now();

  let assignedRole: AppRoleCode = 'anggota';
  let boardRoleTitle = '';

  const registerTx = db.transaction(() => {
    const cntRow = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number };
    if (cntRow.cnt === 0) {
      assignedRole = 'super_admin';
      boardRoleTitle = 'Super Admin / Tetua Utama';
    }
    db.prepare(`
      INSERT INTO users (
        uid, email, display_name, password_salt, password_hash,
        role, board_role_title, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uid, email, displayName, saltHex, hashHex, assignedRole, boardRoleTitle, now, now);

    db.prepare(`
      INSERT INTO user_private_contacts (uid, email, updated_at_ms)
      VALUES (?, ?, ?)
    `).run(uid, email, now);

    bumpDataVersion();
  });

  try {
    registerTx();
  } catch {
    res.status(409).json({ error: 'Email sudah digunakan atau gagal membuat akun.' });
    return;
  }

  const token = issueSession(uid);
  const roleLevel = getRoleLevel(assignedRole);
  res.status(201).json({
    token,
    user: {
      uid,
      email,
      displayName,
      photoURL: '',
      role: assignedRole,
      roleLevel,
      boardRoleTitle,
      managedBranch: '',
    },
  });
});

app.post('/api/auth/login', (req, res) => {
  const email = clip(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) {
    res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
    return;
  }

  const row = db
    .prepare(`
      SELECT u.*, r.level AS role_level
      FROM users u
      JOIN roles r ON r.code = u.role
      WHERE u.email = ?
    `)
    .get(email) as Record<string, unknown> | undefined;

  if (!row || !verifyPasswordScrypt(password, String(row.password_salt), String(row.password_hash))) {
    res.status(401).json({ error: 'Email atau kata sandi tidak sesuai.' });
    return;
  }
  if (!row.is_active) {
    res.status(403).json({ error: 'Akun ini sedang dinonaktifkan oleh pengurus.' });
    return;
  }

  const uid = String(row.uid);
  const token = issueSession(uid);
  res.json({
    token,
    user: {
      uid,
      email: String(row.email),
      displayName: String(row.display_name),
      photoURL: String(row.photo_url || ''),
      role: row.role as AppRoleCode,
      roleLevel: Number(row.role_level || 10),
      boardRoleTitle: String(row.board_role_title || ''),
      managedBranch: String(row.managed_branch || ''),
    },
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionTokenHash) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.sessionTokenHash);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.authUser });
});

// ============================================================================
// Sync Version & Full Hydrated State
// ============================================================================

app.get('/api/version', requireAuth, (_req, res) => {
  res.json({ version: getDataVersion() });
});

app.get('/api/state', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUser!;
  const isCoordOrAbove = user.roleLevel >= 50;
  const isAdminOrAbove = user.roleLevel >= 80;

  const roles = getAllRoles().map((r) => mapRole(r as unknown as Record<string, unknown>));

  const profileRow = db
    .prepare(`SELECT u.*, r.level AS role_level FROM users u JOIN roles r ON r.code = u.role WHERE u.uid = ?`)
    .get(user.uid) as Record<string, unknown> | undefined;

  const privRow = db
    .prepare(`SELECT * FROM user_private_contacts WHERE uid = ?`)
    .get(user.uid) as Record<string, unknown> | undefined;

  const usersRows = isCoordOrAbove
    ? (db
        .prepare(`
          SELECT u.uid, u.display_name, u.nickname, u.photo_url, u.member_id, u.city, u.occupation, u.bio,
                 u.role, u.board_role_title, u.managed_branch, u.is_active, u.created_at_ms, u.updated_at_ms,
                 r.level AS role_level
          FROM users u
          JOIN roles r ON r.code = u.role
          ORDER BY r.level DESC, u.display_name ASC
        `)
        .all() as Array<Record<string, unknown>>)
    : profileRow
    ? [profileRow]
    : [];

  const members = (db.prepare(`SELECT * FROM family_members ORDER BY generation ASC, full_name ASC`).all() as Array<Record<string, unknown>>).map(mapMember);
  const boardContacts = (db.prepare(`SELECT * FROM board_contacts ORDER BY order_index ASC`).all() as Array<Record<string, unknown>>).map(mapBoardContact);
  const albums = (db.prepare(`SELECT * FROM albums ORDER BY year DESC`).all() as Array<Record<string, unknown>>).map(mapAlbum);
  const photos = (db.prepare(`SELECT * FROM photos ORDER BY created_at_ms DESC`).all() as Array<Record<string, unknown>>).map(mapPhoto);
  const events = (db.prepare(`SELECT * FROM events ORDER BY date ASC`).all() as Array<Record<string, unknown>>).map(mapEvent);
  const eventRsvps = (db.prepare(`SELECT * FROM event_rsvps`).all() as Array<Record<string, unknown>>).map(mapRsvp);

  const requestsRows = isAdminOrAbove
    ? (db.prepare(`SELECT * FROM member_requests ORDER BY created_at_ms DESC LIMIT 100`).all() as Array<Record<string, unknown>>)
    : isCoordOrAbove && user.managedBranch
    ? (db
        .prepare(`SELECT * FROM member_requests WHERE submitted_by = ? OR LOWER(branch) = LOWER(?) ORDER BY created_at_ms DESC LIMIT 100`)
        .all(user.uid, user.managedBranch) as Array<Record<string, unknown>>)
    : (db
        .prepare(`SELECT * FROM member_requests WHERE submitted_by = ? ORDER BY created_at_ms DESC LIMIT 60`)
        .all(user.uid) as Array<Record<string, unknown>>);

  const notifRows = isCoordOrAbove
    ? (db
        .prepare(`SELECT * FROM notifications WHERE target_scope IN ('all','admins') OR (target_scope = 'user' AND target_uid = ?) ORDER BY created_at_ms DESC LIMIT 80`)
        .all(user.uid) as Array<Record<string, unknown>>)
    : (db
        .prepare(`SELECT * FROM notifications WHERE target_scope = 'all' OR (target_scope = 'user' AND target_uid = ?) ORDER BY created_at_ms DESC LIMIT 60`)
        .all(user.uid) as Array<Record<string, unknown>>);

  const chatRows = isCoordOrAbove
    ? (db.prepare(`SELECT * FROM chat_messages ORDER BY created_at_ms ASC LIMIT 300`).all() as Array<Record<string, unknown>>)
    : (db
        .prepare(`SELECT * FROM chat_messages WHERE channel IN ('umum','acara') ORDER BY created_at_ms ASC LIMIT 250`)
        .all() as Array<Record<string, unknown>>);

  const secRow = db.prepare(`SELECT * FROM security_settings WHERE id = 1`).get() as Record<string, unknown> | undefined;

  res.json({
    version: getDataVersion(),
    roles,
    user: user,
    userProfile: profileRow ? mapUserProfile(profileRow) : null,
    privateContact: privRow
      ? {
          uid: String(privRow.uid),
          email: String(privRow.email || ''),
          phone: String(privRow.phone || ''),
          whatsapp: String(privRow.whatsapp || ''),
          address: String(privRow.address || ''),
          emergencyContact: String(privRow.emergency_contact || ''),
          updatedAt: Number(privRow.updated_at_ms || Date.now()),
        }
      : null,
    users: usersRows.map(mapUserProfile),
    members,
    requests: requestsRows.map(mapRequest),
    boardContacts,
    albums,
    photos,
    events,
    eventRsvps,
    chatMessages: chatRows.map(mapChat),
    notifications: notifRows.map(mapNotification),
    securitySettings: secRow
      ? {
          codeHash: String(secRow.code_hash || ''),
          securityQuestion: String(secRow.security_question || ''),
          chatKeyHint: String(secRow.chat_key_hint || ''),
          familyName: String(secRow.family_name || 'Silsilah Keluarga'),
          originCity: String(secRow.origin_city || ''),
          updatedBy: String(secRow.updated_by || ''),
          updatedAt: Number(secRow.updated_at_ms || Date.now()),
        }
      : null,
  });
});

// ============================================================================
// Role & Hierarchy Management
// ============================================================================

app.patch('/api/users/:uid/role', requireAuth, requireMinLevel(80), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const targetUid = clip(req.params.uid, 128);
  const nextRole = clip(req.body?.role, 30) as AppRoleCode;
  const boardRoleTitle = clip(req.body?.boardRoleTitle, 80);
  const managedBranch = clip(req.body?.managedBranch, 80);
  const isActive = req.body?.isActive === undefined ? undefined : Boolean(req.body.isActive);

  if (!VALID_ROLES.has(nextRole)) {
    res.status(400).json({ error: 'Kode role tidak dikenali.' });
    return;
  }

  const targetRow = db
    .prepare(`SELECT u.uid, u.display_name, u.role, u.is_active, r.level AS role_level FROM users u JOIN roles r ON r.code = u.role WHERE u.uid = ?`)
    .get(targetUid) as Record<string, unknown> | undefined;

  if (!targetRow) {
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }

  const targetCurLevel = Number(targetRow.role_level || 10);
  const targetNextLevel = getRoleLevel(nextRole);

  if (actor.role !== 'super_admin') {
    if (targetCurLevel >= actor.roleLevel) {
      res.status(403).json({ error: 'Pengurus Inti tidak dapat mengubah akun setingkat atau lebih tinggi.' });
      return;
    }
    if (targetNextLevel >= actor.roleLevel) {
      res.status(403).json({ error: 'Hanya Super Admin yang dapat mengangkat Pengurus Inti atau Super Admin.' });
      return;
    }
  }

  // Prevent removing or deactivating the last active super_admin
  const demotingSuper = targetRow.role === 'super_admin' && (nextRole !== 'super_admin' || isActive === false);
  if (demotingSuper) {
    const cnt = db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin' AND is_active = 1`)
      .get() as { cnt: number };
    if (cnt.cnt <= 1) {
      res.status(400).json({ error: 'Tidak dapat menurunkan atau menonaktifkan Super Admin terakhir.' });
      return;
    }
  }

  const now = Date.now();
  db.prepare(`
    UPDATE users
    SET role = ?, board_role_title = ?, managed_branch = ?,
        is_active = COALESCE(?, is_active), updated_at_ms = ?
    WHERE uid = ?
  `).run(nextRole, boardRoleTitle, managedBranch, isActive === undefined ? null : isActive ? 1 : 0, now, targetUid);

  if (isActive === false) {
    db.prepare(`DELETE FROM sessions WHERE uid = ?`).run(targetUid);
  }

  bumpDataVersion();
  res.json({ ok: true });
});

app.post('/api/users/:uid/reset-password', requireAuth, requireMinLevel(100), (req: AuthedRequest, res) => {
  const targetUid = clip(req.params.uid, 128);
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
    return;
  }
  const exists = db.prepare(`SELECT uid FROM users WHERE uid = ?`).get(targetUid);
  if (!exists) {
    res.status(404).json({ error: 'Akun tidak ditemukan.' });
    return;
  }
  const { saltHex, hashHex } = hashPasswordScrypt(newPassword);
  db.prepare(`UPDATE users SET password_salt = ?, password_hash = ?, updated_at_ms = ? WHERE uid = ?`).run(
    saltHex,
    hashHex,
    Date.now(),
    targetUid
  );
  db.prepare(`DELETE FROM sessions WHERE uid = ?`).run(targetUid);
  res.json({ ok: true });
});

app.get('/api/users/:uid/private-contact', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const targetUid = clip(req.params.uid, 128);
  if (actor.uid !== targetUid && actor.roleLevel < 80) {
    res.status(403).json({ error: 'Tidak memiliki izin melihat kontak privat anggota ini.' });
    return;
  }
  const row = db.prepare(`SELECT * FROM user_private_contacts WHERE uid = ?`).get(targetUid) as Record<string, unknown> | undefined;
  res.json({
    email: row ? String(row.email || '') : '',
    phone: row ? String(row.phone || '') : '',
    whatsapp: row ? String(row.whatsapp || '') : '',
    address: row ? String(row.address || '') : '',
    emergencyContact: row ? String(row.emergency_contact || '') : '',
  });
});

app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const profile = req.body?.profile || {};
  const contact = req.body?.contact || {};
  const now = Date.now();
  const photoUrl = clip(profile.photoUrl, 300000);
  if (!isSafeMediaUrl(photoUrl)) {
    res.status(400).json({ error: 'URL foto profil tidak valid.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET display_name = ?, nickname = ?, photo_url = ?, member_id = ?, city = ?, occupation = ?, bio = ?, updated_at_ms = ?
      WHERE uid = ?
    `).run(
      clip(profile.displayName || actor.displayName, 100),
      clip(profile.nickname, 40),
      photoUrl,
      clip(profile.memberId, 128),
      clip(profile.city, 80),
      clip(profile.occupation, 100),
      clip(profile.bio, 500),
      now,
      actor.uid
    );

    db.prepare(`
      INSERT INTO user_private_contacts (uid, email, phone, whatsapp, address, emergency_contact, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        email = excluded.email,
        phone = excluded.phone,
        whatsapp = excluded.whatsapp,
        address = excluded.address,
        emergency_contact = excluded.emergency_contact,
        updated_at_ms = excluded.updated_at_ms
    `).run(
      actor.uid,
      clip(contact.email || actor.email, 160),
      clip(contact.phone, 32),
      clip(contact.whatsapp, 32),
      clip(contact.address, 250),
      clip(contact.emergencyContact, 160),
      now
    );
    bumpDataVersion();
  });
  tx();
  res.json({ ok: true });
});

// ============================================================================
// Family Members CRUD (Hierarchy & Branch Scope Enforced)
// ============================================================================

app.post('/api/members', requireAuth, requireMinLevel(50), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const p = req.body || {};
  const fullName = clip(p.fullName, 100);
  if (!fullName) {
    res.status(400).json({ error: 'Nama lengkap anggota wajib diisi.' });
    return;
  }

  const branch = clip(p.branch, 80) || actor.managedBranch || 'Keluarga';
  if (actor.roleLevel < 80 && actor.managedBranch && branch.toLowerCase() !== actor.managedBranch.toLowerCase()) {
    res.status(403).json({ error: `Koordinator cabang hanya dapat menambah anggota di cabang ${actor.managedBranch}.` });
    return;
  }

  const id = makeId('m');
  const now = Date.now();
  const relType = String(p.relationType || 'child');
  const targetMemberId = clip(p.targetMemberId, 128);
  const parentId = relType === 'child' ? clip(p.parentId || targetMemberId, 128) : '';
  const spouseId = relType === 'spouse' ? targetMemberId : '';
  const isAlive = p.isAlive !== false;
  const relLabel =
    relType === 'root' ? 'Leluhur' : relType === 'spouse' ? 'Pasangan' : relType === 'parent' ? 'Orang Tua' : 'Anak';

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO family_members (
        id, full_name, nickname, gender, generation, branch,
        birth_date, death_date, birth_place, city, occupation, bio, photo_url,
        anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
        is_alive, board_role, created_by, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)
    `).run(
      id,
      fullName,
      clip(p.nickname, 40),
      p.gender === 'P' ? 'P' : 'L',
      Math.max(1, Math.min(12, Number(p.generation) || 1)),
      branch,
      clip(p.birthDate, 20),
      isAlive ? '' : clip(p.deathDate, 20),
      clip(p.birthPlace, 80),
      clip(p.city, 80),
      clip(p.occupation, 100),
      clip(p.bio, 600),
      '',
      clip(p.anniversaryDate, 20),
      parentId,
      spouseId,
      relLabel,
      isAlive ? 1 : 0,
      clip(p.boardRole, 60),
      actor.uid,
      now,
      now
    );

    if (relType === 'spouse' && targetMemberId) {
      db.prepare(`UPDATE family_members SET spouse_id = ?, updated_at_ms = ? WHERE id = ?`).run(id, now, targetMemberId);
    }
    if (relType === 'parent' && targetMemberId) {
      shiftGenerationDown(targetMemberId, now);
      db.prepare(`UPDATE family_members SET parent_id = ?, updated_at_ms = ? WHERE id = ?`).run(id, now, targetMemberId);
    }

    createNotification({
      title: 'Anggota Baru Ditambahkan',
      body: `${fullName} telah ditambahkan oleh ${actor.displayName} ke pohon silsilah keluarga.`,
      type: 'approved',
      targetScope: 'all',
      relatedTab: 'tree',
      createdBy: actor.uid,
    });
    bumpDataVersion();
  });

  tx();
  res.status(201).json({ id });
});

app.patch('/api/members/:id', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = clip(req.params.id, 128);
  const existing = db.prepare(`SELECT * FROM family_members WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Anggota tidak ditemukan.' });
    return;
  }

  const isSelfLinked = Boolean(existing.linked_uid) && existing.linked_uid === actor.uid;
  const isBranchCoord =
    actor.roleLevel >= 50 &&
    actor.roleLevel < 80 &&
    (!actor.managedBranch || String(existing.branch || '').toLowerCase() === actor.managedBranch.toLowerCase());
  const isAdmin = actor.roleLevel >= 80;

  if (!isAdmin && !isBranchCoord && !isSelfLinked) {
    res.status(403).json({ error: 'Anda hanya dapat menyunting profil silsilah yang tertaut dengan akun Anda.' });
    return;
  }

  const patch = req.body || {};
  const now = Date.now();
  const nextPhoto = patch.photoUrl !== undefined ? clip(patch.photoUrl, 300000) : String(existing.photo_url || '');
  if (!isSafeMediaUrl(nextPhoto)) {
    res.status(400).json({ error: 'URL foto anggota tidak valid.' });
    return;
  }

  const tx = db.transaction(() => {
    const nextFullName = patch.fullName !== undefined && (isAdmin || isBranchCoord) ? clip(patch.fullName, 100) : String(existing.full_name);
    const nextNickname = patch.nickname !== undefined ? clip(patch.nickname, 40) : String(existing.nickname);
    const nextGender = patch.gender !== undefined && (isAdmin || isBranchCoord) ? (patch.gender === 'P' ? 'P' : 'L') : String(existing.gender);
    const nextGen = patch.generation !== undefined && isAdmin ? Math.max(1, Math.min(12, Number(patch.generation) || 1)) : Number(existing.generation);
    const nextBranch = patch.branch !== undefined && isAdmin ? clip(patch.branch, 80) : String(existing.branch);
    const nextBirthDate = patch.birthDate !== undefined ? clip(patch.birthDate, 20) : String(existing.birth_date);
    const nextIsAlive = patch.isAlive !== undefined && (isAdmin || isBranchCoord) ? (patch.isAlive ? 1 : 0) : Number(existing.is_alive);
    const nextDeathDate = nextIsAlive ? '' : (patch.deathDate !== undefined && (isAdmin || isBranchCoord) ? clip(patch.deathDate, 20) : String(existing.death_date));
    const nextBirthPlace = patch.birthPlace !== undefined ? clip(patch.birthPlace, 80) : String(existing.birth_place);
    const nextCity = patch.city !== undefined ? clip(patch.city, 80) : String(existing.city);
    const nextOcc = patch.occupation !== undefined ? clip(patch.occupation, 100) : String(existing.occupation);
    const nextBio = patch.bio !== undefined ? clip(patch.bio, 600) : String(existing.bio);
    const nextAnniv = patch.anniversaryDate !== undefined ? clip(patch.anniversaryDate, 20) : String(existing.anniversary_date);
    const nextParentId = patch.parentId !== undefined && isAdmin ? clip(patch.parentId, 128) : String(existing.parent_id);
    const nextSpouseId = patch.spouseId !== undefined && isAdmin ? clip(patch.spouseId, 128) : String(existing.spouse_id);
    const nextBoardRole = patch.boardRole !== undefined && isAdmin ? clip(patch.boardRole, 60) : String(existing.board_role);
    const nextRelLabel = patch.relationLabel !== undefined && (isAdmin || isBranchCoord) ? clip(patch.relationLabel, 60) : String(existing.relation_label);

    db.prepare(`
      UPDATE family_members
      SET full_name = ?, nickname = ?, gender = ?, generation = ?, branch = ?,
          birth_date = ?, death_date = ?, birth_place = ?, city = ?, occupation = ?,
          bio = ?, photo_url = ?, anniversary_date = ?, parent_id = ?, spouse_id = ?,
          relation_label = ?, is_alive = ?, board_role = ?, updated_at_ms = ?
      WHERE id = ?
    `).run(
      nextFullName, nextNickname, nextGender, nextGen, nextBranch,
      nextBirthDate, nextDeathDate, nextBirthPlace, nextCity, nextOcc,
      nextBio, nextPhoto, nextAnniv, nextParentId, nextSpouseId,
      nextRelLabel, nextIsAlive, nextBoardRole, now, id
    );

    // Keep spouse link strictly bidirectional
    if (isAdmin && patch.spouseId !== undefined && nextSpouseId !== String(existing.spouse_id || '')) {
      const oldSpouseId = String(existing.spouse_id || '');
      if (oldSpouseId) {
        db.prepare(`UPDATE family_members SET spouse_id = '', updated_at_ms = ? WHERE id = ?`).run(now, oldSpouseId);
      }
      if (nextSpouseId) {
        const sp = db.prepare(`SELECT spouse_id FROM family_members WHERE id = ?`).get(nextSpouseId) as { spouse_id: string } | undefined;
        if (sp?.spouse_id && sp.spouse_id !== id) {
          db.prepare(`UPDATE family_members SET spouse_id = '', updated_at_ms = ? WHERE id = ?`).run(now, sp.spouse_id);
        }
        db.prepare(`UPDATE family_members SET spouse_id = ?, updated_at_ms = ? WHERE id = ?`).run(id, now, nextSpouseId);
      }
    }

    bumpDataVersion();
  });

  tx();
  res.json({ ok: true });
});

app.delete('/api/members/:id', requireAuth, requireMinLevel(80), (req: AuthedRequest, res) => {
  const id = clip(req.params.id, 128);
  const target = db.prepare(`SELECT linked_uid FROM family_members WHERE id = ?`).get(id) as { linked_uid: string } | undefined;
  if (!target) {
    res.status(404).json({ error: 'Anggota tidak ditemukan.' });
    return;
  }
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM family_members WHERE id = ?`).run(id);
    db.prepare(`UPDATE family_members SET spouse_id = '', updated_at_ms = ? WHERE spouse_id = ?`).run(now, id);
    db.prepare(`UPDATE family_members SET parent_id = '', updated_at_ms = ? WHERE parent_id = ?`).run(now, id);
    if (target.linked_uid) {
      db.prepare(`UPDATE users SET member_id = '', updated_at_ms = ? WHERE uid = ?`).run(now, target.linked_uid);
    }
    bumpDataVersion();
  });
  tx();
  res.json({ ok: true });
});

app.post('/api/members/:id/reset-login', requireAuth, requireMinLevel(80), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const memberId = clip(req.params.id, 128);
  const revokeRole = Boolean(req.body?.revokeAdmin);
  const member = db.prepare(`SELECT id, full_name, linked_uid FROM family_members WHERE id = ?`).get(memberId) as { id: string; full_name: string; linked_uid: string } | undefined;
  if (!member || !member.linked_uid) {
    res.status(404).json({ error: 'Tautan akun anggota tidak ditemukan.' });
    return;
  }
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare(`UPDATE family_members SET linked_uid = '', updated_at_ms = ? WHERE id = ?`).run(now, memberId);
    db.prepare(`UPDATE users SET member_id = '', updated_at_ms = ? WHERE uid = ?`).run(now, member.linked_uid);
    if (revokeRole && actor.role === 'super_admin') {
      db.prepare(`UPDATE users SET role = 'anggota', board_role_title = '', updated_at_ms = ? WHERE uid = ? AND role != 'super_admin'`).run(now, member.linked_uid);
    }
    createNotification({
      title: 'Reset Login Anggota',
      body: `Tautan login lama untuk ${member.full_name} telah dilepas oleh pengurus.`,
      type: 'announcement',
      targetScope: 'admins',
      relatedTab: 'board',
      createdBy: actor.uid,
    });
    bumpDataVersion();
  });
  tx();
  res.json({ ok: true });
});

app.post('/api/members/:id/relink-login', requireAuth, requireMinLevel(80), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const memberId = clip(req.params.id, 128);
  const newUid = clip(req.body?.newUid, 128);
  const member = db.prepare(`SELECT id, full_name, linked_uid FROM family_members WHERE id = ?`).get(memberId) as { id: string; full_name: string; linked_uid: string } | undefined;
  const userRow = db.prepare(`SELECT uid FROM users WHERE uid = ?`).get(newUid);
  if (!member || !userRow) {
    res.status(404).json({ error: 'Anggota atau akun tujuan tidak ditemukan.' });
    return;
  }
  const now = Date.now();
  const tx = db.transaction(() => {
    if (member.linked_uid && member.linked_uid !== newUid) {
      db.prepare(`UPDATE users SET member_id = '', updated_at_ms = ? WHERE uid = ?`).run(now, member.linked_uid);
    }
    db.prepare(`UPDATE family_members SET linked_uid = ?, updated_at_ms = ? WHERE id = ?`).run(newUid, now, memberId);
    db.prepare(`UPDATE users SET member_id = ?, updated_at_ms = ? WHERE uid = ?`).run(memberId, now, newUid);
    createNotification({
      title: 'Tautan Login Diperbarui',
      body: `Profil ${member.full_name} telah ditautkan ke akun baru.`,
      type: 'announcement',
      targetScope: 'admins',
      relatedTab: 'board',
      createdBy: actor.uid,
    });
    bumpDataVersion();
  });
  tx();
  res.json({ ok: true });
});

// ============================================================================
// Member Requests & Approval Queue
// ============================================================================

app.post('/api/requests', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const p = req.body || {};
  const fullName = clip(p.fullName, 100);
  if (!fullName) {
    res.status(400).json({ error: 'Nama lengkap anggota wajib diisi.' });
    return;
  }
  const id = makeId('req');
  const now = Date.now();
  db.prepare(`
    INSERT INTO member_requests (
      id, submitted_by, submitted_by_name, full_name, nickname, gender, generation, branch,
      birth_date, death_date, is_alive, birth_place, city, occupation, bio, anniversary_date,
      target_member_id, target_member_name, relation_type, verification_code_hash,
      security_answer, verification_note, status, reviewed_by, review_note, created_at_ms, updated_at_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', ?, ?)
  `).run(
    id,
    actor.uid,
    actor.displayName,
    fullName,
    clip(p.nickname, 40),
    p.gender === 'P' ? 'P' : 'L',
    Math.max(1, Math.min(12, Number(p.generation) || 1)),
    clip(p.branch, 80),
    clip(p.birthDate, 20),
    p.isAlive === false ? clip(p.deathDate, 20) : '',
    p.isAlive === false ? 0 : 1,
    clip(p.birthPlace, 80),
    clip(p.city, 80),
    clip(p.occupation, 100),
    clip(p.bio, 400),
    clip(p.anniversaryDate, 20),
    clip(p.targetMemberId, 128),
    clip(p.targetMemberName, 100),
    clip(p.relationType || 'child', 20),
    clip(p.verificationCodeHash, 128),
    clip(p.securityAnswer, 120),
    clip(p.verificationNote, 300),
    now,
    now
  );

  createNotification({
    title: 'Pengajuan Anggota Baru',
    body: `${actor.displayName} mengajukan ${fullName} untuk diverifikasi pengurus.`,
    type: 'request',
    targetScope: 'admins',
    relatedTab: 'board',
    createdBy: actor.uid,
  });
  bumpDataVersion();
  res.status(201).json({ id });
});

app.post('/api/requests/:id/review', requireAuth, requireMinLevel(50), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = clip(req.params.id, 128);
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : '';
  const note = clip(req.body?.note, 300);
  if (!decision) {
    res.status(400).json({ error: 'Keputusan harus approved atau rejected.' });
    return;
  }

  const row = db.prepare(`SELECT * FROM member_requests WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pengajuan tidak ditemukan.' });
    return;
  }
  if (actor.roleLevel < 80 && actor.managedBranch && String(row.branch || '').toLowerCase() !== actor.managedBranch.toLowerCase()) {
    res.status(403).json({ error: `Koordinator cabang hanya dapat memverifikasi cabang ${actor.managedBranch}.` });
    return;
  }

  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare(`UPDATE member_requests SET status = ?, reviewed_by = ?, review_note = ?, updated_at_ms = ? WHERE id = ?`).run(
      decision, actor.uid, note, now, id
    );

    if (decision === 'approved') {
      const newMemberId = makeId('m');
      const relType = String(row.relation_type || 'child');
      const targetId = String(row.target_member_id || '');
      const parentId = relType === 'child' ? targetId : '';
      const spouseId = relType === 'spouse' ? targetId : '';
      const isAlive = Boolean(row.is_alive);
      const relLabel =
        relType === 'root' ? 'Leluhur' : relType === 'spouse' ? 'Pasangan' : relType === 'parent' ? 'Orang Tua' : 'Anak';

      db.prepare(`
        INSERT INTO family_members (
          id, full_name, nickname, gender, generation, branch,
          birth_date, death_date, birth_place, city, occupation, bio, photo_url,
          anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
          is_alive, board_role, created_by, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, '', ?, '', ?, ?, ?)
      `).run(
        newMemberId,
        String(row.full_name),
        String(row.nickname),
        String(row.gender),
        Number(row.generation || 1),
        String(row.branch),
        String(row.birth_date),
        isAlive ? '' : String(row.death_date || ''),
        String(row.birth_place),
        String(row.city),
        String(row.occupation),
        String(row.bio),
        String(row.anniversary_date),
        parentId,
        spouseId,
        relLabel,
        isAlive ? 1 : 0,
        actor.uid,
        now,
        now
      );

      if (relType === 'spouse' && targetId) {
        db.prepare(`UPDATE family_members SET spouse_id = ?, updated_at_ms = ? WHERE id = ?`).run(newMemberId, now, targetId);
      }
      if (relType === 'parent' && targetId) {
        shiftGenerationDown(targetId, now);
        db.prepare(`UPDATE family_members SET parent_id = ?, updated_at_ms = ? WHERE id = ?`).run(newMemberId, now, targetId);
      }
    }

    createNotification({
      title: decision === 'approved' ? 'Pengajuan Anggota Disetujui' : 'Pengajuan Anggota Ditolak',
      body:
        decision === 'approved'
          ? `${String(row.full_name)} telah resmi ditambahkan ke pohon silsilah keluarga.`
          : `Pengajuan untuk ${String(row.full_name)} ditolak. ${note || 'Hubungi pengurus untuk info lanjut.'}`,
      type: decision,
      targetScope: 'user',
      targetUid: String(row.submitted_by),
      relatedTab: decision === 'approved' ? 'tree' : 'board',
      createdBy: actor.uid,
    });
    bumpDataVersion();
  });

  tx();
  res.json({ ok: true });
});

// ============================================================================
// Board Contacts, Albums, Photos, Events, RSVPs, Chat, Settings, Backup
// ============================================================================

app.post('/api/board-contacts', requireAuth, requireMinLevel(80), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const p = req.body || {};
  const name = clip(p.name, 100);
  const roleTitle = clip(p.roleTitle, 80);
  if (!name || !roleTitle) {
    res.status(400).json({ error: 'Nama dan jabatan pengurus wajib diisi.' });
    return;
  }
  const id = makeId('bc');
  const now = Date.now();
  db.prepare(`
    INSERT INTO board_contacts (id, member_id, name, role_title, division, period, work_phone, work_email, region, order_index, visibility, created_by, created_at_ms, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'family', ?, ?, ?)
  `).run(
    id, clip(p.memberId, 128), name, roleTitle, clip(p.division, 80), clip(p.period, 40),
    clip(p.workPhone, 32), clip(p.workEmail, 160), clip(p.region, 80), Number(p.orderIndex) || 10,
    actor.uid, now, now
  );
  bumpDataVersion();
  res.status(201).json({ id });
});

app.delete('/api/board-contacts/:id', requireAuth, requireMinLevel(80), (req, res) => {
  db.prepare(`DELETE FROM board_contacts WHERE id = ?`).run(clip(req.params.id, 128));
  bumpDataVersion();
  res.json({ ok: true });
});

app.post('/api/albums', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const p = req.body || {};
  const title = clip(p.title, 100);
  if (!title) {
    res.status(400).json({ error: 'Judul album wajib diisi.' });
    return;
  }
  const coverUrl = clip(p.coverUrl, 500);
  if (!isSafeMediaUrl(coverUrl)) {
    res.status(400).json({ error: 'URL sampul album tidak valid.' });
    return;
  }
  const id = makeId('alb');
  const now = Date.now();
  db.prepare(`
    INSERT INTO albums (id, title, description, cover_url, year, visibility, created_by, created_by_name, created_at_ms, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, 'family', ?, ?, ?, ?)
  `).run(id, title, clip(p.description, 400), coverUrl, Math.min(2100, Math.max(1900, Number(p.year) || new Date().getFullYear())), actor.uid, actor.displayName, now, now);
  bumpDataVersion();
  res.status(201).json({ id });
});

app.post('/api/photos', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const p = req.body || {};
  const title = clip(p.title, 120);
  const imageUrl = clip(p.imageUrl, 2_000_000);
  if (!title || !imageUrl || !isSafeMediaUrl(imageUrl)) {
    res.status(400).json({ error: 'Judul dan berkas/URL foto yang valid wajib diisi.' });
    return;
  }
  const id = makeId('ph');
  db.prepare(`
    INSERT INTO photos (id, album_id, title, caption, image_url, taken_date, uploader_id, uploader_name, visibility, created_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'family', ?)
  `).run(id, clip(p.albumId, 128), title, clip(p.caption, 400), imageUrl, clip(p.takenDate, 20), actor.uid, actor.displayName, Date.now());
  createNotification({
    title: 'Foto Kenangan Baru',
    body: `${actor.displayName} mengunggah foto "${title}" ke galeri keluarga.`,
    type: 'photo',
    targetScope: 'all',
    relatedTab: 'gallery',
    createdBy: actor.uid,
  });
  bumpDataVersion();
  res.status(201).json({ id });
});

app.delete('/api/photos/:id', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = clip(req.params.id, 128);
  const row = db.prepare(`SELECT uploader_id FROM photos WHERE id = ?`).get(id) as { uploader_id: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Foto tidak ditemukan.' });
    return;
  }
  if (actor.roleLevel < 80 && row.uploader_id !== actor.uid) {
    res.status(403).json({ error: 'Anda hanya dapat menghapus foto yang Anda unggah sendiri.' });
    return;
  }
  db.prepare(`DELETE FROM photos WHERE id = ?`).run(id);
  bumpDataVersion();
  res.json({ ok: true });
});

app.post('/api/events', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const p = req.body || {};
  const title = clip(p.title, 120);
  const date = clip(p.date, 20);
  if (!title || !date) {
    res.status(400).json({ error: 'Nama acara dan tanggal wajib diisi.' });
    return;
  }
  const category = VALID_EVENTS_CAT.has(p.category) ? p.category : 'lainnya';
  const id = makeId('ev');
  const now = Date.now();
  db.prepare(`
    INSERT INTO events (id, title, category, date, time, location, description, organizer_name, created_by, created_at_ms, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, title, category, date, clip(p.time, 10), clip(p.location, 180), clip(p.description, 600), clip(p.organizerName, 100), actor.uid, now, now);
  createNotification({
    title: `Acara Baru: ${title}`,
    body: `Dijadwalkan pada ${date}${p.location ? ` di ${clip(p.location, 80)}` : ''}.`,
    type: 'event',
    targetScope: 'all',
    relatedTab: 'calendar',
    createdBy: actor.uid,
  });
  bumpDataVersion();
  res.status(201).json({ id });
});

app.delete('/api/events/:id', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = clip(req.params.id, 128);
  const row = db.prepare(`SELECT created_by FROM events WHERE id = ?`).get(id) as { created_by: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Acara tidak ditemukan.' });
    return;
  }
  if (actor.roleLevel < 80 && row.created_by !== actor.uid) {
    res.status(403).json({ error: 'Anda hanya dapat menghapus acara yang Anda buat sendiri.' });
    return;
  }
  const tx = db.transaction(() => {
    db.prepare(`DELETE FROM events WHERE id = ?`).run(id);
    db.prepare(`DELETE FROM event_rsvps WHERE event_id = ?`).run(id);
    bumpDataVersion();
  });
  tx();
  res.json({ ok: true });
});

app.put('/api/events/:id/rsvp', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const eventId = clip(req.params.id, 128);
  const status = VALID_RSVP.has(req.body?.status) ? req.body.status : 'hadir';
  const guestCount = Math.min(10, Math.max(1, Number(req.body?.guestCount) || 1));
  const note = clip(req.body?.note, 200);
  db.prepare(`
    INSERT INTO event_rsvps (event_id, uid, user_name, status, guest_count, note, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(event_id, uid) DO UPDATE SET
      user_name = excluded.user_name,
      status = excluded.status,
      guest_count = excluded.guest_count,
      note = excluded.note,
      updated_at_ms = excluded.updated_at_ms
  `).run(eventId, actor.uid, actor.displayName, status, guestCount, note, Date.now());
  bumpDataVersion();
  res.json({ ok: true });
});

app.post('/api/chat', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const channel = clip(req.body?.channel, 20);
  if (!VALID_CHANNELS.has(channel)) {
    res.status(400).json({ error: 'Kanal obrolan tidak valid.' });
    return;
  }
  if (channel === 'pengurus' && actor.roleLevel < 50) {
    res.status(403).json({ error: 'Kanal Ruang Pengurus khusus Koordinator dan Pengurus.' });
    return;
  }
  const ciphertext = clip(req.body?.ciphertext, 4000);
  const iv = clip(req.body?.iv, 64);
  if (!ciphertext || !iv) {
    res.status(400).json({ error: 'Payload pesan terenkripsi tidak lengkap.' });
    return;
  }
  const id = makeId('msg');
  db.prepare(`
    INSERT INTO chat_messages (id, channel, ciphertext, iv, key_hint, sender_id, sender_name, sender_is_admin, created_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, channel, ciphertext, iv, clip(req.body?.keyHint, 40), actor.uid, actor.displayName, actor.roleLevel >= 50 ? 1 : 0, Date.now());
  bumpDataVersion();
  res.status(201).json({ id });
});

app.delete('/api/chat/:id', requireAuth, (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const id = clip(req.params.id, 128);
  const row = db.prepare(`SELECT sender_id FROM chat_messages WHERE id = ?`).get(id) as { sender_id: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pesan tidak ditemukan.' });
    return;
  }
  if (actor.roleLevel < 80 && row.sender_id !== actor.uid) {
    res.status(403).json({ error: 'Anda hanya dapat menghapus pesan Anda sendiri.' });
    return;
  }
  db.prepare(`DELETE FROM chat_messages WHERE id = ?`).run(id);
  bumpDataVersion();
  res.json({ ok: true });
});

app.post('/api/notifications', requireAuth, requireMinLevel(50), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  createNotification({
    title: clip(req.body?.title, 120),
    body: clip(req.body?.body, 300),
    type: clip(req.body?.type || 'announcement', 30),
    targetScope: clip(req.body?.targetScope || 'all', 20),
    targetUid: clip(req.body?.targetUid, 128),
    relatedTab: clip(req.body?.relatedTab || 'board', 30),
    createdBy: actor.uid,
  });
  bumpDataVersion();
  res.status(201).json({ ok: true });
});

app.put('/api/settings/security', requireAuth, requireMinLevel(100), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const p = req.body || {};
  const existing = db.prepare(`SELECT code_hash FROM security_settings WHERE id = 1`).get() as { code_hash: string } | undefined;
  const codeHash = p.newVerificationCode
    ? crypto.createHash('sha256').update(String(p.newVerificationCode)).digest('hex')
    : existing?.code_hash || crypto.createHash('sha256').update('194508').digest('hex');

  db.prepare(`
    INSERT INTO security_settings (id, code_hash, security_question, chat_key_hint, family_name, origin_city, updated_by, updated_at_ms)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      code_hash = excluded.code_hash,
      security_question = excluded.security_question,
      chat_key_hint = excluded.chat_key_hint,
      family_name = excluded.family_name,
      origin_city = excluded.origin_city,
      updated_by = excluded.updated_by,
      updated_at_ms = excluded.updated_at_ms
  `).run(
    codeHash,
    clip(p.securityQuestion, 200),
    clip(p.chatKeyHint, 80),
    clip(p.familyName || 'Silsilah Keluarga', 100),
    clip(p.originCity, 80),
    actor.uid,
    Date.now()
  );
  bumpDataVersion();
  res.json({ ok: true });
});

app.post('/api/seed', requireAuth, requireMinLevel(80), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const payload = req.body || {};
  const now = Date.now();
  const tx = db.transaction(() => {
    if (Array.isArray(payload.members)) {
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO family_members (
          id, full_name, nickname, gender, generation, branch,
          birth_date, death_date, birth_place, city, occupation, bio, photo_url,
          anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
          is_alive, board_role, created_by, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const m of payload.members) {
        stmt.run(
          clip(m.id, 128), clip(m.fullName, 100), clip(m.nickname, 40),
          m.gender === 'P' ? 'P' : 'L', Number(m.generation) || 1, clip(m.branch, 80),
          clip(m.birthDate, 20), clip(m.deathDate, 20), clip(m.birthPlace, 80),
          clip(m.city, 80), clip(m.occupation, 100), clip(m.bio, 600),
          isSafeMediaUrl(String(m.photoUrl || '')) ? String(m.photoUrl || '') : '',
          clip(m.anniversaryDate, 20), clip(m.parentId, 128), clip(m.spouseId, 128),
          clip(m.relationLabel, 60), clip(m.linkedUid, 128), m.isAlive === false ? 0 : 1,
          clip(m.boardRole, 60), actor.uid, now, now
        );
      }
    }
    if (Array.isArray(payload.boardContacts)) {
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO board_contacts (
          id, member_id, name, role_title, division, period, work_phone, work_email,
          region, order_index, visibility, created_by, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'family', ?, ?, ?)
      `);
      for (const b of payload.boardContacts) {
        stmt.run(
          clip(b.id, 128), clip(b.memberId, 128), clip(b.name, 100), clip(b.roleTitle, 80),
          clip(b.division, 80), clip(b.period, 40), clip(b.workPhone, 32), clip(b.workEmail, 160),
          clip(b.region, 80), Number(b.orderIndex) || 10, actor.uid, now, now
        );
      }
    }
    if (Array.isArray(payload.albums)) {
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO albums (
          id, title, description, cover_url, year, visibility, created_by, created_by_name, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, 'family', ?, ?, ?, ?)
      `);
      for (const a of payload.albums) {
        stmt.run(
          clip(a.id, 128), clip(a.title, 100), clip(a.description, 400),
          clip(a.coverUrl, 500), Number(a.year) || 2026, actor.uid, actor.displayName, now, now
        );
      }
    }
    if (Array.isArray(payload.photos)) {
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO photos (
          id, album_id, title, caption, image_url, taken_date, uploader_id, uploader_name, visibility, created_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'family', ?)
      `);
      for (const p of payload.photos) {
        stmt.run(
          clip(p.id, 128), clip(p.albumId, 128), clip(p.title, 120), clip(p.caption, 400),
          isSafeMediaUrl(String(p.imageUrl || '')) ? String(p.imageUrl || '') : '',
          clip(p.takenDate, 20), actor.uid, actor.displayName, now
        );
      }
    }
    if (Array.isArray(payload.events)) {
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO events (
          id, title, category, date, time, location, description, organizer_name, created_by, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const ev of payload.events) {
        stmt.run(
          clip(ev.id, 128), clip(ev.title, 120), VALID_EVENTS_CAT.has(ev.category) ? ev.category : 'lainnya',
          clip(ev.date, 20), clip(ev.time, 10), clip(ev.location, 180), clip(ev.description, 600),
          clip(ev.organizerName, 100), actor.uid, now, now
        );
      }
    }
    createNotification({
      title: 'Arsip Silsilah Keluarga Telah Siap',
      body: 'Data contoh keluarga berhasil dimuat ke dalam database SQLite server.',
      type: 'announcement',
      targetScope: 'all',
      relatedTab: 'tree',
      createdBy: actor.uid,
    });
    bumpDataVersion();
  });
  tx();
  res.json({ ok: true });
});

app.get('/api/backup/export', requireAuth, requireMinLevel(80), (_req, res) => {
  const members = (db.prepare(`SELECT * FROM family_members`).all() as Array<Record<string, unknown>>).map(mapMember);
  const boardContacts = (db.prepare(`SELECT * FROM board_contacts`).all() as Array<Record<string, unknown>>).map(mapBoardContact);
  const albums = (db.prepare(`SELECT * FROM albums`).all() as Array<Record<string, unknown>>).map(mapAlbum);
  const photos = (db.prepare(`SELECT * FROM photos`).all() as Array<Record<string, unknown>>).map(mapPhoto);
  const events = (db.prepare(`SELECT * FROM events`).all() as Array<Record<string, unknown>>).map(mapEvent);
  const eventRsvps = (db.prepare(`SELECT * FROM event_rsvps`).all() as Array<Record<string, unknown>>).map(mapRsvp);
  const sec = db.prepare(`SELECT * FROM security_settings WHERE id = 1`).get() as Record<string, unknown> | undefined;

  const dateStr = new Date().toISOString().slice(0, 10);
  res.json({
    filename: `cadangan-sanak-db-${dateStr}.json`,
    payload: {
      app: 'sanak-silsilah-keluarga',
      version: 2,
      engine: 'sqlite',
      exportedAt: new Date().toISOString(),
      data: {
        familyMembers: Object.fromEntries(members.map((m) => [m.id, m])),
        boardContacts: Object.fromEntries(boardContacts.map((b) => [b.id, b])),
        albums: Object.fromEntries(albums.map((a) => [a.id, a])),
        photos: Object.fromEntries(photos.map((p) => [p.id, p])),
        events: Object.fromEntries(events.map((e) => [e.id, e])),
        eventRsvps: Object.fromEntries(eventRsvps.map((r) => [`${r.eventId}__${r.uid}`, r])),
        settings: {
          security: sec
            ? {
                familyName: String(sec.family_name || ''),
                originCity: String(sec.origin_city || ''),
                securityQuestion: String(sec.security_question || ''),
                chatKeyHint: String(sec.chat_key_hint || ''),
                codeHash: String(sec.code_hash || ''),
              }
            : null,
        },
      },
    },
  });
});

app.post('/api/backup/import', requireAuth, requireMinLevel(100), (req: AuthedRequest, res) => {
  const actor = req.authUser!;
  const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
  const raw = req.body?.data;
  if (!raw || typeof raw !== 'object') {
    res.status(400).json({ error: 'Format file cadangan JSON tidak valid.' });
    return;
  }
  const data = (raw.data && typeof raw.data === 'object' ? raw.data : raw) as Record<string, Record<string, Record<string, unknown>>>;
  const now = Date.now();

  const tx = db.transaction(() => {
    if (mode === 'replace') {
      db.exec(`DELETE FROM family_members; DELETE FROM board_contacts; DELETE FROM albums; DELETE FROM photos; DELETE FROM events; DELETE FROM event_rsvps;`);
    }

    const memberStmt = db.prepare(`
      INSERT OR REPLACE INTO family_members (
        id, full_name, nickname, gender, generation, branch,
        birth_date, death_date, birth_place, city, occupation, bio, photo_url,
        anniversary_date, parent_id, spouse_id, relation_label, linked_uid,
        is_alive, board_role, created_by, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const m of Object.values(data.familyMembers || {})) {
      if (!m?.id || !m?.fullName) continue;
      memberStmt.run(
        clip(m.id, 128), clip(m.fullName, 100), clip(m.nickname, 40),
        m.gender === 'P' ? 'P' : 'L', Number(m.generation) || 1, clip(m.branch, 80),
        clip(m.birthDate, 20), clip(m.deathDate, 20), clip(m.birthPlace, 80),
        clip(m.city, 80), clip(m.occupation, 100), clip(m.bio, 600),
        isSafeMediaUrl(String(m.photoUrl || '')) ? String(m.photoUrl || '') : '',
        clip(m.anniversaryDate, 20), clip(m.parentId, 128), clip(m.spouseId, 128),
        clip(m.relationLabel, 60), clip(m.linkedUid, 128), m.isAlive === false ? 0 : 1,
        clip(m.boardRole, 60), actor.uid, now, now
      );
    }

    const bcStmt = db.prepare(`
      INSERT OR REPLACE INTO board_contacts (id, member_id, name, role_title, division, period, work_phone, work_email, region, order_index, visibility, created_by, created_at_ms, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'family', ?, ?, ?)
    `);
    for (const b of Object.values(data.boardContacts || {})) {
      if (!b?.id || !b?.name) continue;
      bcStmt.run(
        clip(b.id, 128), clip(b.memberId, 128), clip(b.name, 100), clip(b.roleTitle, 80),
        clip(b.division, 80), clip(b.period, 40), clip(b.workPhone, 32), clip(b.workEmail, 160),
        clip(b.region, 80), Number(b.orderIndex) || 10, actor.uid, now, now
      );
    }

    const albStmt = db.prepare(`
      INSERT OR REPLACE INTO albums (id, title, description, cover_url, year, visibility, created_by, created_by_name, created_at_ms, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, 'family', ?, ?, ?, ?)
    `);
    for (const a of Object.values(data.albums || {})) {
      if (!a?.id || !a?.title) continue;
      albStmt.run(
        clip(a.id, 128), clip(a.title, 100), clip(a.description, 400),
        isSafeMediaUrl(String(a.coverUrl || '')) ? String(a.coverUrl || '') : '',
        Number(a.year) || 2026, actor.uid, actor.displayName, now, now
      );
    }

    const phStmt = db.prepare(`
      INSERT OR REPLACE INTO photos (id, album_id, title, caption, image_url, taken_date, uploader_id, uploader_name, visibility, created_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'family', ?)
    `);
    for (const p of Object.values(data.photos || {})) {
      if (!p?.id || !p?.title) continue;
      phStmt.run(
        clip(p.id, 128), clip(p.albumId, 128), clip(p.title, 120), clip(p.caption, 400),
        isSafeMediaUrl(String(p.imageUrl || '')) ? String(p.imageUrl || '') : '',
        clip(p.takenDate, 20), actor.uid, actor.displayName, now
      );
    }

    const evStmt = db.prepare(`
      INSERT OR REPLACE INTO events (id, title, category, date, time, location, description, organizer_name, created_by, created_at_ms, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const ev of Object.values(data.events || {})) {
      if (!ev?.id || !ev?.title) continue;
      evStmt.run(
        clip(ev.id, 128), clip(ev.title, 120), VALID_EVENTS_CAT.has(String(ev.category)) ? String(ev.category) : 'lainnya',
        clip(ev.date, 20), clip(ev.time, 10), clip(ev.location, 180), clip(ev.description, 600),
        clip(ev.organizerName, 100), actor.uid, now, now
      );
    }

    bumpDataVersion();
  });
  tx();

  const counts = {
    members: (db.prepare(`SELECT COUNT(*) AS cnt FROM family_members`).get() as { cnt: number }).cnt,
    albums: (db.prepare(`SELECT COUNT(*) AS cnt FROM albums`).get() as { cnt: number }).cnt,
    photos: (db.prepare(`SELECT COUNT(*) AS cnt FROM photos`).get() as { cnt: number }).cnt,
    events: (db.prepare(`SELECT COUNT(*) AS cnt FROM events`).get() as { cnt: number }).cnt,
  };
  res.json({ ok: true, counts });
});

// ============================================================================
// Frontend Hosting: Vite Middleware (dev) or Static dist/ (production)
// ============================================================================

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath, { index: false }));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
          return;
        }
        const indexPath = path.join(distPath, 'index.html');
        if (fs.existsSync(indexPath)) {
          res.sendFile(indexPath);
        } else {
          res.status(503).send('Aplikasi belum di-build. Jalankan npm run build terlebih dahulu.');
        }
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sanak server + SQLite berjalan di http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server Sanak:', err);
  process.exit(1);
});
