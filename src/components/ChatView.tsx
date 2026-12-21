import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { KeyRound, Lock, LockOpen, Send, ShieldCheck, Trash2 } from 'lucide-react';
import type { ChatChannel, ChatMessage, SecuritySettings } from '../types';
import { decryptMessage, encryptMessage } from '../lib/crypto';
import { getRelativeTimeID } from '../lib/dates';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clip, FIELD_LIMITS, sanitizeId } from '../lib/validation';

interface ChatViewProps {
  currentUid: string;
  currentUserName: string;
  isAdmin: boolean;
  securitySettings: SecuritySettings | null;
  prefillMessage?: string;
  onClearPrefill?: () => void;
}

const CHANNEL_META: Record<ChatChannel, { label: string; desc: string }> = {
  umum: { label: 'Keluarga Umum', desc: 'Diskusi dan kabar harian seluruh anggota' },
  acara: { label: 'Koordinasi Acara', desc: 'Persiapan arisan, reuni, dan syukuran' },
  pengurus: { label: 'Ruang Pengurus', desc: 'Koordinasi internal khusus pengurus' },
};

const STORAGE_KEY = 'sanak_e2e_chat_passphrase';

export const ChatView: React.FC<ChatViewProps> = ({
  currentUid,
  currentUserName,
  isAdmin,
  securitySettings,
  prefillMessage,
  onClearPrefill,
}) => {
  const [channel, setChannel] = useState<ChatChannel>('umum');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string | null>>({});
  const [passphrase, setPassphrase] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [passInput, setPassInput] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prefillMessage) {
      setDraft(prefillMessage);
      onClearPrefill?.();
    }
  }, [prefillMessage, onClearPrefill]);

  // Real-time Firestore listener scoped by channel
  useEffect(() => {
    if (channel === 'pengurus' && !isAdmin) {
      setChannel('umum');
      return;
    }
    const q = query(
      collection(db, 'chatMessages'),
      where('channel', '==', channel),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatMessage);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return ta - tb;
        });
        setMessages(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'chatMessages');
      }
    );
    return unsub;
  }, [channel, isAdmin]);

  // Client-side AES-GCM-256 decryption
  useEffect(() => {
    if (!passphrase) {
      setDecryptedMap({});
      return;
    }
    let cancelled = false;
    const run = async () => {
      const next: Record<string, string | null> = {};
      for (const msg of messages) {
        const text = await decryptMessage(msg.ciphertext, msg.iv, passphrase);
        next[msg.id] = text;
      }
      if (!cancelled) {
        setDecryptedMap(next);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [messages, passphrase]);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = passInput.trim();
    if (cleaned.length < 4) {
      setError('Kunci enkripsi keluarga minimal 4 karakter.');
      return;
    }
    setError(null);
    setPassphrase(cleaned);
    setPassInput('');
    try {
      localStorage.setItem(STORAGE_KEY, cleaned);
    } catch {
      // ignore storage quota errors
    }
  };

  const handleLock = () => {
    setPassphrase('');
    setDecryptedMap({});
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase || !draft.trim()) return;
    setSending(true);
    setError(null);
    const id = sanitizeId('msg');
    try {
      const { ciphertext, iv, keyHint } = await encryptMessage(draft.trim(), passphrase);
      await setDoc(doc(db, 'chatMessages', id), {
        id,
        channel,
        ciphertext: ciphertext.slice(0, 4000),
        iv: iv.slice(0, 64),
        keyHint: keyHint.slice(0, 40),
        senderId: currentUid,
        senderName: clip(currentUserName || 'Anggota', FIELD_LIMITS.displayName),
        senderIsAdmin: isAdmin,
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `chatMessages/${id}`);
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'chatMessages', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `chatMessages/${id}`);
    }
  };

  const availableChannels: ChatChannel[] = isAdmin ? ['umum', 'acara', 'pengurus'] : ['umum', 'acara'];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#17211C]">
            Obrolan Grup Terenkripsi
          </h1>
          <p className="mt-1 text-sm text-[#526058]">
            Seluruh pesan dienkripsi ujung-ke-ujung (AES-GCM-256) langsung di perangkat Anda.
          </p>
        </div>

        {passphrase && (
          <button
            type="button"
            onClick={handleLock}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#E2DED4] bg-white px-3.5 py-1.5 text-xs font-medium text-[#526058] hover:text-[#17211C] cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Kunci Ulang Ruang Chat</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Channel list */}
        <aside className="lg:col-span-3 flex lg:flex-col gap-2 overflow-x-auto pb-1 lg:pb-0">
          {availableChannels.map((ch) => {
            const active = channel === ch;
            return (
              <button
                key={ch}
                type="button"
                onClick={() => setChannel(ch)}
                className={`min-w-[170px] lg:min-w-0 rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#1B4332] bg-[#1B4332] text-white'
                    : 'border-[#E2DED4] bg-white text-[#17211C] hover:border-[#1B4332]/40'
                }`}
              >
                <p className="text-sm font-semibold">{CHANNEL_META[ch].label}</p>
                <p className={`mt-0.5 text-xs ${active ? 'text-white/75' : 'text-[#526058]'}`}>
                  {CHANNEL_META[ch].desc}
                </p>
              </button>
            );
          })}

          <div className="hidden lg:block mt-auto rounded-xl border border-[#E2DED4] bg-[#FBFAF7] p-4 text-xs text-[#526058] space-y-1.5">
            <p className="font-semibold text-[#1B4332] flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Keamanan Ujung-ke-Ujung</span>
            </p>
            <p className="leading-relaxed">
              Server hanya menyimpan sandi acak (ciphertext) dan IV. Kunci keluarga tidak pernah dikirim ke database.
            </p>
          </div>
        </aside>

        {/* Main Chat Area */}
        <section className="lg:col-span-9 flex flex-col h-[58vh] min-h-[420px] rounded-2xl border border-[#E2DED4] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E2DED4] px-5 py-3.5 bg-[#FBFAF7]">
            <div>
              <p className="text-sm font-semibold text-[#17211C]">{CHANNEL_META[channel].label}</p>
              <p className="text-[11px] text-[#526058]">
                {passphrase ? 'Enkripsi aktif · AES-GCM-256 terbuka di perangkat ini' : 'Ruang terkunci · Masukkan kunci keluarga untuk membaca'}
              </p>
            </div>
            {passphrase ? (
              <LockOpen className="h-4 w-4 text-[#1B4332]" />
            ) : (
              <Lock className="h-4 w-4 text-[#8E6429]" />
            )}
          </div>

          {!passphrase ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <form onSubmit={handleUnlock} className="w-full max-w-sm space-y-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F5EFE4] text-[#8E6429]">
                  <KeyRound className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#17211C]">
                    Buka Kunci Obrolan Keluarga
                  </h2>
                  <p className="mt-1.5 text-xs text-[#526058] leading-relaxed">
                    Masukkan frase kunci enkripsi yang dibagikan oleh pengurus keluarga untuk mendekripsi dan mengirim pesan.
                  </p>
                  {securitySettings?.chatKeyHint && (
                    <p className="mt-2 text-xs text-[#8E6429] font-medium">
                      Petunjuk: {securitySettings.chatKeyHint}
                    </p>
                  )}
                </div>
                <input
                  type="password"
                  required
                  value={passInput}
                  onChange={(e) => setPassInput(e.target.value)}
                  placeholder="Frase kunci keluarga"
                  className="w-full min-h-[44px] rounded-lg border border-[#E2DED4] px-3.5 py-2 text-sm text-center font-mono focus:border-[#1B4332] focus:outline-none"
                />
                {error && <p className="text-xs font-medium text-red-700">{error}</p>}
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326] transition-colors cursor-pointer"
                >
                  Buka Ruang Obrolan
                </button>
              </form>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-[#FBFAF7]">
                {messages.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center text-sm text-[#526058]">
                    Belum ada pesan di kanal ini. Sapa keluarga Anda sekarang!
                  </div>
                ) : (
                  messages.map((msg) => {
                    const mine = msg.senderId === currentUid;
                    const decoded = decryptedMap[msg.id];
                    const dateObj = msg.createdAt?.toDate ? msg.createdAt.toDate() : null;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="mb-1 flex items-center gap-2 text-[11px] text-[#526058]">
                          <span className="font-medium text-[#17211C]">{msg.senderName}</span>
                          {msg.senderIsAdmin && (
                            <span className="text-[#8E6429]">Pengurus</span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{getRelativeTimeID(dateObj)}</span>
                        </div>
                        <div
                          className={`group relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                            mine
                              ? 'bg-[#1B4332] text-white'
                              : 'border border-[#E2DED4] bg-white text-[#17211C]'
                          }`}
                        >
                          {decoded === undefined ? (
                            <span className="opacity-60 text-xs">Mendekripsi...</span>
                          ) : decoded === null ? (
                            <span className="italic text-xs opacity-75">
                              Tidak dapat dibuka dengan kunci saat ini (kode kunci: {msg.keyHint})
                            </span>
                          ) : (
                            <p className="whitespace-pre-wrap break-words">{decoded}</p>
                          )}

                          {(isAdmin || mine) && (
                            <button
                              type="button"
                              onClick={() => handleDelete(msg.id)}
                              className={`absolute -top-2.5 ${
                                mine ? '-left-7' : '-right-7'
                              } flex sm:hidden sm:group-hover:flex h-6 w-6 items-center justify-center rounded-full border border-[#E2DED4] bg-white text-[#526058] hover:text-red-700 cursor-pointer`}
                              aria-label="Hapus pesan"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="border-t border-[#E2DED4] bg-white p-3 flex items-center gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={1000}
                  placeholder={`Tulis pesan terenkripsi ke ${CHANNEL_META[channel].label}...`}
                  className="flex-1 min-h-[44px] rounded-lg border border-[#E2DED4] bg-[#F6F5F0] px-3.5 py-2 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
                  aria-label="Kirim pesan terenkripsi"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">Kirim</span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
