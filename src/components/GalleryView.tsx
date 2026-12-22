import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  ImagePlus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { GalleryPhoto, PhotoAlbum } from '../types';
import { formatDateID } from '../lib/dates';
import { compressImageToDataUrl } from '../lib/localStore';
import { clip, FIELD_LIMITS, isValidUrlOrLocalPath } from '../lib/validation';
import { SafeImage } from './SafeImage';

interface GalleryViewProps {
  albums: PhotoAlbum[];
  photos: GalleryPhoto[];
  currentUid: string;
  isAdmin: boolean;
  onCreateAlbum: (payload: {
    title: string;
    description: string;
    coverUrl: string;
    year: number;
  }) => Promise<void>;
  onAddPhoto: (payload: {
    albumId: string;
    title: string;
    caption: string;
    imageUrl: string;
    takenDate: string;
  }) => Promise<void>;
  onDeletePhoto: (id: string) => Promise<void>;
}

export const GalleryView: React.FC<GalleryViewProps> = ({
  albums,
  photos,
  currentUid,
  isAdmin,
  onCreateAlbum,
  onAddPhoto,
  onDeletePhoto,
}) => {
  const [activeAlbumId, setActiveAlbumId] = useState<string>('all');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [showAlbumModal, setShowAlbumModal] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);

  const [albumForm, setAlbumForm] = useState({
    title: '',
    description: '',
    coverUrl: '',
    year: String(new Date().getFullYear()),
  });
  const [photoForm, setPhotoForm] = useState({
    albumId: '',
    title: '',
    caption: '',
    imageUrl: '',
    takenDate: '',
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const filteredPhotos = useMemo(() => {
    const list = activeAlbumId === 'all' ? photos : photos.filter((p) => p.albumId === activeAlbumId);
    return [...list].sort((a, b) => (b.takenDate || '').localeCompare(a.takenDate || ''));
  }, [photos, activeAlbumId]);

  const countByAlbum = useMemo(() => {
    const map = new Map<string, number>();
    photos.forEach((p) => map.set(p.albumId, (map.get(p.albumId) || 0) + 1));
    return map;
  }, [photos]);

  const activeLightbox = lightboxIdx !== null ? filteredPhotos[lightboxIdx] : null;

  const handleAlbumSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!albumForm.title.trim()) return;
    setSaving(true);
    try {
      await onCreateAlbum({
        title: clip(albumForm.title, FIELD_LIMITS.albumTitle),
        description: clip(albumForm.description, FIELD_LIMITS.albumDescription),
        coverUrl: isValidUrlOrLocalPath(albumForm.coverUrl)
          ? clip(albumForm.coverUrl, FIELD_LIMITS.photoUrl)
          : '',
        year: Math.min(2100, Math.max(1900, Number(albumForm.year) || new Date().getFullYear())),
      });
      setAlbumForm({ title: '', description: '', coverUrl: '', year: String(new Date().getFullYear()) });
      setShowAlbumModal(false);
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    const chosenAlbum = photoForm.albumId || albums[0]?.id;
    if (!chosenAlbum) {
      setUploadError('Buat album terlebih dahulu sebelum mengunggah foto.');
      return;
    }
    if (!photoForm.title.trim()) {
      setUploadError('Judul foto wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      let finalUrl = photoForm.imageUrl.trim();
      if (selectedFile) {
        if (selectedFile.size > 5 * 1024 * 1024) {
          setUploadError('Ukuran foto maksimal 5 MB.');
          setSaving(false);
          return;
        }
        try {
          finalUrl = await compressImageToDataUrl(selectedFile, 960, 0.72);
        } catch (err) {
          setUploadError(
            err instanceof Error
              ? err.message
              : 'Gagal memproses berkas foto. Anda dapat menempelkan tautan URL gambar secara langsung di bawah.'
          );
          setSaving(false);
          return;
        }
      }

      if (!finalUrl || !isValidUrlOrLocalPath(finalUrl)) {
        setUploadError('Pilih berkas foto atau masukkan tautan URL gambar yang valid.');
        setSaving(false);
        return;
      }

      const safeImageUrl = finalUrl.startsWith('data:image/')
        ? finalUrl
        : clip(finalUrl, FIELD_LIMITS.photoUrl);

      await onAddPhoto({
        albumId: chosenAlbum,
        title: clip(photoForm.title, FIELD_LIMITS.photoTitle),
        caption: clip(photoForm.caption, FIELD_LIMITS.photoCaption),
        imageUrl: safeImageUrl,
        takenDate: clip(photoForm.takenDate, 20),
      });

      setPhotoForm({ albumId: chosenAlbum, title: '', caption: '', imageUrl: '', takenDate: '' });
      setSelectedFile(null);
      setShowPhotoModal(false);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan foto ke penyimpanan lokal.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#17211C]">
            Galeri &amp; Album Bersama
          </h1>
          <p className="mt-1 text-sm text-[#526058]">
            Simpan dokumentasi reuni, arsip tempo dulu, dan momen penting seluruh keluarga.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAlbumModal(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#E2DED4] bg-white px-4 py-2 text-xs font-medium text-[#17211C] hover:bg-[#EFECE4] transition-colors cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Album Baru</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPhotoForm((prev) => ({ ...prev, albumId: activeAlbumId !== 'all' ? activeAlbumId : albums[0]?.id || '' }));
              setUploadError(null);
              setShowPhotoModal(true);
            }}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] transition-colors cursor-pointer"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Unggah Foto</span>
          </button>
        </div>
      </div>

      {/* Album Selector Grid */}
      {albums.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => setActiveAlbumId('all')}
            className={`rounded-2xl border p-5 text-left transition-all cursor-pointer flex flex-col justify-between min-h-[140px] ${
              activeAlbumId === 'all'
                ? 'border-[#1B4332] bg-[#1B4332] text-white'
                : 'border-[#E2DED4] bg-white text-[#17211C] hover:border-[#1B4332]/40'
            }`}
          >
            <p className={`text-xs ${activeAlbumId === 'all' ? 'text-white/75' : 'text-[#526058]'}`}>
              Semua Koleksi
            </p>
            <div>
              <p className="font-display text-2xl font-semibold tabular-nums">{photos.length}</p>
              <p className={`text-xs mt-0.5 ${activeAlbumId === 'all' ? 'text-white/80' : 'text-[#526058]'}`}>
                Foto tersimpan di {albums.length} album
              </p>
            </div>
          </button>

          {albums.map((alb) => {
            const active = activeAlbumId === alb.id;
            const count = countByAlbum.get(alb.id) || 0;
            return (
              <button
                key={alb.id}
                type="button"
                onClick={() => setActiveAlbumId(alb.id)}
                className={`group overflow-hidden rounded-2xl border bg-white text-left transition-all cursor-pointer ${
                  active ? 'border-[#1B4332] ring-2 ring-[#1B4332]/15' : 'border-[#E2DED4] hover:border-[#1B4332]/40'
                }`}
              >
                <div className="relative h-28 w-full overflow-hidden">
                  <SafeImage
                    src={alb.coverUrl}
                    alt={alb.title}
                    fallbackLabel={alb.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" />
                  <p className="absolute bottom-2.5 left-3 right-3 text-xs text-white/90 tabular-nums">
                    {alb.year} · {count} foto
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-sm font-semibold text-[#17211C] truncate">{alb.title}</p>
                  <p className="mt-0.5 text-xs text-[#526058] truncate">{alb.description || 'Album keluarga'}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Photo Grid */}
      {filteredPhotos.length === 0 ? (
        <div className="rounded-2xl border border-[#E2DED4] bg-white p-12 text-center">
          <p className="font-display text-xl font-semibold text-[#17211C]">
            Belum ada foto di koleksi ini
          </p>
          <p className="mt-2 text-sm text-[#526058]">
            Mulai bagikan kenangan keluarga dengan membuat album atau mengunggah foto pertama.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPhotos.map((photo, index) => {
            const album = albums.find((a) => a.id === photo.albumId);
            return (
              <figure
                key={photo.id}
                className="group overflow-hidden rounded-2xl border border-[#E2DED4] bg-white flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxIdx(index)}
                  className="relative aspect-[4/3] w-full overflow-hidden bg-[#EFECE4] cursor-pointer text-left"
                >
                  <SafeImage
                    src={photo.imageUrl}
                    alt={photo.title}
                    fallbackLabel={photo.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </button>
                <figcaption className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[#17211C]">{photo.title}</h3>
                    {photo.caption && (
                      <p className="mt-1 text-xs text-[#526058] leading-relaxed line-clamp-2">
                        {photo.caption}
                      </p>
                    )}
                  </div>
                  <div className="mt-3 pt-3 border-t border-[#EFECE4] flex items-center justify-between gap-2 text-[11px] text-[#526058]">
                    <span className="truncate">
                      {album?.title || 'Album'} · {photo.takenDate ? formatDateID(photo.takenDate, true) : photo.uploaderName}
                    </span>
                    {(isAdmin || photo.uploaderId === currentUid) && (
                      <button
                        type="button"
                        onClick={() => onDeletePhoto(photo.id)}
                        className="rounded p-1 text-[#526058] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                        aria-label={`Hapus foto ${photo.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}

      {/* Lightbox */}
      {activeLightbox && lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          role="dialog"
          aria-label={activeLightbox.title}
        >
          <button
            type="button"
            onClick={() => setLightboxIdx(null)}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
            aria-label="Tutup pratinjau foto"
          >
            <X className="h-5 w-5" />
          </button>

          {filteredPhotos.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setLightboxIdx((lightboxIdx - 1 + filteredPhotos.length) % filteredPhotos.length)}
                className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
                aria-label="Foto sebelumnya"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxIdx((lightboxIdx + 1) % filteredPhotos.length)}
                className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
                aria-label="Foto berikutnya"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          <div className="max-w-4xl w-full flex flex-col items-center gap-4">
            <img
              src={activeLightbox.imageUrl}
              alt={activeLightbox.title}
              referrerPolicy="no-referrer"
              className="max-h-[72vh] w-auto rounded-xl object-contain"
            />
            <div className="text-center text-white max-w-xl">
              <h3 className="font-display text-xl font-semibold">{activeLightbox.title}</h3>
              {activeLightbox.caption && (
                <p className="mt-1 text-sm text-white/80">{activeLightbox.caption}</p>
              )}
              <p className="mt-2 text-xs text-white/60">
                Diunggah oleh {activeLightbox.uploaderName}
                {activeLightbox.takenDate ? ` · ${formatDateID(activeLightbox.takenDate)}` : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Create Album Modal */}
      {showAlbumModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAlbumSubmit}
            className="w-full max-w-md rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#17211C]">Buat Album Baru</h2>
              <button
                type="button"
                onClick={() => setShowAlbumModal(false)}
                className="rounded-lg p-1.5 text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Judul Album *</span>
              <input
                required
                maxLength={FIELD_LIMITS.albumTitle}
                value={albumForm.title}
                onChange={(e) => setAlbumForm({ ...albumForm, title: e.target.value })}
                placeholder="Contoh: Reuni Akbar 2026"
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Tahun</span>
              <input
                type="number"
                min={1900}
                max={2100}
                value={albumForm.year}
                onChange={(e) => setAlbumForm({ ...albumForm, year: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">URL Sampul Album (opsional)</span>
              <input
                maxLength={FIELD_LIMITS.photoUrl}
                value={albumForm.coverUrl}
                onChange={(e) => setAlbumForm({ ...albumForm, coverUrl: e.target.value })}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Deskripsi Singkat</span>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.albumDescription}
                value={albumForm.description}
                onChange={(e) => setAlbumForm({ ...albumForm, description: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAlbumModal(false)}
                className="min-h-[40px] rounded-lg border border-[#E2DED4] px-4 py-2 text-xs font-medium text-[#526058] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-[#1B4332] px-5 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Buat Album'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Photo Modal */}
      {showPhotoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handlePhotoSubmit}
            className="w-full max-w-md rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#17211C]">Unggah Foto Kenangan</h2>
              <button
                type="button"
                onClick={() => setShowPhotoModal(false)}
                className="rounded-lg p-1.5 text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Pilih Album *</span>
              <select
                required
                value={photoForm.albumId}
                onChange={(e) => setPhotoForm({ ...photoForm, albumId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              >
                {albums.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.year})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Judul Foto *</span>
              <input
                required
                maxLength={FIELD_LIMITS.photoTitle}
                value={photoForm.title}
                onChange={(e) => setPhotoForm({ ...photoForm, title: e.target.value })}
                placeholder="Contoh: Makan Siang Bersama di Joglo"
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#C5C0B4] bg-[#FBFAF7] p-4 text-center hover:border-[#1B4332] transition-colors">
              <Upload className="h-5 w-5 text-[#1B4332]" />
              <span className="mt-1.5 text-xs font-medium text-[#17211C]">
                {selectedFile ? selectedFile.name : 'Pilih berkas gambar dari perangkat (maks. 5 MB)'}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Atau tempelkan URL gambar langsung</span>
              <input
                maxLength={FIELD_LIMITS.photoUrl}
                value={photoForm.imageUrl}
                onChange={(e) => setPhotoForm({ ...photoForm, imageUrl: e.target.value })}
                placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Tanggal Diambil</span>
              <input
                type="date"
                value={photoForm.takenDate}
                onChange={(e) => setPhotoForm({ ...photoForm, takenDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Cerita / Keterangan Foto</span>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.photoCaption}
                value={photoForm.caption}
                onChange={(e) => setPhotoForm({ ...photoForm, caption: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>

            {uploadError && (
              <p role="alert" className="text-xs font-medium text-red-700 leading-relaxed">
                {uploadError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPhotoModal(false)}
                className="min-h-[40px] rounded-lg border border-[#E2DED4] px-4 py-2 text-xs font-medium text-[#526058] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-[#1B4332] px-5 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Mengunggah...' : 'Simpan Foto'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
