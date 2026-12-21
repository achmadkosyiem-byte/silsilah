import React, { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Download,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Tag,
} from 'lucide-react';

interface GitHubUpdatePanelProps {
  onAnnounceUpdate: (title: string, body: string) => Promise<void>;
}

interface StoredGitHubConfig {
  repo: string;
  branch: string;
  currentVersion: string;
  currentSha: string;
  lastCheckedAt: string;
}

interface GitHubRelease {
  tagName: string;
  name: string;
  body: string;
  publishedAt: string;
  htmlUrl: string;
  zipballUrl: string;
}

interface GitHubCommit {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  date: string;
  htmlUrl: string;
}

const STORAGE_KEY = 'sanak_github_update_config';
const REPO_REGEX = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;
const BRANCH_REGEX = /^[a-zA-Z0-9._/-]{1,80}$/;

function normalizeRepoInput(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^https?:\/\/(?:www\.)?github\.com\/([^/\s]+\/[^/\s?#]+?)(?:\.git|\/.*)?$/i);
  if (match?.[1]) return match[1];
  return trimmed.replace(/^\/+|\/+$/g, '');
}

function isSafeGitHubUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' || parsed.hostname === 'api.github.com')
    );
  } catch {
    return false;
  }
}

function loadConfig(): StoredGitHubConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredGitHubConfig>;
      return {
        repo: parsed.repo || '',
        branch: parsed.branch || 'main',
        currentVersion: parsed.currentVersion || 'v1.0.0',
        currentSha: parsed.currentSha || '',
        lastCheckedAt: parsed.lastCheckedAt || '',
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    repo: '',
    branch: 'main',
    currentVersion: 'v1.0.0',
    currentSha: '',
    lastCheckedAt: '',
  };
}

