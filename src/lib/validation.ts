// Validation constants for local Sanak storage & forms
export const FIELD_LIMITS = {
  id: 128,
  displayName: 100,
  fullName: 100,
  nickname: 40,
  city: 80,
  birthPlace: 80,
  branch: 80,
  occupation: 100,
  bio: 500,
  memberBio: 600,
  requestBio: 400,
  photoUrl: 500,
  relationLabel: 60,
  boardRole: 60,
  securityAnswer: 120,
  verificationNote: 300,
  reviewNote: 300,
  roleTitle: 80,
  division: 80,
  period: 40,
  phone: 32,
  email: 160,
  address: 250,
  emergencyContact: 160,
  albumTitle: 100,
  albumDescription: 400,
  photoTitle: 120,
  photoCaption: 400,
  eventTitle: 120,
  eventLocation: 180,
  eventDescription: 600,
  rsvpNote: 200,
  notificationTitle: 120,
  notificationBody: 300,
  securityQuestion: 200,
  chatKeyHint: 80,
  familyName: 100,
} as const;

export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export function clip(val: string | undefined | null, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

export function sanitizeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36);
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${cleanPrefix}_${stamp}_${rand}`.slice(0, FIELD_LIMITS.id);
}

export function isValidUrlOrLocalPath(url: string): boolean {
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

export function cleanWhatsappNumber(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}
