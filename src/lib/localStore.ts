import type {
  AdminRole,
  AppTimestamp,
  BoardContact,
  ChatMessage,
  EventRsvp,
  FamilyEvent,
  FamilyMember,
  FamilyNotification,
  GalleryPhoto,
  LocalAuthUser,
  MemberRequest,
  PhotoAlbum,
  SecuritySettings,
  UserPrivateContact,
  UserProfile,
} from '../types';
import { clip, FIELD_LIMITS, sanitizeId } from './validation';

const DB_KEY = 'sanak_local_db_v1';
const AUTH_KEY = 'sanak_local_auth_v1';
const SESSION_KEY = 'sanak_local_session_v1';
const CHANNEL_NAME = 'sanak_local_sync';

const PBKDF2_ITERATIONS = 100000;

export interface LocalDatabaseSnapshot {
  admins: Record<string, AdminRole>;
  users: Record<string, UserProfile>;
  userPrivateContacts: Record<string, UserPrivateContact>;
  familyMembers: Record<string, FamilyMember>;
  memberRequests: Record<string, MemberRequest>;
  boardContacts: Record<string, BoardContact>;
  albums: Record<string, PhotoAlbum>;
  photos: Record<string, GalleryPhoto>;
  events: Record<string, FamilyEvent>;
  eventRsvps: Record<string, EventRsvp>; // key: `${eventId}__${uid}`
  chatMessages: Record<string, ChatMessage>;
  notifications: Record<string, FamilyNotification>;
  settings: {
    security: SecuritySettings | null;
  };
}

interface StoredAuthAccount {
  uid: string;
  email: string;
  displayName: string;
  saltHex: string;
  hashHex: string;
  createdAtMs: number;
}

type DbListener = (db: LocalDatabaseSnapshot) => void;
type AuthListener = (user: LocalAuthUser | null) => void;

const dbListeners = new Set<DbListener>();
const authListeners = new Set<AuthListener>();

let syncChannel: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    syncChannel = new BroadcastChannel(CHANNEL_NAME);
    syncChannel.onmessage = (ev) => {
      if (ev.data === 'db_updated') {
        notifyDbListeners();
      } else if (ev.data === 'auth_updated') {
        notifyAuthListeners();
      }
    };
  }
} catch {
  syncChannel = null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (ev) => {
    if (ev.key === DB_KEY) notifyDbListeners();
    if (ev.key === SESSION_KEY || ev.key === AUTH_KEY) notifyAuthListeners();
  });
}

export function createTimestamp(ms = Date.now()): AppTimestamp {
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return {
    seconds: Math.floor(safeMs / 1000),
    nanoseconds: (safeMs % 1000) * 1_000_000,
    toDate: () => new Date(safeMs),
    toMillis: () => safeMs,
  };
}

function toMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toMillis === 'function') {
      const m = (obj.toMillis as () => number)();
      if (Number.isFinite(m)) return m;
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return Date.now();
}

function dehydrateValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toMillis === 'function') {
      return (obj.toMillis as () => number)();
    }
    if (Array.isArray(val)) return val.map(dehydrateValue);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined) continue;
      if ((k === 'createdAt' || k === 'updatedAt') && v !== null) {
        out[k] = toMs(v);
      } else {
        out[k] = dehydrateValue(v);
      }
    }
    return out;
  }
  return val;
}

function hydrateRecord<T>(raw: unknown): T {
  if (!raw || typeof raw !== 'object') return raw as T;
  const copy = { ...(raw as Record<string, unknown>) };
  if (copy.createdAt !== undefined && copy.createdAt !== null) {
    copy.createdAt = createTimestamp(toMs(copy.createdAt));
  }
  if (copy.updatedAt !== undefined && copy.updatedAt !== null) {
    copy.updatedAt = createTimestamp(toMs(copy.updatedAt));
  }
  return copy as T;
}

function emptyDb(): LocalDatabaseSnapshot {
  return {
    admins: {},
    users: {},
    userPrivateContacts: {},
    familyMembers: {},
    memberRequests: {},
    boardContacts: {},
    albums: {},
    photos: {},
    events: {},
    eventRsvps: {},
    chatMessages: {},
    notifications: {},
    settings: {
      security: null,
    },
  };
}

