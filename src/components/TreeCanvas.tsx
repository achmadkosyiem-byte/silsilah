import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  GitFork,
  ListTree,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Shrink,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { FamilyMember, RelationType } from '../types';
import { computeSmartTreeLayout, type TreeMetrics } from '../lib/treeLayout';
import { FamilyOutlineView } from './FamilyOutlineView';
import { FamilyTreePedigree } from './FamilyTreePedigree';
import { SafeImage } from './SafeImage';

interface TreeCanvasProps {
  members: FamilyMember[];
  familyName: string;
  selectedMemberId: string | null;
  onSelectMember: (member: FamilyMember) => void;
  onClearSelection?: () => void;
  onOpenRequestModal: (targetMember?: FamilyMember, defaultRelation?: RelationType) => void;
  isAdmin: boolean;
  onSeedDemo: () => Promise<void>;
  seeding: boolean;
  searchQuery: string;
}

type DensityMode = 'comfortable' | 'compact' | 'dense';
type FocusScope = 'lineage' | 'nearest';

const METRICS_BY_MODE: Record<DensityMode, TreeMetrics> = {
  comfortable: {
    nodeW: 196,
    nodeH: 80,
    spouseGap: 26,
    siblingGap: 28,
    levelGap: 146,
    rootGap: 72,
  },
  compact: {
    nodeW: 158,
    nodeH: 60,
    spouseGap: 18,
    siblingGap: 18,
    levelGap: 112,
    rootGap: 48,
  },
  dense: {
    nodeW: 132,
    nodeH: 46,
    spouseGap: 14,
    siblingGap: 12,
    levelGap: 92,
    rootGap: 36,
  },
};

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

function shortYears(m: FamilyMember): string {
  const by = m.birthDate?.slice(0, 4);
  const dy = m.deathDate?.slice(0, 4);
  if (!m.isAlive) {
    if (by && dy) return `${by}–${dy}`;
    if (dy) return `w. ${dy}`;
    return 'Alm.';
  }
  return by ? `l. ${by}` : 'Hidup';
}

