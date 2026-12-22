export interface AppTimestamp {
  seconds: number;
  nanoseconds: number;
  toDate: () => Date;
  toMillis: () => number;
}

export type TabKey = 'tree' | 'members' | 'gallery' | 'calendar' | 'chat' | 'board';

export type Gender = 'L' | 'P';
export type BoardRoleCode = 'ketua' | 'wakil' | 'sekretaris' | 'bendahara' | 'koordinator' | 'arsiparis';
export type RequestStatus = 'pending' | 'approved' | 'rejected';
export type RelationType = 'child' | 'spouse' | 'parent' | 'root';
export type EventCategory = 'arisan' | 'reuni' | 'rapat' | 'syukuran' | 'lainnya';
export type RsvpStatus = 'hadir' | 'mungkin' | 'tidak';
export type ChatChannel = 'umum' | 'acara' | 'pengurus';
export type NotificationType = 'request' | 'approved' | 'rejected' | 'event' | 'photo' | 'birthday' | 'announcement';
export type NotificationScope = 'all' | 'admins' | 'user';

export type AppRoleCode = 'super_admin' | 'admin' | 'koordinator' | 'anggota';

export interface RoleDefinition {
  code: AppRoleCode;
  name: string;
  level: number;
  description: string;
  canManageRoles: boolean;
  canManageAllMembers: boolean;
  canApproveRequests: boolean;
  canManageSettings: boolean;
  canModerateContent: boolean;
  sortOrder: number;
}

export interface LocalAuthUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: AppRoleCode;
  roleLevel: number;
  boardRoleTitle?: string;
  managedBranch?: string;
}

export interface AdminRole {
  uid: string;
  role: BoardRoleCode;
  displayName: string;
  appointedBy: string;
  createdAt?: AppTimestamp;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  nickname: string;
  photoUrl: string;
  memberId: string;
  city: string;
  occupation: string;
  bio: string;
  role?: AppRoleCode;
  roleLevel?: number;
  boardRoleTitle?: string;
  managedBranch?: string;
  isActive?: boolean;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface UserPrivateContact {
  uid: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  emergencyContact: string;
  updatedAt?: AppTimestamp;
}

export interface FamilyMember {
  id: string;
  fullName: string;
  nickname: string;
  gender: Gender;
  generation: number;
  branch: string;
  birthDate: string;
  deathDate: string;
  birthPlace: string;
  city: string;
  occupation: string;
  bio: string;
  photoUrl: string;
  anniversaryDate: string;
  parentId: string;
  spouseId: string;
  relationLabel: string;
  linkedUid: string;
  isAlive: boolean;
  boardRole: string;
  createdBy: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface MemberRequest {
  id: string;
  submittedBy: string;
  submittedByName: string;
  fullName: string;
  nickname: string;
  gender: Gender;
  generation: number;
  branch: string;
  birthDate: string;
  deathDate?: string;
  isAlive?: boolean;
  birthPlace: string;
  city: string;
  occupation: string;
  bio: string;
  anniversaryDate: string;
  targetMemberId: string;
  targetMemberName: string;
  relationType: RelationType;
  verificationCodeHash: string;
  securityAnswer: string;
  verificationNote: string;
  status: RequestStatus;
  reviewedBy: string;
  reviewNote: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface BoardContact {
  id: string;
  memberId: string;
  name: string;
  roleTitle: string;
  division: string;
  period: string;
  workPhone: string;
  workEmail: string;
  region: string;
  orderIndex: number;
  visibility: 'family';
  createdBy: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface PhotoAlbum {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  year: number;
  visibility: 'family';
  createdBy: string;
  createdByName: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface GalleryPhoto {
  id: string;
  albumId: string;
  title: string;
  caption: string;
  imageUrl: string;
  takenDate: string;
  uploaderId: string;
  uploaderName: string;
  visibility: 'family';
  createdAt?: AppTimestamp;
}

export interface FamilyEvent {
  id: string;
  title: string;
  category: EventCategory;
  date: string;
  time: string;
  location: string;
  description: string;
  organizerName: string;
  createdBy: string;
  createdAt?: AppTimestamp;
  updatedAt?: AppTimestamp;
}

export interface EventRsvp {
  uid: string;
  eventId: string;
  userName: string;
  status: RsvpStatus;
  guestCount: number;
  note: string;
  updatedAt?: AppTimestamp;
}

export interface ChatMessage {
  id: string;
  channel: ChatChannel;
  ciphertext: string;
  iv: string;
  keyHint: string;
  senderId: string;
  senderName: string;
  senderIsAdmin: boolean;
  createdAt?: AppTimestamp;
}

export interface FamilyNotification {
  id: string;
  title: string;
  body: string;
  type: NotificationType;
  targetScope: NotificationScope;
  targetUid: string;
  relatedTab: string;
  createdBy: string;
  createdAt?: AppTimestamp;
}

export interface SecuritySettings {
  codeHash: string;
  securityQuestion: string;
  chatKeyHint: string;
  familyName: string;
  originCity: string;
  updatedBy: string;
  updatedAt?: AppTimestamp;
}

export interface UpcomingReminder {
  id: string;
  memberId: string;
  memberName: string;
  kind: 'birthday' | 'anniversary';
  dateStr: string;
  daysUntil: number;
  turningYears: number | null;
}
