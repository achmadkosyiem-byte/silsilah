import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Lock,
  MapPin,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { FamilyMember, UserPrivateContact, UserProfile } from '../types';
import { calculateAge, formatDayMonthID } from '../lib/dates';
import { clip, FIELD_LIMITS } from '../lib/validation';
import { SafeImage } from './SafeImage';

interface DirectoryViewProps {
  members: FamilyMember[];
  userProfile: UserProfile | null;
  privateContact: UserPrivateContact | null;
  globalSearch: string;
  isAdmin: boolean;
  onSelectMember: (m: FamilyMember) => void;
  onOpenRequestModal: () => void;
  onSaveProfile: (
    profilePatch: Pick<UserProfile, 'displayName' | 'nickname' | 'photoUrl' | 'memberId' | 'city' | 'occupation' | 'bio'>,
    contactPatch: Pick<UserPrivateContact, 'email' | 'phone' | 'whatsapp' | 'address' | 'emergencyContact'>
  ) => Promise<void>;
}

export const DirectoryView: React.FC<DirectoryViewProps> = ({
  members,
  userProfile,
  privateContact,
  globalSearch,
  isAdmin,
  onSelectMember,
  onOpenRequestModal,
  onSaveProfile,
}) => {
  const [localSearch, setLocalSearch] = useState(globalSearch);
  const [genFilter, setGenFilter] = useState<string>('all');
  const [lifeFilter, setLifeFilter] = useState<'all' | 'alive' | 'deceased'>('all');
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  const [form, setForm] = useState({
    displayName: '',
    nickname: '',
    photoUrl: '',
    memberId: '',
    city: '',
    occupation: '',
    bio: '',
    email: '',
    phone: '',
    whatsapp: '',
    address: '',
    emergencyContact: '',
  });

  useEffect(() => {
    setLocalSearch(globalSearch);
  }, [globalSearch]);

  useEffect(() => {
    setForm({
      displayName: userProfile?.displayName || '',
      nickname: userProfile?.nickname || '',
      photoUrl: userProfile?.photoUrl || '',
      memberId: userProfile?.memberId || '',
      city: userProfile?.city || '',
      occupation: userProfile?.occupation || '',
      bio: userProfile?.bio || '',
      email: privateContact?.email || '',
      phone: privateContact?.phone || '',
      whatsapp: privateContact?.whatsapp || '',
      address: privateContact?.address || '',
      emergencyContact: privateContact?.emergencyContact || '',
    });
  }, [userProfile, privateContact]);

  const generations = useMemo(() => {
    const s = new Set<number>();
    members.forEach((m) => s.add(m.generation));
    return ['all', ...Array.from(s).sort((a, b) => a - b).map(String)];
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    return members
      .filter((m) => (genFilter === 'all' ? true : String(m.generation) === genFilter))
      .filter((m) =>
        lifeFilter === 'all' ? true : lifeFilter === 'alive' ? m.isAlive : !m.isAlive
      )
      .filter((m) => {
        if (!q) return true;
        return (
          m.fullName.toLowerCase().includes(q) ||
          m.nickname.toLowerCase().includes(q) ||
          m.city.toLowerCase().includes(q) ||
          m.occupation.toLowerCase().includes(q) ||
          m.branch.toLowerCase().includes(q) ||
          m.boardRole.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.generation - b.generation || a.fullName.localeCompare(b.fullName));
  }, [members, localSearch, genFilter, lifeFilter]);

  const linkedNode = userProfile?.memberId
    ? members.find((m) => m.id === userProfile.memberId)
    : undefined;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.displayName.trim()) return;
    setSaving(true);
    setSavedMsg(false);
    try {
      await onSaveProfile(
        {
          displayName: clip(form.displayName, FIELD_LIMITS.displayName),
          nickname: clip(form.nickname, FIELD_LIMITS.nickname),
          photoUrl: clip(form.photoUrl, FIELD_LIMITS.photoUrl),
          memberId: clip(form.memberId, FIELD_LIMITS.id),
          city: clip(form.city, FIELD_LIMITS.city),
          occupation: clip(form.occupation, FIELD_LIMITS.occupation),
          bio: clip(form.bio, FIELD_LIMITS.bio),
        },
        {
          email: clip(form.email, FIELD_LIMITS.email),
          phone: clip(form.phone, FIELD_LIMITS.phone),
          whatsapp: clip(form.whatsapp, FIELD_LIMITS.phone),
          address: clip(form.address, FIELD_LIMITS.address),
          emergencyContact: clip(form.emergencyContact, FIELD_LIMITS.emergencyContact),
        }
      );
      setSavedMsg(true);
      setShowProfileEditor(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#17211C]">
            Direktori &amp; Profil Anggota
          </h1>
          <p className="mt-1 text-sm text-[#526058]">
            Cari cepat seluruh anggota keluarga dan perbarui informasi pribadi Anda.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenRequestModal}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] transition-colors cursor-pointer"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>{isAdmin ? 'Tambah Anggota Baru' : 'Ajukan Anggota Baru'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Member directory */}
        <section className="lg:col-span-8 space-y-4">
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#526058]" />
                <input
                  type="search"
                  value={localSearch}
                  onChange={(e) => setLocalSearch(e.target.value)}
                  placeholder="Cari nama, kota, pekerjaan, cabang..."
                  className="w-full min-h-[44px] rounded-lg border border-[#E2DED4] bg-white pl-10 pr-4 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1 overflow-x-auto">
                {generations.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenFilter(g)}
                    className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      genFilter === g ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058] hover:text-[#17211C]'
                    }`}
                  >
                    {g === 'all' ? 'Semua' : `Gen ${g}`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1 w-fit">
              {(
                [
                  { id: 'all', label: 'Semua Status' },
                  { id: 'alive', label: 'Masih Hidup' },
                  { id: 'deceased', label: 'Sudah Meninggal' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLifeFilter(opt.id)}
                  className={`min-h-[32px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                    lifeFilter === opt.id
                      ? 'bg-white text-[#17211C] shadow-xs'
                      : 'text-[#526058] hover:text-[#17211C]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E2DED4] bg-white divide-y divide-[#EFECE4]">
            {filteredMembers.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#526058]">
                Tidak ada anggota keluarga yang cocok dengan pencarian Anda.
              </div>
            ) : (
              filteredMembers.map((m) => {
                const age = calculateAge(m.birthDate, m.deathDate, m.isAlive);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMember(m)}
                    className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-[#FBFAF7] transition-colors cursor-pointer"
                  >
                    <div
                      className={`h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[#E2DED4] ${
                        !m.isAlive ? 'grayscale opacity-80' : ''
                      }`}
                    >
                      <SafeImage
                        src={m.photoUrl}
                        alt={m.fullName}
                        fallbackInitials={m.fullName.slice(0, 2).toUpperCase()}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <p className="text-sm font-semibold text-[#17211C] truncate">
                          {m.fullName}
                        </p>
                        {m.boardRole && (
                          <span className="text-xs font-medium text-[#8E6429]">
                            {m.boardRole}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#526058]">
                        <span>Gen {m.generation}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {m.isAlive
                            ? 'Masih hidup'
                            : `Sudah meninggal${m.deathDate ? ` (${m.deathDate.slice(0, 4)})` : ''}`}
                        </span>
                        {m.city && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {m.city}
                            </span>
                          </>
                        )}
                      </p>
                      {m.occupation && (
                        <p className="mt-0.5 text-xs text-[#526058] inline-flex items-center gap-1">
                          <Briefcase className="h-3 w-3" />
                          <span>{m.occupation}</span>
                        </p>
                      )}
                    </div>
                    <div className="hidden sm:block text-right shrink-0 text-xs text-[#526058] tabular-nums">
                      <p>{m.birthDate ? formatDayMonthID(m.birthDate) : '—'}</p>
                      <p className="mt-0.5">{age !== null ? (m.isAlive ? `${age} thn` : `Wafat ${age} thn`) : ''}</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right column: My Profile card & isolated private contact editor */}
        <aside className="lg:col-span-4 rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-[#E2DED4]">
                <SafeImage
                  src={userProfile?.photoUrl}
                  alt={userProfile?.displayName || 'Profil Saya'}
                  fallbackInitials={(userProfile?.displayName || 'S').slice(0, 2).toUpperCase()}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#17211C] truncate font-sans">
                  {userProfile?.displayName || 'Profil Saya'}
                </h2>
                <p className="text-xs text-[#526058] truncate">
                  {userProfile?.city || 'Lengkapi informasi pribadi'}
                </p>
              </div>
            </div>
            <UserCheck className="h-4 w-4 text-[#1B4332] shrink-0" />
          </div>

          {!showProfileEditor ? (
            <div className="space-y-4">
              <dl className="space-y-2.5 text-sm border-t border-[#EFECE4] pt-4">
                <div>
                  <dt className="text-xs text-[#526058]">Terhubung di Silsilah</dt>
                  <dd className="font-medium text-[#17211C]">
                    {linkedNode ? `${linkedNode.fullName} (Gen ${linkedNode.generation})` : 'Belum ditautkan'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#526058]">Pekerjaan</dt>
                  <dd className="text-[#17211C]">{userProfile?.occupation || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#526058]">Biografi</dt>
                  <dd className="text-[#526058] text-xs leading-relaxed">
                    {userProfile?.bio || 'Belum ada catatan biografi.'}
                  </dd>
                </div>
              </dl>

              <div className="rounded-xl bg-[#F6F5F0] p-3.5 text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-medium text-[#1B4332]">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Kontak Pribadi Terisolasi</span>
                </div>
                <p className="text-[#526058]">
                  Hanya terlihat oleh Anda dan pengurus keluarga.
                </p>
                <p className="text-[#17211C] tabular-nums">
                  WA: {privateContact?.whatsapp || privateContact?.phone || '—'}
                </p>
                <p className="text-[#17211C] truncate">
                  Alamat: {privateContact?.address || '—'}
                </p>
              </div>

              {savedMsg && (
                <p className="text-xs font-medium text-[#1B4332]">
                  Profil dan kontak pribadi berhasil diperbarui.
                </p>
              )}

              <button
                type="button"
                onClick={() => setShowProfileEditor(true)}
                className="w-full min-h-[42px] rounded-lg border border-[#1B4332] bg-white px-4 py-2 text-xs font-medium text-[#1B4332] hover:bg-[#E7EFEA] transition-colors cursor-pointer"
              >
                Perbarui Profil Saya
              </button>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-3 border-t border-[#EFECE4] pt-4">
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Nama Tampilan *</span>
                <input
                  required
                  maxLength={FIELD_LIMITS.displayName}
                  value={form.displayName}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Sapaan</span>
                  <input
                    maxLength={FIELD_LIMITS.nickname}
                    value={form.nickname}
                    onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#526058]">Kota</span>
                  <input
                    maxLength={FIELD_LIMITS.city}
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
              </div>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Tautkan ke Simpul Silsilah</span>
                <select
                  value={form.memberId}
                  onChange={(e) => setForm({ ...form, memberId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                >
                  <option value="">Belum ditautkan</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} (Gen {m.generation})
                    </option>
                  ))}
                </select>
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
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Biografi Singkat</span>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.bio}
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>

              <div className="pt-2 border-t border-[#EFECE4] space-y-2.5">
                <p className="text-xs font-medium text-[#1B4332] flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Kontak Pribadi (Privat)</span>
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="text-xs text-[#526058]">No. Telepon</span>
                    <input
                      maxLength={FIELD_LIMITS.phone}
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-[#526058]">WhatsApp</span>
                    <input
                      maxLength={FIELD_LIMITS.phone}
                      value={form.whatsapp}
                      onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="text-xs text-[#526058]">Alamat Domisili</span>
                  <input
                    maxLength={FIELD_LIMITS.address}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#526058]">Kontak Darurat</span>
                  <input
                    maxLength={FIELD_LIMITS.emergencyContact}
                    value={form.emergencyContact}
                    onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[42px] rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowProfileEditor(false)}
                  className="min-h-[42px] rounded-lg border border-[#E2DED4] px-4 py-2 text-xs font-medium text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
};
