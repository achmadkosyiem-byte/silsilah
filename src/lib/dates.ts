import type { FamilyMember, UpcomingReminder } from '../types';

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const SHORT_MONTHS_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

export function formatDateID(dateStr?: string, short = false): string {
  if (!dateStr || dateStr.length < 10) return '—';
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day || month < 1 || month > 12) return dateStr;
  const list = short ? SHORT_MONTHS_ID : MONTHS_ID;
  return `${day} ${list[month - 1]} ${year}`;
}

export function formatDayMonthID(dateStr?: string): string {
  if (!dateStr || dateStr.length < 10) return '—';
  const [, month, day] = dateStr.split('-').map(Number);
  if (!month || !day || month < 1 || month > 12) return dateStr;
  return `${day} ${MONTHS_ID[month - 1]}`;
}

export function formatMonthYearID(year: number, monthIndex: number): string {
  return `${MONTHS_ID[monthIndex]} ${year}`;
}

export function calculateAge(birthDate?: string, deathDate?: string, isAlive = true): number | null {
  if (!birthDate || birthDate.length < 10) return null;
  if (!isAlive && (!deathDate || deathDate.length !== 10)) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  if (!by || !bm || !bd) return null;
  const ref = deathDate && deathDate.length === 10
    ? new Date(Number(deathDate.slice(0, 4)), Number(deathDate.slice(5, 7)) - 1, Number(deathDate.slice(8, 10)))
    : new Date();
  let age = ref.getFullYear() - by;
  const m = ref.getMonth() + 1 - bm;
  if (m < 0 || (m === 0 && ref.getDate() < bd)) age--;
  return age >= 0 ? age : null;
}

export function getRelativeTimeID(date: Date | null): string {
  if (!date) return 'Baru saja';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Baru saja';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} menit lalu`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} jam lalu`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)} hari lalu`;
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysUntilNextOccurrence(dateStr: string): { days: number; nextYear: number } | null {
  if (!dateStr || dateStr.length < 10) return null;
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day || month < 1 || month > 12) return null;

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(today.getFullYear(), month - 1, day);
  if (next < today) {
    next = new Date(today.getFullYear() + 1, month - 1, day);
  }
  const diffMs = next.getTime() - today.getTime();
  const days = Math.round(diffMs / (1000 * 60 * 60 * 24));
  return { days, nextYear: next.getFullYear() };
}

export function computeUpcomingReminders(
  members: FamilyMember[],
  lookaheadDays = 60
): UpcomingReminder[] {
  const reminders: UpcomingReminder[] = [];
  const seenAnniversaryPairs = new Set<string>();

  for (const m of members) {
    if (m.isAlive && m.birthDate) {
      const occ = daysUntilNextOccurrence(m.birthDate);
      if (occ && occ.days <= lookaheadDays) {
        const birthYear = Number(m.birthDate.slice(0, 4));
        reminders.push({
          id: `bday_${m.id}`,
          memberId: m.id,
          memberName: m.fullName,
          kind: 'birthday',
          dateStr: m.birthDate,
          daysUntil: occ.days,
          turningYears: birthYear > 1800 ? occ.nextYear - birthYear : null,
        });
      }
    }

    if (m.anniversaryDate) {
      const spouse = m.spouseId ? members.find((x) => x.id === m.spouseId) : undefined;
      if (!m.isAlive && (!spouse || !spouse.isAlive)) continue;
      const pairKey = m.spouseId ? [m.id, m.spouseId].sort().join('__') : m.id;
      if (!seenAnniversaryPairs.has(pairKey)) {
        seenAnniversaryPairs.add(pairKey);
        const occ = daysUntilNextOccurrence(m.anniversaryDate);
        if (occ && occ.days <= lookaheadDays) {
          const wedYear = Number(m.anniversaryDate.slice(0, 4));
          reminders.push({
            id: `anniv_${pairKey}`,
            memberId: m.id,
            memberName: spouse ? `${m.nickname || m.fullName} & ${spouse.nickname || spouse.fullName}` : m.fullName,
            kind: 'anniversary',
            dateStr: m.anniversaryDate,
            daysUntil: occ.days,
            turningYears: wedYear > 1800 ? occ.nextYear - wedYear : null,
          });
        }
      }
    }
  }

  return reminders.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function getTodayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatOffsetISO(daysFromNow: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
