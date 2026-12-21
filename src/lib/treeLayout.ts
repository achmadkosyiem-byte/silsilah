import type { FamilyMember } from '../types';

export interface TreeMetrics {
  nodeW: number;
  nodeH: number;
  spouseGap: number;
  siblingGap: number;
  levelGap: number;
  rootGap: number;
}

export interface PositionedNode {
  member: FamilyMember;
  x: number;
  y: number;
  row: number;
}

export interface ConnectorSegment {
  id: string;
  d: string;
  kind: 'marriage' | 'lineage';
  highlighted: boolean;
  halo?: boolean;
  dot?: { x: number; y: number };
}

export interface RowBand {
  row: number;
  label: string;
  top: number;
  height: number;
}

export interface TreeLayoutResult {
  nodes: PositionedNode[];
  edges: ConnectorSegment[];
  childCountMap: Map<string, number>;
  rowBands: RowBand[];
  width: number;
  height: number;
}

interface SubtreeBlock {
  primaryId: string;
  nodeIds: string[];
  // Relative x positions indexed by member id
  relX: Map<string, number>;
  // Per-row bounding intervals (relative x) for tight contour packing
  leftContour: Map<number, number>;
  rightContour: Map<number, number>;
  // Relative anchor x of the primary unit's center / couple midpoint
  anchorRelX: number;
  minX: number;
  maxX: number;
}

const LABEL_GUTTER = 76;
const CANVAS_PAD = 44;
const TRACK_STEP = 11;

interface IntervalEdge {
  key: string;
  x1: number;
  x2: number;
  track: number;
}

function assignIntervalTracks(items: Array<{ key: string; x1: number; x2: number }>): Map<string, number> {
  const sorted = [...items]
    .map((it) => ({
      key: it.key,
      x1: Math.min(it.x1, it.x2) - 8,
      x2: Math.max(it.x1, it.x2) + 8,
    }))
    .sort((a, b) => a.x1 - b.x1 || b.x2 - b.x1 - (a.x2 - a.x1));

  const trackEnds: number[] = [];
  const result = new Map<string, number>();

  for (const item of sorted) {
    let placedTrack = -1;
    for (let t = 0; t < trackEnds.length; t++) {
      if (trackEnds[t] <= item.x1) {
        placedTrack = t;
        trackEnds[t] = item.x2;
        break;
      }
    }
    if (placedTrack === -1) {
      placedTrack = trackEnds.length;
      trackEnds.push(item.x2);
    }
    result.set(item.key, placedTrack);
  }

  return result;
}

function findClearVerticalX(
  preferredX: number,
  blockingIntervals: Array<{ left: number; right: number }>
): number {
  const pad = 10;
  const merged: Array<{ left: number; right: number }> = [];
  const sorted = [...blockingIntervals]
    .map((b) => ({ left: b.left - pad, right: b.right + pad }))
    .sort((a, b) => a.left - b.left);

  for (const seg of sorted) {
    if (merged.length === 0 || seg.left > merged[merged.length - 1].right) {
      merged.push({ ...seg });
    } else {
      merged[merged.length - 1].right = Math.max(merged[merged.length - 1].right, seg.right);
    }
  }

  const hits = merged.find((seg) => preferredX > seg.left && preferredX < seg.right);
  if (!hits) return preferredX;

  // Pick nearest edge just outside the blocking interval
  const distLeft = preferredX - hits.left;
  const distRight = hits.right - preferredX;
  return distLeft <= distRight ? hits.left : hits.right;
}

function mergeIntoBlock(target: SubtreeBlock, child: SubtreeBlock, shiftX: number) {
  child.relX.forEach((cx, id) => {
    target.relX.set(id, cx + shiftX);
    target.nodeIds.push(id);
  });
  child.leftContour.forEach((lx, row) => {
    const shifted = lx + shiftX;
    const prev = target.leftContour.get(row);
    target.leftContour.set(row, prev === undefined ? shifted : Math.min(prev, shifted));
  });
  child.rightContour.forEach((rx, row) => {
    const shifted = rx + shiftX;
    const prev = target.rightContour.get(row);
    target.rightContour.set(row, prev === undefined ? shifted : Math.max(prev, shifted));
  });
  target.minX = Math.min(target.minX, child.minX + shiftX);
  target.maxX = Math.max(target.maxX, child.maxX + shiftX);
}

function computeRequiredShift(
  placedRightContour: Map<number, number>,
  nextLeftContour: Map<number, number>,
  gap: number
): number {
  let shift = -Infinity;
  let overlapped = false;

  nextLeftContour.forEach((nextL, row) => {
    const prevR = placedRightContour.get(row);
    if (prevR !== undefined) {
      overlapped = true;
      const needed = prevR + gap - nextL;
      if (needed > shift) shift = needed;
    }
  });

  if (!overlapped) {
    // No shared rows at all: pack beside overall bounds with small breathing gap
    const maxPrevR = Math.max(...Array.from(placedRightContour.values()), 0);
    const minNextL = Math.min(...Array.from(nextLeftContour.values()), 0);
    return maxPrevR + gap - minNextL;
  }

  return shift;
}

