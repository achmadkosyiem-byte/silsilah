import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Calendar,
  Heart,
  KeyRound,
  MapPin,
  Pencil,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { FamilyMember, UserProfile } from '../types';
import { calculateAge, formatDateID } from '../lib/dates';
import { clip, FIELD_LIMITS } from '../lib/validation';
import { SafeImage } from './SafeImage';

interface MemberDrawerProps {
  member: FamilyMember | null;
  allMembers: FamilyMember[];
  allUsers: UserProfile[];
  currentUid: string;
  isAdmin: boolean;
  onClose: () => void;
  onSelectMember: (m: FamilyMember) => void;
  onUpdateMember: (id: string, patch: Partial<FamilyMember>) => Promise<void>;
  onDeleteMember: (id: string) => Promise<void>;
  onRequestRelative: (target: FamilyMember, defaultRelation?: 'child' | 'spouse' | 'parent') => void;
  onResetMemberLogin: (member: FamilyMember) => Promise<void>;
}

export const MemberDrawer: React.FC<MemberDrawerProps> = ({
  member,
  allMembers,
  allUsers,
  currentUid,
  isAdmin,
  onClose,
  onSelectMember,
  onUpdateMember,
  onDeleteMember,
  onRequestRelative,
  onResetMemberLogin,
}) => {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resettingLogin, setResettingLogin] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    nickname: '',
    birthDate: '',
    deathDate: '',
    isAlive: true,
    birthPlace: '',
    city: '',
    occupation: '',
    bio: '',
    photoUrl: '',
    anniversaryDate: '',
    boardRole: '',
    branch: '',
    relationLabel: '',
    parentId: '',
    spouseId: '',
    generation: 1,
    linkedUid: '',
  });

  useEffect(() => {
    setEditing(false);
    setConfirmDelete(false);
    if (member) {
      setForm({
        fullName: member.fullName,
        nickname: member.nickname,
        birthDate: member.birthDate,
        deathDate: member.deathDate,
        isAlive: member.isAlive,
        birthPlace: member.birthPlace,
        city: member.city,
        occupation: member.occupation,
        bio: member.bio,
        photoUrl: member.photoUrl,
        anniversaryDate: member.anniversaryDate,
        boardRole: member.boardRole,
        branch: member.branch,
        relationLabel: member.relationLabel,
        parentId: member.parentId,
        spouseId: member.spouseId,
        generation: member.generation,
        linkedUid: member.linkedUid,
      });
    }
  }, [member]);

  // Prevent selecting self, spouse, or own/spouse descendants as parent (avoids cycles)
  const validParentCandidates = useMemo(() => {
    if (!member) return [];
    const descendants = new Set<string>([member.id]);
    const queue = [member.id];
    if (member.spouseId) {
      descendants.add(member.spouseId);
      queue.push(member.spouseId);
    }
    while (queue.length > 0) {
      const pid = queue.shift()!;
      allMembers.forEach((m) => {
        if (m.parentId === pid && !descendants.has(m.id)) {
          descendants.add(m.id);
          queue.push(m.id);
          if (m.spouseId && !descendants.has(m.spouseId)) {
            descendants.add(m.spouseId);
            queue.push(m.spouseId);
          }
        }
      });
    }
    return allMembers
      .filter((m) => !descendants.has(m.id))
      .sort((a, b) => a.generation - b.generation || a.fullName.localeCompare(b.fullName));
  }, [allMembers, member]);

  if (!member) return null;

  const canEdit = isAdmin || (Boolean(member.linkedUid) && member.linkedUid === currentUid);
  const parent = member.parentId ? allMembers.find((m) => m.id === member.parentId) : undefined;
  const spouse = member.spouseId ? allMembers.find((m) => m.id === member.spouseId) : undefined;
  const spouseParent = spouse?.parentId ? allMembers.find((m) => m.id === spouse.parentId) : undefined;
  const spouseParentPartner = spouseParent?.spouseId
    ? allMembers.find((m) => m.id === spouseParent.spouseId)
    : undefined;
  const children = allMembers.filter(
    (m) => m.parentId === member.id || (spouse && m.parentId === spouse.id)
  );
  const siblings = member.parentId
    ? allMembers.filter((m) => m.parentId === member.parentId && m.id !== member.id)
    : [];
  const age = calculateAge(member.birthDate, member.deathDate, member.isAlive);
  const linkedUser = member.linkedUid ? allUsers.find((u) => u.uid === member.linkedUid) : undefined;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) return;
    setSaving(true);
    try {
      const patch: Partial<FamilyMember> = {
        fullName: clip(form.fullName, FIELD_LIMITS.fullName),
        nickname: clip(form.nickname, FIELD_LIMITS.nickname),
        birthDate: clip(form.birthDate, 10),
        birthPlace: clip(form.birthPlace, FIELD_LIMITS.birthPlace),
        city: clip(form.city, FIELD_LIMITS.city),
        occupation: clip(form.occupation, FIELD_LIMITS.occupation),
        bio: clip(form.bio, FIELD_LIMITS.memberBio),
        photoUrl: clip(form.photoUrl, FIELD_LIMITS.photoUrl),
        anniversaryDate: clip(form.anniversaryDate, 10),
      };
      if (isAdmin) {
        patch.isAlive = form.isAlive;
        patch.deathDate = form.isAlive ? '' : clip(form.deathDate, 10);
        patch.boardRole = clip(form.boardRole, FIELD_LIMITS.boardRole);
        patch.branch = clip(form.branch, FIELD_LIMITS.branch);
        patch.relationLabel = clip(form.relationLabel, FIELD_LIMITS.relationLabel);
        patch.parentId = clip(form.parentId, FIELD_LIMITS.id);
        patch.spouseId = clip(form.spouseId, FIELD_LIMITS.id);
        patch.generation = Math.min(12, Math.max(1, Number(form.generation) || 1));
        patch.linkedUid = clip(form.linkedUid, FIELD_LIMITS.id);
      }
      await onUpdateMember(member.id, patch);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/40 backdrop-blur-xs">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-label={`Profil ${member.fullName}`}
        className="relative z-10 flex max-h-[90vh] sm:max-h-full w-full sm:max-w-md flex-col rounded-t-3xl sm:rounded-none bg-white border-l border-[#E2DED4] shadow-xl overflow-hidden"
      >
        <div className="sm:hidden mx-auto mt-3 h-1.5 w-10 rounded-full bg-[#D8D3C8]" />

        <div className="flex items-center justify-between gap-4 border-b border-[#E2DED4] px-6 py-4">
          <p className="text-xs font-medium text-[#526058]">
            Generasi {member.generation} · {member.branch || 'Keluarga'}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
            aria-label="Tutup detail anggota"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {!editing ? (
            <>
              <div className="flex items-start gap-4">
                <div
                  className={`h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[#E2DED4] ${
                    !member.isAlive ? 'grayscale opacity-80' : ''
                  }`}
                >
                  <SafeImage
                    src={member.photoUrl}
                    alt={member.fullName}
                    fallbackInitials={member.fullName.slice(0, 2).toUpperCase()}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-2xl font-semibold text-[#17211C] leading-snug">
                    {member.fullName}
                  </h2>
                  <p className="mt-1 text-sm text-[#526058]">
                    {member.nickname ? `Sapaan: ${member.nickname}` : member.relationLabel || 'Anggota Keluarga'}
                  </p>
                  <p className={`mt-1 text-xs font-medium ${member.isAlive ? 'text-[#1B4332]' : 'text-[#526058]'}`}>
                    {member.isAlive
                      ? 'Masih hidup'
                      : `Sudah meninggal${member.deathDate ? ` · ${formatDateID(member.deathDate)}` : ''}`}
                    {member.boardRole ? ` · ${member.boardRole}` : ''}
                  </p>
                </div>
              </div>

              {member.bio && (
                <p className="text-sm leading-relaxed text-[#526058]">{member.bio}</p>
              )}

              <dl className="grid grid-cols-1 gap-3 border-y border-[#E2DED4] py-4 text-sm">
                <div className="flex items-center gap-3">
                  <Calendar className="h-4 w-4 shrink-0 text-[#8E6429]" />
                  <div>
                    <dt className="text-xs text-[#526058]">Kelahiran</dt>
                    <dd className="text-[#17211C] tabular-nums">
                      {member.birthPlace ? `${member.birthPlace}, ` : ''}
                      {formatDateID(member.birthDate)}
                      {age !== null ? (member.isAlive ? ` (${age} tahun)` : ` (usia ${age} tahun)`) : ''}
                    </dd>
                  </div>
                </div>
                {!member.isAlive && member.deathDate && (
                  <div className="flex items-center gap-3">
                    <Calendar className="h-4 w-4 shrink-0 text-[#526058]" />
                    <div>
                      <dt className="text-xs text-[#526058]">Tanggal Wafat</dt>
                      <dd className="text-[#17211C] tabular-nums">{formatDateID(member.deathDate)}</dd>
                    </div>
                  </div>
                )}
                {member.anniversaryDate && (
                  <div className="flex items-center gap-3">
                    <Heart className="h-4 w-4 shrink-0 text-[#8E6429]" />
                    <div>
                      <dt className="text-xs text-[#526058]">Anniversary Pernikahan</dt>
                      <dd className="text-[#17211C] tabular-nums">{formatDateID(member.anniversaryDate)}</dd>
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <MapPin className="h-4 w-4 shrink-0 text-[#8E6429]" />
                  <div>
                    <dt className="text-xs text-[#526058]">Domisili</dt>
                    <dd className="text-[#17211C]">{member.city || 'Belum diisi'}</dd>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Briefcase className="h-4 w-4 shrink-0 text-[#8E6429]" />
                  <div>
                    <dt className="text-xs text-[#526058]">Pekerjaan / Aktivitas</dt>
                    <dd className="text-[#17211C]">{member.occupation || 'Belum diisi'}</dd>
                  </div>
                </div>
              </dl>

              {/* Relationships */}
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-[#17211C]">Relasi Keluarga</h3>

                <div>
                  <p className="text-xs text-[#526058] mb-1.5">Orang Tua</p>
                  {parent ? (
                    <button
                      type="button"
                      onClick={() => onSelectMember(parent)}
                      className="flex w-full items-center justify-between rounded-lg border border-[#E2DED4] px-3.5 py-2.5 text-left text-sm hover:border-[#1B4332] transition-colors cursor-pointer"
                    >
                      <span className="font-medium text-[#17211C]">{parent.fullName}</span>
                      <span className="text-xs text-[#526058]">Gen {parent.generation}</span>
                    </button>
                  ) : isAdmin ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(true)}
                        className="rounded-lg border border-[#E2DED4] bg-[#FBFAF7] px-3 py-2 text-xs font-medium text-[#17211C] hover:border-[#1B4332] cursor-pointer"
                      >
                        Pilih Orang Tua dari Daftar
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestRelative(member, 'parent')}
                        className="rounded-lg border border-[#1B4332]/30 bg-[#E7EFEA] px-3 py-2 text-xs font-medium text-[#1B4332] hover:bg-[#DCE7E0] cursor-pointer"
                      >
                        Buat Orang Tua Baru
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-[#526058]">Belum ditautkan</p>
                  )}
                </div>

                {spouse && (
                  <div>
                    <p className="text-xs text-[#526058] mb-1.5">Pasangan</p>
                    <button
                      type="button"
                      onClick={() => onSelectMember(spouse)}
                      className="flex w-full items-center justify-between rounded-lg border border-[#E2DED4] px-3.5 py-2.5 text-left text-sm hover:border-[#1B4332] transition-colors cursor-pointer"
                    >
                      <span className="font-medium text-[#17211C]">{spouse.fullName}</span>
                      <span className="text-xs text-[#8E6429]">{spouse.relationLabel || 'Pasangan'}</span>
                    </button>
                  </div>
                )}

                {spouseParent && (
                  <div>
                    <p className="text-xs text-[#526058] mb-1.5">Orang Tua Pasangan (Leluhur Menantu / Mertua)</p>
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => onSelectMember(spouseParent)}
                        className="flex w-full items-center justify-between rounded-lg border border-[#E2DED4] bg-[#FBFAF7] px-3.5 py-2.5 text-left text-sm hover:border-[#8E6429] transition-colors cursor-pointer"
                      >
                        <span className="font-medium text-[#17211C]">{spouseParent.fullName}</span>
                        <span className="text-xs text-[#8E6429]">Gen {spouseParent.generation}</span>
                      </button>
                      {spouseParentPartner && (
                        <button
                          type="button"
                          onClick={() => onSelectMember(spouseParentPartner)}
                          className="flex w-full items-center justify-between rounded-lg border border-[#E2DED4] bg-[#FBFAF7] px-3.5 py-2.5 text-left text-sm hover:border-[#8E6429] transition-colors cursor-pointer"
                        >
                          <span className="font-medium text-[#17211C]">{spouseParentPartner.fullName}</span>
                          <span className="text-xs text-[#8E6429]">Gen {spouseParentPartner.generation}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {children.length > 0 && (
                  <div>
                    <p className="text-xs text-[#526058] mb-1.5 tabular-nums">Anak ({children.length})</p>
                    <div className="space-y-2">
                      {children.map((child) => (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() => onSelectMember(child)}
                          className="flex w-full items-center justify-between rounded-lg border border-[#E2DED4] px-3.5 py-2.5 text-left text-sm hover:border-[#1B4332] transition-colors cursor-pointer"
                        >
                          <span className="font-medium text-[#17211C]">{child.fullName}</span>
                          <span className="text-xs text-[#526058]">{child.relationLabel || `Gen ${child.generation}`}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {siblings.length > 0 && (
                  <div>
                    <p className="text-xs text-[#526058] mb-1.5 tabular-nums">Saudara Kandung ({siblings.length})</p>
                    <div className="space-y-2">
                      {siblings.map((sib) => (
                        <button
                          key={sib.id}
                          type="button"
                          onClick={() => onSelectMember(sib)}
                          className="flex w-full items-center justify-between rounded-lg border border-[#E2DED4] px-3.5 py-2.5 text-left text-sm hover:border-[#1B4332] transition-colors cursor-pointer"
                        >
                          <span className="font-medium text-[#17211C]">{sib.fullName}</span>
                          <span className="text-xs text-[#526058]">{sib.city || 'Saudara'}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Admin Login Link Status */}
              {isAdmin && member.linkedUid && (
                <div className="rounded-xl border border-[#E2DED4] bg-[#FBFAF7] p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#17211C] flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-[#1B4332]" />
                      <span>Login Tertaut</span>
                    </p>
                    <p className="mt-0.5 text-xs text-[#526058] truncate">
                      {linkedUser ? linkedUser.displayName : `UID: ${member.linkedUid.slice(0, 12)}...`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={resettingLogin}
                    onClick={async () => {
                      setResettingLogin(true);
                      try {
                        await onResetMemberLogin(member);
                      } finally {
                        setResettingLogin(false);
                      }
                    }}
                    className="rounded-lg border border-[#E2DED4] bg-white px-3 py-1.5 text-xs font-medium text-[#8E6429] hover:border-[#8E6429] whitespace-nowrap cursor-pointer"
                  >
                    {resettingLogin ? 'Mereset...' : 'Reset Login'}
                  </button>
                </div>
              )}

              {confirmDelete && isAdmin && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                  <p className="text-sm font-medium text-red-900">
                    Hapus {member.fullName} dari silsilah?
                  </p>
                  <p className="mt-1 text-xs text-red-700">
                    Tindakan ini tidak dapat dibatalkan.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteMember(member.id);
                        onClose();
                      }}
                      className="rounded-lg bg-red-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-800 cursor-pointer"
                    >
                      Ya, Hapus
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-900 cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              <h3 className="font-display text-xl font-semibold text-[#17211C]">Perbarui Profil Anggota</h3>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Nama Lengkap</span>
                <input
                  required
                  maxLength={FIELD_LIMITS.fullName}
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>

              {isAdmin && (
                <div className="space-y-2 rounded-xl bg-[#F6F5F0] p-3.5">
                  <span className="text-xs font-medium text-[#17211C] block">Status Kehidupan</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, isAlive: true, deathDate: '' })}
                      className={`min-h-[38px] rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        form.isAlive
                          ? 'border-[#1B4332] bg-[#1B4332] text-white'
                          : 'border-[#E2DED4] bg-white text-[#526058]'
                      }`}
                    >
                      Masih Hidup
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, isAlive: false })}
                      className={`min-h-[38px] rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        !form.isAlive
                          ? 'border-[#17211C] bg-[#17211C] text-white'
                          : 'border-[#E2DED4] bg-white text-[#526058]'
                      }`}
                    >
                      Sudah Meninggal
                    </button>
                  </div>
                  {!form.isAlive && (
                    <label className="block pt-1">
                      <span className="text-xs text-[#526058]">Tanggal Wafat (opsional)</span>
                      <input
                        type="date"
                        value={form.deathDate}
                        onChange={(e) => setForm({ ...form, deathDate: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm"
                      />
                    </label>
                  )}
                </div>
              )}

              {isAdmin && (
                <div className="space-y-3 rounded-xl border border-[#E2DED4] bg-[#FBFAF7] p-3.5">
                  <p className="text-xs font-semibold text-[#17211C]">Relasi di Pohon Keluarga</p>
                  <label className="block">
                    <span className="text-xs text-[#526058]">Orang Tua (Pilih dari daftar anggota)</span>
                    <select
                      value={form.parentId}
                      onChange={(e) => {
                        const nextParentId = e.target.value;
                        const chosen = allMembers.find((m) => m.id === nextParentId);
                        setForm({
                          ...form,
                          parentId: nextParentId,
                          generation: chosen ? Math.min(12, chosen.generation + 1) : form.generation,
                        });
                      }}
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm"
                    >
                      <option value="">— Tanpa Orang Tua (Leluhur) —</option>
                      {validParentCandidates.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.fullName} (Gen {m.generation})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="col-span-2 block">
                      <span className="text-xs text-[#526058]">Pasangan</span>
                      <select
                        value={form.spouseId}
                        onChange={(e) => setForm({ ...form, spouseId: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm"
                      >
                        <option value="">— Belum ada —</option>
                        {allMembers
                          .filter((m) => m.id !== member.id)
                          .sort((a, b) => a.fullName.localeCompare(b.fullName))
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.fullName}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="col-span-1 block">
                      <span className="text-xs text-[#526058]">Generasi</span>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={form.generation}
                        onChange={(e) => setForm({ ...form, generation: Number(e.target.value) })}
                        className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm tabular-nums"
                      />
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-xs text-[#526058]">Akun Login Tertaut</span>
                    <select
                      value={form.linkedUid}
                      onChange={(e) => setForm({ ...form, linkedUid: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm"
                    >
                      <option value="">— Tidak tertaut —</option>
                      {allUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Nama Panggilan</span>
                  <input
                    maxLength={FIELD_LIMITS.nickname}
                    value={form.nickname}
                    onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Kota Domisili</span>
                  <input
                    maxLength={FIELD_LIMITS.city}
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Tanggal Lahir</span>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Tempat Lahir</span>
                  <input
                    maxLength={FIELD_LIMITS.birthPlace}
                    value={form.birthPlace}
                    onChange={(e) => setForm({ ...form, birthPlace: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Anniversary</span>
                  <input
                    type="date"
                    value={form.anniversaryDate}
                    onChange={(e) => setForm({ ...form, anniversaryDate: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Pekerjaan</span>
                  <input
                    maxLength={FIELD_LIMITS.occupation}
                    value={form.occupation}
                    onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
              </div>
              {isAdmin && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-medium text-[#526058]">Cabang Keluarga</span>
                    <input
                      maxLength={FIELD_LIMITS.branch}
                      value={form.branch}
                      onChange={(e) => setForm({ ...form, branch: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-[#526058]">Peran Pengurus</span>
                    <input
                      maxLength={FIELD_LIMITS.boardRole}
                      value={form.boardRole}
                      onChange={(e) => setForm({ ...form, boardRole: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                    />
                  </label>
                </div>
              )}
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">URL Foto Profil</span>
                <input
                  maxLength={FIELD_LIMITS.photoUrl}
                  placeholder="https://..."
                  value={form.photoUrl}
                  onChange={(e) => setForm({ ...form, photoUrl: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Biografi Singkat</span>
                <textarea
                  rows={3}
                  maxLength={FIELD_LIMITS.memberBio}
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[44px] rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-[44px] rounded-lg border border-[#E2DED4] px-4 py-2 text-sm font-medium text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer Actions */}
        {!editing && (
          <div className="border-t border-[#E2DED4] bg-[#FBFAF7] px-6 py-4 flex flex-wrap items-center gap-2 pb-safe">
            <button
              type="button"
              onClick={() => onRequestRelative(member, 'child')}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] transition-colors cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>{isAdmin ? 'Tambah Relasi' : 'Ajukan Relasi Baru'}</span>
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3.5 py-2 text-xs font-medium text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </button>
            )}
            {isAdmin && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[42px] inline-flex items-center justify-center rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-red-700 hover:bg-red-50 cursor-pointer"
                aria-label="Hapus anggota"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
};
