import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Shrink,
  UserPlus,
} from 'lucide-react';
import type { FamilyMember, RelationType } from '../types';
import { SafeImage } from './SafeImage';

interface FamilyTreePedigreeProps {
  members: FamilyMember[];
  centerMember: FamilyMember;
  onCenterMember: (member: FamilyMember) => void;
  onOpenProfile: (member: FamilyMember) => void;
  onQuickAdd: (target: FamilyMember, relation: RelationType) => void;
  searchQuery: string;
  historyCount: number;
  onGoBack: () => void;
}

const CARD_W = 152;
const CARD_H = 148;
const SPOUSE_GAP = 32;
const SIBLING_GAP = 22;
const ANC_SIDE_GAP = 38;
const LEVEL_GAP_UP = 68;
const LEVEL_GAP_DOWN = 70;
const CANVAS_PAD = 64;

interface NodeRect {
  id: string;
  member?: FamilyMember;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'person' | 'ghost-parent' | 'ghost-spouse' | 'ghost-child';
  ghostTarget?: FamilyMember;
  ghostLabel?: string;
  isCenter?: boolean;
  isSpouseOfCenter?: boolean;
  hasHiddenParents?: boolean;
  isParentsExpanded?: boolean;
  hiddenParentCount?: number;
  hasChildren?: boolean;
  isChildrenExpanded?: boolean;
  childCount?: number;
}

interface EdgePath {
  id: string;
  d: string;
  kind: 'lineage' | 'marriage' | 'ghost';
  highlighted?: boolean;
  badge?: { x: number; y: number };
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

function formatLifespan(m: FamilyMember): string {
  const by = m.birthDate?.slice(0, 4);
  const dy = m.deathDate?.slice(0, 4);
  if (!m.isAlive) {
    if (by && dy) return `${by} – ${dy}`;
    if (dy) return `w. ${dy}`;
    if (by) return `l. ${by} (Alm.)`;
    return 'Almarhum/ah';
  }
  return by ? `l. ${by}` : 'Hidup';
}

function shiftPathX(d: string, dx: number): string {
  if (Math.abs(dx) < 0.01) return d;
  return d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_m, xStr, yStr) => {
    return `${(parseFloat(xStr) + dx).toFixed(1)} ${yStr}`;
  });
}

function shiftPathXY(d: string, dx: number, dy: number): string {
  return d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_m, xStr, yStr) => {
    return `${(parseFloat(xStr) + dx).toFixed(1)} ${(parseFloat(yStr) + dy).toFixed(1)}`;
  });
}

function roundedOrthoPath(x1: number, y1: number, midY: number, x2: number, y2: number): string {
  const dx = x2 - x1;
  if (Math.abs(dx) < 2) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const r = Math.min(10, Math.abs(dx) / 2, Math.abs(midY - y1) / 2 || 10, Math.abs(y2 - midY) / 2 || 10);
  const dirX = dx > 0 ? 1 : -1;
  const dirY1 = midY >= y1 ? 1 : -1;
  const dirY2 = y2 >= midY ? 1 : -1;
  return [
    `M ${x1} ${y1}`,
    `L ${x1} ${midY - dirY1 * r}`,
    `Q ${x1} ${midY} ${x1 + dirX * r} ${midY}`,
    `L ${x2 - dirX * r} ${midY}`,
    `Q ${x2} ${midY} ${x2} ${midY + dirY2 * r}`,
    `L ${x2} ${y2}`,
  ].join(' ');
}

interface AncBlock {
  nodes: Array<{
    key: string;
    member?: FamilyMember;
    relX: number;
    relY: number;
    kind: 'person' | 'ghost-parent';
    ghostTarget?: FamilyMember;
    ghostLabel?: string;
    hasHiddenParents?: boolean;
    isParentsExpanded?: boolean;
  }>;
  edges: Array<{
    id: string;
    x1: number;
    y1: number;
    midY: number;
    x2: number;
    y2: number;
    kind: 'lineage' | 'marriage' | 'ghost';
    badge?: boolean;
  }>;
  anchorX: number;
  minX: number;
  maxX: number;
  minY: number;
}

interface DescBlock {
  nodes: Array<{
    key: string;
    member?: FamilyMember;
    relX: number;
    relY: number;
    kind: 'person' | 'ghost-child';
    ghostTarget?: FamilyMember;
    ghostLabel?: string;
    hasChildren?: boolean;
    isChildrenExpanded?: boolean;
    childCount?: number;
  }>;
  edges: Array<{
    id: string;
    d: string;
    kind: 'lineage' | 'marriage' | 'ghost';
    badge?: { x: number; y: number };
  }>;
  primaryCenterX: number;
  minX: number;
  maxX: number;
  maxY: number;
}