export function computeSmartTreeLayout(
  filtered: FamilyMember[],
  metrics: TreeMetrics,
  collapsedIds: Set<string>,
  lineageSet: Set<string>,
  activeEdgeKeys: Set<string>
): TreeLayoutResult {
  if (filtered.length === 0) {
    return {
      nodes: [],
      edges: [],
      childCountMap: new Map(),
      rowBands: [],
      width: 600,
      height: 400,
    };
  }

  const byId = new Map(filtered.map((m) => [m.id, m]));
  const childrenByParent = new Map<string, FamilyMember[]>();
  filtered.forEach((m) => {
    if (m.parentId && byId.has(m.parentId)) {
      const list = childrenByParent.get(m.parentId) || [];
      list.push(m);
      childrenByParent.set(m.parentId, list);
    }
  });

  // 1. Strict generation row assignment (aligned horizontally across all branches)
  const minGen = filtered.reduce(
    (acc, m) => Math.min(acc, m.generation || 1),
    filtered[0].generation || 1
  );
  const rowById = new Map<string, number>();
  filtered.forEach((m) => {
    rowById.set(m.id, Math.max(0, (m.generation || 1) - minGen));
  });

  for (let iter = 0; iter < 16; iter++) {
    let changed = false;
    filtered.forEach((m) => {
      if (m.parentId && byId.has(m.parentId)) {
        const pRow = rowById.get(m.parentId) ?? 0;
        const mRow = rowById.get(m.id) ?? 0;
        if (mRow <= pRow) {
          rowById.set(m.id, pRow + 1);
          changed = true;
        }
      }
    });
    filtered.forEach((m) => {
      if (m.spouseId && byId.has(m.spouseId)) {
        const rA = rowById.get(m.id) ?? 0;
        const rB = rowById.get(m.spouseId) ?? 0;
        const maxR = Math.max(rA, rB);
        if (rA !== maxR || rB !== maxR) {
          rowById.set(m.id, maxR);
          changed = true;
        }
      }
    });
    if (!changed) break;
  }

  // Re-index rows densely (0, 1, 2, ...) so empty missing generation numbers don't leave blank gaps
  const uniqueRows = Array.from(new Set(rowById.values())).sort((a, b) => a - b);
  const denseRowMap = new Map<number, number>();
  uniqueRows.forEach((r, idx) => denseRowMap.set(r, idx));
  rowById.forEach((r, id) => rowById.set(id, denseRowMap.get(r) ?? 0));

  // Purely structural spouse pairing (no hierarchical status labels)
  const getMutualSpouse = (person: FamilyMember): FamilyMember | undefined => {
    if (!person.spouseId || !byId.has(person.spouseId)) return undefined;
    const sp = byId.get(person.spouseId)!;
    if (sp.id === person.id) return undefined;
    if (sp.spouseId && sp.spouseId !== person.id && byId.has(sp.spouseId)) return undefined;
    return sp;
  };

  const getPrimaryPartner = (m: FamilyMember): FamilyMember => {
    const spouse = getMutualSpouse(m);
    if (!spouse) return m;
    const mHasParent = Boolean(m.parentId && byId.has(m.parentId));
    const spHasParent = Boolean(spouse.parentId && byId.has(spouse.parentId));
    if (mHasParent && !spHasParent) return m;
    if (spHasParent && !mHasParent) return spouse;
    // Equal structural tie-breaker: birthDate, then id
    const byDate = (m.birthDate || '9999').localeCompare(spouse.birthDate || '9999');
    if (byDate !== 0) return byDate < 0 ? m : spouse;
    return m.id < spouse.id ? m : spouse;
  };

  const getCoupleChildren = (primary: FamilyMember): FamilyMember[] => {
    const seen = new Set<string>();
    const out: FamilyMember[] = [];
    const sources = [primary.id];
    const sp = getMutualSpouse(primary);
    if (sp) sources.push(sp.id);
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

  const isUnitCollapsed = (primary: FamilyMember): boolean => {
    if (collapsedIds.has(primary.id)) return true;
    const sp = getMutualSpouse(primary);
    return Boolean(sp && collapsedIds.has(sp.id));
  };

  // 2. Ownership & Root detection
  const primaryOwnerParent = new Map<string, string>();
  const rootSeen = new Set<string>();
  const roots: FamilyMember[] = [];
  filtered.forEach((m) => {
    const primary = getPrimaryPartner(m);
    if (rootSeen.has(primary.id)) return;
    const sp = getMutualSpouse(primary);
    const hasPrimaryParent = Boolean(primary.parentId && byId.has(primary.parentId));
    const hasSpouseParent = Boolean(sp?.parentId && byId.has(sp.parentId));
    if (!hasPrimaryParent && !hasSpouseParent) {
      rootSeen.add(primary.id);
      roots.push(primary);
    } else if (hasPrimaryParent) {
      primaryOwnerParent.set(primary.id, getPrimaryPartner(byId.get(primary.parentId)!).id);
    } else if (hasSpouseParent && sp) {
      primaryOwnerParent.set(primary.id, getPrimaryPartner(byId.get(sp.parentId)!).id);
    }
  });

  const getRootUnitId = (member: FamilyMember): string => {
    const seen = new Set<string>();
    let curr = getPrimaryPartner(member);
    while (!seen.has(curr.id)) {
      seen.add(curr.id);
      const ownerId = primaryOwnerParent.get(curr.id);
      if (ownerId && byId.has(ownerId)) {
        curr = getPrimaryPartner(byId.get(ownerId)!);
      } else {
        break;
      }
    }
    return curr.id;
  };

  // 3. Balanced root graph ordering (place linked family roots tightly left & right around hubs)
  const rootCountMap = new Map<string, number>();
  filtered.forEach((m) => {
    const rid = getRootUnitId(m);
    rootCountMap.set(rid, (rootCountMap.get(rid) || 0) + 1);
  });

  const rootById = new Map(roots.map((r) => [r.id, r]));
  const rootLinks = new Map<string, Set<string>>();
  roots.forEach((r) => rootLinks.set(r.id, new Set()));

  filtered.forEach((m) => {
    if (!m.parentId || !byId.has(m.parentId)) return;
    const sp = getMutualSpouse(m);
    if (!sp) return;
    const mRootId = getRootUnitId(byId.get(m.parentId)!);
    const targetRootId = getRootUnitId(getPrimaryPartner(m));
    if (mRootId !== targetRootId && rootById.has(mRootId) && rootById.has(targetRootId)) {
      rootLinks.get(mRootId)!.add(targetRootId);
      rootLinks.get(targetRootId)!.add(mRootId);
    }
  });

  const rootSortBase = [...roots].sort((a, b) => {
    const ca = rootCountMap.get(a.id) || 0;
    const cb = rootCountMap.get(b.id) || 0;
    if (cb !== ca) return cb - ca;
    const da = rootLinks.get(a.id)?.size || 0;
    const db = rootLinks.get(b.id)?.size || 0;
    if (db !== da) return db - da;
    return (rowById.get(a.id) ?? 0) - (rowById.get(b.id) ?? 0);
  });

  // BFS per connected component placing neighbors alternately left & right so connectors radiate cleanly
  const orderedRoots: FamilyMember[] = [];
  const placedRootSet = new Set<string>();
  rootSortBase.forEach((startRoot) => {
    if (placedRootSet.has(startRoot.id)) return;
    const compDeque: FamilyMember[] = [startRoot];
    placedRootSet.add(startRoot.id);
    const queue: FamilyMember[] = [startRoot];
    let putLeft = false;

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const neighbors = Array.from(rootLinks.get(curr.id) || [])
        .filter((nid) => !placedRootSet.has(nid))
        .map((nid) => rootById.get(nid)!)
        .sort((a, b) => (rootCountMap.get(b.id) || 0) - (rootCountMap.get(a.id) || 0));

      neighbors.forEach((nb) => {
        placedRootSet.add(nb.id);
        if (putLeft) {
          compDeque.unshift(nb);
        } else {
          compDeque.push(nb);
        }
        putLeft = !putLeft;
        queue.push(nb);
      });
    }

    orderedRoots.push(...compDeque);
  });

  const rootIndexMap = new Map<string, number>();
  orderedRoots.forEach((r, idx) => rootIndexMap.set(r.id, idx));

  // Helper: barycenter pull of a subtree toward linked external parent roots
  const getExternalPull = (primary: FamilyMember, myRootIdx: number, depth = 0, seen = new Set<string>()): number => {
    if (depth > 4 || seen.has(primary.id)) return 0;
    seen.add(primary.id);
    let total = 0;
    let count = 0;

    const checkPerson = (p?: FamilyMember) => {
      if (!p || !p.parentId || !byId.has(p.parentId)) return;
      const pRootIdx = rootIndexMap.get(getRootUnitId(byId.get(p.parentId)!));
      if (pRootIdx !== undefined && pRootIdx !== myRootIdx) {
        total += pRootIdx < myRootIdx ? -1 : 1;
        count += 1;
      }
    };

    const sp = getMutualSpouse(primary);
    checkPerson(primary);
    checkPerson(sp);

    if (!isUnitCollapsed(primary)) {
      getCoupleChildren(primary).forEach((c) => {
        const cp = getPrimaryPartner(c);
        const owner = primaryOwnerParent.get(cp.id);
        if (!owner || owner === primary.id) {
          const pull = getExternalPull(cp, myRootIdx, depth + 1, seen);
          if (pull !== 0) {
            total += pull * 0.6;
            count += 0.6;
          }
        }
      });
    }

    return count > 0 ? total / count : 0;
  };

  const getOwnedChildren = (primary: FamilyMember): FamilyMember[] => {
    const myRootIdx = rootIndexMap.get(getRootUnitId(primary)) ?? 0;
    const kids = getCoupleChildren(primary).filter((c) => {
      const cp = getPrimaryPartner(c);
      const owner = primaryOwnerParent.get(cp.id);
      return !owner || owner === primary.id;
    });

    // Barycenter sort: lean children toward their linked partner families, tie-break by birth date
    return kids.sort((a, b) => {
      const pullA = getExternalPull(getPrimaryPartner(a), myRootIdx);
      const pullB = getExternalPull(getPrimaryPartner(b), myRootIdx);
      const bucketA = pullA < -0.15 ? -1 : pullA > 0.15 ? 1 : 0;
      const bucketB = pullB < -0.15 ? -1 : pullB > 0.15 ? 1 : 0;
      if (bucketA !== bucketB) return bucketA - bucketB;
      if (Math.abs(pullA - pullB) > 0.25) return pullA - pullB;
      return (a.birthDate || '9999').localeCompare(b.birthDate || '9999');
    });
  };

  // Determine left/right partner orientation so each faces their own parent root
  const orientCouple = (
    primary: FamilyMember,
    spouse?: FamilyMember
  ): { left: FamilyMember; right?: FamilyMember } => {
    if (!spouse) return { left: primary };
    const pRootIdx =
      primary.parentId && byId.has(primary.parentId)
        ? rootIndexMap.get(getRootUnitId(byId.get(primary.parentId)!))
        : undefined;
    const sRootIdx =
      spouse.parentId && byId.has(spouse.parentId)
        ? rootIndexMap.get(getRootUnitId(byId.get(spouse.parentId)!))
        : undefined;
    const unitRootIdx = rootIndexMap.get(getRootUnitId(primary)) ?? 0;

    if (sRootIdx !== undefined && pRootIdx !== undefined && sRootIdx !== pRootIdx) {
      return sRootIdx < pRootIdx ? { left: spouse, right: primary } : { left: primary, right: spouse };
    }
    if (sRootIdx !== undefined && sRootIdx < unitRootIdx) {
      return { left: spouse, right: primary };
    }
    return { left: primary, right: spouse };
  };

  // 4. True Reingold-Tilford per-row contour packing (eliminates giant empty voids!)
  const placedPrimary = new Set<string>();
  const childCountMap = new Map<string, number>();
  const unitOrientMap = new Map<string, { left: FamilyMember; right?: FamilyMember }>();
  const unitChildrenMap = new Map<string, FamilyMember[]>();

  const buildSubtree = (primary: FamilyMember): SubtreeBlock => {
    placedPrimary.add(primary.id);
    const sp = getMutualSpouse(primary);
    const spouse = sp && !placedPrimary.has(sp.id) ? sp : undefined;
    if (spouse) placedPrimary.add(spouse.id);

    const { left, right } = orientCouple(primary, spouse);
    unitOrientMap.set(primary.id, { left, right });

    const unitWidth = right ? metrics.nodeW * 2 + metrics.spouseGap : metrics.nodeW;
    const row = rowById.get(primary.id) ?? 0;

    const ownedChildren = getOwnedChildren(primary).filter((c) => {
      const cp = getPrimaryPartner(c);
      return !placedPrimary.has(cp.id);
    });
    childCountMap.set(primary.id, ownedChildren.length);
    unitChildrenMap.set(primary.id, ownedChildren);

    if (isUnitCollapsed(primary) || ownedChildren.length === 0) {
      const relX = new Map<string, number>();
      relX.set(left.id, 0);
      if (right) relX.set(right.id, metrics.nodeW + metrics.spouseGap);
      return {
        primaryId: primary.id,
        nodeIds: right ? [left.id, right.id] : [left.id],
        relX,
        leftContour: new Map([[row, 0]]),
        rightContour: new Map([[row, unitWidth]]),
        anchorRelX: unitWidth / 2,
        minX: 0,
        maxX: unitWidth,
      };
    }

    const childBlocks: Array<{ child: FamilyMember; block: SubtreeBlock }> = [];
    for (const child of ownedChildren) {
      const cp = getPrimaryPartner(child);
      if (placedPrimary.has(cp.id)) continue;
      childBlocks.push({ child, block: buildSubtree(cp) });
    }

    if (childBlocks.length === 0) {
      const relX = new Map<string, number>();
      relX.set(left.id, 0);
      if (right) relX.set(right.id, metrics.nodeW + metrics.spouseGap);
      return {
        primaryId: primary.id,
        nodeIds: right ? [left.id, right.id] : [left.id],
        relX,
        leftContour: new Map([[row, 0]]),
        rightContour: new Map([[row, unitWidth]]),
        anchorRelX: unitWidth / 2,
        minX: 0,
        maxX: unitWidth,
      };
    }

    // Pack sibling subtrees tightly using per-row left/right contours
    const combined: SubtreeBlock = {
      primaryId: primary.id,
      nodeIds: [],
      relX: new Map(),
      leftContour: new Map(),
      rightContour: new Map(),
      anchorRelX: 0,
      minX: Infinity,
      maxX: -Infinity,
    };

    const childCenters: number[] = [];
    childBlocks.forEach((cb, idx) => {
      let shiftX = 0;
      if (idx === 0) {
        shiftX = -cb.block.minX;
      } else {
        shiftX = computeRequiredShift(combined.rightContour, cb.block.leftContour, metrics.siblingGap);
      }
      mergeIntoBlock(combined, cb.block, shiftX);
      const childActualX = cb.block.relX.get(cb.child.id)! + shiftX;
      childCenters.push(childActualX + metrics.nodeW / 2);
    });

    // Center parent unit smartly directly over its children (straight vertical drop for single child!)
    let targetAnchorX: number;
    if (childCenters.length === 1) {
      targetAnchorX = childCenters[0];
    } else {
      targetAnchorX = (childCenters[0] + childCenters[childCenters.length - 1]) / 2;
    }

    const unitLeft = targetAnchorX - unitWidth / 2;
    combined.relX.set(left.id, unitLeft);
    combined.nodeIds.push(left.id);
    if (right) {
      combined.relX.set(right.id, unitLeft + metrics.nodeW + metrics.spouseGap);
      combined.nodeIds.push(right.id);
    }

    // Update parent row contour
    const prevL = combined.leftContour.get(row);
    const prevR = combined.rightContour.get(row);
    combined.leftContour.set(row, prevL === undefined ? unitLeft : Math.min(prevL, unitLeft));
    combined.rightContour.set(
      row,
      prevR === undefined ? unitLeft + unitWidth : Math.max(prevR, unitLeft + unitWidth)
    );
    combined.minX = Math.min(combined.minX, unitLeft);
    combined.maxX = Math.max(combined.maxX, unitLeft + unitWidth);
    combined.anchorRelX = targetAnchorX;

    return combined;
  };

  // Build and contour-pack all root subtrees across the canvas
  const globalBlock: SubtreeBlock = {
    primaryId: '__global__',
    nodeIds: [],
    relX: new Map(),
    leftContour: new Map(),
    rightContour: new Map(),
    anchorRelX: 0,
    minX: Infinity,
    maxX: -Infinity,
  };

  const rootBlocks: SubtreeBlock[] = [];
  orderedRoots.forEach((r) => {
    if (placedPrimary.has(r.id)) return;
    rootBlocks.push(buildSubtree(r));
  });

  rootBlocks.forEach((rb, idx) => {
    let shiftX: number;
    if (idx === 0) {
      shiftX = LABEL_GUTTER + 24 - rb.minX;
    } else {
      shiftX = computeRequiredShift(globalBlock.rightContour, rb.leftContour, metrics.rootGap);
    }
    mergeIntoBlock(globalBlock, rb, shiftX);
  });

  // Safety net for any disconnected unplaced node
  const unplaced = filtered.filter((m) => !globalBlock.relX.has(m.id));
  if (unplaced.length > 0) {
    let ux = Number.isFinite(globalBlock.maxX) ? globalBlock.maxX + metrics.rootGap : LABEL_GUTTER + 24;
    unplaced.forEach((m) => {
      const row = rowById.get(m.id) ?? 0;
      globalBlock.relX.set(m.id, ux);
      globalBlock.nodeIds.push(m.id);
      const prevL = globalBlock.leftContour.get(row);
      const prevR = globalBlock.rightContour.get(row);
      globalBlock.leftContour.set(row, prevL === undefined ? ux : Math.min(prevL, ux));
      globalBlock.rightContour.set(row, prevR === undefined ? ux + metrics.nodeW : Math.max(prevR, ux + metrics.nodeW));
      ux += metrics.nodeW + metrics.siblingGap;
    });
  }

  // Normalize min X so left gutter stays exact
  const minGlobalX = Math.min(...Array.from(globalBlock.relX.values()), LABEL_GUTTER + 24);
  const shiftAllX = LABEL_GUTTER + 24 - minGlobalX;
  const finalXById = new Map<string, number>();
  globalBlock.relX.forEach((val, id) => finalXById.set(id, val + shiftAllX));

  // Strict collision check pass per row (guarantees ZERO overlapping cards even on weird cycles)
  const nodesByRow = new Map<number, FamilyMember[]>();
  filtered.forEach((m) => {
    if (!finalXById.has(m.id)) return;
    const row = rowById.get(m.id) ?? 0;
    const list = nodesByRow.get(row) || [];
    list.push(m);
    nodesByRow.set(row, list);
  });

  nodesByRow.forEach((rowMembers) => {
    rowMembers.sort((a, b) => (finalXById.get(a.id) ?? 0) - (finalXById.get(b.id) ?? 0));
    const minSep = metrics.nodeW + Math.min(metrics.spouseGap, metrics.siblingGap);
    for (let i = 1; i < rowMembers.length; i++) {
      const prev = rowMembers[i - 1];
      const curr = rowMembers[i];
      const prevX = finalXById.get(prev.id)!;
      const currX = finalXById.get(curr.id)!;
      const isSpousePair = prev.spouseId === curr.id || curr.spouseId === prev.id;
      const requiredGap = isSpousePair ? metrics.nodeW + metrics.spouseGap : minSep;
      if (currX < prevX + requiredGap) {
        finalXById.set(curr.id, prevX + requiredGap);
      }
    }
  });

  // 5. Collect parent-child bus edges & cross-branch edges BEFORE finalizing Y positions
  //    so row gaps dynamically expand ONLY where multiple parallel horizontal tracks exist!
  const maxRow = Math.max(0, ...Array.from(rowById.values()));
  const baseGapH = metrics.levelGap - metrics.nodeH;

  interface RawBusPlan {
    primary: FamilyMember;
    spouse?: FamilyMember;
    anchorX: number;
    row: number;
    childRow: number;
    children: Array<{ child: FamilyMember; x: number; highlighted: boolean }>;
  }

  const busPlans: RawBusPlan[] = [];
  const drawnChildIds = new Set<string>();

  unitOrientMap.forEach(({ left, right }, primaryId) => {
    const primary = byId.get(primaryId);
    if (!primary) return;
    if (isUnitCollapsed(primary)) return;
    const owned = unitChildrenMap.get(primaryId) || [];
    if (owned.length === 0) return;

    const leftX = finalXById.get(left.id);
    if (leftX === undefined) return;
    const rightX = right ? finalXById.get(right.id) : undefined;
    const anchorX =
      right && rightX !== undefined ? (leftX + metrics.nodeW + rightX) / 2 : leftX + metrics.nodeW / 2;

    const row = rowById.get(primary.id) ?? 0;
    const childEntries: Array<{ child: FamilyMember; x: number; highlighted: boolean }> = [];
    let minChildRow = Infinity;

    owned.forEach((child) => {
      const cx = finalXById.get(child.id);
      if (cx === undefined) return;
      const cRow = rowById.get(child.id) ?? row + 1;
      minChildRow = Math.min(minChildRow, cRow);
      const isHighlighted =
        activeEdgeKeys.has(`${primary.id}->${child.id}`) ||
        Boolean(right && activeEdgeKeys.has(`${right.id}->${child.id}`));
      childEntries.push({
        child,
        x: cx + metrics.nodeW / 2,
        highlighted: isHighlighted,
      });
      drawnChildIds.add(child.id);
    });

    if (childEntries.length > 0 && Number.isFinite(minChildRow)) {
      busPlans.push({
        primary,
        spouse: right,
        anchorX,
        row,
        childRow: minChildRow,
        children: childEntries,
      });
    }
  });

  // Group cross-branch edges (children rendered under their spouse's branch)
  interface RawCrossPlan {
    id: string;
    parent: FamilyMember;
    parentSpouse?: FamilyMember;
    isCouple: boolean;
    child: FamilyMember;
    startX: number;
    endX: number;
    parentRow: number;
    childRow: number;
    highlighted: boolean;
    needsChannelX: number;
  }

  const crossPlans: RawCrossPlan[] = [];
  filtered.forEach((m) => {
    if (!m.parentId || !byId.has(m.parentId)) return;
    if (drawnChildIds.has(m.id)) return;
    if (!finalXById.has(m.id) || !finalXById.has(m.parentId)) return;

    const parent = byId.get(m.parentId)!;
    const parentPrimary = getPrimaryPartner(parent);
    const parentSpouse = getMutualSpouse(parentPrimary);
    const pRow = rowById.get(parentPrimary.id) ?? rowById.get(parent.id) ?? 0;
    const cRow = rowById.get(m.id) ?? pRow + 1;

    const pX = finalXById.get(parentPrimary.id);
    const spX = parentSpouse ? finalXById.get(parentSpouse.id) : undefined;
    const isCouple = Boolean(parentSpouse && pX !== undefined && spX !== undefined);

    let startX = finalXById.get(parent.id)! + metrics.nodeW / 2;
    if (isCouple && pX !== undefined && spX !== undefined) {
      startX = (Math.min(pX, spX) + metrics.nodeW + Math.max(pX, spX)) / 2;
    }
    const endX = finalXById.get(m.id)! + metrics.nodeW / 2;

    // Obstacle avoidance for skipping 1+ intermediate rows
    let channelX = startX;
    if (cRow - pRow > 1) {
      const blockingIntervals: Array<{ left: number; right: number }> = [];
      for (let r = pRow + 1; r < cRow; r++) {
        (nodesByRow.get(r) || []).forEach((blocker) => {
          const bx = finalXById.get(blocker.id)!;
          blockingIntervals.push({ left: bx, right: bx + metrics.nodeW });
        });
      }
      channelX = findClearVerticalX(startX, blockingIntervals);
    }

    const highlighted =
      activeEdgeKeys.has(`${parent.id}->${m.id}`) ||
      Boolean(parentSpouse && activeEdgeKeys.has(`${parentSpouse.id}->${m.id}`)) ||
      (lineageSet.has(parent.id) && lineageSet.has(m.id));

    crossPlans.push({
      id: `cross_${parent.id}_${m.id}`,
      parent,
      parentSpouse,
      isCouple,
      child: m,
      startX,
      endX,
      parentRow: pRow,
      childRow: cRow,
      highlighted,
      needsChannelX: channelX,
    });
  });

  // Assign non-overlapping horizontal tracks per row gap via interval coloring
  const busTrackByGap = new Map<number, Map<string, number>>();
  const crossTrackByGap = new Map<number, Map<string, number>>();
  const upperEscapeTrackByGap = new Map<number, Map<string, number>>();

  const busItemsByGap = new Map<number, IntervalEdge[]>();
  busPlans.forEach((bp) => {
    const gapIdx = Math.max(0, bp.childRow - 1);
    const xs = [bp.anchorX, ...bp.children.map((c) => c.x)];
    const x1 = Math.min(...xs);
    const x2 = Math.max(...xs);
    // Single-child straight vertical drop doesn't even consume a horizontal bus track!
    if (x2 - x1 <= 2) return;
    const arr = busItemsByGap.get(gapIdx) || [];
    arr.push({ key: bp.primary.id, x1, x2, track: 0 });
    busItemsByGap.set(gapIdx, arr);
  });
  busItemsByGap.forEach((items, gapIdx) => {
    busTrackByGap.set(gapIdx, assignIntervalTracks(items));
  });

  const crossItemsByGap = new Map<number, IntervalEdge[]>();
  const escapeItemsByGap = new Map<number, IntervalEdge[]>();
  crossPlans.forEach((cp) => {
    const destGap = Math.max(0, cp.childRow - 1);
    const x1 = Math.min(cp.needsChannelX, cp.endX);
    const x2 = Math.max(cp.needsChannelX, cp.endX);
    const arr = crossItemsByGap.get(destGap) || [];
    arr.push({ key: cp.id, x1, x2, track: 0 });
    crossItemsByGap.set(destGap, arr);

    if (cp.childRow - cp.parentRow > 1 && Math.abs(cp.needsChannelX - cp.startX) > 2) {
      const esc = escapeItemsByGap.get(cp.parentRow) || [];
      esc.push({ key: cp.id, x1: cp.startX, x2: cp.needsChannelX, track: 0 });
      escapeItemsByGap.set(cp.parentRow, esc);
    }
  });
  crossItemsByGap.forEach((items, gapIdx) => {
    crossTrackByGap.set(gapIdx, assignIntervalTracks(items));
  });
  escapeItemsByGap.forEach((items, gapIdx) => {
    upperEscapeTrackByGap.set(gapIdx, assignIntervalTracks(items));
  });

  // Compute exact dynamic Y coordinate for each row based on required track count
  const rowY: number[] = [];
  const rowGapHeight: number[] = [];
  const escapeCountByGap: number[] = [];
  let cursorY = CANVAS_PAD;

  for (let r = 0; r <= maxRow; r++) {
    rowY[r] = cursorY;
    const busTracks = busTrackByGap.get(r)
      ? Math.max(0, ...Array.from(busTrackByGap.get(r)!.values())) + 1
      : 1;
    const crossTracks = crossTrackByGap.get(r)
      ? Math.max(0, ...Array.from(crossTrackByGap.get(r)!.values())) + 1
      : 0;
    const escapeTracks = upperEscapeTrackByGap.get(r)
      ? Math.max(0, ...Array.from(upperEscapeTrackByGap.get(r)!.values())) + 1
      : 0;
    escapeCountByGap[r] = escapeTracks;
    const neededTrackSpace = (escapeTracks + busTracks + crossTracks) * TRACK_STEP + 38;
    const gapH = Math.max(baseGapH, neededTrackSpace);
    rowGapHeight[r] = gapH;
    cursorY += metrics.nodeH + gapH;
  }

  // Materialize positioned nodes
  const nodes: PositionedNode[] = [];
  const nodePosMap = new Map<string, PositionedNode>();
  filtered.forEach((m) => {
    const x = finalXById.get(m.id);
    if (x === undefined) return;
    const row = rowById.get(m.id) ?? 0;
    const pos: PositionedNode = { member: m, x, y: rowY[row], row };
    nodes.push(pos);
    nodePosMap.set(m.id, pos);
  });

  const edges: ConnectorSegment[] = [];

  // Marriage connectors (dashed bronze, linking partners on the same row)
  unitOrientMap.forEach(({ left, right }) => {
    if (!right) return;
    const lp = nodePosMap.get(left.id);
    const rp = nodePosMap.get(right.id);
    if (!lp || !rp) return;
    const midY = lp.y + metrics.nodeH / 2;
    const leftEdge = Math.min(lp.x, rp.x) + metrics.nodeW;
    const rightEdge = Math.max(lp.x, rp.x);
    edges.push({
      id: `mar_${left.id}_${right.id}`,
      d: `M ${leftEdge} ${midY} L ${rightEdge} ${midY}`,
      kind: 'marriage',
      highlighted: lineageSet.has(left.id) && lineageSet.has(right.id),
    });
  });

  // Primary bus-line parent-child connectors
  busPlans.forEach((bp) => {
    const parentPos = nodePosMap.get(bp.primary.id);
    if (!parentPos) return;
    const parentAnchorY = bp.spouse ? parentPos.y + metrics.nodeH / 2 : parentPos.y + metrics.nodeH;
    const gapIdx = Math.max(0, bp.childRow - 1);
    const gapTop = rowY[gapIdx] + metrics.nodeH;
    const busTrack = busTrackByGap.get(gapIdx)?.get(bp.primary.id) ?? 0;
    const escOffset = (escapeCountByGap[gapIdx] || 0) * TRACK_STEP;
    const busY = gapTop + 18 + escOffset + busTrack * TRACK_STEP;
    const anyHighlighted = bp.children.some((c) => c.highlighted);

    // Single-child straight vertical line optimization!
    if (bp.children.length === 1 && Math.abs(bp.children[0].x - bp.anchorX) <= 2) {
      const c = bp.children[0];
      const childTopY = nodePosMap.get(c.child.id)?.y ?? rowY[bp.childRow];
      edges.push({
        id: `stem_${bp.primary.id}`,
        d: `M ${bp.anchorX} ${parentAnchorY} L ${bp.anchorX} ${childTopY}`,
        kind: 'lineage',
        highlighted: c.highlighted,
        dot: bp.spouse ? { x: bp.anchorX, y: parentAnchorY } : undefined,
      });
      return;
    }

    // 1. Single vertical stem from parent / couple midpoint down to bus
    edges.push({
      id: `stem_${bp.primary.id}`,
      d: `M ${bp.anchorX} ${parentAnchorY} L ${bp.anchorX} ${busY}`,
      kind: 'lineage',
      highlighted: anyHighlighted,
      dot: bp.spouse ? { x: bp.anchorX, y: parentAnchorY } : undefined,
    });

    // 2. Single horizontal bus across all children
    const allXs = [bp.anchorX, ...bp.children.map((c) => c.x)];
    const busMinX = Math.min(...allXs);
    const busMaxX = Math.max(...allXs);
    if (busMaxX - busMinX > 1) {
      edges.push({
        id: `bus_${bp.primary.id}`,
        d: `M ${busMinX} ${busY} L ${busMaxX} ${busY}`,
        kind: 'lineage',
        highlighted: false,
      });
    }

    // 3. Highlighted spans + vertical drop into each child card top center
    bp.children.forEach((c) => {
      if (c.highlighted && Math.abs(c.x - bp.anchorX) > 1) {
        edges.push({
          id: `hbus_${bp.primary.id}_${c.child.id}`,
          d: `M ${bp.anchorX} ${busY} L ${c.x} ${busY}`,
          kind: 'lineage',
          highlighted: true,
        });
      }
      const childTopY = nodePosMap.get(c.child.id)?.y ?? rowY[bp.childRow];
      edges.push({
        id: `drop_${bp.primary.id}_${c.child.id}`,
        d: `M ${c.x} ${busY} L ${c.x} ${childTopY}`,
        kind: 'lineage',
        highlighted: c.highlighted,
      });
    });
  });

  // Cross-branch parent-child connectors (identical style, collision-free tracks & obstacle avoidance!)
  crossPlans.forEach((cp) => {
    const parentPos = nodePosMap.get(cp.parent.id);
    const childPos = nodePosMap.get(cp.child.id);
    if (!parentPos || !childPos) return;

    const startY = cp.isCouple ? rowY[cp.parentRow] + metrics.nodeH / 2 : rowY[cp.parentRow] + metrics.nodeH;
    const endY = childPos.y;
    const destGap = Math.max(0, cp.childRow - 1);
    const destGapBottom = rowY[cp.childRow];
    const destTrack = crossTrackByGap.get(destGap)?.get(cp.id) ?? 0;
    const corridorY = destGapBottom - 16 - destTrack * TRACK_STEP;

    let d: string;
    if (cp.childRow <= cp.parentRow) {
      const topLoopY = Math.min(startY, endY) - 20 - destTrack * TRACK_STEP;
      d = `M ${cp.startX} ${parentPos.y} L ${cp.startX} ${topLoopY} L ${cp.endX} ${topLoopY} L ${cp.endX} ${endY}`;
    } else if (cp.childRow - cp.parentRow > 1 && Math.abs(cp.needsChannelX - cp.startX) > 2) {
      const escTrack = upperEscapeTrackByGap.get(cp.parentRow)?.get(cp.id) ?? 0;
      const escapeY = rowY[cp.parentRow] + metrics.nodeH + 14 + escTrack * TRACK_STEP;
      d = `M ${cp.startX} ${startY} L ${cp.startX} ${escapeY} L ${cp.needsChannelX} ${escapeY} L ${cp.needsChannelX} ${corridorY} L ${cp.endX} ${corridorY} L ${cp.endX} ${endY}`;
    } else {
      d = `M ${cp.startX} ${startY} L ${cp.startX} ${corridorY} L ${cp.endX} ${corridorY} L ${cp.endX} ${endY}`;
    }

    edges.push({
      id: cp.id,
      d,
      kind: 'lineage',
      highlighted: cp.highlighted,
      halo: true,
      dot: cp.isCouple && cp.childRow > cp.parentRow ? { x: cp.startX, y: startY } : undefined,
    });
  });

  // Generation row bands matched to exact dynamic row Y positions
  const rowsUsed = new Map<number, Set<number>>();
  nodes.forEach((n) => {
    const s = rowsUsed.get(n.row) || new Set<number>();
    s.add(n.member.generation || 1);
    rowsUsed.set(n.row, s);
  });

  const rowBands: RowBand[] = Array.from(rowsUsed.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([row, gens]) => {
      const sortedGens = Array.from(gens).sort((a, b) => a - b);
      const label =
        sortedGens.length === 1
          ? `GEN ${sortedGens[0]}`
          : `GEN ${sortedGens[0]}–${sortedGens[sortedGens.length - 1]}`;
      const pad = 10;
      return {
        row,
        label,
        top: rowY[row] - pad,
        height: metrics.nodeH + pad * 2,
      };
    });

  const maxX = nodes.reduce((m, n) => Math.max(m, n.x + metrics.nodeW), 600) + CANVAS_PAD;
  const maxY = nodes.reduce((m, n) => Math.max(m, n.y + metrics.nodeH), 400) + CANVAS_PAD + 16;

  return { nodes, edges, childCountMap, rowBands, width: maxX, height: maxY };
}