export const TreeCanvas: React.FC<TreeCanvasProps> = ({
  members,
  familyName,
  selectedMemberId,
  onSelectMember,
  onClearSelection,
  onOpenRequestModal,
  isAdmin,
  onSeedDemo,
  seeding,
  searchQuery,
}) => {
  const [viewMode, setViewMode] = useState<'pedigree' | 'diagram' | 'outline'>('pedigree');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [focusedMemberId, setFocusedMemberId] = useState<string | null>(null);
  const [pedigreeHistory, setPedigreeHistory] = useState<string[]>([]);
  const [focusScope, setFocusScope] = useState<FocusScope>('lineage');
  const [density, setDensity] = useState<DensityMode>('comfortable');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [isExpanded, setIsExpanded] = useState(false);
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState({ x: 32, y: 24 });
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 520 });
  const [isDragging, setIsDragging] = useState(false);

  // Fokuskan pohon secara otomatis ketika pengguna mengklik anggota
  useEffect(() => {
    if (selectedMemberId) {
      setFocusedMemberId(selectedMemberId);
      setCollapsedIds(new Set());
    }
  }, [selectedMemberId]);

  const activeFocusMember = useMemo(() => {
    if (!focusedMemberId) return null;
    return members.find((m) => m.id === focusedMemberId) || null;
  }, [focusedMemberId, members]);

  // Pilih anggota pusat default yang seimbang untuk tampilan Pohon Keluarga klasik
  const pedigreeCenterMember = useMemo<FamilyMember | null>(() => {
    if (activeFocusMember) return activeFocusMember;
    if (members.length === 0) return null;
    const byId = new Map(members.map((m) => [m.id, m]));
    const childCounts = new Map<string, number>();
    members.forEach((m) => {
      if (m.parentId && byId.has(m.parentId)) {
        childCounts.set(m.parentId, (childCounts.get(m.parentId) || 0) + 1);
      }
    });
    const bestConnected = members.find((m) => {
      const hasParent = Boolean(m.parentId && byId.has(m.parentId));
      const hasSpouse = Boolean(m.spouseId && byId.has(m.spouseId));
      const hasKids =
        (childCounts.get(m.id) || 0) > 0 ||
        Boolean(m.spouseId && (childCounts.get(m.spouseId) || 0) > 0);
      return hasParent && hasSpouse && hasKids;
    });
    if (bestConnected) return bestConnected;
    const withParentAndKids = members.find(
      (m) => Boolean(m.parentId && byId.has(m.parentId)) && (childCounts.get(m.id) || 0) > 0
    );
    return withParentAndKids || members[0];
  }, [activeFocusMember, members]);

  const clearFocus = useCallback(() => {
    setFocusedMemberId(null);
    setPedigreeHistory([]);
    onClearSelection?.();
  }, [onClearSelection]);

  const handlePedigreeCenter = useCallback(
    (nextMember: FamilyMember) => {
      if (pedigreeCenterMember && pedigreeCenterMember.id !== nextMember.id) {
        setPedigreeHistory((prev) => [...prev.slice(-14), pedigreeCenterMember.id]);
      }
      setFocusedMemberId(nextMember.id);
    },
    [pedigreeCenterMember]
  );

  const handlePedigreeBack = useCallback(() => {
    setPedigreeHistory((prev) => {
      if (prev.length === 0) return prev;
      const lastId = prev[prev.length - 1];
      setFocusedMemberId(lastId);
      return prev.slice(0, -1);
    });
  }, []);

  const containerRef = useRef<HTMLDivElement>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    midX: number;
    midY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const autoFitKeyRef = useRef<string>('');
  const densityAutoSetRef = useRef(false);

  const metrics = METRICS_BY_MODE[density];

  const generationList = useMemo(() => {
    const set = new Set<number>();
    members.forEach((m) => set.add(m.generation));
    return Array.from(set).sort((a, b) => a - b);
  }, [members]);

  // Automatically pick tidy density for larger families once on initial data load
  useEffect(() => {
    if (densityAutoSetRef.current || members.length === 0) return;
    densityAutoSetRef.current = true;
    if (members.length >= 40) setDensity('dense');
    else if (members.length >= 16 || generationList.length >= 5) setDensity('compact');
  }, [members.length, generationList.length]);

  const branches = useMemo(() => {
    const set = new Set<string>();
    members.forEach((m) => {
      if (m.branch) set.add(m.branch);
    });
    return ['all', ...Array.from(set).sort()];
  }, [members]);

  // Active lineage highlight including both direct bloodline and menantu/spouse ancestors
  const { lineageSet, activeEdgeKeys } = useMemo(() => {
    const set = new Set<string>();
    const edgeKeys = new Set<string>();
    if (!selectedMemberId) return { lineageSet: set, activeEdgeKeys: edgeKeys };

    const byId = new Map(members.map((m) => [m.id, m]));
    const selected = byId.get(selectedMemberId);
    if (!selected) return { lineageSet: set, activeEdgeKeys: edgeKeys };

    const walkAncestors = (start: FamilyMember) => {
      const stack: FamilyMember[] = [start];
      const visited = new Set<string>();
      while (stack.length > 0) {
        const curr = stack.pop()!;
        if (visited.has(curr.id)) continue;
        visited.add(curr.id);
        set.add(curr.id);

        if (curr.spouseId && byId.has(curr.spouseId)) {
          const sp = byId.get(curr.spouseId)!;
          set.add(sp.id);
          if (sp.parentId && byId.has(sp.parentId) && !visited.has(sp.parentId)) {
            const spParent = byId.get(sp.parentId)!;
            edgeKeys.add(`${spParent.id}->${sp.id}`);
            stack.push(spParent);
          }
        }

        if (curr.parentId && byId.has(curr.parentId)) {
          const parent = byId.get(curr.parentId)!;
          edgeKeys.add(`${parent.id}->${curr.id}`);
          set.add(parent.id);
          if (parent.spouseId) set.add(parent.spouseId);
          stack.push(parent);
        }
      }
    };

    walkAncestors(selected);

    const queue: string[] = [selected.id];
    if (selected.spouseId) queue.push(selected.spouseId);
    const seenDown = new Set<string>();
    while (queue.length > 0) {
      const pid = queue.shift()!;
      if (seenDown.has(pid)) continue;
      seenDown.add(pid);
      members.forEach((m) => {
        if (m.parentId === pid) {
          edgeKeys.add(`${pid}->${m.id}`);
          set.add(m.id);
          if (m.spouseId && byId.has(m.spouseId)) {
            const sp = byId.get(m.spouseId)!;
            set.add(sp.id);
            queue.push(sp.id);
            if (sp.parentId && byId.has(sp.parentId)) {
              edgeKeys.add(`${sp.parentId}->${sp.id}`);
              set.add(sp.parentId);
              const spParent = byId.get(sp.parentId)!;
              if (spParent.spouseId) set.add(spParent.spouseId);
            }
          }
          queue.push(m.id);
        }
      });
    }

    return { lineageSet: set, activeEdgeKeys: edgeKeys };
  }, [members, selectedMemberId]);

  const queryMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set(
      members
        .filter(
          (m) =>
            m.fullName.toLowerCase().includes(q) ||
            m.nickname.toLowerCase().includes(q) ||
            m.city.toLowerCase().includes(q) ||
            m.occupation.toLowerCase().includes(q) ||
            m.branch.toLowerCase().includes(q)
        )
        .map((m) => m.id)
    );
  }, [members, searchQuery]);

  // Hitung subset anggota ketika mode fokus aktif (berlaku di Bagan & Daftar Pohon)
  const focusedMembers = useMemo<FamilyMember[] | null>(() => {
    if (!activeFocusMember) return null;
    const byId = new Map(members.map((m) => [m.id, m]));
    const keep = new Set<string>();

    const addWithSpouse = (m?: FamilyMember) => {
      if (!m) return;
      keep.add(m.id);
      if (m.spouseId && byId.has(m.spouseId)) keep.add(m.spouseId);
    };

    const addDirectAncestors = (start?: FamilyMember) => {
      if (!start) return;
      let curr: FamilyMember | undefined = start;
      const seen = new Set<string>();
      while (curr && !seen.has(curr.id)) {
        seen.add(curr.id);
        addWithSpouse(curr);
        curr = curr.parentId ? byId.get(curr.parentId) : undefined;
      }
    };

    addWithSpouse(activeFocusMember);

    const spouse =
      activeFocusMember.spouseId && byId.has(activeFocusMember.spouseId)
        ? byId.get(activeFocusMember.spouseId)
        : undefined;

    if (focusScope === 'nearest') {
      // Orang tua + pasangan orang tua + saudara kandung (+ pasangan)
      const parent =
        activeFocusMember.parentId && byId.has(activeFocusMember.parentId)
          ? byId.get(activeFocusMember.parentId)
          : undefined;
      if (parent) {
        addWithSpouse(parent);
        const parentIds = new Set([parent.id]);
        if (parent.spouseId && byId.has(parent.spouseId)) parentIds.add(parent.spouseId);
        members.forEach((m) => {
          if (m.parentId && parentIds.has(m.parentId)) {
            addWithSpouse(m);
          }
        });
      }

      // Mertua / orang tua pasangan
      if (spouse?.parentId && byId.has(spouse.parentId)) {
        addWithSpouse(byId.get(spouse.parentId));
      }

      // Anak kandung langsung (+ pasangan anak)
      const ownerIds = new Set([activeFocusMember.id]);
      if (spouse) ownerIds.add(spouse.id);
      members.forEach((m) => {
        if (m.parentId && ownerIds.has(m.parentId)) {
          addWithSpouse(m);
        }
      });
    } else {
      // Semua Generasi: leluhur kedua pihak, pasangan, dan seluruh keturunan
      addDirectAncestors(activeFocusMember);
      if (spouse) {
        addDirectAncestors(spouse);
      }

      const queue: string[] = [activeFocusMember.id];
      if (spouse) queue.push(spouse.id);
      const seenDown = new Set<string>();
      while (queue.length > 0) {
        const pid = queue.shift()!;
        if (seenDown.has(pid)) continue;
        seenDown.add(pid);
        members.forEach((m) => {
          if (m.parentId === pid) {
            addWithSpouse(m);
            queue.push(m.id);
            if (m.spouseId && byId.has(m.spouseId)) queue.push(m.spouseId);
          }
        });
      }
    }

    return members.filter((m) => keep.has(m.id));
  }, [activeFocusMember, focusScope, members]);

  // Smart Reingold-Tilford contour layout with barycenter ordering & collision-free orthogonal routing
  const layout = useMemo(() => {
    const fullById = new Map(members.map((m) => [m.id, m]));

    let filtered: FamilyMember[];
    if (focusedMembers) {
      filtered = focusedMembers;
    } else if (branchFilter === 'all') {
      filtered = members;
    } else {
      const keep = new Set<string>();
      members.forEach((m) => {
        if (m.branch === branchFilter) {
          keep.add(m.id);
          if (m.spouseId && fullById.has(m.spouseId)) keep.add(m.spouseId);
        }
      });
      const upQueue = Array.from(keep);
      const seenUp = new Set<string>();
      while (upQueue.length > 0) {
        const curId = upQueue.shift()!;
        if (seenUp.has(curId)) continue;
        seenUp.add(curId);
        const cur = fullById.get(curId);
        if (!cur) continue;
        if (cur.parentId && fullById.has(cur.parentId)) {
          const parent = fullById.get(cur.parentId)!;
          keep.add(parent.id);
          upQueue.push(parent.id);
          if (parent.spouseId && fullById.has(parent.spouseId)) {
            keep.add(parent.spouseId);
            upQueue.push(parent.spouseId);
          }
        }
      }
      filtered = members.filter((m) => keep.has(m.id));
    }

    return computeSmartTreeLayout(filtered, metrics, collapsedIds, lineageSet, activeEdgeKeys);
  }, [members, focusedMembers, branchFilter, collapsedIds, lineageSet, activeEdgeKeys, metrics]);

  const fitToScreen = useCallback(() => {
    const el = containerRef.current;
    if (!el || layout.width === 0 || layout.height === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const scaleX = (rect.width - 28) / layout.width;
    const scaleY = (rect.height - 28) / layout.height;
    const maxZoomCap = activeFocusMember ? 1.08 : 1.05;
    const nextZoom = Math.max(0.12, Math.min(maxZoomCap, Math.min(scaleX, scaleY)));
    const nextX = Math.max(8, (rect.width - layout.width * nextZoom) / 2);
    const nextY = Math.max(8, (rect.height - layout.height * nextZoom) / 2);
    setZoom(Number(nextZoom.toFixed(3)));
    setPan({ x: nextX, y: nextY });
  }, [layout.width, layout.height, activeFocusMember]);

  const focusGenerationBand = useCallback(
    (band: { top: number; height: number }) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const centerY = band.top + band.height / 2;
      const targetZoom = density === 'dense' ? 1.05 : density === 'compact' ? 0.92 : 0.85;
      const bandNodes = layout.nodes.filter((n) => n.y >= band.top - 10 && n.y <= band.top + band.height + 10);
      let centerX = layout.width / 2;
      if (bandNodes.length > 0) {
        const minNX = Math.min(...bandNodes.map((n) => n.x));
        const maxNX = Math.max(...bandNodes.map((n) => n.x + metrics.nodeW));
        centerX = (minNX + maxNX) / 2;
      }
      setZoom(targetZoom);
      setPan({
        x: rect.width / 2 - centerX * targetZoom,
        y: rect.height / 2 - centerY * targetZoom,
      });
    },
    [layout.nodes, layout.width, metrics.nodeW, density]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || viewMode !== 'diagram') return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setViewportSize({ width: r.width, height: r.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded, members.length, viewMode]);

  useEffect(() => {
    if (members.length === 0 || viewMode !== 'diagram') return;
    const key = `${members.length}_${activeFocusMember?.id || 'all'}_${focusScope}_${branchFilter}_${density}_${isExpanded}_${collapsedIds.size}`;
    if (autoFitKeyRef.current !== key) {
      autoFitKeyRef.current = key;
      const t = setTimeout(fitToScreen, 60);
      return () => clearTimeout(t);
    }
  }, [
    members.length,
    activeFocusMember?.id,
    focusScope,
    branchFilter,
    density,
    isExpanded,
    collapsedIds.size,
    viewMode,
    fitToScreen,
  ]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || viewMode !== 'diagram') return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        setZoom((prevZoom) => {
          const nextZoom = Math.max(0.12, Math.min(2.0, Number((prevZoom * factor).toFixed(3))));
          setPan((prevPan) => ({
            x: cx - ((cx - prevPan.x) / prevZoom) * nextZoom,
            y: cy - ((cy - prevPan.y) / prevZoom) * nextZoom,
          }));
          return nextZoom;
        });
      } else {
        setPan((prev) => ({
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewMode]);

  useEffect(() => {
    if (!isExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isExpanded]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button[data-node="true"]')) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      setIsDragging(true);
      dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      pinchStartRef.current = null;
    } else if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const rect = containerRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left || 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top || 0);
      pinchStartRef.current = { dist, zoom, midX, midY, panX: pan.x, panY: pan.y };
      setIsDragging(false);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const ps = pinchStartRef.current;
      const nextZoom = Math.max(0.12, Math.min(2.0, Number((ps.zoom * (dist / ps.dist)).toFixed(3))));
      const nextPanX = ps.midX - ((ps.midX - ps.panX) / ps.zoom) * nextZoom;
      const nextPanY = ps.midY - ((ps.midY - ps.panY) / ps.zoom) * nextZoom;
      setZoom(nextZoom);
      setPan({ x: nextPanX, y: nextPanY });
      return;
    }

    if (isDragging && activePointersRef.current.size === 1) {
      setPan({
        x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
        y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
      });
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) pinchStartRef.current = null;
    if (activePointersRef.current.size === 0) setIsDragging(false);
  };

  const toggleCollapse = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const collapseDeepGenerations = () => {
    const next = new Set<string>();
    members.forEach((m) => {
      if (m.generation >= 2 && (layout.childCountMap.get(m.id) || 0) > 0) {
        next.add(m.id);
      }
    });
    setCollapsedIds(next);
  };

  const contentScaledW = layout.width * zoom;
  const contentScaledH = layout.height * zoom;
  const showMinimap =
    layout.nodes.length > 0 &&
    (contentScaledW > viewportSize.width + 40 || contentScaledH > viewportSize.height + 40);
  const miniW = 148;
  const miniH = 92;
  const miniScale = Math.min(miniW / Math.max(1, layout.width), miniH / Math.max(1, layout.height));
  const miniViewX = (-pan.x / zoom) * miniScale;
  const miniViewY = (-pan.y / zoom) * miniScale;
  const miniViewW = (viewportSize.width / zoom) * miniScale;
  const miniViewH = (viewportSize.height / zoom) * miniScale;

  if (members.length === 0) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-[#E2DED4] bg-white p-8 sm:p-12 text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-[#E7EFEA] text-[#1B4332]">
          <Users className="h-7 w-7" />
        </div>
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#17211C]">
          Mulai Pohon Silsilah Keluarga
        </h2>
        <p className="mt-3 text-sm sm:text-base text-[#526058] max-w-lg mx-auto leading-relaxed">
          Belum ada anggota tercatat dalam pohon keluarga ini.{' '}
          {isAdmin
            ? 'Sebagai pengurus, Anda dapat memuat contoh Keluarga Besar Wiryosudarmo atau langsung menambahkan leluhur pertama.'
            : 'Ajukan data leluhur pertama untuk diverifikasi dan disetujui oleh pengurus keluarga.'}
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {isAdmin && (
            <button
              type="button"
              onClick={onSeedDemo}
              disabled={seeding}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1B4332] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#143326] transition-colors disabled:opacity-60 cursor-pointer"
            >
              <Database className="h-4 w-4" />
              <span>{seeding ? 'Memuat Data...' : 'Muat Data Contoh Keluarga'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenRequestModal(undefined, 'root')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#E2DED4] bg-[#F6F5F0] px-5 py-2.5 text-sm font-medium text-[#17211C] hover:bg-[#EFECE4] transition-colors cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>{isAdmin ? 'Tambah Leluhur Pertama' : 'Ajukan Anggota Baru'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        isExpanded && viewMode === 'diagram'
          ? 'fixed inset-0 z-40 flex flex-col gap-3 bg-[#F6F5F0] p-3 sm:p-5'
          : 'flex flex-col gap-3.5'
      }
    >
      {/* Header & Main Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#17211C] leading-tight">
            {familyName}
          </h1>
          <p className="mt-0.5 text-xs text-[#526058] tabular-nums">
            {viewMode === 'pedigree'
              ? `${members.length} anggota · ${generationList.length} generasi · Tampilan pohon keluarga`
              : activeFocusMember && focusedMembers
              ? `Fokus ${focusedMembers.length} dari ${members.length} anggota`
              : `${members.length} anggota · ${generationList.length} generasi`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Mode Switch: Pohon (Classic Family Tree App), Semua Bagan, Daftar */}
          <div className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1">
            <button
              type="button"
              onClick={() => {
                setIsExpanded(false);
                setViewMode('pedigree');
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                viewMode === 'pedigree' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058] hover:text-[#17211C]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Pohon</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('diagram')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                viewMode === 'diagram' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058] hover:text-[#17211C]'
              }`}
            >
              <GitFork className="h-3.5 w-3.5" />
              <span>Semua Bagan</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsExpanded(false);
                setViewMode('outline');
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                viewMode === 'outline' ? 'bg-white text-[#17211C] shadow-xs' : 'text-[#526058] hover:text-[#17211C]'
              }`}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>Daftar</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenRequestModal()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>{isAdmin ? 'Tambah Anggota' : 'Ajukan Anggota'}</span>
          </button>
        </div>
      </div>

      {/* Filter & Density Strip (only shown in full diagram / list modes) */}
      {viewMode !== 'pedigree' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-[#EFECE4] p-1 overflow-x-auto max-w-full">
            {branches.map((br) => (
              <button
                key={br}
                type="button"
                onClick={() => {
                  clearFocus();
                  setBranchFilter(br);
                }}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  !activeFocusMember && branchFilter === br
                    ? 'bg-white text-[#17211C] shadow-xs'
                    : 'text-[#526058] hover:text-[#17211C]'
                }`}
              >
                {br === 'all' ? 'Semua Cabang' : br}
              </button>
            ))}
          </div>

          {viewMode === 'diagram' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Density selector */}
              <div className="flex items-center gap-0.5 rounded-lg border border-[#E2DED4] bg-white p-0.5 text-[11px]">
                {(
                  [
                    { id: 'comfortable', label: 'Nyaman' },
                    { id: 'compact', label: 'Ringkas' },
                    { id: 'dense', label: 'Padat' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDensity(opt.id)}
                    className={`min-h-[28px] rounded-md px-2.5 py-1 font-medium cursor-pointer whitespace-nowrap ${
                      density === opt.id ? 'bg-[#1B4332] text-white' : 'text-[#526058] hover:text-[#17211C]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {generationList.length >= 3 && (
                <button
                  type="button"
                  onClick={() => (collapsedIds.size > 0 ? setCollapsedIds(new Set()) : collapseDeepGenerations())}
                  className="min-h-[32px] rounded-lg border border-[#E2DED4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#526058] hover:text-[#17211C] whitespace-nowrap cursor-pointer"
                >
                  {collapsedIds.size > 0 ? 'Buka Semua' : 'Tutup Cucu+'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Focus Lineage Banner (muncul saat satu anggota diklik pada mode Bagan / Daftar) */}
      {viewMode !== 'pedigree' && activeFocusMember && focusedMembers && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1B4332]/25 bg-[#E7EFEA]/80 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-xs sm:text-sm font-semibold text-[#17211C]">
              Silsilah: {activeFocusMember.fullName}
            </p>
            <p className="text-[11px] text-[#3E5248] tabular-nums">
              Menampilkan {focusedMembers.length} dari {members.length} anggota
              {focusScope === 'lineage'
                ? ' (leluhur kedua pihak & keturunan)'
                : ' (orang tua, mertua, saudara, pasangan & anak)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-lg border border-[#1B4332]/20 bg-white p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setFocusScope('lineage')}
                className={`min-h-[28px] rounded-md px-2.5 py-1 font-medium cursor-pointer whitespace-nowrap ${
                  focusScope === 'lineage'
                    ? 'bg-[#1B4332] text-white'
                    : 'text-[#526058] hover:text-[#17211C]'
                }`}
              >
                Semua Generasi
              </button>
              <button
                type="button"
                onClick={() => setFocusScope('nearest')}
                className={`min-h-[28px] rounded-md px-2.5 py-1 font-medium cursor-pointer whitespace-nowrap ${
                  focusScope === 'nearest'
                    ? 'bg-[#1B4332] text-white'
                    : 'text-[#526058] hover:text-[#17211C]'
                }`}
              >
                Terdekat
              </button>
            </div>

            <button
              type="button"
              onClick={() => onSelectMember(activeFocusMember)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E2DED4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17211C] hover:border-[#1B4332] cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3 w-3 text-[#1B4332]" />
              <span>Detail</span>
            </button>

            <button
              type="button"
              onClick={clearFocus}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#1B4332]/30 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1B4332] hover:bg-[#1B4332] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" />
              <span>Tampilkan Semua</span>
            </button>
          </div>
        </div>
      )}

      {/* Classic Family Tree App View (Hourglass Pedigree) */}
      {viewMode === 'pedigree' && pedigreeCenterMember ? (
        <FamilyTreePedigree
          members={members}
          centerMember={pedigreeCenterMember}
          onCenterMember={handlePedigreeCenter}
          onOpenProfile={onSelectMember}
          onQuickAdd={(target, rel) => onOpenRequestModal(target, rel)}
          searchQuery={searchQuery}
          historyCount={pedigreeHistory.length}
          onGoBack={handlePedigreeBack}
        />
      ) : viewMode === 'outline' ? (
        <FamilyOutlineView
          members={focusedMembers ?? members}
          searchQuery={searchQuery}
          selectedMemberId={activeFocusMember?.id ?? selectedMemberId}
          isAdmin={isAdmin}
          onSelectMember={onSelectMember}
          onQuickAdd={(target, rel) => onOpenRequestModal(target, rel)}
        />
      ) : (
        <>
          {/* Generation Quick-Jump Strip */}
          {layout.rowBands.length >= 2 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="text-[11px] font-medium text-[#526058] shrink-0 mr-1">Fokus generasi:</span>
              <button
                type="button"
                onClick={fitToScreen}
                className="min-h-[28px] rounded-md border border-[#E2DED4] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#17211C] hover:border-[#1B4332] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Semua
              </button>
              {layout.rowBands.map((band) => (
                <button
                  key={band.row}
                  type="button"
                  onClick={() => focusGenerationBand(band)}
                  className="min-h-[28px] rounded-md border border-[#E2DED4] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#526058] hover:border-[#1B4332] hover:text-[#1B4332] whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                >
                  {band.label}
                </button>
              ))}
            </div>
          )}

          {/* Clean Heritage Diagram Viewport */}
          <div
            ref={containerRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onPointerLeave={handlePointerEnd}
            className={`relative w-full overflow-hidden rounded-2xl border border-[#E2DED4] bg-[#FAF9F5] select-none touch-none ${
              isExpanded ? 'flex-1 min-h-0' : 'h-[62vh] sm:h-[68vh] min-h-[440px]'
            } ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          >
            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: '0 0',
                width: layout.width,
                height: layout.height,
              }}
              className="relative"
            >
              {/* Soft Alternating Generation Row Bands */}
              {layout.rowBands.map((band, idx) => (
                <div
                  key={`band_${band.row}`}
                  style={{
                    top: band.top,
                    left: 0,
                    width: layout.width,
                    height: band.height,
                  }}
                  className={`pointer-events-none absolute ${
                    idx % 2 === 1 ? 'bg-[#F2EFE8]/65' : 'bg-transparent'
                  }`}
                  aria-hidden="true"
                >
                  <span
                    style={{ top: band.height / 2 - 9 }}
                    className="absolute left-3 font-mono text-[10px] font-semibold tracking-wider text-[#6F7B73]"
                  >
                    {band.label}
                  </span>
                </div>
              ))}

              {/* Architectural SVG Connectors */}
              <svg
                width={layout.width}
                height={layout.height}
                overflow="visible"
                className="pointer-events-none absolute inset-0"
                aria-hidden="true"
              >
                {/* Layer 1: Inactive base connectors (all parent-child lines identical) */}
                {layout.edges
                  .filter((e) => !e.highlighted && !e.halo)
                  .map((edge) => (
                    <g key={edge.id}>
                      <path
                        d={edge.d}
                        fill="none"
                        stroke={edge.kind === 'marriage' ? '#A47D44' : '#C6C1B5'}
                        strokeWidth={edge.kind === 'marriage' ? 1.8 : 1.5}
                        strokeDasharray={edge.kind === 'marriage' ? '4 3' : undefined}
                        strokeLinecap="square"
                        strokeLinejoin="round"
                        opacity={!activeFocusMember && selectedMemberId ? 0.3 : 1}
                      />
                      {edge.dot && (
                        <circle
                          cx={edge.dot.x}
                          cy={edge.dot.y}
                          r={3.2}
                          fill="#FAF9F5"
                          stroke="#A47D44"
                          strokeWidth={1.6}
                          opacity={!activeFocusMember && selectedMemberId ? 0.35 : 1}
                        />
                      )}
                    </g>
                  ))}

                {/* Layer 2: Cross-branch parent-child connectors (identical style, halo only for clean crossings) */}
                {layout.edges
                  .filter((e) => !e.highlighted && e.halo)
                  .map((edge) => (
                    <g key={edge.id} opacity={!activeFocusMember && selectedMemberId ? 0.3 : 1}>
                      <path
                        d={edge.d}
                        fill="none"
                        stroke="#FAF9F5"
                        strokeWidth={4.5}
                        strokeLinecap="square"
                        strokeLinejoin="round"
                      />
                      <path
                        d={edge.d}
                        fill="none"
                        stroke="#C6C1B5"
                        strokeWidth={1.5}
                        strokeLinecap="square"
                        strokeLinejoin="round"
                      />
                      {edge.dot && (
                        <circle
                          cx={edge.dot.x}
                          cy={edge.dot.y}
                          r={3.2}
                          fill="#FAF9F5"
                          stroke="#A47D44"
                          strokeWidth={1.6}
                        />
                      )}
                    </g>
                  ))}

                {/* Layer 3: Active highlighted lineage (uniform style on top) */}
                {layout.edges
                  .filter((e) => e.highlighted)
                  .map((edge) => (
                    <g key={edge.id}>
                      {edge.halo && (
                        <path
                          d={edge.d}
                          fill="none"
                          stroke="#FAF9F5"
                          strokeWidth={5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      <path
                        d={edge.d}
                        fill="none"
                        stroke="#1B4332"
                        strokeWidth={2.6}
                        strokeDasharray={edge.kind === 'marriage' ? '4 3' : undefined}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {edge.dot && (
                        <circle
                          cx={edge.dot.x}
                          cy={edge.dot.y}
                          r={3.5}
                          fill="#1B4332"
                        />
                      )}
                    </g>
                  ))}
              </svg>

              {/* Refined Heritage Member Cards */}
              {layout.nodes.map(({ member, x, y }) => {
                const isSelected = (activeFocusMember?.id ?? selectedMemberId) === member.id;
                const isLineage = Boolean(activeFocusMember) || !selectedMemberId || lineageSet.has(member.id);
                const isSearchMatch = queryMatches.has(member.id);
                const childCount = layout.childCountMap.get(member.id) || 0;
                const isCollapsed = collapsedIds.has(member.id);

                const topTint = !member.isAlive
                  ? 'border-t-[#A8A297]'
                  : member.gender === 'L'
                  ? 'border-t-[#1B4332]'
                  : 'border-t-[#8E6429]';

                return (
                  <div
                    key={member.id}
                    style={{ left: x, top: y, width: metrics.nodeW, height: metrics.nodeH }}
                    className={`absolute transition-opacity duration-200 ${
                      isLineage || isSearchMatch ? 'opacity-100' : 'opacity-35'
                    }`}
                  >
                    <button
                      type="button"
                      data-node="true"
                      onClick={() => onSelectMember(member)}
                      className={`flex h-full w-full items-center rounded-lg border border-t-2 text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332] ${topTint} ${
                        !member.isAlive ? 'bg-[#F3F1EC]' : 'bg-white'
                      } ${
                        density === 'dense'
                          ? 'px-2 py-1 gap-1.5'
                          : density === 'compact'
                          ? 'px-2.5 py-1.5 gap-2'
                          : 'px-3 py-2 gap-2.5'
                      } ${
                        isSelected
                          ? 'border-[#1B4332] ring-2 ring-[#1B4332]/20 shadow-sm'
                          : isSearchMatch
                          ? 'border-[#8E6429] ring-2 ring-[#8E6429]/25'
                          : 'border-[#DDD8CC] hover:border-[#1B4332]/60'
                      }`}
                    >
                      {density !== 'dense' && (
                        <div
                          className={`shrink-0 overflow-hidden rounded-md border border-[#E2DED4] ${
                            density === 'compact' ? 'h-8 w-8' : 'h-11 w-11'
                          } ${!member.isAlive ? 'grayscale opacity-80' : ''}`}
                        >
                          <SafeImage
                            src={member.photoUrl}
                            alt={member.fullName}
                            fallbackInitials={getInitials(member.fullName)}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate font-semibold text-[#17211C] leading-tight ${
                            density === 'dense'
                              ? 'text-[11px]'
                              : density === 'compact'
                              ? 'text-xs'
                              : 'text-[13px]'
                          }`}
                        >
                          {member.fullName}
                        </p>
                        <p
                          className={`mt-0.5 truncate text-[#526058] ${
                            density === 'dense' ? 'text-[9.5px]' : 'text-[11px]'
                          }`}
                        >
                          {density === 'dense'
                            ? shortYears(member)
                            : member.relationLabel || member.city || `Gen ${member.generation}`}
                        </p>
                        {density === 'comfortable' && (
                          <p
                            className={`mt-0.5 truncate text-[10.5px] ${
                              !member.isAlive ? 'text-[#6B665D]' : 'text-[#8E6429]'
                            }`}
                          >
                            {shortYears(member)}
                            {member.boardRole ? ` · ${member.boardRole}` : member.city && member.relationLabel ? ` · ${member.city}` : ''}
                          </p>
                        )}
                      </div>
                    </button>

                    {childCount > 0 && (
                      <button
                        type="button"
                        data-node="true"
                        onClick={(e) => toggleCollapse(e, member.id)}
                        aria-label={isCollapsed ? 'Tampilkan keturunan' : 'Sembunyikan keturunan'}
                        className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 inline-flex h-5 items-center gap-0.5 rounded-full border border-[#D8D3C8] bg-white px-1.5 text-[10px] font-medium text-[#526058] hover:border-[#1B4332] hover:text-[#1B4332] cursor-pointer tabular-nums"
                      >
                        {isCollapsed ? (
                          <>
                            <ChevronRight className="h-2.5 w-2.5" />
                            <span>{childCount}</span>
                          </>
                        ) : (
                          <ChevronDown className="h-2.5 w-2.5" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Zoom & Expand Controls */}
            <div className="absolute bottom-4 right-4 flex items-center gap-1 rounded-xl border border-[#E2DED4] bg-white/95 p-1 backdrop-blur-xs">
              <button
                type="button"
                data-node="true"
                onClick={() => setZoom((z) => Math.max(0.12, Number((z * 0.82).toFixed(3))))}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
                aria-label="Perkecil pohon"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-11 text-center text-xs font-mono tabular-nums text-[#526058]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                data-node="true"
                onClick={() => setZoom((z) => Math.min(2.0, Number((z * 1.22).toFixed(3))))}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
                aria-label="Perbesar pohon"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-node="true"
                onClick={fitToScreen}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
                aria-label="Paskan ke layar"
                title="Paskan seluruh pohon ke layar"
              >
                <Shrink className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-node="true"
                onClick={() => setIsExpanded((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
                aria-label={isExpanded ? 'Keluar layar penuh' : 'Perluas layar'}
              >
                {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                data-node="true"
                onClick={() => {
                  clearFocus();
                  setCollapsedIds(new Set());
                  setBranchFilter('all');
                  setTimeout(fitToScreen, 60);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
                aria-label="Atur ulang tampilan"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>

            {/* Minimap */}
            {showMinimap && (
              <button
                type="button"
                data-node="true"
                aria-label="Peta mini navigasi pohon"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const clickX = (e.clientX - rect.left) / miniScale;
                  const clickY = (e.clientY - rect.top) / miniScale;
                  setPan({
                    x: viewportSize.width / 2 - clickX * zoom,
                    y: viewportSize.height / 2 - clickY * zoom,
                  });
                }}
                className="hidden sm:block absolute bottom-16 left-4 rounded-xl border border-[#E2DED4] bg-white/92 p-1.5 backdrop-blur-xs cursor-pointer overflow-hidden"
                style={{ width: miniW + 12, height: miniH + 12 }}
              >
                <svg width={miniW} height={miniH} className="block">
                  {layout.nodes.map((n) => (
                    <rect
                      key={n.member.id}
                      x={n.x * miniScale}
                      y={n.y * miniScale}
                      width={Math.max(3, metrics.nodeW * miniScale)}
                      height={Math.max(2, metrics.nodeH * miniScale)}
                      rx={1}
                      fill={(activeFocusMember?.id ?? selectedMemberId) === n.member.id ? '#1B4332' : '#B8B2A4'}
                    />
                  ))}
                  <rect
                    x={Math.max(0, miniViewX)}
                    y={Math.max(0, miniViewY)}
                    width={Math.min(miniW, Math.max(8, miniViewW))}
                    height={Math.min(miniH, Math.max(8, miniViewH))}
                    fill="#1B4332"
                    fillOpacity={0.12}
                    stroke="#1B4332"
                    strokeWidth={1.2}
                    rx={1.5}
                  />
                </svg>
              </button>
            )}

            {/* Clean Legend */}
            <div className="absolute bottom-4 left-4 hidden sm:flex items-center gap-3.5 rounded-xl border border-[#E2DED4] bg-white/95 px-3.5 py-2 text-[11px] text-[#526058] backdrop-blur-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-[#1B4332]" />
                <span>Keturunan</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-[#A47D44]" />
                <span>Pasangan</span>
              </span>
              <span className="inline-flex items-center gap-1.5 pl-1 border-l border-[#E2DED4]">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#1B4332]" />
                <span>L</span>
                <span className="h-2.5 w-2.5 rounded-xs bg-[#8E6429]" />
                <span>P</span>
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
