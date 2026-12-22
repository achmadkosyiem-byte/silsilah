import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Database,
  Download,
  Eye,
  KeyRound,
  Link2,
  Mail,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AppRoleCode,
  BoardContact,
  BoardRoleCode,
  FamilyMember,
  MemberRequest,
  RoleDefinition,
  SecuritySettings,
  UserProfile,
} from '../types';
import {
  exportDatabaseBackupApi,
  getRoleBadgeClass,
  getRoleLabel,
  importDatabaseBackupApi,
} from '../lib/apiClient';
import { DEMO_CHAT_PASSPHRASE, DEMO_VERIFICATION_CODE } from '../lib/seedData';
import { cleanWhatsappNumber, clip, FIELD_LIMITS } from '../lib/validation';
import { GitHubUpdatePanel } from './GitHubUpdatePanel';

interface BoardAdminViewProps {
  contacts: BoardContact[];
  requests: MemberRequest[];
  members: FamilyMember[];
  users: UserProfile[];
  roles: RoleDefinition[];
  currentUid: string;
  currentRoleLevel: number;
  currentRoleCode: AppRoleCode;
  securitySettings: SecuritySettings | null;
  isAdmin: boolean;
  onSaveContact: (payload: Omit<BoardContact, 'id' | 'visibility' | 'createdBy' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onReviewRequest: (req: MemberRequest, decision: 'approved' | 'rejected', note: string) => Promise<void>;
  onUpdateSecuritySettings: (payload: {
    familyName: string;
    originCity: string;
    securityQuestion: string;
    chatKeyHint: string;
    newVerificationCode?: string;
  }) => Promise<void>;
  onAppointAdmin: (uid: string, displayName: string, role: BoardRoleCode) => Promise<void>;
  onUpdateUserRole: (
    uid: string,
    payload: { role: AppRoleCode; boardRoleTitle: string; managedBranch: string; isActive?: boolean }
  ) => Promise<void>;
  onResetUserPassword: (uid: string, newPassword: string) => Promise<void>;
  onOpenAddMember: () => void;
  onResetMemberLogin: (member: FamilyMember, revokeAdmin?: boolean) => Promise<void>;
  onRelinkMemberLogin: (memberId: string, newUid: string) => Promise<void>;
  onLookupMemberEmail: (uid: string) => Promise<string>;
  onAnnounceUpdate: (title: string, body: string) => Promise<void>;
  onSeedDemo: () => Promise<void>;
  seeding: boolean;
}

export const BoardAdminView: React.FC<BoardAdminViewProps> = ({
  contacts,
  requests,
  members,
  users,
  roles,
  currentUid,
  currentRoleLevel,
  currentRoleCode,
  securitySettings,
  isAdmin,
  onSaveContact,
  onDeleteContact,
  onReviewRequest,
  onUpdateSecuritySettings,
  onAppointAdmin,
  onUpdateUserRole,
  onResetUserPassword,
  onOpenAddMember,
  onResetMemberLogin,
  onRelinkMemberLogin,
  onLookupMemberEmail,
  onAnnounceUpdate,
  onSeedDemo,
  seeding,
}) => {
  const [subTab, setSubTab] = useState<'structure' | 'approvals' | 'roles' | 'security' | 'updates'>('structure');
  const isSuperAdmin = currentRoleCode === 'super_admin' || currentRoleLevel >= 100;
  const isCoreAdmin = currentRoleLevel >= 80;
  const [roleDrafts, setRoleDrafts] = useState<
    Record<string, { role: AppRoleCode; boardRoleTitle: string; managedBranch: string; isActive: boolean }>
  >({});
  const [roleFeedback, setRoleFeedback] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [savingRoleUid, setSavingRoleUid] = useState<string | null>(null);
  const [pwResetUid, setPwResetUid] = useState<string | null>(null);
  const [pwResetValue, setPwResetValue] = useState('');
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactForm, setContactForm] = useState({
    memberId: '',
    name: '',
    roleTitle: '',
    division: '',
    period: '2025–2028',
    workPhone: '',
    workEmail: '',
    region: '',
    orderIndex: 10,
  });
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [secForm, setSecForm] = useState({
    familyName: securitySettings?.familyName || 'Keluarga Besar Wiryosudarmo',
    originCity: securitySettings?.originCity || 'Yogyakarta',
    securityQuestion: securitySettings?.securityQuestion || 'Di kota mana rumah joglo leluhur keluarga besar berada?',
    chatKeyHint: securitySettings?.chatKeyHint || '',
    newVerificationCode: '',
  });
  const [secSaved, setSecSaved] = useState(false);
  const [appointUid, setAppointUid] = useState('');
  const [appointRole, setAppointRole] = useState<BoardRoleCode>('koordinator');
  const [emailCache, setEmailCache] = useState<Record<string, string>>({});
  const [emailLoading, setEmailLoading] = useState<Record<string, boolean>>({});
  const [revokeAdminFlags, setRevokeAdminFlags] = useState<Record<string, boolean>>({});
  const [relinkTargets, setRelinkTargets] = useState<Record<string, string>>({});
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [relinkingId, setRelinkingId] = useState<string | null>(null);
  const [quickLinkMemberId, setQuickLinkMemberId] = useState('');
  const [quickLinkUid, setQuickLinkUid] = useState('');
  const [accessFeedback, setAccessFeedback] = useState<string | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (securitySettings) {
      setSecForm((prev) => ({
        ...prev,
        familyName: securitySettings.familyName,
        originCity: securitySettings.originCity,
        securityQuestion: securitySettings.securityQuestion,
        chatKeyHint: securitySettings.chatKeyHint,
      }));
    }
  }, [securitySettings]);

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const historyRequests = requests.filter((r) => r.status !== 'pending');
  const sortedContacts = [...contacts].sort((a, b) => a.orderIndex - b.orderIndex);
  const linkedMembers = members.filter((m) => Boolean(m.linkedUid));
  const unlinkedMembers = members.filter((m) => !m.linkedUid);

  const handleLookupEmail = async (targetUid: string) => {
    setEmailLoading((prev) => ({ ...prev, [targetUid]: true }));
    try {
      const email = await onLookupMemberEmail(targetUid);
      setEmailCache((prev) => ({ ...prev, [targetUid]: email }));
    } finally {
      setEmailLoading((prev) => ({ ...prev, [targetUid]: false }));
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactForm.name.trim() || !contactForm.roleTitle.trim()) return;
    await onSaveContact({
      memberId: clip(contactForm.memberId, FIELD_LIMITS.id),
      name: clip(contactForm.name, FIELD_LIMITS.displayName),
      roleTitle: clip(contactForm.roleTitle, FIELD_LIMITS.roleTitle),
      division: clip(contactForm.division, FIELD_LIMITS.division),
      period: clip(contactForm.period, FIELD_LIMITS.period),
      workPhone: clip(contactForm.workPhone, FIELD_LIMITS.phone),
      workEmail: clip(contactForm.workEmail, FIELD_LIMITS.email),
      region: clip(contactForm.region, FIELD_LIMITS.city),
      orderIndex: Number(contactForm.orderIndex) || 10,
    });
    setContactForm({
      memberId: '',
      name: '',
      roleTitle: '',
      division: '',
      period: '2025–2028',
      workPhone: '',
      workEmail: '',
      region: '',
      orderIndex: 10,
    });
    setShowContactModal(false);
  };

  const handleSecuritySave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecSaved(false);
    await onUpdateSecuritySettings({
      familyName: clip(secForm.familyName, FIELD_LIMITS.familyName),
      originCity: clip(secForm.originCity, FIELD_LIMITS.city),
      securityQuestion: clip(secForm.securityQuestion, FIELD_LIMITS.securityQuestion),
      chatKeyHint: clip(secForm.chatKeyHint, FIELD_LIMITS.chatKeyHint),
      newVerificationCode: secForm.newVerificationCode.trim() || undefined,
    });
    setSecForm((prev) => ({ ...prev, newVerificationCode: '' }));
    setSecSaved(true);
  };

  const handleExportJson = async () => {
    setBackupError(null);
    setBackupMessage(null);
    try {
      const { json, filename } = await exportDatabaseBackupApi();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupMessage(`Cadangan database SQLite berhasil diunduh: ${filename}`);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Gagal mengekspor cadangan database.');
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setBackupMessage(null);
    try {
      const text = await file.text();
      const counts = await importDatabaseBackupApi(text, importMode);
      setBackupMessage(
        `Berhasil dipulihkan ke SQLite: ${counts.members} anggota, ${counts.albums} album, ${counts.photos} foto, ${counts.events} acara.`
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Gagal mengimpor file JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#17211C]">
            Kepengurusan &amp; Persetujuan
          </h1>
          <p className="mt-1 text-sm text-[#526058]">
            Daftar kontak resmi pengurus keluarga, antrean verifikasi anggota baru, dan keamanan.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setSubTab('structure')}
            className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'structure' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
            }`}
          >
            Struktur Pengurus
          </button>
          <button
            type="button"
            onClick={() => setSubTab('approvals')}
            className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              subTab === 'approvals' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
            }`}
          >
            Persetujuan ({pendingRequests.length})
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('roles')}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'roles' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
                }`}
              >
                Role &amp; Hirarki
              </button>
              {isCoreAdmin && (
                <button
                  type="button"
                  onClick={() => setSubTab('security')}
                  className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    subTab === 'security' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
                  }`}
                >
                  Keamanan &amp; Cadangan
                </button>
              )}
              <button
                type="button"
                onClick={() => setSubTab('updates')}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'updates' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
                }`}
              >
                Pembaruan
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-tab 1: Organization Structure & Contacts */}
      {subTab === 'structure' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowContactModal(true)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Kontak Pengurus</span>
              </button>
            </div>
          )}

          {sortedContacts.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DED4] bg-white p-10 text-center text-sm text-[#526058]">
              Struktur kepengurusan belum ditambahkan.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {sortedContacts.map((c) => {
                const wa = cleanWhatsappNumber(c.workPhone);
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-[#E2DED4] bg-white p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-medium text-[#8E6429]">
                          {c.roleTitle}
                        </p>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => onDeleteContact(c.id)}
                            className="text-[#526058] hover:text-red-700 cursor-pointer"
                            aria-label={`Hapus ${c.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-lg font-semibold text-[#17211C]">
                        {c.name}
                      </h3>
                      <p className="mt-1 text-xs text-[#526058]">
                        {c.division || 'Pengurus Inti'} · Masa bakti {c.period || '2025–2028'}
                      </p>
                      {c.region && (
                        <p className="mt-0.5 text-xs text-[#526058]">Wilayah: {c.region}</p>
                      )}
                    </div>

                    <div className="border-t border-[#EFECE4] pt-3 space-y-2 text-xs">
                      {c.workPhone && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[#17211C] tabular-nums">
                            <Phone className="h-3.5 w-3.5 text-[#1B4332]" />
                            {c.workPhone}
                          </span>
                          {wa && (
                            <a
                              href={`https://wa.me/${wa}`}
                              target="_blank"
                              rel="noreferrer"
                              className="font-medium text-[#1B4332] hover:underline"
                            >
                              WhatsApp
                            </a>
                          )}
                        </div>
                      )}
                      {c.workEmail && (
                        <a
                          href={`mailto:${c.workEmail}`}
                          className="inline-flex items-center gap-1.5 text-[#526058] hover:text-[#1B4332] truncate max-w-full"
                        >
                          <Mail className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{c.workEmail}</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 2: Pending Member Requests & Verification */}
      {subTab === 'approvals' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-[#E2DED4] bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] px-5 py-4">
              <h2 className="text-base font-semibold text-[#17211C] font-sans">
                {isAdmin ? 'Antrean Verifikasi Anggota Baru' : 'Status Pengajuan Saya'}
              </h2>
              {isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAddMember}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#143326] cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Tambah Anggota Langsung</span>
                </button>
              )}
            </div>

            {pendingRequests.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#526058]">
                Tidak ada pengajuan anggota baru yang menunggu persetujuan.
              </div>
            ) : (
              <div className="divide-y divide-[#EFECE4]">
                {pendingRequests.map((req) => {
                  const pinMatched =
                    Boolean(securitySettings?.codeHash) &&
                    req.verificationCodeHash === securitySettings?.codeHash;
                  return (
                    <div key={req.id} className="p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs text-[#526058]">
                            Diajukan oleh {req.submittedByName} · Gen {req.generation} ·{' '}
                            {req.relationType === 'root'
                              ? 'Leluhur baru'
                              : `${
                                  req.relationType === 'child'
                                    ? 'Anak'
                                    : req.relationType === 'parent'
                                    ? 'Orang tua'
                                    : 'Pasangan'
                                } dari ${req.targetMemberName || 'anggota'}`}
                            {' · '}
                            {req.isAlive === false
                              ? `Sudah meninggal${req.deathDate ? ` (${req.deathDate})` : ''}`
                              : 'Masih hidup'}
                          </p>
                          <h3 className="mt-1 font-display text-xl font-semibold text-[#17211C]">
                            {req.fullName}
                          </h3>
                          <p className="text-xs text-[#526058] mt-0.5">
                            {req.city || 'Kota belum diisi'} · {req.occupation || 'Pekerjaan belum diisi'}
                          </p>
                        </div>
                        <span className="text-xs font-medium text-[#8E6429]">
                          Menunggu Persetujuan
                        </span>
                      </div>

                      <div className="rounded-xl bg-[#F6F5F0] p-3.5 text-xs space-y-1.5">
                        <p className="font-medium text-[#17211C] flex items-center gap-1.5">
                          <ShieldCheck className="h-3.5 w-3.5 text-[#1B4332]" />
                          <span>
                            Kode Verifikasi Keluarga:{' '}
                            {securitySettings?.codeHash
                              ? pinMatched
                                ? 'Cocok dengan hash resmi'
                                : 'Tidak cocok — perlu cek manual'
                              : 'Belum ada hash referensi (cek manual)'}
                          </span>
                        </p>
                        <p className="text-[#526058]">
                          Jawaban keamanan: <strong className="text-[#17211C]">{req.securityAnswer}</strong>
                        </p>
                        {req.verificationNote && (
                          <p className="text-[#526058]">Catatan: {req.verificationNote}</p>
                        )}
                      </div>

                      {isAdmin && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            value={reviewNotes[req.id] || ''}
                            onChange={(e) => setReviewNotes({ ...reviewNotes, [req.id]: e.target.value })}
                            placeholder="Catatan persetujuan/penolakan (opsional)"
                            maxLength={FIELD_LIMITS.reviewNote}
                            className="flex-1 rounded-lg border border-[#E2DED4] px-3 py-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => onReviewRequest(req, 'approved', reviewNotes[req.id] || '')}
                            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Setujui</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onReviewRequest(req, 'rejected', reviewNotes[req.id] || '')}
                            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Tolak</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {historyRequests.length > 0 && (
            <div className="rounded-2xl border border-[#E2DED4] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#17211C] mb-3">Riwayat Keputusan</h3>
              <div className="divide-y divide-[#EFECE4] text-xs">
                {historyRequests.slice(0, 10).map((req) => (
                  <div key={req.id} className="flex items-center justify-between py-2.5 gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-[#17211C] truncate">{req.fullName}</p>
                      <p className="text-[#526058] truncate">{req.reviewNote || `Diajukan oleh ${req.submittedByName}`}</p>
                    </div>
                    <span className={req.status === 'approved' ? 'text-[#1B4332] font-medium' : 'text-red-700 font-medium'}>
                      {req.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab: Role & Hierarchy Management (SQLite RBAC) */}
      {subTab === 'roles' && isAdmin && (
        <div className="space-y-6">
          {/* Role Hierarchy Tiers */}
          <div className="rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#17211C]">
                Hirarki Role &amp; Hak Akses (SQLite)
              </h2>
              <p className="mt-1 text-xs text-[#526058]">
                Setiap akun terdaftar memiliki tingkat kewenangan berjenjang yang divalidasi langsung oleh server database.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {roles.map((r) => (
                <div
                  key={r.code}
                  className="rounded-xl border border-[#E2DED4] bg-[#FBFAF7] p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getRoleBadgeClass(r.code)}`}>
                        {r.name}
                      </span>
                      <span className="text-[11px] font-mono text-[#526058]">
                        Lv {r.level}
                      </span>
                    </div>
                    <p className="mt-2.5 text-xs text-[#526058] leading-relaxed">
                      {r.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-2 border-t border-[#EFECE4] text-[10px] font-medium text-[#17211C]">
                    {r.canManageRoles && <span className="rounded bg-[#E7EFEA] px-1.5 py-0.5 text-[#1B4332]">Atur Role</span>}
                    {r.canManageAllMembers && <span className="rounded bg-[#E7EFEA] px-1.5 py-0.5 text-[#1B4332]">Kelola Semua</span>}
                    {r.canApproveRequests && <span className="rounded bg-[#F5EFE4] px-1.5 py-0.5 text-[#7A511D]">Verifikasi</span>}
                    {r.canManageSettings && <span className="rounded bg-[#F5EFE4] px-1.5 py-0.5 text-[#7A511D]">Keamanan</span>}
                    {r.canModerateContent && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">Moderasi</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Account Role Assignment Table */}
          <div className="rounded-2xl border border-[#E2DED4] bg-white overflow-hidden">
            <div className="border-b border-[#EFECE4] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#17211C]">
                  Daftar Akun &amp; Penetapan Hirarki ({users.length} akun)
                </h3>
                <p className="text-xs text-[#526058]">
                  Role Anda saat ini: <strong>{getRoleLabel(currentRoleCode)} (Lv {currentRoleLevel})</strong>
                </p>
              </div>
            </div>

            {roleFeedback && (
              <p className="mx-6 mt-4 rounded-lg border border-[#1B4332]/20 bg-[#E7EFEA]/60 px-3 py-2 text-xs font-medium text-[#1B4332]">
                {roleFeedback}
              </p>
            )}
            {roleError && (
              <p role="alert" className="mx-6 mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {roleError}
              </p>
            )}

            <div className="divide-y divide-[#EFECE4]">
              {users.map((u) => {
                const draft = roleDrafts[u.uid] || {
                  role: (u.role || 'anggota') as AppRoleCode,
                  boardRoleTitle: u.boardRoleTitle || '',
                  managedBranch: u.managedBranch || '',
                  isActive: u.isActive !== false,
                };
                const targetLevel = u.roleLevel ?? 10;
                const canEditTarget =
                  isCoreAdmin && (isSuperAdmin || targetLevel < currentRoleLevel);
                const allowedRoleOptions = roles.filter(
                  (r) => isSuperAdmin || r.level < currentRoleLevel
                );

                return (
                  <div key={u.uid} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-base font-semibold text-[#17211C]">
                            {u.displayName}
                          </p>
                          <span className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${getRoleBadgeClass(u.role)}`}>
                            {getRoleLabel(u.role)} · Lv {targetLevel}
                          </span>
                          {u.uid === currentUid && (
                            <span className="text-[11px] text-[#8E6429] font-medium">(Akun Anda)</span>
                          )}
                          {u.isActive === false && (
                            <span className="text-[11px] text-red-700 font-medium">(Nonaktif)</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[#526058]">
                          {u.boardRoleTitle || 'Tanpa jabatan struktural'}
                          {u.managedBranch ? ` · Cabang: ${u.managedBranch}` : ''}
                          {u.city ? ` · ${u.city}` : ''}
                        </p>
                      </div>

                      {isSuperAdmin && u.uid !== currentUid && (
                        <button
                          type="button"
                          onClick={() => {
                            setPwResetUid(pwResetUid === u.uid ? null : u.uid);
                            setPwResetValue('');
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3 py-1.5 text-xs font-medium text-[#526058] hover:text-[#17211C] cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Reset Sandi</span>
                        </button>
                      )}
                    </div>

                    {canEditTarget && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-1 items-end">
                        <label className="lg:col-span-3 block">
                          <span className="text-[11px] text-[#526058]">Tingkat Role</span>
                          <select
                            value={draft.role}
                            onChange={(e) =>
                              setRoleDrafts((prev) => ({
                                ...prev,
                                [u.uid]: { ...draft, role: e.target.value as AppRoleCode },
                              }))
                            }
                            className="mt-1 w-full min-h-[38px] rounded-lg border border-[#E2DED4] bg-white px-2.5 py-1.5 text-xs"
                          >
                            {allowedRoleOptions.map((r) => (
                              <option key={r.code} value={r.code}>
                                {r.name} (Lv {r.level})
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="lg:col-span-3 block">
                          <span className="text-[11px] text-[#526058]">Jabatan Hirarki</span>
                          <input
                            value={draft.boardRoleTitle}
                            onChange={(e) =>
                              setRoleDrafts((prev) => ({
                                ...prev,
                                [u.uid]: { ...draft, boardRoleTitle: e.target.value },
                              }))
                            }
                            placeholder="Ketua / Sekretaris / Koordinator"
                            className="mt-1 w-full min-h-[38px] rounded-lg border border-[#E2DED4] bg-white px-2.5 py-1.5 text-xs"
                          />
                        </label>
                        <label className="lg:col-span-3 block">
                          <span className="text-[11px] text-[#526058]">Cabang Dikelola</span>
                          <input
                            value={draft.managedBranch}
                            onChange={(e) =>
                              setRoleDrafts((prev) => ({
                                ...prev,
                                [u.uid]: { ...draft, managedBranch: e.target.value },
                              }))
                            }
                            placeholder="Semua / Cabang Timur"
                            className="mt-1 w-full min-h-[38px] rounded-lg border border-[#E2DED4] bg-white px-2.5 py-1.5 text-xs"
                          />
                        </label>
                        <div className="lg:col-span-3 flex items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 text-xs text-[#526058] cursor-pointer whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={draft.isActive}
                              onChange={(e) =>
                                setRoleDrafts((prev) => ({
                                  ...prev,
                                  [u.uid]: { ...draft, isActive: e.target.checked },
                                }))
                              }
                              className="h-4 w-4 rounded border-[#E2DED4] text-[#1B4332]"
                            />
                            <span>Aktif</span>
                          </label>
                          <button
                            type="button"
                            disabled={savingRoleUid === u.uid}
                            onClick={async () => {
                              setRoleError(null);
                              setRoleFeedback(null);
                              setSavingRoleUid(u.uid);
                              try {
                                await onUpdateUserRole(u.uid, draft);
                                setRoleFeedback(`Role & hirarki untuk ${u.displayName} berhasil disimpan ke SQLite.`);
                              } catch (err) {
                                setRoleError(err instanceof Error ? err.message : 'Gagal memperbarui role.');
                              } finally {
                                setSavingRoleUid(null);
                              }
                            }}
                            className="flex-1 min-h-[38px] rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
                          >
                            {savingRoleUid === u.uid ? 'Menyimpan...' : 'Simpan'}
                          </button>
                        </div>
                      </div>
                    )}

                    {pwResetUid === u.uid && isSuperAdmin && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F6F5F0] p-3">
                        <input
                          type="password"
                          minLength={6}
                          value={pwResetValue}
                          onChange={(e) => setPwResetValue(e.target.value)}
                          placeholder="Kata sandi baru (minimal 6 karakter)"
                          className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-[#E2DED4] bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={pwResetValue.length < 6}
                          onClick={async () => {
                            setRoleError(null);
                            setRoleFeedback(null);
                            try {
                              await onResetUserPassword(u.uid, pwResetValue);
                              setPwResetUid(null);
                              setPwResetValue('');
                              setRoleFeedback(`Kata sandi ${u.displayName} berhasil direset.`);
                            } catch (err) {
                              setRoleError(err instanceof Error ? err.message : 'Gagal mereset kata sandi.');
                            }
                          }}
                          className="min-h-[38px] rounded-lg bg-[#8E6429] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                        >
                          Terapkan Sandi Baru
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Security Settings, Login Reset & Admin Appointment */}
      {subTab === 'security' && isCoreAdmin && (
        <div className="space-y-6">
          {/* Akses & Reset Login Anggota */}
          <div className="rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#17211C] flex items-center gap-2">
                  <KeyRound className="h-5 w-5 text-[#1B4332]" />
                  <span>Akses &amp; Reset Login Anggota</span>
                </h2>
                <p className="mt-1 text-xs text-[#526058] max-w-2xl leading-relaxed">
                  Pengurus dapat melihat email tertaut, melepaskan tautan akun lama (reset login), lalu menautkan profil silsilah ke akun lokal lain yang terdaftar di perangkat ini.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAddMember}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#143326] cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Tambah Anggota Langsung</span>
              </button>
            </div>

            {accessFeedback && (
              <p className="rounded-lg border border-[#1B4332]/20 bg-[#E7EFEA]/60 px-3 py-2 text-xs font-medium text-[#1B4332]">
                {accessFeedback}
              </p>
            )}

            {linkedMembers.length === 0 ? (
              <p className="rounded-xl border border-[#EFECE4] bg-[#FBFAF7] p-5 text-xs text-[#526058] text-center">
                Belum ada anggota silsilah yang ditautkan ke akun lokal.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE4] rounded-xl border border-[#E2DED4]">
                {linkedMembers.map((m) => {
                  const linkedUser = users.find((u) => u.uid === m.linkedUid);
                  const cachedEmail = emailCache[m.linkedUid];
                  const loadingEmail = emailLoading[m.linkedUid];
                  const selectedNewUid = relinkTargets[m.id] || '';
                  return (
                    <div key={m.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-display text-base font-semibold text-[#17211C]">
                            {m.fullName}
                          </p>
                          <p className="text-xs text-[#526058] mt-0.5">
                            Gen {m.generation} ·{' '}
                            {linkedUser ? `Akun: ${linkedUser.displayName}` : 'UID akun tertaut'}
                          </p>
                          <p className="text-xs text-[#526058] mt-0.5 font-mono truncate">
                            {cachedEmail || `UID: ${m.linkedUid}`}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={loadingEmail}
                            onClick={() => handleLookupEmail(m.linkedUid)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3 py-1.5 text-xs font-medium text-[#17211C] hover:bg-[#EFECE4] disabled:opacity-50 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{loadingEmail ? 'Memuat...' : 'Lihat Email'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={resettingId === m.id}
                            onClick={async () => {
                              setAccessFeedback(null);
                              setResettingId(m.id);
                              try {
                                await onResetMemberLogin(m, Boolean(revokeAdminFlags[m.id]));
                                setAccessFeedback(
                                  `Login untuk ${m.fullName} telah direset. Profil silsilah siap ditautkan ulang ke akun lain.`
                                );
                              } finally {
                                setResettingId(null);
                              }
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>{resettingId === m.id ? 'Mereset...' : 'Reset Login'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-[#526058] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(revokeAdminFlags[m.id])}
                            onChange={(e) =>
                              setRevokeAdminFlags((prev) => ({
                                ...prev,
                                [m.id]: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 rounded border-[#E2DED4] text-[#1B4332]"
                          />
                          <span>Cabut juga akses pengurus saat reset</span>
                        </label>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          value={selectedNewUid}
                          onChange={(e) =>
                            setRelinkTargets((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                          className="flex-1 min-h-[40px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-xs"
                        >
                          <option value="">Pilih akun baru untuk menautkan ulang...</option>
                          {users
                            .filter((u) => u.uid !== m.linkedUid)
                            .map((u) => (
                              <option key={u.uid} value={u.uid}>
                                {u.displayName} {u.city ? `(${u.city})` : ''}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={!selectedNewUid || relinkingId === m.id}
                          onClick={async () => {
                            setAccessFeedback(null);
                            setRelinkingId(m.id);
                            try {
                              await onRelinkMemberLogin(m.id, selectedNewUid);
                              setRelinkTargets((prev) => ({ ...prev, [m.id]: '' }));
                              setAccessFeedback(`Profil ${m.fullName} berhasil ditautkan ulang ke akun baru.`);
                            } finally {
                              setRelinkingId(null);
                            }
                          }}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#1B4332] px-4 py-2 text-xs font-medium text-[#1B4332] hover:bg-[#E7EFEA] disabled:opacity-50 cursor-pointer"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>{relinkingId === m.id ? 'Menautkan...' : 'Tautkan Ulang'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick link for unlinked members */}
            {unlinkedMembers.length > 0 && users.length > 0 && (
              <div className="rounded-xl bg-[#FBFAF7] border border-[#E2DED4] p-4 space-y-2.5">
                <p className="text-xs font-semibold text-[#17211C]">
                  Tautkan Anggota Belum Terhubung ke Akun Lokal
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={quickLinkMemberId}
                    onChange={(e) => setQuickLinkMemberId(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Pilih anggota silsilah...</option>
                    {unlinkedMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} (Gen {m.generation})
                      </option>
                    ))}
                  </select>
                  <select
                    value={quickLinkUid}
                    onChange={(e) => setQuickLinkUid(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Pilih akun lokal...</option>
                    {users.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!quickLinkMemberId || !quickLinkUid || relinkingId === quickLinkMemberId}
                    onClick={async () => {
                      const target = members.find((x) => x.id === quickLinkMemberId);
                      setAccessFeedback(null);
                      setRelinkingId(quickLinkMemberId);
                      try {
                        await onRelinkMemberLogin(quickLinkMemberId, quickLinkUid);
                        setQuickLinkMemberId('');
                        setQuickLinkUid('');
                        if (target) {
                          setAccessFeedback(`Profil ${target.fullName} berhasil ditautkan ke akun.`);
                        }
                      } finally {
                        setRelinkingId(null);
                      }
                    }}
                    className="min-h-[40px] rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
                  >
                    Tautkan Akun
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Cadangan & Pindah Perangkat (Ekspor / Impor JSON) */}
          <div className="rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#17211C] flex items-center gap-2">
                <Database className="h-5 w-5 text-[#1B4332]" />
                <span>Cadangan Database SQLite (Ekspor / Impor JSON)</span>
              </h2>
              <p className="mt-1 text-xs text-[#526058] max-w-2xl leading-relaxed">
                Seluruh data keluarga tersimpan aman di database <strong>SQLite</strong> pada server. Unduh file cadangan <strong>.json</strong> secara berkala untuk arsip atau migrasi antar server.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>Ekspor Data (.json)</span>
              </button>

              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                className="min-h-[42px] rounded-lg border border-[#E2DED4] bg-[#FBFAF7] px-3 py-2 text-xs text-[#17211C]"
                aria-label="Mode impor data"
              >
                <option value="merge">Gabungkan dengan data saat ini</option>
                <option value="replace">Ganti seluruh data saat ini</option>
              </select>

              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportJson}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#1B4332] bg-white px-4 py-2 text-xs font-medium text-[#1B4332] hover:bg-[#E7EFEA] cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>Impor File Cadangan (.json)</span>
              </button>
            </div>

            {backupMessage && (
              <p className="rounded-lg border border-[#1B4332]/20 bg-[#E7EFEA]/60 px-3 py-2 text-xs font-medium text-[#1B4332]">
                {backupMessage}
              </p>
            )}
            {backupError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {backupError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSecuritySave}
            className="lg:col-span-7 rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4"
          >
            <h2 className="font-display text-xl font-semibold text-[#17211C]">
              Pengaturan Identitas &amp; Keamanan
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Nama Keluarga Besar</span>
                <input
                  required
                  maxLength={FIELD_LIMITS.familyName}
                  value={secForm.familyName}
                  onChange={(e) => setSecForm({ ...secForm, familyName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Kota Asal Leluhur</span>
                <input
                  maxLength={FIELD_LIMITS.city}
                  value={secForm.originCity}
                  onChange={(e) => setSecForm({ ...secForm, originCity: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Pertanyaan Keamanan Pengajuan Anggota</span>
              <input
                required
                maxLength={FIELD_LIMITS.securityQuestion}
                value={secForm.securityQuestion}
                onChange={(e) => setSecForm({ ...secForm, securityQuestion: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Petunjuk Frase Kunci Obrolan Terenkripsi</span>
              <input
                maxLength={FIELD_LIMITS.chatKeyHint}
                value={secForm.chatKeyHint}
                onChange={(e) => setSecForm({ ...secForm, chatKeyHint: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">
                Ganti Kode Verifikasi Keluarga (kosongkan jika tidak diubah)
              </span>
              <input
                type="password"
                inputMode="numeric"
                maxLength={20}
                value={secForm.newVerificationCode}
                onChange={(e) => setSecForm({ ...secForm, newVerificationCode: e.target.value })}
                placeholder="PIN baru minimal 4 digit"
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm font-mono"
              />
            </label>
            {secSaved && (
              <p className="text-xs font-medium text-[#1B4332]">Pengaturan keamanan berhasil disimpan.</p>
            )}
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-[#1B4332] px-5 py-2 text-xs font-medium text-white hover:bg-[#143326] cursor-pointer"
            >
              Simpan Pengaturan
            </button>
          </form>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-3">
              <h3 className="text-sm font-semibold text-[#17211C] flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#1B4332]" />
                <span>Angkat Pengurus Tambahan</span>
              </h3>
              <select
                value={appointUid}
                onChange={(e) => setAppointUid(e.target.value)}
                className="w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm"
              >
                <option value="">Pilih anggota yang sudah masuk...</option>
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>{u.displayName}</option>
                ))}
              </select>
              <select
                value={appointRole}
                onChange={(e) => setAppointRole(e.target.value as BoardRoleCode)}
                className="w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm capitalize"
              >
                <option value="ketua">Ketua</option>
                <option value="wakil">Wakil Ketua</option>
                <option value="sekretaris">Sekretaris</option>
                <option value="bendahara">Bendahara</option>
                <option value="koordinator">Koordinator</option>
                <option value="arsiparis">Arsiparis</option>
              </select>
              <button
                type="button"
                disabled={!appointUid}
                onClick={async () => {
                  const found = users.find((u) => u.uid === appointUid);
                  if (!found) return;
                  await onAppointAdmin(found.uid, found.displayName, appointRole);
                  setAppointUid('');
                }}
                className="w-full min-h-[40px] rounded-lg border border-[#1B4332] px-4 py-2 text-xs font-medium text-[#1B4332] hover:bg-[#E7EFEA] disabled:opacity-50 cursor-pointer"
              >
                Tetapkan sebagai Pengurus
              </button>
            </div>

            <div className="rounded-2xl border border-[#E2DED4] bg-[#FBFAF7] p-6 space-y-2.5 text-xs text-[#526058]">
              <p className="font-semibold text-[#17211C] flex items-center gap-2">
                <Database className="h-4 w-4 text-[#8E6429]" />
                <span>Data Contoh &amp; Kode Uji</span>
              </p>
              <p>
                PIN Verifikasi Contoh: <code className="font-mono text-[#17211C]">{DEMO_VERIFICATION_CODE}</code>
              </p>
              <p>
                Frase Kunci Obrolan Contoh: <code className="font-mono text-[#17211C]">{DEMO_CHAT_PASSPHRASE}</code>
              </p>
              <p className="leading-relaxed">
                Segera ubah kedua kode tersebut sebelum membagikan aplikasi ke seluruh anggota keluarga.
              </p>
              <button
                type="button"
                onClick={onSeedDemo}
                disabled={seeding}
                className="mt-2 w-full min-h-[40px] rounded-lg bg-[#17211C] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {seeding ? 'Memuat Data Contoh...' : 'Muat / Segarkan Data Contoh Keluarga'}
              </button>
            </div>
          </div>
          </div>
        </div>
      )}

      {/* Sub-tab 4: GitHub Updates & PWA Cache Refresh */}
      {subTab === 'updates' && isAdmin && (
        <GitHubUpdatePanel onAnnounceUpdate={onAnnounceUpdate} />
      )}

      {/* Add Board Contact Modal */}
      {showContactModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAddContact}
            className="w-full max-w-md rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#17211C]">Tambah Kontak Pengurus</h2>
              <button
                type="button"
                onClick={() => setShowContactModal(false)}
                className="rounded-lg p-1.5 text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Tautkan Anggota (opsional)</span>
              <select
                value={contactForm.memberId}
                onChange={(e) => {
                  const m = members.find((x) => x.id === e.target.value);
                  setContactForm({
                    ...contactForm,
                    memberId: e.target.value,
                    name: m ? m.fullName : contactForm.name,
                    region: m ? m.city : contactForm.region,
                  });
                }}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm"
              >
                <option value="">Pilih anggota...</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.fullName}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Nama Pengurus *</span>
                <input
                  required
                  maxLength={FIELD_LIMITS.displayName}
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Jabatan *</span>
                <input
                  required
                  maxLength={FIELD_LIMITS.roleTitle}
                  value={contactForm.roleTitle}
                  onChange={(e) => setContactForm({ ...contactForm, roleTitle: e.target.value })}
                  placeholder="Sekretaris"
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">No. WhatsApp / Telp</span>
                <input
                  maxLength={FIELD_LIMITS.phone}
                  value={contactForm.workPhone}
                  onChange={(e) => setContactForm({ ...contactForm, workPhone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Wilayah</span>
                <input
                  maxLength={FIELD_LIMITS.city}
                  value={contactForm.region}
                  onChange={(e) => setContactForm({ ...contactForm, region: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Email Resmi</span>
              <input
                type="email"
                maxLength={FIELD_LIMITS.email}
                value={contactForm.workEmail}
                onChange={(e) => setContactForm({ ...contactForm, workEmail: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowContactModal(false)}
                className="min-h-[40px] rounded-lg border border-[#E2DED4] px-4 py-2 text-xs font-medium text-[#526058] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#1B4332] px-5 py-2 text-xs font-medium text-white hover:bg-[#143326] cursor-pointer"
              >
                Simpan Kontak
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
