import type {
  AppRoleCode,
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
  RoleDefinition,
  SecuritySettings,
  UserPrivateContact,
  UserProfile,
} from '../types';

export interface ServerStateSnapshot {
  version: number;
  roles: RoleDefinition[];
  user: LocalAuthUser;
  userProfile: UserProfile | null;
  privateContact: UserPrivateContact | null;
  users: UserProfile[];
  members: FamilyMember[];
  requests: MemberRequest[];
  boardContacts: BoardContact[];
  albums: PhotoAlbum[];
  photos: GalleryPhoto[];
  events: FamilyEvent[];
  eventRsvps: EventRsvp[];
  chatMessages: ChatMessage[];
  notifications: FamilyNotification[];
  securitySettings: SecuritySettings | null;
}

// Keep Bearer session token strictly in memory (never in localStorage / sessionStorage)
let sessionToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(cb: (() => void) | null): void {
  unauthorizedHandler = cb;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function clearSessionToken(): void {
  sessionToken = null;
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

function hydrateTimestamps<T>(raw: Record<string, unknown>): T {
  const copy: Record<string, unknown> = { ...raw };
  if (copy.createdAt !== undefined && copy.createdAt !== null && typeof copy.createdAt === 'number') {
    copy.createdAt = createTimestamp(copy.createdAt);
  }
  if (copy.updatedAt !== undefined && copy.updatedAt !== null && typeof copy.updatedAt === 'number') {
    copy.updatedAt = createTimestamp(copy.updatedAt);
  }
  return copy as T;
}

async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.auth !== false && sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && options.auth !== false && sessionToken) {
    sessionToken = null;
    unauthorizedHandler?.();
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }

  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Permintaan gagal (${res.status}).`;
    throw new Error(msg);
  }

  return data as T;
}

// ============================================================================
// Auth
// ============================================================================

export async function fetchAuthStatus(): Promise<{ hasUsers: boolean; dbEngine: string }> {
  return apiRequest('/api/auth/status', { auth: false });
}

export async function registerAccount(payload: {
  displayName: string;
  email: string;
  password: string;
}): Promise<LocalAuthUser> {
  const data = await apiRequest<{ token: string; user: LocalAuthUser }>('/api/auth/register', {
    method: 'POST',
    body: payload,
    auth: false,
  });
  sessionToken = data.token;
  return data.user;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<LocalAuthUser> {
  const data = await apiRequest<{ token: string; user: LocalAuthUser }>('/api/auth/login', {
    method: 'POST',
    body: payload,
    auth: false,
  });
  sessionToken = data.token;
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  if (sessionToken) {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
  }
  sessionToken = null;
}

// ============================================================================
// Sync & State Hydration
// ============================================================================

export async function fetchDataVersion(): Promise<number> {
  const data = await apiRequest<{ version: number }>('/api/version');
  return data.version;
}

export async function fetchServerState(): Promise<ServerStateSnapshot> {
  const raw = await apiRequest<{
    version: number;
    roles: RoleDefinition[];
    user: LocalAuthUser;
    userProfile: Record<string, unknown> | null;
    privateContact: Record<string, unknown> | null;
    users: Array<Record<string, unknown>>;
    members: Array<Record<string, unknown>>;
    requests: Array<Record<string, unknown>>;
    boardContacts: Array<Record<string, unknown>>;
    albums: Array<Record<string, unknown>>;
    photos: Array<Record<string, unknown>>;
    events: Array<Record<string, unknown>>;
    eventRsvps: Array<Record<string, unknown>>;
    chatMessages: Array<Record<string, unknown>>;
    notifications: Array<Record<string, unknown>>;
    securitySettings: Record<string, unknown> | null;
  }>('/api/state');

  return {
    version: raw.version,
    roles: raw.roles,
    user: raw.user,
    userProfile: raw.userProfile ? hydrateTimestamps<UserProfile>(raw.userProfile) : null,
    privateContact: raw.privateContact ? hydrateTimestamps<UserPrivateContact>(raw.privateContact) : null,
    users: raw.users.map((u) => hydrateTimestamps<UserProfile>(u)),
    members: raw.members.map((m) => hydrateTimestamps<FamilyMember>(m)),
    requests: raw.requests.map((r) => hydrateTimestamps<MemberRequest>(r)),
    boardContacts: raw.boardContacts.map((b) => hydrateTimestamps<BoardContact>(b)),
    albums: raw.albums.map((a) => hydrateTimestamps<PhotoAlbum>(a)),
    photos: raw.photos.map((p) => hydrateTimestamps<GalleryPhoto>(p)),
    events: raw.events.map((e) => hydrateTimestamps<FamilyEvent>(e)),
    eventRsvps: raw.eventRsvps.map((r) => hydrateTimestamps<EventRsvp>(r)),
    chatMessages: raw.chatMessages.map((c) => hydrateTimestamps<ChatMessage>(c)),
    notifications: raw.notifications.map((n) => hydrateTimestamps<FamilyNotification>(n)),
    securitySettings: raw.securitySettings ? hydrateTimestamps<SecuritySettings>(raw.securitySettings) : null,
  };
}

// ============================================================================
// Role & Hierarchy API
// ============================================================================

export async function updateUserRole(
  uid: string,
  payload: { role: AppRoleCode; boardRoleTitle: string; managedBranch: string; isActive?: boolean }
): Promise<void> {
  await apiRequest(`/api/users/${encodeURIComponent(uid)}/role`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function resetUserPassword(uid: string, newPassword: string): Promise<void> {
  await apiRequest(`/api/users/${encodeURIComponent(uid)}/reset-password`, {
    method: 'POST',
    body: { newPassword },
  });
}

export async function fetchUserPrivateContact(uid: string): Promise<Partial<UserPrivateContact>> {
  return apiRequest(`/api/users/${encodeURIComponent(uid)}/private-contact`);
}

export async function saveOwnProfile(
  profile: Pick<UserProfile, 'displayName' | 'nickname' | 'photoUrl' | 'memberId' | 'city' | 'occupation' | 'bio'>,
  contact: Pick<UserPrivateContact, 'email' | 'phone' | 'whatsapp' | 'address' | 'emergencyContact'>
): Promise<void> {
  await apiRequest('/api/profile', {
    method: 'PUT',
    body: { profile, contact },
  });
}

// ============================================================================
// Family Records CRUD
// ============================================================================

export async function createMemberApi(payload: Record<string, unknown>): Promise<{ id: string }> {
  return apiRequest('/api/members', { method: 'POST', body: payload });
}

export async function updateMemberApi(id: string, patch: Partial<FamilyMember>): Promise<void> {
  await apiRequest(`/api/members/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
}