export const FamilyTreePedigree: React.FC<FamilyTreePedigreeProps> = ({
  members,
  centerMember,
  onCenterMember,
  onOpenProfile,
  onQuickAdd,
  searchQuery,
  historyCount,
  onGoBack,
}) => {
  const [maxUpDepth, setMaxUpDepth] = useState(2);
  const [expandedAncestors, setExpandedAncestors] = useState<Set<string>>(new Set());
  const [expandedDescendants, setExpandedDescendants] = useState<Set<string>>(new Set());
  const [collapsedDescendants, setCollapsedDescendants] = useState<Set<string>>(new Set());
  const [isExpanded, setIsExpanded] = useState(false);
  const [zoom, setZoom] = useState(0.95);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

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

  // Reset per-node overrides smoothly when switching center person
  useEffect(() => {
    setExpandedAncestors(new Set());
    setExpandedDescendants(new Set());
    setCollapsedDescendants(new Set());
  }, [centerMember.id]);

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
            m.branch.toLowerCase().includes(q)
        )
        .map((m) => m.id)
    );
  }, [members, searchQuery]);

  // Build symmetrical Hourglass Pedigree layout (equal ancestor trees above both partners, clean descendant bus below)
  const layout = useMemo(() => {
    const byId = new Map(members.map((m) => [m.id, m]));
    const childrenByParent = new Map<string, FamilyMember[]>();
    members.forEach((m) => {
      if (m.parentId && byId.has(m.parentId)) {
        const list = childrenByParent.get(m.parentId) || [];
        list.push(m);
        childrenByParent.set(m.parentId, list);
      }
    });

    const getMutualSpouse = (p: FamilyMember): FamilyMember | undefined => {
      if (!p.spouseId || !byId.has(p.spouseId)) return undefined;
      const sp = byId.get(p.spouseId)!;
      if (sp.id === p.id) return undefined;
      if (sp.spouseId && sp.spouseId !== p.id && byId.has(sp.spouseId)) return undefined;
      return sp;
    };

    const getCoupleChildren = (p: FamilyMember): FamilyMember[] => {
      const seen = new Set<string>();
      const out: FamilyMember[] = [];
      const sp = getMutualSpouse(p);
      [p.id, sp?.id].forEach((pid) => {
        if (!pid) return;
        (childrenByParent.get(pid) || []).forEach((c) => {
          if (!seen.has(c.id)) {
            seen.add(c.id);
            out.push(c);
          }
        });
      });
      return out.sort((a, b) => (a.birthDate || '9999').localeCompare(b.birthDate || '9999'));
    };

    const getParentCouple = (person: FamilyMember): { left?: FamilyMember; right?: FamilyMember } => {
      if (!person.parentId || !byId.has(person.parentId)) return {};
      const p1 = byId.get(person.parentId)!;
      const p2 = getMutualSpouse(p1);
      if (!p2) return { left: p1 };
      // Order father/mother consistently by gender if available, else birth date
      if (p1.gender === 'L' && p2.gender === 'P') return { left: p1, right: p2 };
      if (p1.gender === 'P' && p2.gender === 'L') return { left: p2, right: p1 };
      return { left: p1, right: p2 };
    };

    const buildAncBlock = (
      child: FamilyMember,
      depth: number,
      visited: Set<string>,
      showGhostWhenEmpty: boolean
    ): AncBlock | null => {
      const { left, right } = getParentCouple(child);
      if (!left && !right) {
        if (!showGhostWhenEmpty) return null;
        return {
          nodes: [
            {
              key: `ghost_parent_${child.id}`,
              relX: 0,
              relY: -(CARD_H + LEVEL_GAP_UP),
              kind: 'ghost-parent',
              ghostTarget: child,
              ghostLabel: 'Tambah Orang Tua',
            },
          ],
          edges: [
            {
              id: `e_gp_${child.id}`,
              x1: CARD_W / 2,
              y1: 0,
              midY: -LEVEL_GAP_UP / 2,
              x2: CARD_W / 2,
              y2: -LEVEL_GAP_UP,
              kind: 'ghost',
            },
          ],
          anchorX: CARD_W / 2,
          minX: 0,
          maxX: CARD_W,
          minY: -(CARD_H + LEVEL_GAP_UP),
        };
      }

      if (left && visited.has(left.id)) return null;
      if (right && visited.has(right.id)) return null;

      const nextVisited = new Set(visited);
      if (left) nextVisited.add(left.id);
      if (right) nextVisited.add(right.id);

      const canExpandUp = depth < maxUpDepth || expandedAncestors.has(child.id);
      const y = -depth * (CARD_H + LEVEL_GAP_UP);
      const coupleW = left && right ? CARD_W * 2 + SPOUSE_GAP : CARD_W;
      const anchorX = coupleW / 2;

      const block: AncBlock = {
        nodes: [],
        edges: [],
        anchorX,
        minX: 0,
        maxX: coupleW,
        minY: y,
      };

      const leftHasParents = Boolean(left && left.parentId && byId.has(left.parentId) && !nextVisited.has(left.parentId));
      const rightHasParents = Boolean(right && right.parentId && byId.has(right.parentId) && !nextVisited.has(right.parentId));

      const leftSub =
        left && canExpandUp && leftHasParents
          ? buildAncBlock(left, depth + 1, nextVisited, false)
          : null;
      const rightSub =
        right && canExpandUp && rightHasParents
          ? buildAncBlock(right, depth + 1, nextVisited, false)
          : null;

      // Also offer ghost parent slot on direct parents (depth === 1) if missing
      const leftGhost =
        left && depth === 1 && !leftHasParents && canExpandUp
          ? buildAncBlock(left, depth + 1, nextVisited, false)
          : null;
      void leftGhost;

      // Position couple centered at [0, coupleW]
      const leftCardX = 0;
      const rightCardX = left && right ? CARD_W + SPOUSE_GAP : 0;

      if (left) {
        block.nodes.push({
          key: left.id,
          member: left,
          relX: leftCardX,
          relY: y,
          kind: 'person',
          hasHiddenParents: leftHasParents,
          isParentsExpanded: Boolean(leftSub),
        });
      }
      if (right) {
        block.nodes.push({
          key: right.id,
          member: right,
          relX: rightCardX,
          relY: y,
          kind: 'person',
          hasHiddenParents: rightHasParents,
          isParentsExpanded: Boolean(rightSub),
        });
      }

      if (left && right) {
        block.edges.push({
          id: `amar_${left.id}_${right.id}`,
          x1: CARD_W,
          y1: y + CARD_H / 2,
          midY: y + CARD_H / 2,
          x2: rightCardX,
          y2: y + CARD_H / 2,
          kind: 'marriage',
          badge: true,
        });
      }

      // Merge left and right ancestor subtrees cleanly with zero horizontal overlap!
      const mergeAnc = (sub: AncBlock, targetX: number, align: 'center' | 'right-of-center' | 'left-of-center') => {
        let shiftX = targetX - sub.anchorX;
        if (align === 'left-of-center') {
          const maxAllowed = coupleW / 2 - ANC_SIDE_GAP / 2;
          if (sub.maxX + shiftX > maxAllowed) shiftX = maxAllowed - sub.maxX;
        } else if (align === 'right-of-center') {
          const minAllowed = coupleW / 2 + ANC_SIDE_GAP / 2;
          if (sub.minX + shiftX < minAllowed) shiftX = minAllowed - sub.minX;
        }
        sub.nodes.forEach((n) => {
          block.nodes.push({ ...n, relX: n.relX + shiftX });
        });
        sub.edges.forEach((e) => {
          block.edges.push({
            ...e,
            x1: e.x1 + shiftX,
            x2: e.x2 + shiftX,
          });
        });
        block.minX = Math.min(block.minX, sub.minX + shiftX);
        block.maxX = Math.max(block.maxX, sub.maxX + shiftX);
        block.minY = Math.min(block.minY, sub.minY);
        return sub.anchorX + shiftX;
      };

      if (leftSub && rightSub) {
        const lAnchor = mergeAnc(leftSub, leftCardX + CARD_W / 2, 'left-of-center');
        const rAnchor = mergeAnc(rightSub, rightCardX + CARD_W / 2, 'right-of-center');
        const midY = y - LEVEL_GAP_UP / 2;
        block.edges.push({
          id: `aup_${left!.id}`,
          x1: leftCardX + CARD_W / 2,
          y1: y,
          midY,
          x2: lAnchor,
          y2: y - LEVEL_GAP_UP,
          kind: 'lineage',
        });
        block.edges.push({
          id: `aup_${right!.id}`,
          x1: rightCardX + CARD_W / 2,
          y1: y,
          midY,
          x2: rAnchor,
          y2: y - LEVEL_GAP_UP,
          kind: 'lineage',
        });
      } else if (leftSub) {
        const lAnchor = mergeAnc(leftSub, leftCardX + CARD_W / 2, 'center');
        block.edges.push({
          id: `aup_${left!.id}`,
          x1: leftCardX + CARD_W / 2,
          y1: y,
          midY: y - LEVEL_GAP_UP / 2,
          x2: lAnchor,
          y2: y - LEVEL_GAP_UP,
          kind: 'lineage',
        });
      } else if (rightSub) {
        const rAnchor = mergeAnc(rightSub, rightCardX + CARD_W / 2, 'center');
        block.edges.push({
          id: `aup_${right!.id}`,
          x1: rightCardX + CARD_W / 2,
          y1: y,
          midY: y - LEVEL_GAP_UP / 2,
          x2: rAnchor,
          y2: y - LEVEL_GAP_UP,
          kind: 'lineage',
        });
      }

      return block;
    };

    const buildDescBlock = (
      person: FamilyMember,
      depth: number,
      visited: Set<string>,
      includeGhostChild: boolean
    ): DescBlock => {
      const nextVisited = new Set(visited);
      nextVisited.add(person.id);
      const sp = getMutualSpouse(person);
      const spouse = sp && !nextVisited.has(sp.id) ? sp : undefined;
      if (spouse) nextVisited.add(spouse.id);

      const y = depth * (CARD_H + LEVEL_GAP_DOWN);
      const coupleW = spouse ? CARD_W * 2 + SPOUSE_GAP : CARD_W;
      const anchorX = spouse ? CARD_W + SPOUSE_GAP / 2 : CARD_W / 2;

      const allKids = getCoupleChildren(person).filter((c) => !nextVisited.has(c.id));
      const isExpandedBelow =
        depth === 0 ||
        (depth === 1 && !collapsedDescendants.has(person.id)) ||
        expandedDescendants.has(person.id);

      const kidsToRender = isExpandedBelow ? allKids : [];

      const block: DescBlock = {
        nodes: [],
        edges: [],
        primaryCenterX: CARD_W / 2,
        minX: 0,
        maxX: coupleW,
        maxY: y + CARD_H,
      };

      const renderGhost = includeGhostChild && depth === 0;
      const childSubBlocks: Array<{ child: FamilyMember; sub: DescBlock; isGhost?: boolean }> = kidsToRender.map(
        (child) => ({
          child,
          sub: buildDescBlock(child, depth + 1, nextVisited, false),
        })
      );

      if (renderGhost) {
        const ghostBlock: DescBlock = {
          nodes: [
            {
              key: `ghost_child_${person.id}`,
              relX: 0,
              relY: (depth + 1) * (CARD_H + LEVEL_GAP_DOWN),
              kind: 'ghost-child',
              ghostTarget: person,
              ghostLabel: 'Tambah Anak',
            },
          ],
          edges: [],
          primaryCenterX: CARD_W / 2,
          minX: 0,
          maxX: CARD_W,
          maxY: (depth + 1) * (CARD_H + LEVEL_GAP_DOWN) + CARD_H,
        };
        childSubBlocks.push({ child: person, sub: ghostBlock, isGhost: true });
      }

      if (childSubBlocks.length > 0) {
        const totalW =
          childSubBlocks.reduce((acc, cb) => acc + (cb.sub.maxX - cb.sub.minX), 0) +
          SIBLING_GAP * Math.max(0, childSubBlocks.length - 1);

        let cursorX = anchorX - totalW / 2;
        const busY = y + CARD_H + LEVEL_GAP_DOWN * 0.48;
        const dropXs: Array<{ x: number; isGhost?: boolean }> = [];

        childSubBlocks.forEach(({ sub, isGhost }) => {
          const shiftX = cursorX - sub.minX;
          sub.nodes.forEach((n) => {
            block.nodes.push({ ...n, relX: n.relX + shiftX });
          });
          sub.edges.forEach((e) => {
            // Translate SVG path coordinates horizontally via simple numeric shift using group wrap offset
            block.edges.push({
              ...e,
              d: shiftPathX(e.d, shiftX),
              badge: e.badge ? { x: e.badge.x + shiftX, y: e.badge.y } : undefined,
            });
          });
          dropXs.push({ x: sub.primaryCenterX + shiftX, isGhost });
          block.minX = Math.min(block.minX, sub.minX + shiftX);
          block.maxX = Math.max(block.maxX, sub.maxX + shiftX);
          block.maxY = Math.max(block.maxY, sub.maxY);
          cursorX += sub.maxX - sub.minX + SIBLING_GAP;
        });

        const stemStartY = spouse ? y + CARD_H / 2 : y + CARD_H;
        const realDrops = dropXs.filter((d) => !d.isGhost);
        const childTopY = (depth + 1) * (CARD_H + LEVEL_GAP_DOWN);

        if (realDrops.length === 1 && !dropXs.some((d) => d.isGhost) && Math.abs(realDrops[0].x - anchorX) < 3) {
          block.edges.push({
            id: `dstem_${person.id}`,
            d: `M ${anchorX.toFixed(1)} ${stemStartY} L ${anchorX.toFixed(1)} ${childTopY}`,
            kind: 'lineage',
          });
        } else {
          // Single clean stem down from couple midpoint
          block.edges.push({
            id: `dstem_${person.id}`,
            d: `M ${anchorX.toFixed(1)} ${stemStartY} L ${anchorX.toFixed(1)} ${busY.toFixed(1)}`,
            kind: realDrops.length > 0 ? 'lineage' : 'ghost',
          });

          // Horizontal bus across real children
          if (realDrops.length > 0) {
            const rMin = Math.min(anchorX, ...realDrops.map((d) => d.x));
            const rMax = Math.max(anchorX, ...realDrops.map((d) => d.x));
            if (rMax - rMin > 1) {
              block.edges.push({
                id: `dbus_${person.id}`,
                d: `M ${rMin.toFixed(1)} ${busY.toFixed(1)} L ${rMax.toFixed(1)} ${busY.toFixed(1)}`,
                kind: 'lineage',
              });
            }
          }

          // Drops into each child (solid for real, subtle dashed for ghost "+ Tambah Anak")
          dropXs.forEach((drop, idx) => {
            if (drop.isGhost) {
              const gMin = Math.min(anchorX, drop.x);
              const gMax = Math.max(anchorX, drop.x);
              block.edges.push({
                id: `dghost_bus_${person.id}`,
                d: `M ${gMin.toFixed(1)} ${busY.toFixed(1)} L ${gMax.toFixed(1)} ${busY.toFixed(1)}`,
                kind: 'ghost',
              });
              block.edges.push({
                id: `dghost_${person.id}`,
                d: `M ${drop.x.toFixed(1)} ${busY.toFixed(1)} L ${drop.x.toFixed(1)} ${childTopY}`,
                kind: 'ghost',
              });
            } else {
              block.edges.push({
                id: `ddrop_${person.id}_${idx}`,
                d: `M ${drop.x.toFixed(1)} ${busY.toFixed(1)} L ${drop.x.toFixed(1)} ${childTopY}`,
                kind: 'lineage',
              });
            }
          });
        }
      }

      // Add person/spouse nodes only for depth > 0 (depth 0 center couple rendered explicitly)
      if (depth > 0) {
        block.nodes.push({
          key: person.id,
          member: person,
          relX: 0,
          relY: y,
          kind: 'person',
          hasChildren: allKids.length > 0,
          isChildrenExpanded: isExpandedBelow,
          childCount: allKids.length,
        });
        if (spouse) {
          block.nodes.push({
            key: spouse.id,
            member: spouse,
            relX: CARD_W + SPOUSE_GAP,
            relY: y,
            kind: 'person',
          });
          block.edges.push({
            id: `dmar_${person.id}_${spouse.id}`,
            d: `M ${CARD_W} ${y + CARD_H / 2} L ${CARD_W + SPOUSE_GAP} ${y + CARD_H / 2}`,
            kind: 'marriage',
            badge: { x: CARD_W + SPOUSE_GAP / 2, y: y + CARD_H / 2 },
          });
        }
      }

      return block;
    };

    const centerSpouse = getMutualSpouse(centerMember);
    const hasSpouse = Boolean(centerSpouse);
    const centerCoupleW = hasSpouse ? CARD_W * 2 + SPOUSE_GAP : CARD_W;

    const visitedUp = new Set<string>([centerMember.id]);
    if (centerSpouse) visitedUp.add(centerSpouse.id);

    const leftAnc = buildAncBlock(centerMember, 1, visitedUp, true);
    const rightAnc = centerSpouse ? buildAncBlock(centerSpouse, 1, visitedUp, true) : null;
    const desc = buildDescBlock(centerMember, 0, new Set(), true);

    const rawNodes: NodeRect[] = [];
    const rawEdges: EdgePath[] = [];

    // Center couple sits at x=0, y=0
    rawNodes.push({
      id: centerMember.id,
      member: centerMember,
      x: 0,
      y: 0,
      w: CARD_W,
      h: CARD_H,
      kind: 'person',
      isCenter: true,
    });

    if (centerSpouse) {
      rawNodes.push({
        id: centerSpouse.id,
        member: centerSpouse,
        x: CARD_W + SPOUSE_GAP,
        y: 0,
        w: CARD_W,
        h: CARD_H,
        kind: 'person',
        isSpouseOfCenter: true,
      });
      rawEdges.push({
        id: `cmar_${centerMember.id}_${centerSpouse.id}`,
        d: `M ${CARD_W} ${CARD_H / 2} L ${CARD_W + SPOUSE_GAP} ${CARD_H / 2}`,
        kind: 'marriage',
        highlighted: true,
        badge: { x: CARD_W + SPOUSE_GAP / 2, y: CARD_H / 2 },
      });
    } else {
      // Ghost "+ Pasangan" slot beside single center member
      const gx = CARD_W + SPOUSE_GAP;
      rawNodes.push({
        id: `ghost_spouse_${centerMember.id}`,
        x: gx,
        y: 0,
        w: CARD_W,
        h: CARD_H,
        kind: 'ghost-spouse',
        ghostTarget: centerMember,
        ghostLabel: 'Tambah Pasangan',
      });
      rawEdges.push({
        id: `gmar_${centerMember.id}`,
        d: `M ${CARD_W} ${CARD_H / 2} L ${gx} ${CARD_H / 2}`,
        kind: 'ghost',
      });
    }

    // Place equal ancestor trees above left & right partner with guaranteed zero overlap!
    const centerMidX = centerCoupleW / 2;
    const placeAnc = (sub: AncBlock | null, cardCenterX: number, side: 'center' | 'left' | 'right', targetId: string) => {
      if (!sub) return;
      let shiftX = cardCenterX - sub.anchorX;
      if (side === 'left') {
        const limit = centerMidX - ANC_SIDE_GAP / 2;
        if (sub.maxX + shiftX > limit) shiftX = limit - sub.maxX;
      } else if (side === 'right') {
        const limit = centerMidX + ANC_SIDE_GAP / 2;
        if (sub.minX + shiftX < limit) shiftX = limit - sub.minX;
      }
      sub.nodes.forEach((n) => {
        rawNodes.push({
          id: n.key,
          member: n.member,
          x: n.relX + shiftX,
          y: n.relY,
          w: CARD_W,
          h: CARD_H,
          kind: n.kind,
          ghostTarget: n.ghostTarget,
          ghostLabel: n.ghostLabel,
          hasHiddenParents: n.hasHiddenParents,
          isParentsExpanded: n.isParentsExpanded,
        });
      });
      sub.edges.forEach((e) => {
        if (e.kind === 'marriage') {
          rawEdges.push({
            id: e.id,
            d: `M ${e.x1 + shiftX} ${e.y1} L ${e.x2 + shiftX} ${e.y2}`,
            kind: 'marriage',
            badge: e.badge ? { x: (e.x1 + e.x2) / 2 + shiftX, y: e.y1 } : undefined,
          });
        } else {
          rawEdges.push({
            id: e.id,
            d: roundedOrthoPath(e.x1 + shiftX, e.y1, e.midY, e.x2 + shiftX, e.y2),
            kind: e.kind,
            highlighted: e.kind === 'lineage',
          });
        }
      });

      const parentAnchorX = sub.anchorX + shiftX;
      const isGhost = sub.nodes.length === 1 && sub.nodes[0].kind === 'ghost-parent';
      const parentBottomY = isGhost ? -LEVEL_GAP_UP : -(CARD_H + LEVEL_GAP_UP) + CARD_H;
      rawEdges.push({
        id: `root_up_${targetId}`,
        d: roundedOrthoPath(cardCenterX, 0, -LEVEL_GAP_UP / 2, parentAnchorX, parentBottomY),
        kind: isGhost ? 'ghost' : 'lineage',
        highlighted: !isGhost,
      });
    };

    if (centerSpouse) {
      placeAnc(leftAnc, CARD_W / 2, 'left', centerMember.id);
      placeAnc(rightAnc, CARD_W + SPOUSE_GAP + CARD_W / 2, 'right', centerSpouse.id);
    } else {
      placeAnc(leftAnc, CARD_W / 2, 'center', centerMember.id);
    }

    // Add descendants below (already anchored relative to x=0 couple)
    desc.nodes.forEach((n) => {
      rawNodes.push({
        id: n.key,
        member: n.member,
        x: n.relX,
        y: n.relY,
        w: CARD_W,
        h: CARD_H,
        kind: n.kind,
        ghostTarget: n.ghostTarget,
        ghostLabel: n.ghostLabel,
        hasChildren: n.hasChildren,
        isChildrenExpanded: n.isChildrenExpanded,
        childCount: n.childCount,
      });
    });
    desc.edges.forEach((e) => {
      rawEdges.push({
        id: e.id,
        d: e.d,
        kind: e.kind,
        highlighted: e.kind === 'lineage',
        badge: e.badge,
      });
    });

    // Normalize coordinates so canvas starts at (CANVAS_PAD, CANVAS_PAD)
    const minX = Math.min(...rawNodes.map((n) => n.x));
    const maxX = Math.max(...rawNodes.map((n) => n.x + n.w));
    const minY = Math.min(...rawNodes.map((n) => n.y));
    const maxY = Math.max(...rawNodes.map((n) => n.y + n.h));
    const offX = CANVAS_PAD - minX;
    const offY = CANVAS_PAD - minY;

    const nodes = rawNodes.map((n) => ({ ...n, x: n.x + offX, y: n.y + offY }));
    const edges = rawEdges.map((e) => ({
      ...e,
      d: shiftPathXY(e.d, offX, offY),
      badge: e.badge ? { x: e.badge.x + offX, y: e.badge.y + offY } : undefined,
    }));

    return {
      nodes,
      edges,
      width: maxX - minX + CANVAS_PAD * 2,
      height: maxY - minY + CANVAS_PAD * 2,
    };
  }, [members, centerMember, maxUpDepth, expandedAncestors, expandedDescendants, collapsedDescendants]);

  const fitToScreen = useCallback(() => {
    const el = containerRef.current;
    if (!el || layout.width === 0 || layout.height === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const scaleX = (rect.width - 32) / layout.width;
    const scaleY = (rect.height - 32) / layout.height;
    const nextZoom = Math.max(0.25, Math.min(1.02, Math.min(scaleX, scaleY)));
    const nextX = (rect.width - layout.width * nextZoom) / 2;
    const nextY = (rect.height - layout.height * nextZoom) / 2;
    setZoom(Number(nextZoom.toFixed(3)));
    setPan({ x: nextX, y: nextY });
  }, [layout.width, layout.height]);

  useEffect(() => {
    const key = `${centerMember.id}_${layout.nodes.length}_${isExpanded}_${maxUpDepth}`;
    if (autoFitKeyRef.current !== key) {
      autoFitKeyRef.current = key;
      const t = setTimeout(fitToScreen, 50);
      return () => clearTimeout(t);
    }
  }, [centerMember.id, layout.nodes.length, isExpanded, maxUpDepth, fitToScreen]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        setZoom((prevZoom) => {
          const nextZoom = Math.max(0.2, Math.min(1.9, Number((prevZoom * factor).toFixed(3))));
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
  }, []);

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
      const nextZoom = Math.max(0.2, Math.min(1.9, Number((ps.zoom * (dist / ps.dist)).toFixed(3))));
      setZoom(nextZoom);
      setPan({
        x: ps.midX - ((ps.midX - ps.panX) / ps.zoom) * nextZoom,
        y: ps.midY - ((ps.midY - ps.panY) / ps.zoom) * nextZoom,
      });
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

  const toggleExpandAncestor = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setExpandedAncestors((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDescendant = (e: React.MouseEvent, node: NodeRect) => {
    e.stopPropagation();
    if (!node.member) return;
    const id = node.member.id;
    if (node.isChildrenExpanded) {
      setCollapsedDescendants((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      setExpandedDescendants((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } else {
      setCollapsedDescendants((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setExpandedDescendants((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
  };

  return (
    <div
      className={
        isExpanded
          ? 'fixed inset-0 z-40 flex flex-col gap-3 bg-[#F6F5F0] p-3 sm:p-5'
          : 'flex flex-col gap-3'
      }
    >
      {/* Classic Family Tree Focus Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DED4] bg-white px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {historyCount > 0 && (
            <button
              type="button"
              onClick={onGoBack}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2DED4] bg-[#FAF9F5] text-[#526058] hover:border-[#1B4332] hover:text-[#1B4332] cursor-pointer"
              aria-label="Kembali ke anggota sebelumnya"
              title="Kembali"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#17211C]">{centerMember.fullName}</p>
            <p className="text-[11px] text-[#526058]">
              Klik kartu anggota lain untuk memindahkan pusat pohon · Klik kartu tengah untuk profil
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-lg border border-[#E2DED4] bg-[#FAF9F5] p-0.5 text-[11px]">
            {[1, 2, 3].map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setMaxUpDepth(lvl)}
                className={`min-h-[28px] rounded-md px-2.5 py-1 font-medium cursor-pointer whitespace-nowrap tabular-nums ${
                  maxUpDepth === lvl ? 'bg-[#1B4332] text-white' : 'text-[#526058] hover:text-[#17211C]'
                }`}
              >
                {lvl} Gen Atas
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onOpenProfile(centerMember)}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#E2DED4] bg-white px-3 py-1 text-xs font-medium text-[#17211C] hover:border-[#1B4332] hover:text-[#1B4332] cursor-pointer whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Lihat Profil</span>
          </button>
        </div>
      </div>

      {/* Warm Dotted Linen Pedigree Viewport */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={handlePointerEnd}
        className={`relative w-full overflow-hidden rounded-2xl border border-[#E2DED4] bg-[#FAF9F5] bg-[radial-gradient(#DDD7C9_1px,transparent_1px)] [background-size:20px_20px] select-none touch-none ${
          isExpanded ? 'flex-1 min-h-0' : 'h-[62vh] sm:h-[68vh] min-h-[460px]'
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
          {/* Crisp Rounded SVG Connectors */}
          <svg
            width={layout.width}
            height={layout.height}
            overflow="visible"
            className="pointer-events-none absolute inset-0"
            aria-hidden="true"
          >
            {layout.edges.map((edge) => (
              <g key={edge.id}>
                <path
                  d={edge.d}
                  fill="none"
                  stroke={
                    edge.kind === 'ghost'
                      ? '#CFC9BC'
                      : edge.kind === 'marriage'
                      ? '#A47D44'
                      : edge.highlighted
                      ? '#1B4332'
                      : '#B8B1A2'
                  }
                  strokeWidth={edge.kind === 'ghost' ? 1.5 : edge.highlighted ? 2.2 : 1.75}
                  strokeDasharray={
                    edge.kind === 'ghost' ? '4 4' : edge.kind === 'marriage' ? '4 3' : undefined
                  }
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {edge.badge && (
                  <g transform={`translate(${edge.badge.x}, ${edge.badge.y})`}>
                    <circle r={11} fill="#FAF9F5" stroke="#D5CFC1" strokeWidth={1.25} />
                    <path
                      d="M0 3.2 C-3.6 0.6 -5.2 -1.4 -5.2 -3.3 A2.6 2.6 0 0 1 0 -2.1 A2.6 2.6 0 0 1 5.2 -3.3 C5.2 -1.4 3.6 0.6 0 3.2 Z"
                      fill="#8E6429"
                      fillOpacity={0.22}
                      stroke="#8E6429"
                      strokeWidth={1.15}
                      strokeLinejoin="round"
                    />
                  </g>
                )}
              </g>
            ))}
          </svg>

          {/* Portrait Cards & Ghost Add Slots */}
          {layout.nodes.map((node) => {
            if (node.kind !== 'person' && node.ghostTarget) {
              const rel: RelationType =
                node.kind === 'ghost-parent'
                  ? 'parent'
                  : node.kind === 'ghost-spouse'
                  ? 'spouse'
                  : 'child';
              return (
                <div
                  key={node.id}
                  style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
                  className="absolute"
                >
                  <button
                    type="button"
                    data-node="true"
                    onClick={() => onQuickAdd(node.ghostTarget!, rel)}
                    className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#D3CCBE] bg-[#FAF9F5]/85 px-3 text-center text-[#6C776F] transition-all hover:border-[#1B4332] hover:bg-[#E7EFEA]/60 hover:text-[#1B4332] cursor-pointer"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-current bg-white/80">
                      <UserPlus className="h-5 w-5" />
                    </div>
                    <span className="text-xs font-medium leading-tight">{node.ghostLabel}</span>
                  </button>
                </div>
              );
            }

            const m = node.member;
            if (!m) return null;
            const isMatch = queryMatches.has(m.id);
            const ringColor = !m.isAlive
              ? 'ring-[#B5AFA4]'
              : m.gender === 'L'
              ? 'ring-[#1B4332]/75'
              : 'ring-[#8E6429]/75';

            return (
              <div
                key={node.id}
                style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
                className="absolute"
              >
                <button
                  type="button"
                  data-node="true"
                  onClick={() => {
                    if (node.isCenter) onOpenProfile(m);
                    else onCenterMember(m);
                  }}
                  className={`group flex h-full w-full flex-col items-center justify-between rounded-2xl border px-3 py-3 text-center transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332] ${
                    !m.isAlive ? 'bg-[#F4F2EC]' : 'bg-white'
                  } ${
                    node.isCenter
                      ? 'border-[#1B4332] ring-2 ring-[#1B4332]/25 shadow-md'
                      : isMatch
                      ? 'border-[#8E6429] ring-2 ring-[#8E6429]/30 shadow-sm'
                      : 'border-[#DED8CB] shadow-xs hover:border-[#1B4332]/70 hover:shadow-md'
                  }`}
                >
                  {/* Circular Family Tree App Portrait */}
                  <div
                    className={`h-14 w-14 shrink-0 overflow-hidden rounded-full ring-2 ring-offset-2 ring-offset-white ${ringColor} ${
                      !m.isAlive ? 'grayscale opacity-80' : ''
                    }`}
                  >
                    <SafeImage
                      src={m.photoUrl}
                      alt={m.fullName}
                      fallbackInitials={getInitials(m.fullName)}
                      className="h-full w-full object-cover"
                    />
                  </div>

                  {/* Name & Lifespan */}
                  <div className="min-w-0 w-full">
                    <p className="line-clamp-2 text-[12.5px] font-semibold leading-tight text-[#17211C]">
                      {m.fullName}
                    </p>
                    <p className="mt-1 text-[10.5px] tabular-nums text-[#5F6B64]">
                      {formatLifespan(m)}
                    </p>
                  </div>
                </button>

                {/* Subtle quick profile eye icon on hover */}
                {!node.isCenter && (
                  <button
                    type="button"
                    data-node="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenProfile(m);
                    }}
                    title="Lihat profil lengkap"
                    aria-label={`Lihat profil ${m.fullName}`}
                    className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-[#E2DED4] bg-white/95 text-[#526058] opacity-0 transition-opacity hover:border-[#1B4332] hover:text-[#1B4332] group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                  >
                    <Eye className="h-3 w-3" />
                  </button>
                )}

                {/* Upward ancestor expand chevron */}
                {node.hasHiddenParents && !node.isParentsExpanded && (
                  <button
                    type="button"
                    data-node="true"
                    onClick={(e) => toggleExpandAncestor(e, m.id)}
                    aria-label="Tampilkan orang tua"
                    className="absolute -top-3 left-1/2 -translate-x-1/2 flex h-6 w-6 items-center justify-center rounded-full border border-[#D4CEBF] bg-white text-[#526058] shadow-xs hover:border-[#1B4332] hover:text-[#1B4332] cursor-pointer"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Downward children expand/collapse chevron */}
                {node.hasChildren && (
                  <button
                    type="button"
                    data-node="true"
                    onClick={(e) => toggleDescendant(e, node)}
                    aria-label={node.isChildrenExpanded ? 'Tutup anak' : 'Tampilkan anak'}
                    className="absolute -bottom-3 left-1/2 -translate-x-1/2 inline-flex h-6 items-center gap-0.5 rounded-full border border-[#D4CEBF] bg-white px-2 text-[10px] font-medium text-[#526058] shadow-xs hover:border-[#1B4332] hover:text-[#1B4332] cursor-pointer tabular-nums"
                  >
                    {node.isChildrenExpanded ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <>
                        <ChevronDown className="h-3 w-3" />
                        <span>{node.childCount}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Floating Zoom & Fullscreen Toolbar */}
        <div className="absolute bottom-4 right-4 flex items-center gap-1 rounded-xl border border-[#E2DED4] bg-white/95 p-1 backdrop-blur-xs shadow-xs">
          <button
            type="button"
            data-node="true"
            onClick={() => setZoom((z) => Math.max(0.2, Number((z * 0.84).toFixed(3))))}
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
            onClick={() => setZoom((z) => Math.min(1.9, Number((z * 1.2).toFixed(3))))}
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
              setMaxUpDepth(2);
              setExpandedAncestors(new Set());
              setExpandedDescendants(new Set());
              setCollapsedDescendants(new Set());
              setTimeout(fitToScreen, 60);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#17211C] hover:bg-[#EFECE4] cursor-pointer"
            aria-label="Atur ulang posisi"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        {/* Minimalist Legend */}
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
            <span className="h-2.5 w-2.5 rounded-full bg-[#1B4332]" />
            <span>L</span>
            <span className="h-2.5 w-2.5 rounded-full bg-[#8E6429]" />
            <span>P</span>
          </span>
        </div>
      </div>
    </div>
  );
};
