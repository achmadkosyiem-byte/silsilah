import React from 'react';
import { CalendarDays, Lock, ShieldCheck, Trees } from 'lucide-react';
import { ASSETS } from '../lib/seedData';
import { PWAInstallButton } from './PWAControls';
import { SafeImage } from './SafeImage';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onSignIn, loading, error }) => {
  return (
    <div className="min-h-screen bg-[#F6F5F0] text-[#17211C] flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="w-full border-b border-[#E2DED4] bg-[#F6F5F0]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-5 sm:px-8 h-16">
          <span className="font-display text-2xl font-semibold tracking-tight text-[#1B4332] whitespace-nowrap shrink-0">
            Sanak
          </span>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#526058]">
            <a href="#ringkasan" className="hover:text-[#17211C] transition-colors whitespace-nowrap shrink-0">Ringkasan</a>
            <a href="#keamanan" className="hover:text-[#17211C] transition-colors whitespace-nowrap shrink-0">Keamanan</a>
            <a href="#fitur" className="hover:text-[#17211C] transition-colors whitespace-nowrap shrink-0">Fitur Utama</a>
          </nav>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="min-h-[40px] rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Memproses...' : 'Masuk'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section id="ringkasan" className="mx-auto max-w-6xl px-5 sm:px-8 py-12 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#8E6429]">
                Arsip Silsilah Digital · Web &amp; Android (PWA)
              </p>
              <h1 className="mt-4 font-display text-4xl sm:text-5xl font-semibold leading-[1.1] tracking-tight text-[#17211C]">
                Merawat ikatan keluarga lintas generasi dalam satu ruang yang aman.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-[#526058] max-w-xl">
                Catat hubungan silsilah secara dinamis, perbarui profil pribadi masing-masing, simpan album foto kenangan bersama, atur jadwal acara dengan pengingat hari penting, serta berdiskusi melalui obrolan grup terenkripsi.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={loading}
                  className="inline-flex min-h-[48px] items-center justify-center gap-3 rounded-lg bg-[#1B4332] px-6 py-3 text-sm font-medium text-white hover:bg-[#143326] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="currentColor" d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z" />
                  </svg>
                  <span>{loading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
                </button>
              </div>

              {error && (
                <p role="alert" className="mt-4 text-sm font-medium text-red-700">
                  {error}
                </p>
              )}

              <div className="mt-8 pt-6 border-t border-[#E2DED4] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#526058]">
                <span>Akses terverifikasi</span>
                <span aria-hidden="true">·</span>
                <span>Persetujuan pengurus</span>
                <span aria-hidden="true">·</span>
                <span>Enkripsi AES-GCM-256</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-72 sm:h-96 lg:h-full min-h-[340px] w-full overflow-hidden rounded-2xl border border-[#E2DED4] bg-white">
                <SafeImage
                  src={ASSETS.heroBanner}
                  alt="Suasana kumpul keluarga besar Indonesia di beranda joglo yang asri"
                  className="h-full w-full object-cover"
                  fallbackLabel="Rumah Keluarga"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Feature Overview Grid */}
        <section id="fitur" className="border-t border-[#E2DED4] bg-white">
          <div className="mx-auto max-w-6xl px-5 sm:px-8 py-14">
            <div id="keamanan" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
              <div>
                <Trees className="h-5 w-5 text-[#1B4332]" />
                <h2 className="mt-3 text-base font-semibold text-[#17211C] font-sans">
                  Pohon Keluarga Dinamis
                </h2>
                <p className="mt-1.5 text-sm text-[#526058] leading-relaxed">
                  Zoom, geser, lacak garis keturunan langsung, dan cari anggota secara cepat menurut generasi atau cabang.
                </p>
              </div>
              <div>
                <ShieldCheck className="h-5 w-5 text-[#1B4332]" />
                <h2 className="mt-3 text-base font-semibold text-[#17211C] font-sans">
                  Persetujuan Pengurus
                </h2>
                <p className="mt-1.5 text-sm text-[#526058] leading-relaxed">
                  Penambahan anggota baru melewati antrean verifikasi pengurus beserta kode keamanan keluarga dan pertanyaan arsip.
                </p>
              </div>
              <div>
                <CalendarDays className="h-5 w-5 text-[#1B4332]" />
                <h2 className="mt-3 text-base font-semibold text-[#17211C] font-sans">
                  Kalender &amp; Pengingat
                </h2>
                <p className="mt-1.5 text-sm text-[#526058] leading-relaxed">
                  Jadwal acara terintegrasi dengan RSVP serta pengingat otomatis ulang tahun dan anniversary keluarga.
                </p>
              </div>
              <div>
                <Lock className="h-5 w-5 text-[#1B4332]" />
                <h2 className="mt-3 text-base font-semibold text-[#17211C] font-sans">
                  Obrolan Terenkripsi
                </h2>
                <p className="mt-1.5 text-sm text-[#526058] leading-relaxed">
                  Pesan grup dienkripsi di perangkat menggunakan AES-GCM-256 sebelum dikirim sehingga hanya pemilik kunci keluarga yang dapat membacanya.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2DED4] bg-[#F6F5F0] py-6">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#526058]">
          <span>Sanak — Arsip Silsilah &amp; Komunikasi Keluarga</span>
          <span>Dapat dipasang di Android melalui menu browser atau tombol Pasang App</span>
        </div>
      </footer>
    </div>
  );
};