function saveConfig(cfg: StoredGitHubConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

function formatDateTimeID(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const GitHubUpdatePanel: React.FC<GitHubUpdatePanelProps> = ({ onAnnounceUpdate }) => {
  const [config, setConfig] = useState<StoredGitHubConfig>(() => loadConfig());
  const [repoInput, setRepoInput] = useState(config.repo);
  const [branchInput, setBranchInput] = useState(config.branch);
  const [versionInput, setVersionInput] = useState(config.currentVersion);

  const [checking, setChecking] = useState(false);
  const [refreshingApp, setRefreshingApp] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [release, setRelease] = useState<GitHubRelease | null>(null);
  const [commits, setCommits] = useState<GitHubCommit[]>([]);
  const [hasChecked, setHasChecked] = useState(false);

  const handleSaveAndCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);

    const cleanRepo = normalizeRepoInput(repoInput);
    const cleanBranch = branchInput.trim() || 'main';
    const cleanVersion = versionInput.trim() || 'v1.0.0';

    if (!REPO_REGEX.test(cleanRepo)) {
      setError('Masukkan repositori GitHub yang valid dengan format pemilik/nama-repo (contoh: nama/sanak-keluarga).');
      return;
    }
    if (!BRANCH_REGEX.test(cleanBranch) || cleanBranch.includes('..')) {
      setError('Nama branch tidak valid.');
      return;
    }

    setRepoInput(cleanRepo);
    setBranchInput(cleanBranch);
    setVersionInput(cleanVersion);
    setChecking(true);

    try {
      const headers = { Accept: 'application/vnd.github+json' };
      const encodedBranch = encodeURIComponent(cleanBranch);
      const [relRes, comRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, { headers }),
        fetch(`https://api.github.com/repos/${cleanRepo}/commits?sha=${encodedBranch}&per_page=5`, { headers }),
      ]);

      if (relRes.status === 403 || comRes.status === 403) {
        setError('Batas akses GitHub API sementara tercapai. Silakan coba beberapa saat lagi.');
        return;
      }
      if (comRes.status === 404) {
        setError('Repositori atau branch tidak ditemukan. Pastikan repositori bersifat publik dan nama sudah benar.');
        return;
      }
      if (!comRes.ok) {
        setError(`Gagal memeriksa GitHub (HTTP ${comRes.status}). Periksa koneksi internet Anda.`);
        return;
      }

      let latestRelease: GitHubRelease | null = null;
      if (relRes.ok) {
        const relData = await relRes.json();
        latestRelease = {
          tagName: String(relData.tag_name || ''),
          name: String(relData.name || relData.tag_name || 'Rilis Terbaru'),
          body: String(relData.body || '').slice(0, 1200),
          publishedAt: String(relData.published_at || ''),
          htmlUrl: isSafeGitHubUrl(String(relData.html_url || '')) ? String(relData.html_url) : '',
          zipballUrl: isSafeGitHubUrl(String(relData.zipball_url || '')) ? String(relData.zipball_url) : '',
        };
      }

      const rawCommits = await comRes.json();
      const parsedCommits: GitHubCommit[] = Array.isArray(rawCommits)
        ? rawCommits.slice(0, 5).map((item) => {
            const fullSha = String(item.sha || '');
            const commitObj = item.commit || {};
            const authorObj = commitObj.author || {};
            const url = String(item.html_url || '');
            return {
              sha: fullSha,
              shortSha: fullSha.slice(0, 7),
              message: String(commitObj.message || 'Pembaruan').split('\n')[0].slice(0, 160),
              authorName: String(authorObj.name || item.author?.login || 'Pengembang'),
              date: String(authorObj.date || ''),
              htmlUrl: isSafeGitHubUrl(url) ? url : '',
            };
          })
        : [];

      const nextCfg: StoredGitHubConfig = {
        repo: cleanRepo,
        branch: cleanBranch,
        currentVersion: cleanVersion,
        currentSha: config.currentSha,
        lastCheckedAt: new Date().toISOString(),
      };
      setConfig(nextCfg);
      saveConfig(nextCfg);
      setRelease(latestRelease);
      setCommits(parsedCommits);
      setHasChecked(true);
    } catch {
      setError('Tidak dapat terhubung ke GitHub. Periksa koneksi jaringan Anda.');
    } finally {
      setChecking(false);
    }
  };

  const latestCommit = commits[0] || null;
  const isNewRelease = Boolean(
    release?.tagName &&
      release.tagName.trim().toLowerCase() !== config.currentVersion.trim().toLowerCase()
  );
  const isNewCommit = Boolean(
    latestCommit?.shortSha &&
      config.currentSha &&
      latestCommit.shortSha !== config.currentSha
  );
  const hasUpdate = isNewRelease || isNewCommit;

  const handleMarkInstalled = () => {
    const nextCfg: StoredGitHubConfig = {
      ...config,
      currentVersion: release?.tagName || config.currentVersion,
      currentSha: latestCommit?.shortSha || config.currentSha,
    };
    setConfig(nextCfg);
    setVersionInput(nextCfg.currentVersion);
    saveConfig(nextCfg);
    setStatusMsg('Versi saat ini berhasil ditandai sudah terpasang.');
  };

  const handleAnnounce = async () => {
    setAnnouncing(true);
    setStatusMsg(null);
    try {
      const label = release?.tagName || (latestCommit ? `commit ${latestCommit.shortSha}` : 'terbaru');
      const detail = release?.name || latestCommit?.message || 'Pembaruan fitur dan perbaikan aplikasi.';
      await onAnnounceUpdate(
        `Pembaruan Aplikasi Tersedia (${label})`,
        `${detail} Muat ulang aplikasi atau perbarui dari layar utama untuk mendapatkan versi terbaru.`
      );
      setStatusMsg('Notifikasi pembaruan telah dikirim ke seluruh anggota keluarga.');
    } finally {
      setAnnouncing(false);
    }
  };

  const handleRefreshAppCache = async () => {
    setRefreshingApp(true);
    setStatusMsg(null);
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
          await reg.update().catch(() => {});
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        }
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      window.location.reload();
    } catch {
      setRefreshingApp(false);
      setError('Gagal memperbarui cache aplikasi secara otomatis. Coba muat ulang halaman secara manual.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form konfigurasi repo GitHub */}
        <form
          onSubmit={handleSaveAndCheck}
          className="lg:col-span-5 rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-xl font-semibold text-[#17211C] flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-[#1B4332]" />
              <span>Pembaruan dari GitHub</span>
            </h2>
            <p className="mt-1 text-xs text-[#526058] leading-relaxed">
              Pantau rilis atau commit terbaru dari repositori GitHub publik aplikasi ini tanpa memerlukan token atau kunci API.
            </p>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-[#526058]">Repositori GitHub *</span>
            <input
              required
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="pemilik/nama-repo atau URL GitHub"
              className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm font-mono focus:border-[#1B4332] focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Branch</span>
              <input
                value={branchInput}
                onChange={(e) => setBranchInput(e.target.value)}
                placeholder="main"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm font-mono focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Versi Saat Ini</span>
              <input
                value={versionInput}
                onChange={(e) => setVersionInput(e.target.value)}
                placeholder="v1.0.0"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E2DED4] px-3 py-2 text-sm font-mono focus:border-[#1B4332] focus:outline-none"
              />
            </label>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-red-700 leading-relaxed">
              {error}
            </p>
          )}
          {statusMsg && (
            <p className="text-xs font-medium text-[#1B4332] leading-relaxed">
              {statusMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={checking}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Memeriksa GitHub...' : 'Periksa Pembaruan Sekarang'}</span>
          </button>

          {config.lastCheckedAt && (
            <p className="text-[11px] text-[#526058]">
              Terakhir diperiksa: {formatDateTimeID(config.lastCheckedAt)}
              {config.currentSha ? ` · Commit terpasang: ${config.currentSha}` : ''}
            </p>
          )}

          <div className="border-t border-[#EFECE4] pt-4 space-y-2.5 text-xs text-[#526058]">
            <p className="leading-relaxed">
              Aplikasi web/PWA tidak menimpa kode sumber sendiri dari browser. Setelah perubahan di GitHub selesai di-deploy ke server hosting, gunakan tombol di bawah untuk menyegarkan cache di perangkat.
            </p>
            <button
              type="button"
              onClick={handleRefreshAppCache}
              disabled={refreshingApp}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg border border-[#E2DED4] bg-[#FBFAF7] px-4 py-2 text-xs font-medium text-[#17211C] hover:border-[#1B4332] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingApp ? 'animate-spin' : ''}`} />
              <span>{refreshingApp ? 'Memperbarui Cache...' : 'Segarkan & Muat Ulang Aplikasi'}</span>
            </button>
          </div>
        </form>

        {/* Hasil pemeriksaan rilis & riwayat commit */}
        <div className="lg:col-span-7 space-y-4">
          {!hasChecked ? (
            <div className="rounded-2xl border border-[#E2DED4] bg-white p-10 text-center text-sm text-[#526058]">
              Masukkan repositori GitHub publik di samping lalu klik{' '}
              <strong className="text-[#17211C]">Periksa Pembaruan Sekarang</strong> untuk melihat rilis terbaru dan riwayat commit.
            </div>
          ) : (
            <>
              {/* Status banner */}
              <div
                className={`rounded-2xl border p-5 space-y-3 ${
                  hasUpdate
                    ? 'border-[#8E6429]/35 bg-[#FBF7F0]'
                    : 'border-[#1B4332]/25 bg-[#E7EFEA]/50'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p
                      className={`text-xs font-semibold flex items-center gap-1.5 ${
                        hasUpdate ? 'text-[#8E6429]' : 'text-[#1B4332]'
                      }`}
                    >
                      {hasUpdate ? <Tag className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      <span>
                        {hasUpdate ? 'Pembaruan Baru Ditemukan' : 'Sudah Menggunakan Versi Terbaru'}
                      </span>
                    </p>
                    <h3 className="mt-1 font-display text-xl font-semibold text-[#17211C]">
                      {release ? release.name : latestCommit ? `Commit ${latestCommit.shortSha}` : config.repo}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#526058] tabular-nums">
                      Versi saat ini: <code className="font-mono text-[#17211C]">{config.currentVersion}</code>
                      {release?.tagName ? (
                        <>
                          {' '}· Terbaru di GitHub: <code className="font-mono text-[#17211C]">{release.tagName}</code>
                        </>
                      ) : null}
                    </p>
                  </div>

                  {release?.publishedAt && (
                    <span className="text-xs text-[#526058]">
                      {formatDateTimeID(release.publishedAt)}
                    </span>
                  )}
                </div>

                {release?.body && (
                  <p className="text-xs text-[#526058] whitespace-pre-wrap leading-relaxed border-t border-[#E2DED4] pt-3">
                    {release.body}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleAnnounce}
                    disabled={announcing}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    <span>{announcing ? 'Mengirim...' : 'Beri Tahu Semua Anggota'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleMarkInstalled}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3.5 py-2 text-xs font-medium text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Tandai Sudah Terpasang</span>
                  </button>
                  {release?.htmlUrl && (
                    <a
                      href={release.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3.5 py-2 text-xs font-medium text-[#17211C] hover:bg-[#EFECE4]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Lihat Rilis</span>
                    </a>
                  )}
                  {release?.zipballUrl && (
                    <a
                      href={release.zipballUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3.5 py-2 text-xs font-medium text-[#17211C] hover:bg-[#EFECE4]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Unduh ZIP</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Riwayat commit terbaru */}
              <div className="rounded-2xl border border-[#E2DED4] bg-white overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#EFECE4] px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-[#17211C] flex items-center gap-2">
                    <GitCommitHorizontal className="h-4 w-4 text-[#1B4332]" />
                    <span>Riwayat Commit Terbaru ({config.branch})</span>
                  </h3>
                  <a
                    href={`https://github.com/${config.repo}/commits/${encodeURIComponent(config.branch)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-[#1B4332] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Buka GitHub</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                {commits.length === 0 ? (
                  <p className="p-6 text-xs text-[#526058] text-center">
                    Belum ada commit yang ditemukan pada branch ini.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EFECE4]">
                    {commits.map((c) => (
                      <div key={c.sha} className="px-5 py-3.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#17211C] break-words">
                            {c.message}
                          </p>
                          <p className="mt-0.5 text-xs text-[#526058]">
                            {c.authorName} · {formatDateTimeID(c.date)}
                          </p>
                        </div>
                        {c.htmlUrl ? (
                          <a
                            href={c.htmlUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 font-mono text-xs text-[#8E6429] hover:underline"
                          >
                            {c.shortSha}
                          </a>
                        ) : (
                          <span className="shrink-0 font-mono text-xs text-[#526058]">
                            {c.shortSha}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
