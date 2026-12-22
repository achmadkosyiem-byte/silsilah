import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Image as ImageIcon,
  LogOut,
  MessageSquareLock,
  Search,
  ShieldCheck,
  Trees,
  Users,
} from 'lucide-react';
import type {
  BoardContact,
  BoardRoleCode,
  EventCategory,
  FamilyEvent,
  FamilyMember,
  FamilyNotification,
  GalleryPhoto,
  Gender,
  LocalAuthUser,
  MemberRequest,
  PhotoAlbum,
  RelationType,
  SecuritySettings,
  TabKey,
  UserPrivateContact,
  UserProfile,
} from './types';
import { sha256Hex } from './lib/crypto';
import {
  createTimestamp,
  isLocalAdmin,
  loginLocalAccount,
  logoutLocalAccount,
  mutateLocalDb,
  readLocalDb,
  registerLocalAccount,
  subscribeLocalAuth,
  subscribeLocalDb,
} from './lib/localStore';
import { seedFamilyDemoData } from './lib/seedData';
import { clip, FIELD_LIMITS, sanitizeId } from './lib/validation';
import { AuthGate } from './components/AuthGate';
import { BoardAdminView } from './components/BoardAdminView';
import { CalendarView } from './components/CalendarView';
import { ChatView } from './components/ChatView';
import { DirectoryView } from './components/DirectoryView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GalleryView } from './components/GalleryView';
import { MemberDrawer } from './components/MemberDrawer';
import { NotificationDrawer } from './components/NotificationDrawer';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { RequestMemberModal, type DirectCreateMemberPayload } from './components/RequestMemberModal';
import { TreeCanvas } from './components/TreeCanvas';