export async function deleteMemberApi(id: string): Promise<void> {
  await apiRequest(`/api/members/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function resetMemberLoginApi(memberId: string, revokeAdmin = false): Promise<void> {
  await apiRequest(`/api/members/${encodeURIComponent(memberId)}/reset-login`, {
    method: 'POST',
    body: { revokeAdmin },
  });
}

export async function relinkMemberLoginApi(memberId: string, newUid: string): Promise<void> {
  await apiRequest(`/api/members/${encodeURIComponent(memberId)}/relink-login`, {
    method: 'POST',
    body: { newUid },
  });
}

export async function submitMemberRequestApi(payload: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/requests', { method: 'POST', body: payload });
}

export async function reviewMemberRequestApi(
  id: string,
  decision: 'approved' | 'rejected',
  note: string
): Promise<void> {
  await apiRequest(`/api/requests/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: { decision, note },
  });
}

export async function createBoardContactApi(payload: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/board-contacts', { method: 'POST', body: payload });
}

export async function deleteBoardContactApi(id: string): Promise<void> {
  await apiRequest(`/api/board-contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function createAlbumApi(payload: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/albums', { method: 'POST', body: payload });
}

export async function addPhotoApi(payload: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/photos', { method: 'POST', body: payload });
}

export async function deletePhotoApi(id: string): Promise<void> {
  await apiRequest(`/api/photos/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function createEventApi(payload: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/events', { method: 'POST', body: payload });
}

export async function deleteEventApi(id: string): Promise<void> {
  await apiRequest(`/api/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function saveEventRsvpApi(
  eventId: string,
  payload: { status: string; guestCount: number; note: string }
): Promise<void> {
  await apiRequest(`/api/events/${encodeURIComponent(eventId)}/rsvp`, {
    method: 'PUT',
    body: payload,
  });
}

export async function sendChatMessageApi(payload: {
  channel: string;
  ciphertext: string;
  iv: string;
  keyHint: string;
}): Promise<void> {
  await apiRequest('/api/chat', { method: 'POST', body: payload });
}

export async function deleteChatMessageApi(id: string): Promise<void> {
  await apiRequest(`/api/chat/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function pushNotificationApi(payload: {
  title: string;
  body: string;
  type: string;
  targetScope: string;
  targetUid?: string;
  relatedTab: string;
}): Promise<void> {
  await apiRequest('/api/notifications', { method: 'POST', body: payload });
}

export async function updateSecuritySettingsApi(payload: {
  familyName: string;
  originCity: string;
  securityQuestion: string;
  chatKeyHint: string;
  newVerificationCode?: string;
}): Promise<void> {
  await apiRequest('/api/settings/security', { method: 'PUT', body: payload });
}

export async function seedDemoApi(payload: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/seed', { method: 'POST', body: payload });
}

export async function exportDatabaseBackupApi(): Promise<{ json: string; filename: string }> {
  const data = await apiRequest<{ filename: string; payload: unknown }>('/api/backup/export');
  return {
    filename: data.filename,
    json: JSON.stringify(data.payload, null, 2),
  };
}

export async function importDatabaseBackupApi(
  rawJson: string,
  mode: 'merge' | 'replace'
): Promise<{ members: number; albums: number; photos: number; events: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('File tidak valid. Pastikan memilih file cadangan .json dari aplikasi Sanak.');
  }
  const res = await apiRequest<{
    ok: boolean;
    counts: { members: number; albums: number; photos: number; events: number };
  }>('/api/backup/import', {
    method: 'POST',
    body: { mode, data: parsed },
  });
  return res.counts;
}

// ============================================================================
// Client-side Image Compression for Gallery Photo Uploads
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

export function getRoleLabel(code?: AppRoleCode | string): string {
  switch (code) {
    case 'super_admin':
      return 'Super Admin';
    case 'admin':
      return 'Pengurus Inti';
    case 'koordinator':
      return 'Koordinator Cabang';
    case 'anggota':
    default:
      return 'Anggota Keluarga';
  }
}

export function getRoleBadgeClass(code?: AppRoleCode | string): string {
  switch (code) {
    case 'super_admin':
      return 'border-[#8E6429]/40 bg-[#F5EFE4] text-[#7A511D]';
    case 'admin':
      return 'border-[#1B4332]/30 bg-[#E7EFEA] text-[#1B4332]';
    case 'koordinator':
      return 'border-slate-300 bg-slate-100 text-slate-700';
    default:
      return 'border-[#E2DED4] bg-[#FBFAF7] text-[#526058]';
  }
}