function hydrateMap<T>(rawMap: unknown): Record<string, T> {
  const out: Record<string, T> = {};
  if (!rawMap || typeof rawMap !== 'object') return out;
  for (const [k, v] of Object.entries(rawMap as Record<string, unknown>)) {
    if (v && typeof v === 'object') {
      out[k] = hydrateRecord<T>(v);
    }
  }
  return out;
}

export function readLocalDb(): LocalDatabaseSnapshot {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return emptyDb();
    const parsed = JSON.parse(raw) as Partial<LocalDatabaseSnapshot>;
    return {
      admins: hydrateMap<AdminRole>(parsed.admins),
      users: hydrateMap<UserProfile>(parsed.users),
      userPrivateContacts: hydrateMap<UserPrivateContact>(parsed.userPrivateContacts),
      familyMembers: hydrateMap<FamilyMember>(parsed.familyMembers),
      memberRequests: hydrateMap<MemberRequest>(parsed.memberRequests),
      boardContacts: hydrateMap<BoardContact>(parsed.boardContacts),
      albums: hydrateMap<PhotoAlbum>(parsed.albums),
      photos: hydrateMap<GalleryPhoto>(parsed.photos),
      events: hydrateMap<FamilyEvent>(parsed.events),
      eventRsvps: hydrateMap<EventRsvp>(parsed.eventRsvps),
      chatMessages: hydrateMap<ChatMessage>(parsed.chatMessages),
      notifications: hydrateMap<FamilyNotification>(parsed.notifications),
      settings: {
        security: parsed.settings?.security
          ? hydrateRecord<SecuritySettings>(parsed.settings.security)
          : null,
      },
    };
  } catch {
    return emptyDb();
  }
}

function writeLocalDb(next: LocalDatabaseSnapshot): void {
  const serialized = JSON.stringify(dehydrateValue(next));
  try {
    localStorage.setItem(DB_KEY, serialized);
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    if (isQuota) {
      throw new Error(
        'Penyimpanan browser penuh. Hapus beberapa foto lama atau gunakan tautan URL gambar agar ruang tetap lega.'
      );
    }
    throw err;
  }
  syncChannel?.postMessage('db_updated');
  notifyDbListeners();
}

export function mutateLocalDb(mutator: (draft: LocalDatabaseSnapshot) => void): void {
  const draft = readLocalDb();
  mutator(draft);
  writeLocalDb(draft);
}

function notifyDbListeners(): void {
  const snap = readLocalDb();
  dbListeners.forEach((cb) => cb(snap));
}

export function subscribeLocalDb(listener: DbListener): () => void {
  dbListeners.add(listener);
  listener(readLocalDb());
  return () => {
    dbListeners.delete(listener);
  };
}

// ============================================================================
// Local Salted PBKDF2 Authentication
// ============================================================================

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashPassword(password: string, saltBytes: Uint8Array): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Browser tidak mendukung enkripsi kata sandi lokal. Pastikan situs diakses melalui HTTPS atau localhost.');
  }
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

