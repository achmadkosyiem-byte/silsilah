import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { FamilyMember, Gender, RelationType, SecuritySettings } from '../types';
import { sha256Hex } from '../lib/crypto';
import { clip, FIELD_LIMITS } from '../lib/validation';

export interface DirectCreateMemberPayload {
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
  parentId: string;
  targetMemberId: string;
  targetMemberName: string;
  relationType: RelationType;
}

interface RequestMemberModalProps {
  open: boolean;
  onClose: () => void;
  members: FamilyMember[];
  initialTarget?: FamilyMember | null;
  initialRelationType?: RelationType;
  isAdmin: boolean;
  securitySettings: SecuritySettings | null;
  onDirectCreate: (payload: DirectCreateMemberPayload) => Promise<void>;
  onSubmit: (payload: {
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
  }) => Promise<void>;
}

export const RequestMemberModal: React.FC<RequestMemberModalProps> = ({
  open,
  onClose,
  members,
  initialTarget,
  initialRelationType,
  isAdmin,
  securitySettings,
  onDirectCreate,
  onSubmit,
}) => {
  const [fullName, setFullName] = useState('');
  const [nickname, setNickname] = useState('');
  const [gender, setGender] = useState<Gender>('L');
  const [isAlive, setIsAlive] = useState(true);
  const [deathDate, setDeathDate] = useState('');
  const [relationType, setRelationType] = useState<RelationType>('child');
  const [targetMemberId, setTargetMemberId] = useState('');
  const [branch, setBranch] = useState('Keluarga');
  const [birthDate, setBirthDate] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [city, setCity] = useState('');
  const [occupation, setOccupation] = useState('');
  const [anniversaryDate, setAnniversaryDate] = useState('');
  const [bio, setBio] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [verificationNote, setVerificationNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setIsAlive(true);
      setDeathDate('');
      if (initialTarget) {
        setTargetMemberId(initialTarget.id);
        setBranch(initialTarget.branch || 'Keluarga');
        setRelationType(initialRelationType || 'child');
      } else if (members.length > 0) {
        setTargetMemberId(members[0].id);
        setRelationType(initialRelationType || 'child');
      } else {
        setTargetMemberId('');
        setRelationType('root');
      }
    }
  }, [open, initialTarget, initialRelationType, members]);

  if (!open) return null;

  const targetMember = members.find((m) => m.id === targetMemberId);
  const computedGeneration =
    relationType === 'root'
      ? 1
      : relationType === 'spouse'
      ? targetMember?.generation || 1
      : relationType === 'parent'
      ? Math.max(1, (targetMember?.generation || 1) - 1)
      : Math.min(12, (targetMember?.generation || 1) + 1);

  const resetFields = () => {
    setFullName('');
    setNickname('');
    setBirthDate('');
    setDeathDate('');
    setIsAlive(true);
    setBirthPlace('');
    setCity('');
    setOccupation('');
    setAnniversaryDate('');
    setBio('');
    setVerificationCode('');
    setSecurityAnswer('');
    setVerificationNote('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim()) {
      setError('Nama lengkap anggota wajib diisi.');
      return;
    }

    if (!isAdmin) {
      if (verificationCode.trim().length < 4) {
        setError('Masukkan Kode Verifikasi Keluarga minimal 4 digit.');
        return;
      }
      if (!securityAnswer.trim()) {
        setError('Jawaban pertanyaan keamanan keluarga wajib diisi.');
        return;
      }
    }

    const safeTargetId = relationType === 'root' ? '' : targetMember?.id || '';
    const safeTargetName = relationType === 'root' ? '' : targetMember?.fullName || '';

    setSubmitting(true);
    try {
      if (isAdmin) {
        await onDirectCreate({
          fullName: clip(fullName, FIELD_LIMITS.fullName),
          nickname: clip(nickname, FIELD_LIMITS.nickname),
          gender,
          generation: computedGeneration,
          branch: clip(branch, FIELD_LIMITS.branch),
          birthDate: clip(birthDate, 10),
          deathDate: isAlive ? '' : clip(deathDate, 10),
          isAlive,
          birthPlace: clip(birthPlace, FIELD_LIMITS.birthPlace),
          city: clip(city, FIELD_LIMITS.city),
          occupation: clip(occupation, FIELD_LIMITS.occupation),
          bio: clip(bio, FIELD_LIMITS.bio),
          anniversaryDate: clip(anniversaryDate, 10),
          parentId: relationType === 'child' ? safeTargetId : '',
          targetMemberId: safeTargetId,
          targetMemberName: safeTargetName,
          relationType,
        });
      } else {
        const codeHash = await sha256Hex(verificationCode.trim());
        await onSubmit({
          fullName: clip(fullName, FIELD_LIMITS.fullName),
          nickname: clip(nickname, FIELD_LIMITS.nickname),
          gender,
          generation: computedGeneration,
          branch: clip(branch, FIELD_LIMITS.branch),
          birthDate: clip(birthDate, 10),
          deathDate: isAlive ? '' : clip(deathDate, 10),
          isAlive,
          birthPlace: clip(birthPlace, FIELD_LIMITS.birthPlace),
          city: clip(city, FIELD_LIMITS.city),
          occupation: clip(occupation, FIELD_LIMITS.occupation),
          bio: clip(bio, FIELD_LIMITS.requestBio),
          anniversaryDate: clip(anniversaryDate, 10),
          targetMemberId: safeTargetId,
          targetMemberName: safeTargetName,
          relationType,
          verificationCodeHash: codeHash,
          securityAnswer: clip(securityAnswer, FIELD_LIMITS.securityAnswer),
          verificationNote: clip(verificationNote, FIELD_LIMITS.verificationNote),
        });
      }
      resetFields();
      onClose();
    } catch {
      setError(
        isAdmin
          ? 'Gagal menambahkan anggota ke silsilah. Periksa koneksi Anda dan coba kembali.'
          : 'Gagal mengirim pengajuan. Periksa koneksi Anda dan coba kembali.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-label={isAdmin ? 'Tambah anggota keluarga baru' : 'Ajukan anggota keluarga baru'}
        className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-[#E2DED4] bg-white overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#E2DED4] px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#17211C]">
              {isAdmin ? 'Tambah Anggota Keluarga' : 'Ajukan Anggota Keluarga Baru'}
            </h2>
            <p className="text-xs text-[#526058] mt-0.5">
              {isAdmin
                ? 'Anggota langsung tercatat di pohon silsilah tanpa kode verifikasi'
                : 'Masuk antrean persetujuan pengurus dengan verifikasi keamanan tambahan'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
            aria-label="Tutup formulir"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-[#526058]">Nama Lengkap *</span>
              <input
                required
                maxLength={FIELD_LIMITS.fullName}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Bima Sakti Prasetyo"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Nama Panggilan</span>
              <input
                maxLength={FIELD_LIMITS.nickname}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Jenis Kelamin</span>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as Gender)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              >
                <option value="L">Laki-laki</option>
                <option value="P">Perempuan</option>
              </select>
            </label>
          </div>

          {/* Life Status Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <span className="block text-xs font-medium text-[#526058] mb-1">Status Kehidupan</span>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#EFECE4] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsAlive(true);
                    setDeathDate('');
                  }}
                  className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    isAlive ? 'bg-white text-[#1B4332] shadow-xs' : 'text-[#526058]'
                  }`}
                >
                  Masih Hidup
                </button>
                <button
                  type="button"
                  onClick={() => setIsAlive(false)}
                  className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    !isAlive ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
                  }`}
                >
                  Sudah Meninggal
                </button>
              </div>
            </div>
            {!isAlive && (
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Tanggal Wafat</span>
                <input
                  type="date"
                  value={deathDate}
                  onChange={(e) => setDeathDate(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>
            )}
          </div>

          {/* Relation & Parent Assignment */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Jenis Relasi</span>
              <select
                value={relationType}
                onChange={(e) => setRelationType(e.target.value as RelationType)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              >
                <option value="child">Anak dari anggota (pilih orang tua)</option>
                <option value="parent">Orang tua dari anggota terpilih</option>
                <option value="spouse">Pasangan dari anggota</option>
                <option value="root">Leluhur baru (Generasi 1)</option>
              </select>
            </label>
            {relationType !== 'root' && members.length > 0 && (
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">
                  {relationType === 'child'
                    ? 'Pilih Orang Tua dari Daftar Anggota'
                    : relationType === 'parent'
                    ? 'Sebagai Orang Tua Dari'
                    : 'Sebagai Pasangan Dari'}
                </span>
                <select
                  value={targetMemberId}
                  onChange={(e) => setTargetMemberId(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} (Gen {m.generation})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {relationType === 'parent' && targetMember && (
            <p className="rounded-lg bg-[#F6F5F0] border border-[#E2DED4] px-3 py-2 text-xs text-[#526058]">
              {targetMember.generation === 1
                ? `${targetMember.fullName} saat ini di Generasi 1. Menambahkan orang tua akan menempatkan anggota baru di Generasi 1 dan menurunkan ${targetMember.fullName} beserta keturunannya satu tingkat di pohon silsilah.`
                : `Anggota baru akan ditempatkan sebagai orang tua ${targetMember.fullName} pada Generasi ${computedGeneration}.`}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Tanggal Lahir</span>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Tempat Lahir</span>
              <input
                maxLength={FIELD_LIMITS.birthPlace}
                value={birthPlace}
                onChange={(e) => setBirthPlace(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Kota Domisili</span>
              <input
                maxLength={FIELD_LIMITS.city}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Cabang Keluarga</span>
              <input
                maxLength={FIELD_LIMITS.branch}
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Pekerjaan</span>
              <input
                maxLength={FIELD_LIMITS.occupation}
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-[#526058]">Tanggal Anniversary / Pernikahan (opsional)</span>
            <input
              type="date"
              value={anniversaryDate}
              onChange={(e) => setAnniversaryDate(e.target.value)}
              className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-[#526058]">Biografi / Catatan Singkat</span>
            <textarea
              rows={2}
              maxLength={isAdmin ? FIELD_LIMITS.bio : FIELD_LIMITS.requestBio}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Catatan penting mengenai anggota keluarga ini"
              className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
            />
          </label>

          {/* Admin direct mode notice vs Member Security Verification */}
          {isAdmin ? (
            <div className="rounded-xl border border-[#1B4332]/20 bg-[#E7EFEA]/55 p-3.5 flex items-start gap-2.5 text-xs text-[#1B4332]">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Mode pengurus aktif: anggota langsung ditambahkan ke pohon silsilah tanpa perlu memasukkan kode verifikasi maupun pertanyaan keamanan.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-[#1B4332]/20 bg-[#E7EFEA]/55 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#1B4332]">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Verifikasi Keamanan Tambahan</span>
              </div>
              <label className="block">
                <span className="text-xs font-medium text-[#17211C]">
                  Kode Verifikasi Keluarga (di-hash SHA-256 sebelum dikirim) *
                </span>
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={20}
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value)}
                  placeholder="Masukkan PIN keluarga dari pengurus"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm font-mono focus:border-[#1B4332] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#17211C]">
                  {securitySettings?.securityQuestion ||
                    'Sebutkan kota asal leluhur atau saksi pengurus yang mengenal Anda *'}
                </span>
                <input
                  required
                  maxLength={FIELD_LIMITS.securityAnswer}
                  value={securityAnswer}
                  onChange={(e) => setSecurityAnswer(e.target.value)}
                  placeholder="Jawaban verifikasi"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">
                  Catatan Pendukung untuk Pengurus (opsional)
                </span>
                <input
                  maxLength={FIELD_LIMITS.verificationNote}
                  value={verificationNote}
                  onChange={(e) => setVerificationNote(e.target.value)}
                  placeholder="Contoh: Dikenal oleh Pakde Bambang / nomor akta lahir"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </label>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg border border-[#E2DED4] px-4 py-2 text-xs font-medium text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] rounded-lg bg-[#1B4332] px-5 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? isAdmin
                  ? 'Menambahkan...'
                  : 'Mengirim Pengajuan...'
                : isAdmin
                ? 'Tambahkan ke Silsilah'
                : 'Kirim ke Antrean Pengurus'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
