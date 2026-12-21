import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Cake,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  MapPin,
  MessageCircle,
  Users,
  X,
} from 'lucide-react';
import type { EventCategory, EventRsvp, FamilyEvent, FamilyMember, RsvpStatus } from '../types';
import {
  computeUpcomingReminders,
  formatDateID,
  formatDayMonthID,
  formatMonthYearID,
  getTodayISO,
} from '../lib/dates';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clip, FIELD_LIMITS } from '../lib/validation';

interface CalendarViewProps {
  events: FamilyEvent[];
  members: FamilyMember[];
  currentUid: string;
  currentUserName: string;
  isAdmin: boolean;
  onCreateEvent: (payload: {
    title: string;
    category: EventCategory;
    date: string;
    time: string;
    location: string;
    description: string;
    organizerName: string;
  }) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  onSendWish: (prefill: string) => void;
}

const CATEGORY_LABEL: Record<EventCategory, string> = {
  arisan: 'Arisan',
  reuni: 'Reuni',
  rapat: 'Rapat Pengurus',
  syukuran: 'Syukuran',
  lainnya: 'Lainnya',
};

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export const CalendarView: React.FC<CalendarViewProps> = ({
  events,
  members,
  currentUid,
  currentUserName,
  isAdmin,
  onCreateEvent,
  onDeleteEvent,
  onSendWish,
}) => {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [selectedEvent, setSelectedEvent] = useState<FamilyEvent | null>(null);
  const [rsvps, setRsvps] = useState<EventRsvp[]>([]);
  const [loadingRsvp, setLoadingRsvp] = useState(false);
  const [rsvpStatus, setRsvpStatus] = useState<RsvpStatus>('hadir');
  const [guestCount, setGuestCount] = useState(1);
  const [rsvpNote, setRsvpNote] = useState('');
  const [savingRsvp, setSavingRsvp] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [eventForm, setEventForm] = useState({
    title: '',
    category: 'arisan' as EventCategory,
    date: getTodayISO(),
    time: '10:00',
    location: '',
    description: '',
    organizerName: currentUserName,
  });
  const [savingEvent, setSavingEvent] = useState(false);

  const reminders = useMemo(() => computeUpcomingReminders(members, 60), [members]);

  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => a.date.localeCompare(b.date)),
    [events]
  );

  // Calendar grid cells (Monday-first)
  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ day: null, iso: `empty_${i}` });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, FamilyEvent[]>();
    events.forEach((ev) => {
      const arr = map.get(ev.date) || [];
      arr.push(ev);
      map.set(ev.date, arr);
    });
    return map;
  }, [events]);

  const markersByMonthDay = useMemo(() => {
    const map = new Map<string, string[]>();
    members.forEach((m) => {
      if (m.isAlive && m.birthDate?.length === 10) {
        const md = m.birthDate.slice(5, 10);
        map.set(md, [...(map.get(md) || []), `Ultah ${m.nickname || m.fullName}`]);
      }
      if (m.anniversaryDate?.length === 10) {
        const md = m.anniversaryDate.slice(5, 10);
        map.set(md, [...(map.get(md) || []), `Anniv ${m.nickname || m.fullName}`]);
      }
    });
    return map;
  }, [members]);

  useEffect(() => {
    if (!selectedEvent) return;
    let active = true;
    const loadRsvps = async () => {
      setLoadingRsvp(true);
      const path = `events/${selectedEvent.id}/rsvps`;
      try {
        const q = query(collection(db, path), where('eventId', '==', selectedEvent.id), limit(50));
        const snap = await getDocs(q);
        if (!active) return;
        const list = snap.docs.map((d) => d.data() as EventRsvp);
        setRsvps(list);
        const mine = list.find((r) => r.uid === currentUid);
        if (mine) {
          setRsvpStatus(mine.status);
          setGuestCount(mine.guestCount);
          setRsvpNote(mine.note);
        } else {
          setRsvpStatus('hadir');
          setGuestCount(1);
          setRsvpNote('');
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      } finally {
        if (active) setLoadingRsvp(false);
      }
    };
    loadRsvps();
    return () => {
      active = false;
    };
  }, [selectedEvent, currentUid]);

  const handleSaveRsvp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent) return;
    setSavingRsvp(true);
    const path = `events/${selectedEvent.id}/rsvps/${currentUid}`;
    try {
      const payload = {
        uid: currentUid,
        eventId: selectedEvent.id,
        userName: clip(currentUserName || 'Anggota', FIELD_LIMITS.displayName),
        status: rsvpStatus,
        guestCount: Math.min(10, Math.max(1, Number(guestCount) || 1)),
        note: clip(rsvpNote, FIELD_LIMITS.rsvpNote),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'events', selectedEvent.id, 'rsvps', currentUid), payload);
      setRsvps((prev) => {
        const filtered = prev.filter((r) => r.uid !== currentUid);
        return [...filtered, { ...payload, updatedAt: undefined }];
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setSavingRsvp(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventForm.title.trim() || !eventForm.date) return;
    setSavingEvent(true);
    try {
      await onCreateEvent({
        title: clip(eventForm.title, FIELD_LIMITS.eventTitle),
        category: eventForm.category,
        date: eventForm.date,
        time: clip(eventForm.time, 10),
        location: clip(eventForm.location, FIELD_LIMITS.eventLocation),
        description: clip(eventForm.description, FIELD_LIMITS.eventDescription),
        organizerName: clip(eventForm.organizerName, FIELD_LIMITS.displayName),
      });
      setEventForm({
        title: '',
        category: 'arisan',
        date: getTodayISO(),
        time: '10:00',
        location: '',
        description: '',
        organizerName: currentUserName,
      });
      setShowCreateModal(false);
    } finally {
      setSavingEvent(false);
    }
  };

  const todayISO = getTodayISO();
  const attendingTotal = rsvps
    .filter((r) => r.status === 'hadir')
    .reduce((acc, r) => acc + r.guestCount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#17211C]">
            Kalender Acara &amp; Pengingat
          </h1>
          <p className="mt-1 text-sm text-[#526058]">
            Koordinasikan agenda keluarga serta pantau ulang tahun dan hari anniversary mendatang.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] transition-colors cursor-pointer"
        >
          <CalendarPlus className="h-3.5 w-3.5" />
          <span>Tambah Acara</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Monthly Calendar */}
        <section className="lg:col-span-7 rounded-2xl border border-[#E2DED4] bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-[#17211C]">
              {formatMonthYearID(viewYear, viewMonth)}
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (viewMonth === 0) {
                    setViewMonth(11);
                    setViewYear((y) => y - 1);
                  } else {
                    setViewMonth((m) => m - 1);
                  }
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMonth(now.getMonth());
                  setViewYear(now.getFullYear());
                }}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  if (viewMonth === 11) {
                    setViewMonth(0);
                    setViewYear((y) => y + 1);
                  } else {
                    setViewMonth((m) => m + 1);
                  }
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#526058] mb-2">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell) => {
              if (cell.day === null) return <div key={cell.iso} className="h-14 sm:h-16" />;
              const dayEvents = eventsByDate.get(cell.iso) || [];
              const md = cell.iso.slice(5, 10);
              const mdNotes = markersByMonthDay.get(md) || [];
              const isToday = cell.iso === todayISO;
              const firstEv = dayEvents[0];

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => firstEv && setSelectedEvent(firstEv)}
                  className={`h-14 sm:h-16 rounded-lg border p-1.5 text-left flex flex-col justify-between transition-colors ${
                    isToday
                      ? 'border-[#1B4332] bg-[#E7EFEA]/60'
                      : dayEvents.length > 0
                      ? 'border-[#1B4332]/25 bg-[#FBFAF7] hover:border-[#1B4332]'
                      : 'border-transparent hover:bg-[#F6F5F0]'
                  } ${firstEv ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  <span
                    className={`text-xs font-medium tabular-nums ${
                      isToday ? 'text-[#1B4332] font-semibold' : 'text-[#17211C]'
                    }`}
                  >
                    {cell.day}
                  </span>
                  <div className="space-y-0.5 overflow-hidden">
                    {dayEvents.length > 0 && (
                      <p className="truncate text-[10px] font-medium text-[#1B4332]">
                        {dayEvents[0].title}
                      </p>
                    )}
                    {dayEvents.length === 0 && mdNotes.length > 0 && (
                      <p className="truncate text-[10px] text-[#8E6429]">
                        {mdNotes[0]}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Reminders & Upcoming Events */}
        <aside className="lg:col-span-5 space-y-5">
          {/* Automatic Birthday & Anniversary Reminders */}
          <div className="rounded-2xl border border-[#E2DED4] bg-white p-5">
            <h2 className="text-base font-semibold text-[#17211C] font-sans">
              Pengingat Hari Penting (60 Hari Ke Depan)
            </h2>
            {reminders.length === 0 ? (
              <p className="mt-3 text-xs text-[#526058]">
                Tidak ada ulang tahun atau anniversary dalam 60 hari ke depan.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[#EFECE4]">
                {reminders.slice(0, 6).map((rem) => (
                  <div key={rem.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F5EFE4] text-[#8E6429]">
                        {rem.kind === 'birthday' ? <Cake className="h-4 w-4" /> : <Heart className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#17211C] truncate">{rem.memberName}</p>
                        <p className="text-xs text-[#526058] tabular-nums">
                          {rem.kind === 'birthday' ? 'Ulang tahun' : 'Anniversary'}
                          {rem.turningYears ? ` ke-${rem.turningYears}` : ''} · {formatDayMonthID(rem.dateStr)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-medium text-[#8E6429] tabular-nums">
                        {rem.daysUntil === 0 ? 'Hari ini' : `${rem.daysUntil} hr`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onSendWish(
                            rem.kind === 'birthday'
                              ? `Selamat ulang tahun untuk ${rem.memberName}! Semoga senantiasa sehat dan diberkahi.`
                              : `Selamat hari anniversary untuk ${rem.memberName}! Semoga langgeng dan bahagia selalu.`
                          )
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2DED4] text-[#1B4332] hover:bg-[#E7EFEA] cursor-pointer"
                        aria-label={`Kirim ucapan untuk ${rem.memberName}`}
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Upcoming Events Timeline */}
          <div className="rounded-2xl border border-[#E2DED4] bg-white p-5">
            <h2 className="text-base font-semibold text-[#17211C] font-sans">
              Daftar Acara Terjadwal
            </h2>
            {sortedEvents.length === 0 ? (
              <p className="mt-3 text-xs text-[#526058]">Belum ada agenda keluarga tercatat.</p>
            ) : (
              <div className="mt-3 divide-y divide-[#EFECE4]">
                {sortedEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className="flex w-full items-start justify-between gap-3 py-3 text-left hover:bg-[#FBFAF7] -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-[#8E6429] font-medium">
                        {CATEGORY_LABEL[ev.category]} · {formatDateID(ev.date, true)}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-[#17211C] truncate">
                        {ev.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#526058] truncate">
                        {ev.time ? `${ev.time} WIB · ` : ''}
                        {ev.location || 'Lokasi menyusul'}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#526058] mt-1" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Event Detail & RSVP Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-[#E2DED4] bg-white overflow-hidden">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2DED4] px-6 py-4">
              <div>
                <p className="text-xs font-medium text-[#8E6429]">
                  {CATEGORY_LABEL[selectedEvent.category]}
                </p>
                <h2 className="mt-0.5 font-display text-xl font-semibold text-[#17211C]">
                  {selectedEvent.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="rounded-lg p-1.5 text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              <div className="space-y-2 text-sm text-[#526058]">
                <p className="flex items-center gap-2 text-[#17211C]">
                  <Clock className="h-4 w-4 text-[#8E6429]" />
                  <span className="tabular-nums">
                    {formatDateID(selectedEvent.date)}
                    {selectedEvent.time ? ` · Pukul ${selectedEvent.time} WIB` : ''}
                  </span>
                </p>
                <p className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[#8E6429]" />
                  <span>{selectedEvent.location || 'Lokasi menyusul'}</span>
                </p>
                {selectedEvent.organizerName && (
                  <p className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#8E6429]" />
                    <span>Koordinator: {selectedEvent.organizerName}</span>
                  </p>
                )}
              </div>

              {selectedEvent.description && (
                <p className="text-sm text-[#526058] leading-relaxed">{selectedEvent.description}</p>
              )}

              {/* RSVP Form */}
              <form onSubmit={handleSaveRsvp} className="rounded-xl bg-[#F6F5F0] p-4 space-y-3">
                <p className="text-xs font-semibold text-[#17211C]">Konfirmasi Kehadiran Anda</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['hadir', 'mungkin', 'tidak'] as RsvpStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setRsvpStatus(st)}
                      className={`min-h-[38px] rounded-lg border text-xs font-medium capitalize transition-colors cursor-pointer ${
                        rsvpStatus === st
                          ? 'border-[#1B4332] bg-[#1B4332] text-white'
                          : 'border-[#E2DED4] bg-white text-[#526058] hover:text-[#17211C]'
                      }`}
                    >
                      {st === 'hadir' ? 'Hadir' : st === 'mungkin' ? 'Mungkin' : 'Berhalangan'}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="col-span-1 block">
                    <span className="text-[11px] text-[#526058]">Jumlah</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={guestCount}
                      onChange={(e) => setGuestCount(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </label>
                  <label className="col-span-2 block">
                    <span className="text-[11px] text-[#526058]">Catatan</span>
                    <input
                      maxLength={FIELD_LIMITS.rsvpNote}
                      value={rsvpNote}
                      onChange={(e) => setRsvpNote(e.target.value)}
                      placeholder="Contoh: Bawa kue lapis"
                      className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-2.5 py-1.5 text-sm"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingRsvp}
                  className="w-full min-h-[40px] rounded-lg bg-[#1B4332] text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
                >
                  {savingRsvp ? 'Menyimpan...' : 'Simpan Konfirmasi'}
                </button>
              </form>

              <div>
                <p className="text-xs font-semibold text-[#17211C] tabular-nums mb-2">
                  Daftar Konfirmasi ({rsvps.length} respon · {attendingTotal} orang hadir)
                </p>
                {loadingRsvp ? (
                  <p className="text-xs text-[#526058]">Memuat daftar konfirmasi...</p>
                ) : rsvps.length === 0 ? (
                  <p className="text-xs text-[#526058]">Belum ada konfirmasi kehadiran.</p>
                ) : (
                  <div className="divide-y divide-[#EFECE4] text-xs">
                    {rsvps.map((r) => (
                      <div key={r.uid} className="flex items-center justify-between py-2">
                        <div>
                          <span className="font-medium text-[#17211C]">{r.userName}</span>
                          {r.note && <span className="ml-2 text-[#526058]">— {r.note}</span>}
                        </div>
                        <span className="tabular-nums text-[#526058]">
                          {r.status === 'hadir'
                            ? `Hadir (${r.guestCount})`
                            : r.status === 'mungkin'
                            ? 'Mungkin'
                            : 'Tidak hadir'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {(isAdmin || selectedEvent.createdBy === currentUid) && (
              <div className="border-t border-[#E2DED4] px-6 py-3 flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteEvent(selectedEvent.id);
                    setSelectedEvent(null);
                  }}
                  className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                >
                  Hapus Acara
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Event Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-2xl border border-[#E2DED4] bg-white p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#17211C]">Tambah Acara Keluarga</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1.5 text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Nama Acara *</span>
              <input
                required
                maxLength={FIELD_LIMITS.eventTitle}
                value={eventForm.title}
                onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
                placeholder="Contoh: Halal Bihalal 2027"
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm focus:border-[#1B4332] focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Kategori</span>
                <select
                  value={eventForm.category}
                  onChange={(e) => setEventForm({ ...eventForm, category: e.target.value as EventCategory })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] bg-white px-3 py-2 text-sm"
                >
                  {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Koordinator</span>
                <input
                  maxLength={FIELD_LIMITS.displayName}
                  value={eventForm.organizerName}
                  onChange={(e) => setEventForm({ ...eventForm, organizerName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Tanggal *</span>
                <input
                  required
                  type="date"
                  value={eventForm.date}
                  onChange={(e) => setEventForm({ ...eventForm, date: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[#526058]">Waktu</span>
                <input
                  type="time"
                  value={eventForm.time}
                  onChange={(e) => setEventForm({ ...eventForm, time: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Lokasi</span>
              <input
                maxLength={FIELD_LIMITS.eventLocation}
                value={eventForm.location}
                onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })}
                placeholder="Alamat atau tautan pertemuan daring"
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#526058]">Keterangan</span>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.eventDescription}
                value={eventForm.description}
                onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#E2DED4] px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[40px] rounded-lg border border-[#E2DED4] px-4 py-2 text-xs font-medium text-[#526058] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEvent}
                className="min-h-[40px] rounded-lg bg-[#1B4332] px-5 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-60 cursor-pointer"
              >
                {savingEvent ? 'Menyimpan...' : 'Simpan Acara'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