const NOTIF_READ_KEY = 'sanak_last_read_notif_ms';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<LocalAuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [activeTab, setActiveTab] = useState<TabKey>('tree');
  const [globalSearch, setGlobalSearch] = useState('');
  const [selectedMember, setSelectedMember] = useState<FamilyMember | null>(null);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestTarget, setRequestTarget] = useState<FamilyMember | null>(null);
  const [requestDefaultRelation, setRequestDefaultRelation] = useState<RelationType>('child');
  const [notifOpen, setNotifOpen] = useState(false);
  const [chatPrefill, setChatPrefill] = useState('');
  const [seeding, setSeeding] = useState(false);

  const [lastReadNotifAt, setLastReadNotifAt] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(NOTIF_READ_KEY) || '0');
    } catch {
      return 0;
    }
  });

  // Live local storage states
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [privateContact, setPrivateContact] = useState<UserPrivateContact | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [requests, setRequests] = useState<MemberRequest[]>([]);
  const [boardContacts, setBoardContacts] = useState<BoardContact[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [events, setEvents] = useState<FamilyEvent[]>([]);
  const [notificationsAll, setNotificationsAll] = useState<FamilyNotification[]>([]);
  const [notificationsAdmin, setNotificationsAdmin] = useState<FamilyNotification[]>([]);
  const [notificationsUser, setNotificationsUser] = useState<FamilyNotification[]>([]);
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings | null>(null);

  const seenNotifIdsRef = useRef<Set<string>>(new Set());

  // 1. Local Auth subscription
  useEffect(() => {
    const unsub = subscribeLocalAuth((u) => {
      setUser(u);
      if (u) {
        setIsAdmin(isLocalAdmin(u.uid));
      } else {
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // 2. Real-time local DB listeners (synced across tabs via BroadcastChannel)
  const uid = user?.uid;

  useEffect(() => {
    if (!authReady || !uid) return;

    const unsub = subscribeLocalDb((snap) => {
      const adminFlag = Boolean(snap.admins[uid]);
      setIsAdmin(adminFlag);
      setUserProfile(snap.users[uid] || null);
      setPrivateContact(snap.userPrivateContacts[uid] || null);
      setSecuritySettings(snap.settings.security || null);

      const memberList = Object.values(snap.familyMembers);
      setMembers(memberList);
      setSelectedMember((prev) =>
        prev ? memberList.find((m) => m.id === prev.id) || null : null
      );

      setBoardContacts(Object.values(snap.boardContacts));
      setAllUsers(adminFlag ? Object.values(snap.users) : []);
      setAlbums(Object.values(snap.albums));
      setPhotos(Object.values(snap.photos));
      setEvents(Object.values(snap.events));

      const allReqs = Object.values(snap.memberRequests);
      setRequests(adminFlag ? allReqs : allReqs.filter((r) => r.submittedBy === uid));

      const allNotifs = Object.values(snap.notifications);
      setNotificationsAll(allNotifs.filter((n) => n.targetScope === 'all'));
      setNotificationsUser(
        allNotifs.filter((n) => n.targetScope === 'user' && n.targetUid === uid)
      );
      setNotificationsAdmin(
        adminFlag ? allNotifs.filter((n) => n.targetScope === 'admins') : []
      );
    });

    return unsub;
  }, [authReady, uid]);

  const notifications = useMemo(() => {
    const map = new Map<string, FamilyNotification>();
    [...notificationsAll, ...notificationsUser, ...(isAdmin ? notificationsAdmin : [])].forEach((n) => {
      map.set(n.id, n);
    });
    return Array.from(map.values()).sort(
      (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
    );
  }, [notificationsAll, notificationsUser, notificationsAdmin, isAdmin]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => (n.createdAt?.toMillis?.() ?? 0) > lastReadNotifAt).length,
    [notifications, lastReadNotifAt]
  );

  // Trigger optional browser push alert for newly arriving notifications
  useEffect(() => {
    if (seenNotifIdsRef.current.size === 0) {
      notifications.forEach((n) => seenNotifIdsRef.current.add(n.id));
      return;
    }
    notifications.forEach((n) => {
      if (!seenNotifIdsRef.current.has(n.id)) {
        seenNotifIdsRef.current.add(n.id);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && n.createdBy !== uid) {
          new Notification(n.title, { body: n.body, icon: '/pwa-192x192.png' });
        }
      }
    });
  }, [notifications, uid]);

  const handleLogin = async (payload: { email: string; password: string }) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await loginLocalAccount(payload);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal masuk ke akun lokal.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (payload: {
    displayName: string;
    email: string;
    password: string;
  }) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await registerLocalAccount(payload);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal mendaftarkan akun baru.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    logoutLocalAccount();
    setMembers([]);
    setRequests([]);
    setAlbums([]);
    setPhotos([]);
    setEvents([]);
    setNotificationsAll([]);
    setNotificationsAdmin([]);
    setNotificationsUser([]);
  };

  const pushNotification = useCallback(
    async (
      title: string,
      body: string,
      type: FamilyNotification['type'],
      targetScope: FamilyNotification['targetScope'],
      relatedTab: TabKey,
      targetUid = ''
    ) => {
      if (!uid) return;
      const id = sanitizeId('notif');
      mutateLocalDb((draft) => {
        draft.notifications[id] = {
          id,
          title: clip(title, FIELD_LIMITS.notificationTitle),
          body: clip(body, FIELD_LIMITS.notificationBody),
          type,
          targetScope,
          targetUid: targetScope === 'user' ? targetUid : '',
          relatedTab,
          createdBy: uid,
          createdAt: createTimestamp(),
        };
      });
    },
    [uid]
  );

  const handleSeedDemo = async () => {
    if (!uid || !isAdmin) return;
    setSeeding(true);
    try {
      await seedFamilyDemoData(uid, userProfile?.displayName || user?.displayName || 'Pengurus');
    } finally {
      setSeeding(false);
    }
  };

  const handleUpdateMember = async (id: string, patch: Partial<FamilyMember>) => {
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      const existing = draft.familyMembers[id];
      if (!existing) return;
      draft.familyMembers[id] = {
        ...existing,
        ...patch,
        updatedAt: now,
      };

      // Keep spouseId strictly bidirectional when admin updates spouse link
      if (isAdmin && patch.spouseId !== undefined && patch.spouseId !== existing.spouseId) {
        if (existing.spouseId && draft.familyMembers[existing.spouseId]) {
          draft.familyMembers[existing.spouseId] = {
            ...draft.familyMembers[existing.spouseId],
            spouseId: '',
            updatedAt: now,
          };
        }
        if (patch.spouseId && draft.familyMembers[patch.spouseId]) {
          const newSpouse = draft.familyMembers[patch.spouseId];
          if (
            newSpouse.spouseId &&
            newSpouse.spouseId !== id &&
            draft.familyMembers[newSpouse.spouseId]
          ) {
            draft.familyMembers[newSpouse.spouseId] = {
              ...draft.familyMembers[newSpouse.spouseId],
              spouseId: '',
              updatedAt: now,
            };
          }
          draft.familyMembers[patch.spouseId] = {
            ...draft.familyMembers[patch.spouseId],
            spouseId: id,
            updatedAt: now,
          };
        }
      }
    });
  };

  const handleDeleteMember = async (id: string) => {
    if (!isAdmin) return;
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      const target = draft.familyMembers[id];
      delete draft.familyMembers[id];

      // Clear dangling spouseId & parentId references
      Object.values(draft.familyMembers).forEach((m) => {
        let changed = false;
        const next = { ...m };
        if (next.spouseId === id) {
          next.spouseId = '';
          changed = true;
        }
        if (next.parentId === id) {
          next.parentId = '';
          changed = true;
        }
        if (changed) {
          next.updatedAt = now;
          draft.familyMembers[m.id] = next;
        }
      });

      if (target?.linkedUid && draft.users[target.linkedUid]) {
        draft.users[target.linkedUid] = {
          ...draft.users[target.linkedUid],
          memberId: '',
          updatedAt: now,
        };
      }
    });
  };

  const collectGenerationShiftIds = useCallback(
    (targetId: string): Map<string, number> => {
      const byId = new Map(members.map((m) => [m.id, m]));
      const childrenByParent = new Map<string, FamilyMember[]>();
      members.forEach((m) => {
        if (m.parentId) {
          const list = childrenByParent.get(m.parentId) || [];
          list.push(m);
          childrenByParent.set(m.parentId, list);
        }
      });

      const updates = new Map<string, number>();
      const target = byId.get(targetId);
      if (!target || target.generation !== 1) return updates;

      const queue: string[] = [targetId];
      const visited = new Set<string>();
      while (queue.length > 0) {
        const currentId = queue.shift()!;
        if (visited.has(currentId)) continue;
        visited.add(currentId);
        const node = byId.get(currentId);
        if (!node) continue;

        const nextGen = Math.min(12, node.generation + 1);
        if (nextGen !== node.generation) {
          updates.set(node.id, nextGen);
        }

        // Shift spouse at the same level
        if (node.spouseId && !visited.has(node.spouseId)) {
          const spouse = byId.get(node.spouseId);
          if (spouse && spouse.generation === node.generation) {
            queue.push(spouse.id);
          }
        }

        // Shift all children
        const kids = childrenByParent.get(node.id) || [];
        kids.forEach((kid) => {
          if (!visited.has(kid.id)) queue.push(kid.id);
        });
      }
      return updates;
    },
    [members]
  );

  const handleDirectCreateMember = async (payload: DirectCreateMemberPayload) => {
    if (!uid || !isAdmin) return;
    const newMemberId = sanitizeId('m');
    const now = createTimestamp();
    const parentId = payload.relationType === 'child' ? payload.parentId || payload.targetMemberId : '';
    const spouseId = payload.relationType === 'spouse' ? payload.targetMemberId : '';

    mutateLocalDb((draft) => {
      draft.familyMembers[newMemberId] = {
        id: newMemberId,
        fullName: payload.fullName,
        nickname: payload.nickname,
        gender: payload.gender,
        generation: payload.generation,
        branch: payload.branch,
        birthDate: payload.birthDate,
        deathDate: payload.isAlive ? '' : payload.deathDate,
        birthPlace: payload.birthPlace,
        city: payload.city,
        occupation: payload.occupation,
        bio: payload.bio,
        photoUrl: '',
        anniversaryDate: payload.anniversaryDate,
        parentId,
        spouseId,
        relationLabel:
          payload.relationType === 'root'
            ? 'Leluhur'
            : payload.relationType === 'spouse'
            ? 'Pasangan'
            : payload.relationType === 'parent'
            ? 'Orang Tua'
            : 'Anak',
        linkedUid: '',
        isAlive: payload.isAlive,
        boardRole: '',
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
      };

      if (payload.relationType === 'spouse' && payload.targetMemberId && draft.familyMembers[payload.targetMemberId]) {
        draft.familyMembers[payload.targetMemberId] = {
          ...draft.familyMembers[payload.targetMemberId],
          spouseId: newMemberId,
          updatedAt: now,
        };
      }

      if (payload.relationType === 'parent' && payload.targetMemberId && draft.familyMembers[payload.targetMemberId]) {
        const shiftUpdates = collectGenerationShiftIds(payload.targetMemberId);
        const targetNextGen = shiftUpdates.get(payload.targetMemberId);
        draft.familyMembers[payload.targetMemberId] = {
          ...draft.familyMembers[payload.targetMemberId],
          parentId: newMemberId,
          ...(targetNextGen !== undefined ? { generation: targetNextGen } : {}),
          updatedAt: now,
        };

        shiftUpdates.forEach((nextGen, mId) => {
          if (mId === payload.targetMemberId || !draft.familyMembers[mId]) return;
          draft.familyMembers[mId] = {
            ...draft.familyMembers[mId],
            generation: nextGen,
            updatedAt: now,
          };
        });
      }
    });

    await pushNotification(
      'Anggota Baru Ditambahkan',
      `${payload.fullName} telah ditambahkan langsung oleh pengurus ke pohon silsilah keluarga.`,
      'approved',
      'all',
      'tree'
    );
  };

  const handleSubmitMemberRequest = async (payload: {
    fullName: string;
    nickname: string;
    gender: Gender;
    generation: number;
    branch: string;
    birthDate: string;
    deathDate: string;
    isAlive: boolean;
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
  }) => {
    if (!uid) return;
    const id = sanitizeId('req');
    const requesterName = clip(userProfile?.displayName || user?.displayName || 'Anggota', FIELD_LIMITS.displayName);
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      draft.memberRequests[id] = {
        id,
        submittedBy: uid,
        submittedByName: requesterName,
        ...payload,
        status: 'pending',
        reviewedBy: '',
        reviewNote: '',
        createdAt: now,
        updatedAt: now,
      };
    });
    await pushNotification(
      'Pengajuan Anggota Baru',
      `${requesterName} mengajukan ${payload.fullName} untuk diverifikasi pengurus.`,
      'request',
      'admins',
      'board'
    );
  };

  const handleReviewRequest = async (req: MemberRequest, decision: 'approved' | 'rejected', note: string) => {
    if (!uid || !isAdmin) return;
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      if (draft.memberRequests[req.id]) {
        draft.memberRequests[req.id] = {
          ...draft.memberRequests[req.id],
          status: decision,
          reviewedBy: uid,
          reviewNote: clip(note, FIELD_LIMITS.reviewNote),
          updatedAt: now,
        };
      }

      if (decision === 'approved') {
        const newMemberId = sanitizeId('m');
        const parentId = req.relationType === 'child' ? req.targetMemberId : '';
        const spouseId = req.relationType === 'spouse' ? req.targetMemberId : '';
        const isAlive = req.isAlive ?? true;
        draft.familyMembers[newMemberId] = {
          id: newMemberId,
          fullName: req.fullName,
          nickname: req.nickname,
          gender: req.gender,
          generation: req.generation,
          branch: req.branch,
          birthDate: req.birthDate,
          deathDate: isAlive ? '' : req.deathDate || '',
          birthPlace: req.birthPlace,
          city: req.city,
          occupation: req.occupation,
          bio: req.bio,
          photoUrl: '',
          anniversaryDate: req.anniversaryDate,
          parentId,
          spouseId,
          relationLabel:
            req.relationType === 'root'
              ? 'Leluhur'
              : req.relationType === 'spouse'
              ? 'Pasangan'
              : req.relationType === 'parent'
              ? 'Orang Tua'
              : 'Anak',
          linkedUid: '',
          isAlive,
          boardRole: '',
          createdBy: uid,
          createdAt: now,
          updatedAt: now,
        };

        if (req.relationType === 'spouse' && req.targetMemberId && draft.familyMembers[req.targetMemberId]) {
          draft.familyMembers[req.targetMemberId] = {
            ...draft.familyMembers[req.targetMemberId],
            spouseId: newMemberId,
            updatedAt: now,
          };
        }

        if (req.relationType === 'parent' && req.targetMemberId && draft.familyMembers[req.targetMemberId]) {
          const shiftUpdates = collectGenerationShiftIds(req.targetMemberId);
          const targetNextGen = shiftUpdates.get(req.targetMemberId);
          draft.familyMembers[req.targetMemberId] = {
            ...draft.familyMembers[req.targetMemberId],
            parentId: newMemberId,
            ...(targetNextGen !== undefined ? { generation: targetNextGen } : {}),
            updatedAt: now,
          };

          shiftUpdates.forEach((nextGen, mId) => {
            if (mId === req.targetMemberId || !draft.familyMembers[mId]) return;
            draft.familyMembers[mId] = {
              ...draft.familyMembers[mId],
              generation: nextGen,
              updatedAt: now,
            };
          });
        }
      }
    });

    await pushNotification(
      decision === 'approved' ? 'Pengajuan Anggota Disetujui' : 'Pengajuan Anggota Ditolak',
      decision === 'approved'
        ? `${req.fullName} telah resmi ditambahkan ke pohon silsilah keluarga.`
        : `Pengajuan untuk ${req.fullName} ditolak. ${note || 'Hubungi pengurus untuk info lanjut.'}`,
      decision,
      'user',
      decision === 'approved' ? 'tree' : 'board',
      req.submittedBy
    );
  };

  const handleResetMemberLogin = async (member: FamilyMember, revokeAdmin = false) => {
    if (!uid || !isAdmin || !member.linkedUid) return;
    const oldUid = member.linkedUid;
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      if (draft.familyMembers[member.id]) {
        draft.familyMembers[member.id] = {
          ...draft.familyMembers[member.id],
          linkedUid: '',
          updatedAt: now,
        };
      }
      if (draft.users[oldUid]) {
        draft.users[oldUid] = {
          ...draft.users[oldUid],
          memberId: '',
          updatedAt: now,
        };
      }
      if (revokeAdmin) {
        delete draft.admins[oldUid];
      }
    });

    await pushNotification(
      'Reset Login Anggota',
      `Tautan login lama untuk ${member.fullName} telah dilepas oleh pengurus${revokeAdmin ? ' beserta pencabutan akses pengurus' : ''}.`,
      'announcement',
      'admins',
      'board'
    );
  };

  const handleRelinkMemberLogin = async (memberId: string, newUid: string) => {
    if (!uid || !isAdmin || !newUid) return;
    const targetMember = members.find((m) => m.id === memberId);
    const oldUid = targetMember?.linkedUid || '';
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      if (oldUid && oldUid !== newUid && draft.users[oldUid]) {
        draft.users[oldUid] = {
          ...draft.users[oldUid],
          memberId: '',
          updatedAt: now,
        };
      }
      if (draft.familyMembers[memberId]) {
        draft.familyMembers[memberId] = {
          ...draft.familyMembers[memberId],
          linkedUid: newUid,
          updatedAt: now,
        };
      }
      if (draft.users[newUid]) {
        draft.users[newUid] = {
          ...draft.users[newUid],
          memberId,
          updatedAt: now,
        };
      }
    });

    if (targetMember) {
      await pushNotification(
        'Tautan Login Diperbarui',
        `Profil ${targetMember.fullName} telah ditautkan ke akun baru.`,
        'announcement',
        'admins',
        'board'
      );
    }
  };

  const handleLookupMemberEmail = async (targetUid: string): Promise<string> => {
    if (!isAdmin || !targetUid) return 'Tidak tersedia';
    const data = readLocalDb().userPrivateContacts[targetUid];
    if (data) {
      return data.email || 'Email belum diisi pada profil anggota';
    }
    return 'Data kontak privat belum tersedia untuk akun ini';
  };

  const handleSaveProfile = async (
    profilePatch: Pick<UserProfile, 'displayName' | 'nickname' | 'photoUrl' | 'memberId' | 'city' | 'occupation' | 'bio'>,
    contactPatch: Pick<UserPrivateContact, 'email' | 'phone' | 'whatsapp' | 'address' | 'emergencyContact'>
  ) => {
    if (!uid) return;
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      const existing = draft.users[uid] || {
        uid,
        displayName: user?.displayName || 'Anggota',
        nickname: '',
        photoUrl: '',
        memberId: '',
        city: '',
        occupation: '',
        bio: '',
        createdAt: now,
      };
      draft.users[uid] = {
        ...existing,
        ...profilePatch,
        updatedAt: now,
      };
      draft.userPrivateContacts[uid] = {
        uid,
        ...contactPatch,
        email: contactPatch.email || clip(user?.email || '', FIELD_LIMITS.email),
        updatedAt: now,
      };
    });
  };

  const handleCreateAlbum = async (payload: {
    title: string;
    description: string;
    coverUrl: string;
    year: number;
  }) => {
    if (!uid) return;
    const id = sanitizeId('alb');
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      draft.albums[id] = {
        id,
        ...payload,
        visibility: 'family',
        createdBy: uid,
        createdByName: clip(userProfile?.displayName || user?.displayName || 'Anggota', FIELD_LIMITS.displayName),
        createdAt: now,
        updatedAt: now,
      };
    });
  };

  const handleAddPhoto = async (payload: {
    albumId: string;
    title: string;
    caption: string;
    imageUrl: string;
    takenDate: string;
  }) => {
    if (!uid) return;
    const id = sanitizeId('ph');
    const uploader = clip(userProfile?.displayName || user?.displayName || 'Anggota', FIELD_LIMITS.displayName);
    mutateLocalDb((draft) => {
      draft.photos[id] = {
        id,
        ...payload,
        visibility: 'family',
        uploaderId: uid,
        uploaderName: uploader,
        createdAt: createTimestamp(),
      };
    });
    await pushNotification(
      'Foto Kenangan Baru',
      `${uploader} mengunggah foto "${payload.title}" ke galeri keluarga.`,
      'photo',
      'all',
      'gallery'
    );
  };

  const handleDeletePhoto = async (id: string) => {
    mutateLocalDb((draft) => {
      delete draft.photos[id];
    });
  };

  const handleCreateEvent = async (payload: {
    title: string;
    category: EventCategory;
    date: string;
    time: string;
    location: string;
    description: string;
    organizerName: string;
  }) => {
    if (!uid) return;
    const id = sanitizeId('ev');
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      draft.events[id] = {
        id,
        ...payload,
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
      };
    });
    await pushNotification(
      `Acara Baru: ${payload.title}`,
      `Dijadwalkan pada ${payload.date}${payload.location ? ` di ${payload.location}` : ''}.`,
      'event',
      'all',
      'calendar'
    );
  };

  const handleDeleteEvent = async (id: string) => {
    mutateLocalDb((draft) => {
      delete draft.events[id];
      Object.keys(draft.eventRsvps).forEach((k) => {
        if (k.startsWith(`${id}__`)) delete draft.eventRsvps[k];
      });
    });
  };

  const handleSaveContact = async (
    payload: Omit<BoardContact, 'id' | 'visibility' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!uid || !isAdmin) return;
    const id = sanitizeId('bc');
    const now = createTimestamp();
    mutateLocalDb((draft) => {
      draft.boardContacts[id] = {
        id,
        ...payload,
        visibility: 'family',
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
      };
    });
  };

  const handleDeleteContact = async (id: string) => {
    mutateLocalDb((draft) => {
      delete draft.boardContacts[id];
    });
  };

  const handleUpdateSecuritySettings = async (payload: {
    familyName: string;
    originCity: string;
    securityQuestion: string;
    chatKeyHint: string;
    newVerificationCode?: string;
  }) => {
    if (!uid || !isAdmin) return;
    const nextHash = payload.newVerificationCode
      ? await sha256Hex(payload.newVerificationCode)
      : securitySettings?.codeHash || (await sha256Hex('194508'));
    mutateLocalDb((draft) => {
      draft.settings.security = {
        codeHash: nextHash,
        familyName: payload.familyName,
        originCity: payload.originCity,
        securityQuestion: payload.securityQuestion,
        chatKeyHint: payload.chatKeyHint,
        updatedBy: uid,
        updatedAt: createTimestamp(),
      };
    });
  };

  const handleAppointAdmin = async (targetUid: string, displayName: string, role: BoardRoleCode) => {
    if (!uid || !isAdmin) return;
    mutateLocalDb((draft) => {
      draft.admins[targetUid] = {
        uid: targetUid,
        role,
        displayName: clip(displayName, FIELD_LIMITS.displayName),
        appointedBy: uid,
        createdAt: createTimestamp(),
      };
    });
  };

  const handleMarkAllRead = () => {
    const nowMs = Date.now();
    setLastReadNotifAt(nowMs);
    try {
      localStorage.setItem(NOTIF_READ_KEY, String(nowMs));
    } catch {
      // ignore
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F5F0] text-sm text-[#526058]">
        Menyiapkan aplikasi Sanak...
      </div>
    );
  }

  if (!user) {
    return (
      <ErrorBoundary>
        <AuthGate
          onLogin={handleLogin}
          onRegister={handleRegister}
          loading={authLoading}
          error={authError}
          onClearError={() => setAuthError(null)}
        />
        <OfflineIndicator />
      </ErrorBoundary>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'tree', label: 'Pohon', icon: <Trees className="h-[19px] w-[19px]" /> },
    { key: 'members', label: 'Anggota', icon: <Users className="h-[19px] w-[19px]" /> },
    { key: 'gallery', label: 'Galeri', icon: <ImageIcon className="h-[19px] w-[19px]" /> },
    { key: 'calendar', label: 'Acara', icon: <CalendarDays className="h-[19px] w-[19px]" /> },
    { key: 'chat', label: 'Obrolan', icon: <MessageSquareLock className="h-[19px] w-[19px]" /> },
  ];

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F6F5F0] text-[#17211C] flex flex-col">
        {/* Desktop 3-zone top bar / Mobile compact header */}
        <header className="sticky top-0 z-30 border-b border-[#E2DED4] bg-[#F6F5F0]/92 backdrop-blur-md">
          <div className="mx-auto flex h-14 md:h-16 max-w-7xl items-center justify-between gap-4 md:gap-8 px-4 sm:px-6 lg:px-8">
            {/* Zone 1: Brand wordmark */}
            <button
              type="button"
              onClick={() => setActiveTab('tree')}
              className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#1B4332] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sanak
            </button>

            {/* Zone 2: Primary navigation (Desktop) */}
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#526058]">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === item.key
                      ? 'border-[#1B4332] text-[#17211C]'
                      : 'border-transparent hover:text-[#17211C]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setActiveTab('board')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  activeTab === 'board'
                    ? 'border-[#1B4332] text-[#17211C]'
                    : 'border-transparent hover:text-[#17211C]'
                }`}
              >
                {pendingCount > 0 ? `Pengurus (${pendingCount})` : 'Pengurus'}
              </button>
            </nav>

            {/* Zone 3: Single primary action cluster */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('board')}
                className={`md:hidden flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2DED4] bg-white cursor-pointer ${
                  activeTab === 'board' ? 'text-[#1B4332] border-[#1B4332]' : 'text-[#526058]'
                }`}
                aria-label="Pengurus dan persetujuan"
              >
                <ShieldCheck className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2DED4] bg-white text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
                aria-label="Buka notifikasi"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#8E6429] px-1 text-[10px] font-semibold text-white tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3 py-1.5 text-xs font-medium text-[#526058] hover:text-[#17211C] cursor-pointer whitespace-nowrap shrink-0"
                title="Keluar akun"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </header>

        {/* Secondary workspace utility bar (Quick search + PWA Install) */}
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#526058]" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && globalSearch.trim() && activeTab !== 'tree' && activeTab !== 'members') {
                    setActiveTab('members');
                  }
                }}
                placeholder="Cari cepat anggota keluarga..."
                className="w-full min-h-[40px] rounded-lg border border-[#E2DED4] bg-white pl-9 pr-3 text-xs sm:text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-3 text-xs text-[#526058]">
              <PWAInstallButton compact />
              <span className="hidden sm:inline truncate max-w-[200px]">
                {userProfile?.displayName || user.displayName}
                {isAdmin ? ' · Pengurus' : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Main Workspace */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-24 md:pb-10">
          {activeTab === 'tree' && (
            <TreeCanvas
              members={members}
              familyName={securitySettings?.familyName || 'Silsilah Keluarga'}
              selectedMemberId={selectedMember?.id || null}
              onSelectMember={(m) => setSelectedMember(m)}
              onClearSelection={() => setSelectedMember(null)}
              onOpenRequestModal={(target, defaultRelation) => {
                setRequestTarget(target || null);
                setRequestDefaultRelation(
                  defaultRelation || (members.length === 0 ? 'root' : 'child')
                );
                setRequestModalOpen(true);
              }}
              isAdmin={isAdmin}
              onSeedDemo={handleSeedDemo}
              seeding={seeding}
              searchQuery={globalSearch}
            />
          )}

          {activeTab === 'members' && (
            <DirectoryView
              members={members}
              userProfile={userProfile}
              privateContact={privateContact}
              globalSearch={globalSearch}
              isAdmin={isAdmin}
              onSelectMember={(m) => setSelectedMember(m)}
              onOpenRequestModal={() => {
                setRequestTarget(null);
                setRequestDefaultRelation(members.length === 0 ? 'root' : 'child');
                setRequestModalOpen(true);
              }}
              onSaveProfile={handleSaveProfile}
            />
          )}

          {activeTab === 'gallery' && (
            <GalleryView
              albums={albums}
              photos={photos}
              currentUid={user.uid}
              isAdmin={isAdmin}
              onCreateAlbum={handleCreateAlbum}
              onAddPhoto={handleAddPhoto}
              onDeletePhoto={handleDeletePhoto}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView
              events={events}
              members={members}
              currentUid={user.uid}
              currentUserName={userProfile?.displayName || user.displayName || 'Anggota'}
              isAdmin={isAdmin}
              onCreateEvent={handleCreateEvent}
              onDeleteEvent={handleDeleteEvent}
              onSendWish={(prefill) => {
                setChatPrefill(prefill);
                setActiveTab('chat');
              }}
            />
          )}

          {activeTab === 'chat' && (
            <ChatView
              currentUid={user.uid}
              currentUserName={userProfile?.displayName || user.displayName || 'Anggota'}
              isAdmin={isAdmin}
              securitySettings={securitySettings}
              prefillMessage={chatPrefill}
              onClearPrefill={() => setChatPrefill('')}
            />
          )}

          {activeTab === 'board' && (
            <BoardAdminView
              contacts={boardContacts}
              requests={requests}
              members={members}
              users={allUsers}
              securitySettings={securitySettings}
              isAdmin={isAdmin}
              onSaveContact={handleSaveContact}
              onDeleteContact={handleDeleteContact}
              onReviewRequest={handleReviewRequest}
              onUpdateSecuritySettings={handleUpdateSecuritySettings}
              onAppointAdmin={handleAppointAdmin}
              onOpenAddMember={() => {
                setRequestTarget(null);
                setRequestDefaultRelation(members.length === 0 ? 'root' : 'child');
                setRequestModalOpen(true);
              }}
              onResetMemberLogin={handleResetMemberLogin}
              onRelinkMemberLogin={handleRelinkMemberLogin}
              onLookupMemberEmail={handleLookupMemberEmail}
              onAnnounceUpdate={async (title, body) => {
                await pushNotification(title, body, 'announcement', 'all', 'board');
              }}
              onSeedDemo={handleSeedDemo}
              seeding={seeding}
            />
          )}
        </main>

        {/* Mobile Bottom Thumb-Zone Tab Bar (5 evenly distributed destinations) */}
        <nav
          aria-label="Navigasi utama"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E2DED4] bg-white/95 backdrop-blur-md pb-safe"
        >
          <div className="grid grid-cols-5 h-16 items-center">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`flex flex-col items-center justify-center min-h-[44px] gap-1 transition-colors cursor-pointer ${
                    active ? 'text-[#1B4332]' : 'text-[#526058]'
                  }`}
                >
                  {item.icon}
                  <span className={`text-[10px] tracking-tight ${active ? 'font-semibold' : 'font-medium'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Overlays */}
        <MemberDrawer
          member={selectedMember}
          allMembers={members}
          allUsers={allUsers}
          currentUid={user.uid}
          isAdmin={isAdmin}
          onClose={() => setSelectedMember(null)}
          onSelectMember={(m) => setSelectedMember(m)}
          onUpdateMember={handleUpdateMember}
          onDeleteMember={handleDeleteMember}
          onRequestRelative={(target, defaultRelation = 'child') => {
            setSelectedMember(null);
            setRequestTarget(target);
            setRequestDefaultRelation(defaultRelation);
            setRequestModalOpen(true);
          }}
          onResetMemberLogin={(m) => handleResetMemberLogin(m, false)}
        />

        <RequestMemberModal
          open={requestModalOpen}
          onClose={() => setRequestModalOpen(false)}
          members={members}
          initialTarget={requestTarget}
          initialRelationType={requestDefaultRelation}
          isAdmin={isAdmin}
          securitySettings={securitySettings}
          onDirectCreate={handleDirectCreateMember}
          onSubmit={handleSubmitMemberRequest}
        />

        <NotificationDrawer
          open={notifOpen}
          onClose={() => setNotifOpen(false)}
          notifications={notifications}
          lastReadAt={lastReadNotifAt}
          onMarkAllRead={handleMarkAllRead}
          onNavigate={(tab) => setActiveTab(tab)}
        />

        <OfflineIndicator />
      </div>
    </ErrorBoundary>
  );
}
