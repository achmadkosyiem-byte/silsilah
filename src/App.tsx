import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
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
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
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
  const [user, setUser] = useState<User | null>(null);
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

  // Live Firestore states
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

  // 1. Test connection + Auth subscription
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u && u.emailVerified) {
        const isBoot = u.email === BOOTSTRAP_ADMIN_EMAIL;
        if (isBoot) {
          setIsAdmin(true);
        } else {
          try {
            const adminDoc = await getDoc(doc(db, 'admins', u.uid));
            setIsAdmin(adminDoc.exists());
          } catch {
            setIsAdmin(false);
          }
        }
        // Ensure user profile doc exists
        const profileRef = doc(db, 'users', u.uid);
        try {
          const snap = await getDoc(profileRef);
          if (!snap.exists()) {
            await setDoc(profileRef, {
              uid: u.uid,
              displayName: clip(u.displayName || 'Anggota Keluarga', FIELD_LIMITS.displayName),
              nickname: '',
              photoUrl: clip(u.photoURL || '', FIELD_LIMITS.photoUrl),
              memberId: '',
              city: '',
              occupation: '',
              bio: '',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          console.error('Gagal menginisialisasi profil pengguna:', err);
        }
      } else {
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // 2. Real-time data listeners (gated strictly on verified authenticated user)
  const uid = user?.emailVerified ? user.uid : undefined;

  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) setUserProfile(snap.data() as UserProfile);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid, 'private', 'contact'),
        (snap) => {
          if (snap.exists()) setPrivateContact(snap.data() as UserPrivateContact);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/private/contact`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'security'),
        (snap) => {
          if (snap.exists()) setSecuritySettings(snap.data() as SecuritySettings);
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'settings/security')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'familyMembers'), where('gender', 'in', ['L', 'P']), limit(500)),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as FamilyMember);
          setMembers(list);
          setSelectedMember((prev) => (prev ? list.find((m) => m.id === prev.id) || null : null));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'familyMembers')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'boardContacts'), where('visibility', '==', 'family'), limit(40)),
        (snap) => setBoardContacts(snap.docs.map((d) => d.data() as BoardContact)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'boardContacts')
      )
    );

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(100)),
          (snap) => setAllUsers(snap.docs.map((d) => d.data() as UserProfile)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        )
      );
    }

    unsubs.push(
      onSnapshot(
        query(collection(db, 'albums'), where('visibility', '==', 'family'), limit(50)),
        (snap) => setAlbums(snap.docs.map((d) => d.data() as PhotoAlbum)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'albums')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'photos'), where('visibility', '==', 'family'), limit(100)),
        (snap) => setPhotos(snap.docs.map((d) => d.data() as GalleryPhoto)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'photos')
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'events'),
          where('category', 'in', ['arisan', 'reuni', 'rapat', 'syukuran', 'lainnya']),
          limit(80)
        ),
        (snap) => setEvents(snap.docs.map((d) => d.data() as FamilyEvent)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'events')
      )
    );

    // Scoped memberRequests query matching Firestore list rule
    const reqQuery = isAdmin
      ? query(collection(db, 'memberRequests'), limit(60))
      : query(collection(db, 'memberRequests'), where('submittedBy', '==', uid), limit(30));

    unsubs.push(
      onSnapshot(
        reqQuery,
        (snap) => setRequests(snap.docs.map((d) => d.data() as MemberRequest)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'memberRequests')
      )
    );

    // Scoped real-time notifications queries matching rules
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('targetScope', '==', 'all'), limit(40)),
        (snap) => setNotificationsAll(snap.docs.map((d) => d.data() as FamilyNotification)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('targetScope', '==', 'user'),
          where('targetUid', '==', uid),
          limit(20)
        ),
        (snap) => setNotificationsUser(snap.docs.map((d) => d.data() as FamilyNotification)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'notifications'), where('targetScope', '==', 'admins'), limit(30)),
          (snap) => setNotificationsAdmin(snap.docs.map((d) => d.data() as FamilyNotification)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, isAdmin]);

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

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error && err.message.includes('popup-closed')
          ? 'Jendela masuk ditutup sebelum selesai.'
          : 'Gagal masuk dengan Google. Pastikan pop-up browser diizinkan.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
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
      try {
        await setDoc(doc(db, 'notifications', id), {
          id,
          title: clip(title, FIELD_LIMITS.notificationTitle),
          body: clip(body, FIELD_LIMITS.notificationBody),
          type,
          targetScope,
          targetUid: targetScope === 'user' ? targetUid : '',
          relatedTab,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
      }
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
    try {
      const existing = members.find((m) => m.id === id);
      const batch = writeBatch(db);
      batch.update(doc(db, 'familyMembers', id), {
        ...patch,
        updatedAt: serverTimestamp(),
      });

      // Keep spouseId strictly bidirectional when admin updates spouse link
      if (isAdmin && patch.spouseId !== undefined && existing && patch.spouseId !== existing.spouseId) {
        if (existing.spouseId && members.some((m) => m.id === existing.spouseId)) {
          batch.update(doc(db, 'familyMembers', existing.spouseId), {
            spouseId: '',
            updatedAt: serverTimestamp(),
          });
        }
        if (patch.spouseId && members.some((m) => m.id === patch.spouseId)) {
          const newSpouse = members.find((m) => m.id === patch.spouseId)!;
          if (newSpouse.spouseId && newSpouse.spouseId !== id && members.some((m) => m.id === newSpouse.spouseId)) {
            batch.update(doc(db, 'familyMembers', newSpouse.spouseId), {
              spouseId: '',
              updatedAt: serverTimestamp(),
            });
          }
          batch.update(doc(db, 'familyMembers', patch.spouseId), {
            spouseId: id,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `familyMembers/${id}`);
    }
  };

  const handleDeleteMember = async (id: string) => {
    if (!isAdmin) return;
    try {
      const target = members.find((m) => m.id === id);
      const batch = writeBatch(db);
      batch.delete(doc(db, 'familyMembers', id));

      // Clear dangling spouseId on partner(s)
      members.forEach((m) => {
        if (m.id === id) return;
        const fix: Record<string, unknown> = {};
        if (m.spouseId === id) fix.spouseId = '';
        if (m.parentId === id) fix.parentId = '';
        if (Object.keys(fix).length > 0) {
          fix.updatedAt = serverTimestamp();
          batch.update(doc(db, 'familyMembers', m.id), fix);
        }
      });

      // Clear linked memberId on user profile if present
      if (target?.linkedUid && allUsers.some((u) => u.uid === target.linkedUid)) {
        batch.update(doc(db, 'users', target.linkedUid), {
          memberId: '',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `familyMembers/${id}`);
    }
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
    try {
      const batch = writeBatch(db);
      const newRef = doc(db, 'familyMembers', newMemberId);
      const parentId = payload.relationType === 'child' ? payload.parentId || payload.targetMemberId : '';
      const spouseId = payload.relationType === 'spouse' ? payload.targetMemberId : '';

      batch.set(newRef, {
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
            ? 'Menantu / Pasangan'
            : payload.relationType === 'parent'
            ? 'Orang Tua'
            : 'Anak',
        linkedUid: '',
        isAlive: payload.isAlive,
        boardRole: '',
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (payload.relationType === 'spouse' && payload.targetMemberId) {
        batch.update(doc(db, 'familyMembers', payload.targetMemberId), {
          spouseId: newMemberId,
          updatedAt: serverTimestamp(),
        });
      }

      if (payload.relationType === 'parent' && payload.targetMemberId) {
        const shiftUpdates = collectGenerationShiftIds(payload.targetMemberId);
        const targetNextGen = shiftUpdates.get(payload.targetMemberId);
        const targetPatch: Record<string, unknown> = {
          parentId: newMemberId,
          updatedAt: serverTimestamp(),
        };
        if (targetNextGen !== undefined) {
          targetPatch.generation = targetNextGen;
        }
        batch.update(doc(db, 'familyMembers', payload.targetMemberId), targetPatch);

        shiftUpdates.forEach((nextGen, mId) => {
          if (mId === payload.targetMemberId) return;
          batch.update(doc(db, 'familyMembers', mId), {
            generation: nextGen,
            updatedAt: serverTimestamp(),
          });
        });
      }

      await batch.commit();

      await pushNotification(
        'Anggota Baru Ditambahkan',
        `${payload.fullName} telah ditambahkan langsung oleh pengurus ke pohon silsilah keluarga.`,
        'approved',
        'all',
        'tree'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `familyMembers/${newMemberId}`);
    }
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
    try {
      await setDoc(doc(db, 'memberRequests', id), {
        id,
        submittedBy: uid,
        submittedByName: requesterName,
        ...payload,
        status: 'pending',
        reviewedBy: '',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await pushNotification(
        'Pengajuan Anggota Baru',
        `${requesterName} mengajukan ${payload.fullName} untuk diverifikasi pengurus.`,
        'request',
        'admins',
        'board'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `memberRequests/${id}`);
    }
  };

  const handleReviewRequest = async (req: MemberRequest, decision: 'approved' | 'rejected', note: string) => {
    if (!uid || !isAdmin) return;
    try {
      const batch = writeBatch(db);
      const reqRef = doc(db, 'memberRequests', req.id);
      batch.update(reqRef, {
        status: decision,
        reviewedBy: uid,
        reviewNote: clip(note, FIELD_LIMITS.reviewNote),
        updatedAt: serverTimestamp(),
      });

      if (decision === 'approved') {
        const newMemberId = sanitizeId('m');
        const newRef = doc(db, 'familyMembers', newMemberId);
        const parentId = req.relationType === 'child' ? req.targetMemberId : '';
        const spouseId = req.relationType === 'spouse' ? req.targetMemberId : '';
        const isAlive = req.isAlive ?? true;
        batch.set(newRef, {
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
              ? 'Menantu / Pasangan'
              : req.relationType === 'parent'
              ? 'Orang Tua'
              : 'Anak',
          linkedUid: '',
          isAlive,
          boardRole: '',
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (req.relationType === 'spouse' && req.targetMemberId) {
          batch.update(doc(db, 'familyMembers', req.targetMemberId), {
            spouseId: newMemberId,
            updatedAt: serverTimestamp(),
          });
        }

        if (req.relationType === 'parent' && req.targetMemberId) {
          const shiftUpdates = collectGenerationShiftIds(req.targetMemberId);
          const targetNextGen = shiftUpdates.get(req.targetMemberId);
          const targetPatch: Record<string, unknown> = {
            parentId: newMemberId,
            updatedAt: serverTimestamp(),
          };
          if (targetNextGen !== undefined) {
            targetPatch.generation = targetNextGen;
          }
          batch.update(doc(db, 'familyMembers', req.targetMemberId), targetPatch);

          shiftUpdates.forEach((nextGen, mId) => {
            if (mId === req.targetMemberId) return;
            batch.update(doc(db, 'familyMembers', mId), {
              generation: nextGen,
              updatedAt: serverTimestamp(),
            });
          });
        }
      }

      await batch.commit();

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
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `memberRequests/${req.id}`);
    }
  };

  const handleResetMemberLogin = async (member: FamilyMember, revokeAdmin = false) => {
    if (!uid || !isAdmin || !member.linkedUid) return;
    const oldUid = member.linkedUid;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'familyMembers', member.id), {
        linkedUid: '',
        updatedAt: serverTimestamp(),
      });
      if (allUsers.some((u) => u.uid === oldUid)) {
        batch.update(doc(db, 'users', oldUid), {
          memberId: '',
          updatedAt: serverTimestamp(),
        });
      }
      if (revokeAdmin) {
        batch.delete(doc(db, 'admins', oldUid));
      }
      await batch.commit();

      await pushNotification(
        'Reset Login Anggota',
        `Tautan login lama untuk ${member.fullName} telah dilepas oleh pengurus${revokeAdmin ? ' beserta pencabutan akses pengurus' : ''}.`,
        'announcement',
        'admins',
        'board'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `familyMembers/${member.id}`);
    }
  };

  const handleRelinkMemberLogin = async (memberId: string, newUid: string) => {
    if (!uid || !isAdmin || !newUid) return;
    const targetMember = members.find((m) => m.id === memberId);
    const oldUid = targetMember?.linkedUid || '';
    try {
      const batch = writeBatch(db);
      if (oldUid && oldUid !== newUid && allUsers.some((u) => u.uid === oldUid)) {
        batch.update(doc(db, 'users', oldUid), {
          memberId: '',
          updatedAt: serverTimestamp(),
        });
      }
      batch.update(doc(db, 'familyMembers', memberId), {
        linkedUid: newUid,
        updatedAt: serverTimestamp(),
      });
      if (allUsers.some((u) => u.uid === newUid)) {
        batch.update(doc(db, 'users', newUid), {
          memberId,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      if (targetMember) {
        await pushNotification(
          'Tautan Login Diperbarui',
          `Profil ${targetMember.fullName} telah ditautkan ke akun Google yang baru.`,
          'announcement',
          'admins',
          'board'
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `familyMembers/${memberId}`);
    }
  };

  const handleLookupMemberEmail = async (targetUid: string): Promise<string> => {
    if (!isAdmin || !targetUid) return 'Tidak tersedia';
    try {
      const snap = await getDoc(doc(db, 'users', targetUid, 'private', 'contact'));
      if (snap.exists()) {
        const data = snap.data() as UserPrivateContact;
        return data.email || 'Email belum diisi pada profil anggota';
      }
      return 'Data kontak privat belum tersedia untuk akun ini';
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${targetUid}/private/contact`);
      return 'Gagal memuat email';
    }
  };

  const handleSaveProfile = async (
    profilePatch: Pick<UserProfile, 'displayName' | 'nickname' | 'photoUrl' | 'memberId' | 'city' | 'occupation' | 'bio'>,
    contactPatch: Pick<UserPrivateContact, 'email' | 'phone' | 'whatsapp' | 'address' | 'emergencyContact'>
  ) => {
    if (!uid) return;
    try {
      await updateDoc(doc(db, 'users', uid), {
        ...profilePatch,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'users', uid, 'private', 'contact'), {
        uid,
        ...contactPatch,
        email: contactPatch.email || clip(user?.email || '', FIELD_LIMITS.email),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  const handleCreateAlbum = async (payload: {
    title: string;
    description: string;
    coverUrl: string;
    year: number;
  }) => {
    if (!uid) return;
    const id = sanitizeId('alb');
    try {
      await setDoc(doc(db, 'albums', id), {
        id,
        ...payload,
        visibility: 'family',
        createdBy: uid,
        createdByName: clip(userProfile?.displayName || user?.displayName || 'Anggota', FIELD_LIMITS.displayName),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `albums/${id}`);
    }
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
    try {
      await setDoc(doc(db, 'photos', id), {
        id,
        ...payload,
        visibility: 'family',
        uploaderId: uid,
        uploaderName: uploader,
        createdAt: serverTimestamp(),
      });
      await pushNotification(
        'Foto Kenangan Baru',
        `${uploader} mengunggah foto "${payload.title}" ke galeri keluarga.`,
        'photo',
        'all',
        'gallery'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `photos/${id}`);
    }
  };

  const handleDeletePhoto = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'photos', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `photos/${id}`);
    }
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
    try {
      await setDoc(doc(db, 'events', id), {
        id,
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await pushNotification(
        `Acara Baru: ${payload.title}`,
        `Dijadwalkan pada ${payload.date}${payload.location ? ` di ${payload.location}` : ''}.`,
        'event',
        'all',
        'calendar'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `events/${id}`);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'events', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `events/${id}`);
    }
  };

  const handleSaveContact = async (
    payload: Omit<BoardContact, 'id' | 'visibility' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!uid || !isAdmin) return;
    const id = sanitizeId('bc');
    try {
      await setDoc(doc(db, 'boardContacts', id), {
        id,
        ...payload,
        visibility: 'family',
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `boardContacts/${id}`);
    }
  };

  const handleDeleteContact = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'boardContacts', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `boardContacts/${id}`);
    }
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
    try {
      await setDoc(doc(db, 'settings', 'security'), {
        codeHash: nextHash,
        familyName: payload.familyName,
        originCity: payload.originCity,
        securityQuestion: payload.securityQuestion,
        chatKeyHint: payload.chatKeyHint,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/security');
    }
  };

  const handleAppointAdmin = async (targetUid: string, displayName: string, role: BoardRoleCode) => {
    if (!uid || !isAdmin) return;
    try {
      await setDoc(doc(db, 'admins', targetUid), {
        uid: targetUid,
        role,
        displayName: clip(displayName, FIELD_LIMITS.displayName),
        appointedBy: uid,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${targetUid}`);
    }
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

  if (!user || !user.emailVerified) {
    return (
      <ErrorBoundary>
        <AuthGate
          onSignIn={handleSignIn}
          loading={authLoading}
          error={
            user && !user.emailVerified
              ? 'Email akun Anda belum terverifikasi. Gunakan akun Google terverifikasi.'
              : authError
          }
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
