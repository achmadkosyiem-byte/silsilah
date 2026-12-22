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
  AppRoleCode,
  BoardContact,
  BoardRoleCode,
  ChatChannel,
  ChatMessage,
  EventCategory,
  EventRsvp,
  FamilyEvent,
  FamilyMember,
  FamilyNotification,
  GalleryPhoto,
  Gender,
  LocalAuthUser,
  MemberRequest,
  PhotoAlbum,
  RelationType,
  RoleDefinition,
  RsvpStatus,
  SecuritySettings,
  TabKey,
  UserPrivateContact,
  UserProfile,
} from './types';
import {
  addPhotoApi,
  clearSessionToken,
  createAlbumApi,
  createBoardContactApi,
  createEventApi,
  createMemberApi,
  deleteBoardContactApi,
  deleteChatMessageApi,
  deleteEventApi,
  deleteMemberApi,
  deletePhotoApi,
  fetchDataVersion,
  fetchServerState,
  fetchUserPrivateContact,
  getRoleLabel,
  loginAccount,
  logoutAccount,
  pushNotificationApi,
  registerAccount,
  relinkMemberLoginApi,
  resetMemberLoginApi,
  resetUserPassword,
  reviewMemberRequestApi,
  saveEventRsvpApi,
  saveOwnProfile,
  sendChatMessageApi,
  setUnauthorizedHandler,
  submitMemberRequestApi,
  updateMemberApi,
  updateSecuritySettingsApi,
  updateUserRole,
} from './lib/apiClient';
import { seedFamilyDemoData } from './lib/seedData';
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
  const [user, setUser] = useState<LocalAuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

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

  // Server SQLite synchronized states
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [privateContact, setPrivateContact] = useState<UserPrivateContact | null>(null);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [requests, setRequests] = useState<MemberRequest[]>([]);
  const [boardContacts, setBoardContacts] = useState<BoardContact[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [events, setEvents] = useState<FamilyEvent[]>([]);
  const [eventRsvps, setEventRsvps] = useState<EventRsvp[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [notifications, setNotifications] = useState<FamilyNotification[]>([]);
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings | null>(null);

  const dataVersionRef = useRef<number>(-1);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());

  const uid = user?.uid;
  const currentRoleCode: AppRoleCode = user?.role ?? userProfile?.role ?? 'anggota';
  const currentRoleLevel = user?.roleLevel ?? userProfile?.roleLevel ?? 10;
  // Koordinator (50), Pengurus Inti (80), dan Super Admin (100) dapat mengakses kontrol pengurus
  const isAdmin = currentRoleLevel >= 50;

  const clearWorkspaceState = useCallback(() => {
    setUser(null);
    setRoles([]);
    setUserProfile(null);
    setPrivateContact(null);
    setMembers([]);
    setSelectedMember(null);
    setRequests([]);
    setBoardContacts([]);
    setAllUsers([]);
    setAlbums([]);
    setPhotos([]);
    setEvents([]);
    setEventRsvps([]);
    setChatMessages([]);
    setNotifications([]);
    setSecuritySettings(null);
    dataVersionRef.current = -1;
    seenNotifIdsRef.current.clear();
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const snap = await fetchServerState();
      dataVersionRef.current = snap.version;
      setUser(snap.user);
      setRoles(snap.roles);
      setUserProfile(snap.userProfile);
      setPrivateContact(snap.privateContact);
      setSecuritySettings(snap.securitySettings);
      setMembers(snap.members);
      setSelectedMember((prev) =>
        prev ? snap.members.find((m) => m.id === prev.id) || null : null
      );
      setBoardContacts(snap.boardContacts);
      setAllUsers(snap.users);
      setAlbums(snap.albums);
      setPhotos(snap.photos);
      setEvents(snap.events);
      setEventRsvps(snap.eventRsvps);
      setChatMessages(snap.chatMessages);
      setRequests(snap.requests);
      const sortedNotifs = [...snap.notifications].sort(
        (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      setNotifications(sortedNotifs);
    } catch {
      // Unauthorized errors are handled globally via setUnauthorizedHandler
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearWorkspaceState();
      setAuthError('Sesi Anda telah berakhir. Silakan masuk kembali.');
    });
    return () => setUnauthorizedHandler(null);
  }, [clearWorkspaceState]);

  // Initial hydrate & lightweight polling when tab is visible
  useEffect(() => {
    if (!uid) return;
    refreshState();

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      fetchDataVersion()
        .then((nextVer) => {
          if (nextVer !== dataVersionRef.current) {
            refreshState();
          }
        })
        .catch(() => {
          // ignore transient poll failures
        });
    }, 10000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchDataVersion()
          .then((nextVer) => {
            if (nextVer !== dataVersionRef.current) refreshState();
          })
          .catch(() => {
            // ignore
          });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [uid, refreshState]);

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
      const loggedIn = await loginAccount(payload);
      setUser(loggedIn);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal masuk ke akun.');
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
      const created = await registerAccount(payload);
      setUser(created);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal mendaftarkan akun baru.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await logoutAccount();
    clearSessionToken();
    clearWorkspaceState();
    setAuthError(null);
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
      await pushNotificationApi({
        title,
        body,
        type,
        targetScope,
        targetUid: targetScope === 'user' ? targetUid : '',
        relatedTab,
      });
      await refreshState();
    },
    [uid, refreshState]
  );

  const handleSeedDemo = async () => {
    if (!uid || currentRoleLevel < 80) return;
    setSeeding(true);
    try {
      await seedFamilyDemoData(uid, userProfile?.displayName || user?.displayName || 'Pengurus');
      await refreshState();
    } finally {
      setSeeding(false);
    }
  };

  const handleUpdateMember = async (id: string, patch: Partial<FamilyMember>) => {
    await updateMemberApi(id, patch);
    await refreshState();
  };

  const handleDeleteMember = async (id: string) => {
    if (currentRoleLevel < 80) return;
    await deleteMemberApi(id);
    await refreshState();
  };

  const handleDirectCreateMember = async (payload: DirectCreateMemberPayload) => {
    if (!uid || !isAdmin) return;
    await createMemberApi({ ...payload });
    await refreshState();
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
    await submitMemberRequestApi({ ...payload });
    await refreshState();
  };

  const handleReviewRequest = async (req: MemberRequest, decision: 'approved' | 'rejected', note: string) => {
    if (!uid || !isAdmin) return;
    await reviewMemberRequestApi(req.id, decision, note);
    await refreshState();
  };

  const handleResetMemberLogin = async (member: FamilyMember, revokeAdmin = false) => {
    if (!uid || currentRoleLevel < 80 || !member.linkedUid) return;
    await resetMemberLoginApi(member.id, revokeAdmin);
    await refreshState();
  };

  const handleRelinkMemberLogin = async (memberId: string, newUid: string) => {
    if (!uid || currentRoleLevel < 80 || !newUid) return;
    await relinkMemberLoginApi(memberId, newUid);
    await refreshState();
  };

  const handleLookupMemberEmail = async (targetUid: string): Promise<string> => {
    if (!isAdmin || !targetUid) return 'Tidak tersedia';
    try {
      const data = await fetchUserPrivateContact(targetUid);
      return data.email || 'Email belum diisi pada profil anggota';
    } catch {
      return 'Data kontak privat belum tersedia untuk akun ini';
    }
  };

  const handleSaveProfile = async (
    profilePatch: Pick<UserProfile, 'displayName' | 'nickname' | 'photoUrl' | 'memberId' | 'city' | 'occupation' | 'bio'>,
    contactPatch: Pick<UserPrivateContact, 'email' | 'phone' | 'whatsapp' | 'address' | 'emergencyContact'>
  ) => {
    if (!uid) return;
    await saveOwnProfile(profilePatch, contactPatch);
    await refreshState();
  };

  const handleCreateAlbum = async (payload: {
    title: string;
    description: string;
    coverUrl: string;
    year: number;
  }) => {
    if (!uid) return;
    await createAlbumApi(payload);
    await refreshState();
  };

  const handleAddPhoto = async (payload: {
    albumId: string;
    title: string;
    caption: string;
    imageUrl: string;
    takenDate: string;
  }) => {
    if (!uid) return;
    await addPhotoApi(payload);
    await refreshState();
  };

  const handleDeletePhoto = async (id: string) => {
    await deletePhotoApi(id);
    await refreshState();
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
    await createEventApi(payload);
    await refreshState();
  };

  const handleDeleteEvent = async (id: string) => {
    await deleteEventApi(id);
    await refreshState();
  };

  const handleSaveRsvp = async (
    eventId: string,
    payload: { status: RsvpStatus; guestCount: number; note: string }
  ) => {
    if (!uid) return;
    await saveEventRsvpApi(eventId, payload);
    await refreshState();
  };

  const handleSendMessage = async (payload: {
    channel: ChatChannel;
    ciphertext: string;
    iv: string;
    keyHint: string;
  }) => {
    if (!uid) return;
    await sendChatMessageApi(payload);
    await refreshState();
  };

  const handleDeleteMessage = async (id: string) => {
    await deleteChatMessageApi(id);
    await refreshState();
  };

  const handleSaveContact = async (
    payload: Omit<BoardContact, 'id' | 'visibility' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!uid || currentRoleLevel < 80) return;
    await createBoardContactApi({ ...payload });
    await refreshState();
  };

  const handleDeleteContact = async (id: string) => {
    if (currentRoleLevel < 80) return;
    await deleteBoardContactApi(id);
    await refreshState();
  };

  const handleUpdateSecuritySettings = async (payload: {
    familyName: string;
    originCity: string;
    securityQuestion: string;
    chatKeyHint: string;
    newVerificationCode?: string;
  }) => {
    if (!uid || currentRoleLevel < 100) return;
    await updateSecuritySettingsApi(payload);
    await refreshState();
  };

  const handleUpdateUserRole = async (
    targetUid: string,
    payload: { role: AppRoleCode; boardRoleTitle: string; managedBranch: string; isActive?: boolean }
  ) => {
    if (!uid || currentRoleLevel < 80) return;
    await updateUserRole(targetUid, payload);
    await refreshState();
  };

  const handleResetUserPassword = async (targetUid: string, newPassword: string) => {
    if (!uid || currentRoleLevel < 100) return;
    await resetUserPassword(targetUid, newPassword);
  };

  const handleAppointAdmin = async (targetUid: string, _displayName: string, role: BoardRoleCode) => {
    if (!uid || currentRoleLevel < 80) return;
    const mappedRole: AppRoleCode = role === 'koordinator' ? 'koordinator' : 'admin';
    const titleMap: Record<BoardRoleCode, string> = {
      ketua: 'Ketua',
      wakil: 'Wakil Ketua',
      sekretaris: 'Sekretaris',
      bendahara: 'Bendahara',
      koordinator: 'Koordinator Cabang',
      arsiparis: 'Arsiparis',
    };
    const existingUser = allUsers.find((u) => u.uid === targetUid);
    await updateUserRole(targetUid, {
      role: mappedRole,
      boardRoleTitle: titleMap[role] || role,
      managedBranch: existingUser?.managedBranch || '',
      isActive: true,
    });
    await refreshState();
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
              <span className="hidden sm:inline truncate max-w-[260px]">
                {userProfile?.displayName || user.displayName} · {getRoleLabel(currentRoleCode)}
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
              eventRsvps={eventRsvps}
              members={members}
              currentUid={user.uid}
              currentUserName={userProfile?.displayName || user.displayName || 'Anggota'}
              isAdmin={isAdmin}
              onCreateEvent={handleCreateEvent}
              onDeleteEvent={handleDeleteEvent}
              onSaveRsvp={handleSaveRsvp}
              onSendWish={(prefill) => {
                setChatPrefill(prefill);
                setActiveTab('chat');
              }}
            />
          )}

          {activeTab === 'chat' && (
            <ChatView
              chatMessages={chatMessages}
              currentUid={user.uid}
              currentUserName={userProfile?.displayName || user.displayName || 'Anggota'}
              isAdmin={isAdmin}
              securitySettings={securitySettings}
              prefillMessage={chatPrefill}
              onClearPrefill={() => setChatPrefill('')}
              onSendMessage={handleSendMessage}
              onDeleteMessage={handleDeleteMessage}
            />
          )}

          {activeTab === 'board' && (
            <BoardAdminView
              contacts={boardContacts}
              requests={requests}
              members={members}
              users={allUsers}
              roles={roles}
              currentUid={user.uid}
              currentRoleLevel={currentRoleLevel}
              currentRoleCode={currentRoleCode}
              securitySettings={securitySettings}
              isAdmin={isAdmin}
              onSaveContact={handleSaveContact}
              onDeleteContact={handleDeleteContact}
              onReviewRequest={handleReviewRequest}
              onUpdateSecuritySettings={handleUpdateSecuritySettings}
              onAppointAdmin={handleAppointAdmin}
              onUpdateUserRole={handleUpdateUserRole}
              onResetUserPassword={handleResetUserPassword}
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
