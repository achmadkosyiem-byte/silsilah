import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Heart, UserPlus } from 'lucide-react';
import type { FamilyMember, RelationType } from '../types';
import { SafeImage } from './SafeImage';

interface FamilyOutlineViewProps {
  members: FamilyMember[];
  searchQuery: string;
  selectedMemberId: string | null;
  isAdmin: boolean;
  onSelectMember: (m: FamilyMember) => void;
  onQuickAdd: (target: FamilyMember, relation: RelationType) => void;
}

function formatLifeYears(m: FamilyMember): string {
  const birthYear = m.birthDate?.slice(0, 4) || '';
  const deathYear = m.deathDate?.slice(0, 4) || '';
  if (!m.isAlive) {
    if (birthYear && deathYear) return `${birthYear}–${deathYear}`;
    if (deathYear) return `w. ${deathYear}`;
    return 'Almarhum/ah';
  }
  if (birthYear) return `l. ${birthYear}`;
  return 'Masih hidup';
}

function getInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter((p) => p && !['H.', 'Hj.', 'Ir.', 'Dra.', 'dr.', 'Dr.'].includes(p))
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || 'AK'
  );
}

export const FamilyOutlineView: React.FC<FamilyOutlineViewProps> = ({
  members,
  searchQuery,
  selectedMemberId,
  isAdmin,
  onSelectMember,
  onQuickAdd,
}) => {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string, FamilyMember[]>();
    members.forEach((m) => {
      if (m.parentId && byId.has(m.parentId)) {
        const list = map.get(m.parentId) || [];
        list.push(m);
        map.set(m.parentId, list);
      }
    });
    return map;
  }, [members, byId]);

  const query = searchQuery.trim().toLowerCase();

  const getPrimaryPartner = (m: FamilyMember): FamilyMember => {
    if (!m.spouseId || !byId.has(m.spouseId)) return m;
    const spouse = byId.get(m.spouseId)!;
    const mHasParent = Boolean(m.parentId && byId.has(m.parentId));
    const spHasParent = Boolean(spouse.parentId && byId.has(spouse.parentId));
    if (mHasParent && !spHasParent) return m;
    if (spHasParent && !mHasParent) return spouse;
    const byDate = (m.birthDate || '9999').localeCompare(spouse.birthDate || '9999');
    if (byDate !== 0) return byDate < 0 ? m : spouse;
    return m.id < spouse.id ? m : spouse;
  };

  const getCoupleChildren = (primary: FamilyMember): FamilyMember[] => {
    const seen = new Set<string>();
    const out: FamilyMember[] = [];
    const sources = [primary.id];
    if (primary.spouseId && byId.has(primary.spouseId)) sources.push(primary.spouseId);
    sources.forEach((pid) => {
      (childrenByParent.get(pid) || []).forEach((c) => {
        if (!seen.has(c.id)) {
          seen.add(c.id);
          out.push(c);
        }
      });
    });
    return out.sort((a, b) => (a.birthDate || '9999').localeCompare(b.birthDate || '9999'));
  };

  const roots = useMemo(() => {
    const seen = new Set<string>();
    const list: FamilyMember[] = [];
    members.forEach((m) => {
      const p = getPrimaryPartner(m);
      if (seen.has(p.id)) return;
      const sp = p.spouseId ? byId.get(p.spouseId) : undefined;
      const hasParent =
        (p.parentId && byId.has(p.parentId)) || Boolean(sp?.parentId && byId.has(sp.parentId));
      if (!hasParent) {
        seen.add(p.id);
        list.push(p);
      }
    });
    return list.sort(
      (a, b) => a.generation - b.generation || (a.birthDate || '9999').localeCompare(b.birthDate || '9999')
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, byId]);

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const matchesSearch = (m: FamilyMember) => {
    if (!query) return false;
    return (
      m.fullName.toLowerCase().includes(query) ||
      m.nickname.toLowerCase().includes(query) ||
      m.city.toLowerCase().includes(query) ||
      m.branch.toLowerCase().includes(query)
    );
  };

  const renderPersonChip = (person: FamilyMember, isSpouse = false) => {
    const isSelected = selectedMemberId === person.id;
    const isMatch = matchesSearch(person);
    const parent = isSpouse && person.parentId ? byId.get(person.parentId) : undefined;

    return (
      <div
        className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors ${
          isSelected
            ? 'border-[#1B4332] bg-[#E7EFEA]/70'
            : isMatch
            ? 'border-[#8E6429] bg-[#FBF7F0]'
            : !person.isAlive
            ? 'border-[#E2DED4] bg-[#F3F1EC]'
            : 'border-[#E2DED4] bg-white hover:border-[#1B4332]/45'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectMember(person)}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
        >
          <div
            className={`h-8 w-8 shrink-0 overflow-hidden rounded-md border border-[#E2DED4] ${
              !person.isAlive ? 'grayscale opacity-75' : ''
            }`}
          >
            <SafeImage
              src={person.photoUrl}
              alt={person.fullName}
              fallbackInitials={getInitials(person.fullName)}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#17211C] leading-tight">
              {person.fullName}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-[#526058]">
              Gen {person.generation} · {formatLifeYears(person)}
              {person.city ? ` · ${person.city}` : ''}
              {isSpouse && person.relationLabel ? ` · ${person.relationLabel}` : ''}
            </p>
            {parent && (
              <p className="mt-0.5 truncate text-[11px] text-[#8E6429]">
                Putra/i dari {parent.fullName}
              </p>
            )}
          </div>
        </button>

        {!isSpouse && !person.parentId && (
          <button
            type="button"
            onClick={() => onQuickAdd(person, 'parent')}
            title="Tambah orang tua"
            className="hidden sm:inline-flex min-h-[28px] items-center rounded border border-[#E2DED4] bg-[#FBFAF7] px-2 text-[11px] font-medium text-[#526058] hover:border-[#1B4332] hover:text-[#1B4332] whitespace-nowrap cursor-pointer"
          >
            + Ortu
          </button>
        )}
      </div>
    );
  };

  const renderBranch = (primary: FamilyMember, depth: number, visited: Set<string>): React.ReactNode => {
    if (visited.has(primary.id)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(primary.id);

    const spouse =
      primary.spouseId && byId.has(primary.spouseId) && !nextVisited.has(primary.spouseId)
        ? byId.get(primary.spouseId)
        : undefined;
    if (spouse) nextVisited.add(spouse.id);

    const children = getCoupleChildren(primary).filter((c) => !nextVisited.has(c.id));
    const isCollapsed = collapsedIds.has(primary.id);

    return (
      <div key={primary.id} className={depth > 0 ? 'relative pl-6 sm:pl-8' : ''}>
        {depth > 0 && (
          <>
            <span
              className="pointer-events-none absolute left-2.5 sm:left-3.5 top-0 bottom-0 w-px bg-[#D8D3C8]"
              aria-hidden="true"
            />
            <span
              className="pointer-events-none absolute left-2.5 sm:left-3.5 top-6 h-px w-3.5 sm:w-4 bg-[#D8D3C8]"
              aria-hidden="true"
            />
          </>
        )}

        <div className="py-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {children.length > 0 ? (
              <button
                type="button"
                onClick={() => toggleCollapse(primary.id)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E2DED4] bg-white text-[#526058] hover:border-[#1B4332] hover:text-[#1B4332] cursor-pointer"
                aria-label={isCollapsed ? 'Buka keturunan' : 'Tutup keturunan'}
              >
                {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            ) : (
              <span className="h-7 w-7 shrink-0 flex items-center justify-center">
                <span className="h-1.5 w-1.5 rounded-full bg-[#C5C0B4]" />
              </span>
            )}

            <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-2 gap-2 items-center">
              {renderPersonChip(primary, false)}
              {spouse ? (
                <div className="flex items-center gap-1.5 min-w-0">
                  <Heart className="h-3.5 w-3.5 shrink-0 text-[#8E6429]" aria-hidden="true" />
                  <div className="min-w-0 flex-1">{renderPersonChip(spouse, true)}</div>
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-1 shrink-0 ml-9 md:ml-0">
              <button
                type="button"
                onClick={() => onQuickAdd(primary, 'child')}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#E2DED4] bg-[#FBFAF7] px-2.5 text-[11px] font-medium text-[#1B4332] hover:border-[#1B4332] hover:bg-[#E7EFEA] whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="h-3 w-3" />
                <span>Anak</span>
              </button>
              {!spouse && (
                <button
                  type="button"
                  onClick={() => onQuickAdd(primary, 'spouse')}
                  className="inline-flex min-h-[30px] items-center rounded-md border border-[#E2DED4] bg-[#FBFAF7] px-2.5 text-[11px] font-medium text-[#8E6429] hover:border-[#8E6429] hover:bg-[#FBF7F0] whitespace-nowrap cursor-pointer"
                >
                  + Pasangan
                </button>
              )}
              {children.length > 0 && isCollapsed && (
                <span className="text-[11px] text-[#526058] tabular-nums pl-1">
                  ({children.length})
                </span>
              )}
            </div>
          </div>
        </div>

        {!isCollapsed && children.length > 0 && (
          <div className="mt-0.5">
            {children.map((child) => renderBranch(getPrimaryPartner(child), depth + 1, nextVisited))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-2xl border border-[#E2DED4] bg-[#FBFAF7] p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DED4] pb-3.5">
        <div>
          <p className="text-sm font-semibold text-[#17211C]">
            Tampilan Daftar Pohon Bertingkat
          </p>
          <p className="text-xs text-[#526058]">
            Cocok untuk memeriksa dan memasukkan banyak anggota keluarga dengan rapi tanpa garis bertumpuk.
            {isAdmin ? ' Klik + Anak / + Pasangan / + Ortu untuk langsung menambahkan.' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const allParents = new Set<string>();
              members.forEach((m) => {
                const p = getPrimaryPartner(m);
                if (getCoupleChildren(p).length > 0) allParents.add(p.id);
              });
              setCollapsedIds(allParents);
            }}
            className="min-h-[34px] rounded-lg border border-[#E2DED4] bg-white px-3 text-xs font-medium text-[#526058] hover:text-[#17211C] cursor-pointer"
          >
            Ringkas Semua
          </button>
          <button
            type="button"
            onClick={() => setCollapsedIds(new Set())}
            className="min-h-[34px] rounded-lg border border-[#E2DED4] bg-white px-3 text-xs font-medium text-[#1B4332] hover:border-[#1B4332] cursor-pointer"
          >
            Buka Semua
          </button>
        </div>
      </div>

      {roots.length === 0 ? (
        <p className="py-8 text-center text-sm text-[#526058]">Belum ada struktur pohon.</p>
      ) : (
        <div className="space-y-6 divide-y divide-[#E2DED4]">
          {roots.map((root, idx) => (
            <div key={root.id} className={idx > 0 ? 'pt-6' : ''}>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#8E6429]">
                Garis Silsilah {idx + 1}
                {root.branch && root.branch !== 'Keluarga' ? ` · ${root.branch}` : ''}
              </p>
              {renderBranch(root, 0, new Set())}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