function readAuthAccounts(): StoredAuthAccount[] {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAuthAccounts(accounts: StoredAuthAccount[]): void {
  localStorage.setItem(AUTH_KEY, JSON.stringify(accounts));
  syncChannel?.postMessage('auth_updated');
}

export function hasAnyLocalAccount(): boolean {
  return readAuthAccounts().length > 0;
}

export function getCurrentLocalUser(): LocalAuthUser | null {
  try {
    const uid = localStorage.getItem(SESSION_KEY);
    if (!uid) return null;
    const acc = readAuthAccounts().find((a) => a.uid === uid);
    if (!acc) return null;
    return {
      uid: acc.uid,
      email: acc.email,
      displayName: acc.displayName,
    };
  } catch {
    return null;
  }
}

function notifyAuthListeners(): void {
  const user = getCurrentLocalUser();
  authListeners.forEach((cb) => cb(user));
}

export function subscribeLocalAuth(listener: AuthListener): () => void {
  authListeners.add(listener);
  listener(getCurrentLocalUser());
  return () => {
    authListeners.delete(listener);
  };
}

export async function registerLocalAccount(params: {
  email: string;
  password: string;
  displayName: string;
}): Promise<LocalAuthUser> {
  const email = params.email.trim().toLowerCase();
  const displayName = clip(params.displayName, FIELD_LIMITS.displayName);
  const password = params.password;

  if (!displayName) throw new Error('Nama lengkap wajib diisi.');
  if (!email || !email.includes('@')) throw new Error('Masukkan alamat email yang valid.');
  if (password.length < 6) throw new Error('Kata sandi minimal 6 karakter.');

  const accounts = readAuthAccounts();
  if (accounts.some((a) => a.email === email)) {
    throw new Error('Email ini sudah terdaftar di perangkat ini. Silakan masuk menggunakan kata sandi Anda.');
  }

  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const hashHex = await hashPassword(password, saltBytes);
  const uid = sanitizeId('u');
  const nowMs = Date.now();
  const isFirstAccount = accounts.length === 0;

  accounts.push({
    uid,
    email,
    displayName,
    saltHex: bytesToHex(saltBytes),
    hashHex,
    createdAtMs: nowMs,
  });
  writeAuthAccounts(accounts);
  localStorage.setItem(SESSION_KEY, uid);

  const nowTs = createTimestamp(nowMs);
  mutateLocalDb((draft) => {
    draft.users[uid] = {
      uid,
      displayName,
      nickname: '',
      photoUrl: '',
      memberId: '',
      city: '',
      occupation: '',
      bio: '',
      createdAt: nowTs,
      updatedAt: nowTs,
    };
    draft.userPrivateContacts[uid] = {
      uid,
      email,
      phone: '',
      whatsapp: '',
      address: '',
      emergencyContact: '',
      updatedAt: nowTs,
    };
    if (isFirstAccount) {
      draft.admins[uid] = {
        uid,
        role: 'ketua',
        displayName,
        appointedBy: uid,
        createdAt: nowTs,
      };
    }
  });

  const user: LocalAuthUser = { uid, email, displayName };
  syncChannel?.postMessage('auth_updated');
  notifyAuthListeners();
  return user;
}

export async function loginLocalAccount(params: {
  email: string;
  password: string;
}): Promise<LocalAuthUser> {
  const email = params.email.trim().toLowerCase();
  const password = params.password;
  if (!email || !password) {
    throw new Error('Email dan kata sandi wajib diisi.');
  }

  const accounts = readAuthAccounts();
  const found = accounts.find((a) => a.email === email);
  if (!found) {
    throw new Error('Akun dengan email tersebut belum terdaftar di browser ini.');
  }

  const computedHex = await hashPassword(password, hexToBytes(found.saltHex));
  if (!constantTimeEqualHex(computedHex, found.hashHex)) {
    throw new Error('Kata sandi tidak sesuai. Silakan coba kembali.');
  }

  localStorage.setItem(SESSION_KEY, found.uid);
  const user: LocalAuthUser = {
    uid: found.uid,
    email: found.email,
    displayName: found.displayName,
  };
  syncChannel?.postMessage('auth_updated');
  notifyAuthListeners();
  return user;
}

export function logoutLocalAccount(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
  syncChannel?.postMessage('auth_updated');
  notifyAuthListeners();
}

export async function resetLocalAccountPassword(uid: string, newPassword: string): Promise<void> {
  if (newPassword.length < 6) {
    throw new Error('Kata sandi baru minimal 6 karakter.');
  }
  const accounts = readAuthAccounts();
  const idx = accounts.findIndex((a) => a.uid === uid);
  if (idx === -1) {
    throw new Error('Akun tidak ditemukan pada penyimpanan lokal perangkat ini.');
  }
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const hashHex = await hashPassword(newPassword, saltBytes);
  accounts[idx] = {
    ...accounts[idx],
    saltHex: bytesToHex(saltBytes),
    hashHex,
  };
  writeAuthAccounts(accounts);
}

export function isLocalAdmin(uid: string): boolean {
  const db = readLocalDb();
  return Boolean(db.admins[uid]);
}

// ============================================================================
// Backup & Restore (JSON Export / Import)
// ============================================================================

export function exportAllFamilyDataJSON(): { json: string; filename: string } {
  const db = readLocalDb();
  const payload = {
    app: 'sanak-silsilah-keluarga',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: dehydrateValue(db),
  };
  const dateStr = new Date().toISOString().slice(0, 10);
  return {
    json: JSON.stringify(payload, null, 2),
    filename: `cadangan-sanak-${dateStr}.json`,
  };
}

export function importFamilyDataJSON(
  rawJson: string,
  mode: 'merge' | 'replace' = 'merge'
): { members: number; albums: number; photos: number; events: number } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('File tidak valid. Pastikan Anda memilih file cadangan .json dari aplikasi Sanak.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Struktur file cadangan tidak dikenali.');
  }

  const root = parsed as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Partial<LocalDatabaseSnapshot>;

  if (
    !data.familyMembers &&
    !data.albums &&
    !data.photos &&
    !data.events &&
    !data.boardContacts
  ) {
    throw new Error('File JSON tidak berisi data keluarga Sanak yang valid.');
  }

  const next = mode === 'replace' ? emptyDb() : readLocalDb();

  // Always preserve current active user's admin access when replacing so they don't lock themselves out
  const currentUser = getCurrentLocalUser();

  const incomingAdmins = hydrateMap<AdminRole>(data.admins);
  const incomingUsers = hydrateMap<UserProfile>(data.users);
  const incomingPrivate = hydrateMap<UserPrivateContact>(data.userPrivateContacts);
  const incomingMembers = hydrateMap<FamilyMember>(data.familyMembers);
  const incomingRequests = hydrateMap<MemberRequest>(data.memberRequests);
  const incomingContacts = hydrateMap<BoardContact>(data.boardContacts);
  const incomingAlbums = hydrateMap<PhotoAlbum>(data.albums);
  const incomingPhotos = hydrateMap<GalleryPhoto>(data.photos);
  const incomingEvents = hydrateMap<FamilyEvent>(data.events);
  const incomingRsvps = hydrateMap<EventRsvp>(data.eventRsvps);
  const incomingChats = hydrateMap<ChatMessage>(data.chatMessages);
  const incomingNotifs = hydrateMap<FamilyNotification>(data.notifications);

  next.admins = { ...next.admins, ...incomingAdmins };
  next.users = { ...next.users, ...incomingUsers };
  next.userPrivateContacts = { ...next.userPrivateContacts, ...incomingPrivate };
  next.familyMembers = { ...next.familyMembers, ...incomingMembers };
  next.memberRequests = { ...next.memberRequests, ...incomingRequests };
  next.boardContacts = { ...next.boardContacts, ...incomingContacts };
  next.albums = { ...next.albums, ...incomingAlbums };
  next.photos = { ...next.photos, ...incomingPhotos };
  next.events = { ...next.events, ...incomingEvents };
  next.eventRsvps = { ...next.eventRsvps, ...incomingRsvps };
  next.chatMessages = { ...next.chatMessages, ...incomingChats };
  next.notifications = { ...next.notifications, ...incomingNotifs };

  if (data.settings?.security) {
    next.settings.security = hydrateRecord<SecuritySettings>(data.settings.security);
  }

  if (currentUser && mode === 'replace' && !next.admins[currentUser.uid]) {
    next.admins[currentUser.uid] = {
      uid: currentUser.uid,
      role: 'ketua',
      displayName: currentUser.displayName,
      appointedBy: currentUser.uid,
      createdAt: createTimestamp(),
    };
  }

  writeLocalDb(next);

  return {
    members: Object.keys(next.familyMembers).length,
    albums: Object.keys(next.albums).length,
    photos: Object.keys(next.photos).length,
    events: Object.keys(next.events).length,
  };
}

// ============================================================================
// Client-side Image Compression for Local Gallery Uploads
// ============================================================================

export function compressImageToDataUrl(
  file: File,
  maxDimension = 960,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak didukung browser.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas browser tidak tersedia untuk kompresi gambar.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        try {
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch {
          reject(new Error('Gagal mengompresi foto.'));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
