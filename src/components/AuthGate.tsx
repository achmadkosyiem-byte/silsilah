import React, { useEffect, useState } from 'react';
import { CalendarDays, Eye, EyeOff, Lock, ShieldCheck, Trees } from 'lucide-react';
import { fetchAuthStatus } from '../lib/apiClient';
import { ASSETS } from '../lib/seedData';
import { PWAInstallButton } from './PWAControls';
import { SafeImage } from './SafeImage';

interface AuthGateProps {
  onLogin: (payload: { email: string; password: string }) => Promise<void>;
  onRegister: (payload: { displayName: string; email: string; password: string }) => Promise<void>;
  loading: boolean;
  error: string | null;
  onClearError?: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  onLogin,
  onRegister,
  loading,
  error,
  onClearError,
}) => {
  const [hasAccounts, setHasAccounts] = useState(true);
  const [mode, setMode] = useState<'login' | 'register'>('login');

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((res) => {
        if (!active) return;
        setHasAccounts(res.hasUsers);
        if (!res.hasUsers) setMode('register');
      })
      .catch(() => {
        // default to login form
      });
    return () => {
      active = false;
    };
  }, []);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    onClearError?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'register') {
      await onRegister({ displayName, email, password });
    } else {
      await onLogin({ email, password });
    }
  };

  const scrollToForm = () => {
    const el = document.getElementById('form-akses');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="min-h-screen bg-[#F6F5F0] text-[#17211C] flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="w-full border-b border-[#E2DED4] bg-[#F6F5F0]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-5 sm:px-8 h-16">
          <span className="font-display text-2xl font-semibold tracking-tight text-[#1B4332] whitespace-nowrap shrink-0">
            Sanak
          </span>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#526058]">
            <a href="#ringkasan" className="hover:text-[#17211C] transition-colors whitespace-nowrap shrink-0">
              Ringkasan
            </a>
            <a href="#keamanan" className="hover:text-[#17211C] transition-colors whitespace-nowrap shrink-0">
              Keamanan
            </a>
            <a href="#fitur" className="hover:text-[#17211C] transition-colors whitespace-nowrap shrink-0">
              Fitur Utama
            </a>
          </nav>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={scrollToForm}
              className="min-h-[40px] rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {mode === 'login' ? 'Masuk' : 'Daftar'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section id="ringkasan" className="mx-auto max-w-6xl px-5 sm:px-8 py-10 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#8E6429]">
                Arsip Silsilah Digital · Database SQLite · Role &amp; Hirarki
              </p>
              <h1 className="mt-3 font-display text-3xl sm:text-5xl font-semibold leading-[1.1] tracking-tight text-[#17211C]">
                Merawat ikatan keluarga lintas generasi dalam satu ruang pribadi.
              </h1>
              <p className="mt-4 text-sm sm:text-base leading-relaxed text-[#526058] max-w-xl">
                Dilengkapi database server mandiri dengan hirarki peran (Super Admin, Pengurus Inti, Koordinator Cabang, Anggota) serta sinkronisasi antar perangkat tanpa Firebase.
              </p>

              {/* Server Auth Card */}
              <div
                id="form-akses"
                className="mt-7 w-full max-w-md rounded-2xl border border-[#E2DED4] bg-white p-5 sm:p-6 shadow-xs"
              >
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#EFECE4] p-1 mb-5">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className={`min-h-[38px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      mode === 'login' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
                    }`}
                  >
                    Masuk Akun
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className={`min-h-[38px] rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      mode === 'register' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058]'
                    }`}
                  >
                    Daftar Baru
                  </button>
                </div>

                {mode === 'register' && !hasAccounts && (
                  <p className="mb-4 rounded-lg border border-[#1B4332]/20 bg-[#E7EFEA]/60 px-3 py-2 text-xs text-[#1B4332] leading-relaxed">
                    Database belum memiliki akun. Akun pertama yang didaftarkan otomatis menjadi <strong>Super Admin</strong> (otoritas tertinggi).
                  </p>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5">
                  {mode === 'register' && (
                    <label className="block">
                      <span className="text-xs font-medium text-[#526058]">Nama Lengkap</span>
                      <input
                        type="text"
                        required
                        autoComplete="name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Contoh: Dimas Arya Prasetyo"
                        className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-[#FBFAF7] px-3 py-2 text-sm text-[#17211C] focus:border-[#1B4332] focus:bg-white focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="block">
                    <span className="text-xs font-medium text-[#526058]">Email</span>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nama@keluarga.id"
                      className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-[#FBFAF7] px-3 py-2 text-sm text-[#17211C] focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-[#526058]">Kata Sandi</span>
                    <div className="relative mt-1">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'register' ? 'Minimal 6 karakter' : 'Masukkan kata sandi'}
                        className="w-full min-h-[42px] rounded-lg border border-[#E2DED4] bg-[#FBFAF7] pl-3 pr-10 py-2 text-sm text-[#17211C] focus:border-[#1B4332] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[#526058] hover:text-[#17211C] cursor-pointer"
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </label>

                  {error && (
                    <p role="alert" className="text-xs font-medium text-red-700 leading-relaxed">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[44px] rounded-lg bg-[#1B4332] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#143326] transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {loading
                      ? 'Memproses...'
                      : mode === 'register'
                      ? 'Daftar & Masuk'
                      : 'Masuk ke Silsilah'}
                  </button>
                </form>
              </div>

              <div className="mt-6 pt-5 border-t border-[#E2DED4] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#526058]">
                <span>Sandi di-hash PBKDF2</span>
                <span aria-hidden="true">·</span>
                <span>Cadangan Ekspor/Impor JSON</span>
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
                  Zoom, geser, lacak garis keturunan kedua pihak secara setara, dan cari anggota menurut generasi.
                </p>
              </div>
              <div>
                <ShieldCheck className="h-5 w-5 text-[#1B4332]" />
                <h2 className="mt-3 text-base font-semibold text-[#17211C] font-sans">
                  Mandiri Tanpa Firebase
                </h2>
                <p className="mt-1.5 text-sm text-[#526058] leading-relaxed">
                  Langsung berjalan sebagai situs statis di aaPanel atau Cloudflare Tunnel tanpa konfigurasi domain atau API luar.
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
                  Pesan grup dienkripsi di perangkat menggunakan AES-GCM-256 sebelum disimpan sehingga tetap terlindungi.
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
