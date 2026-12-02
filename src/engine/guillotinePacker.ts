import type {
  GuillotineCutLine,
  PlacedFrame,
  PrintJobItem,
  SheetPreset,
} from '../types/cutflow';
import type { GeometryOrientation, NormalizedJob } from './geometryGroups';

export interface SlotRequest {
  normalizedJob: NormalizedJob;
  count: number;
}

export interface SheetCapacityResult {
  maxSlots: number;
  cols: number;
  rows: number;
  orientation: GeometryOrientation;
}

export interface PackedSheetResult {
  frames: PlacedFrame[];
  cutLines: GuillotineCutLine[];
  placedCountsByJobId: Map<string, number>;
  totalPlaced: number;
  utilizationPercent: number;
  wastePercent: number;
  shelfCount: number;
}

type CutDirection = 'horizontal' | 'vertical';
type PackingStrategy = 'homogeneous' | 'mixed';

interface SubColumnItem {
  job: PrintJobItem;
  yOffsetMm: number;
  widthMm: number;
  heightMm: number;
  rotated: boolean;
}

interface ShelfColumn {
  xMm: number;
  widthMm: number;
  usedHeightMm: number;
  items: SubColumnItem[];
}

interface Shelf {
  yMm: number;
  heightMm: number;
  usedWidthMm: number;
  columns: ShelfColumn[];
}

interface InternalPackedCandidate {
  result: PackedSheetResult;
  fillRatio: number;
  isHomogeneous: boolean;
  subCutCount: number;
  cutComplexity: number;
}

const HEIGHT_MATCH_TOLERANCE_MM = 0.5;
const EPS = 0.01;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function floor1(value: number): number {
  return Math.floor(value * 10 + 1e-6) / 10;
}

function calcSimpleGrid(
  w: number,
  h: number,
  areaW: number,
  areaH: number,
  gutterMm: number
): { cols: number; rows: number; total: number } {
  if (w <= 0 || h <= 0 || w > areaW + EPS || h > areaH + EPS) {
    return { cols: 0, rows: 0, total: 0 };
  }
  const cols = Math.floor((areaW + gutterMm + EPS) / (w + gutterMm));
  const rows = Math.floor((areaH + gutterMm + EPS) / (h + gutterMm));
  return { cols, rows, total: cols * rows };
}

interface TCutPlan {
  splitAxis: 'horizontal' | 'vertical';
  primaryOri: GeometryOrientation;
  secondaryOri: GeometryOrientation;
  primaryCols: number;
  primaryRows: number;
  secondaryCols: number;
  secondaryRows: number;
  totalSlots: number;
}

function findBestTCutPlan(
  orientations: GeometryOrientation[],
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number
): TCutPlan | null {
  if (orientations.length < 2) return null;

  let best: TCutPlan | null = null;
  const pairs: Array<[GeometryOrientation, GeometryOrientation]> = [
    [orientations[0], orientations[1]],
    [orientations[1], orientations[0]],
  ];

  for (const [oriA, oriB] of pairs) {
    const gridA = calcSimpleGrid(
      oriA.widthMm,
      oriA.heightMm,
      printableWidthMm,
      printableHeightMm,
      gutterMm
    );

    // 1. Horizontal through-cut: top rows in oriA, bottom remainder in oriB
    for (let r = 1; r <= gridA.rows; r += 1) {
      const usedH = r * oriA.heightMm + (r - 1) * gutterMm;
      const remH = printableHeightMm - usedH - gutterMm;
      if (remH < oriB.heightMm - EPS) continue;
      const gridB = calcSimpleGrid(oriB.widthMm, oriB.heightMm, printableWidthMm, remH, gutterMm);
      if (gridB.total <= 0) continue;
      const totalSlots = gridA.cols * r + gridB.total;
      if (!best || totalSlots > best.totalSlots) {
        best = {
          splitAxis: 'horizontal',
          primaryOri: oriA,
          secondaryOri: oriB,
          primaryCols: gridA.cols,
          primaryRows: r,
          secondaryCols: gridB.cols,
          secondaryRows: gridB.rows,
          totalSlots,
        };
      }
    }

    // 2. Vertical through-cut: left cols in oriA, right remainder in oriB
    for (let c = 1; c <= gridA.cols; c += 1) {
      const usedW = c * oriA.widthMm + (c - 1) * gutterMm;
      const remW = printableWidthMm - usedW - gutterMm;
      if (remW < oriB.widthMm - EPS) continue;
      const gridB = calcSimpleGrid(oriB.widthMm, oriB.heightMm, remW, printableHeightMm, gutterMm);
      if (gridB.total <= 0) continue;
      const totalSlots = c * gridA.rows + gridB.total;
      if (!best || totalSlots > best.totalSlots) {
        best = {
          splitAxis: 'vertical',
          primaryOri: oriA,
          secondaryOri: oriB,
          primaryCols: c,
          primaryRows: gridA.rows,
          secondaryCols: gridB.cols,
          secondaryRows: gridB.rows,
          totalSlots,
        };
      }
    }
  }

  return best;
}

export function calculateMaxCapacityOnSheet(
  normalizedJob: NormalizedJob,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number
): SheetCapacityResult {
  let best: SheetCapacityResult = {
    maxSlots: 0,
    cols: 0,
    rows: 0,
    orientation: normalizedJob.orientations[0] ?? {
      widthMm: normalizedJob.job.trimWidthMm,
      heightMm: normalizedJob.job.trimHeightMm,
      rotated: false,
    },
  };

  for (const ori of normalizedJob.orientations) {
    const grid = calcSimpleGrid(
      ori.widthMm,
      ori.heightMm,
      printableWidthMm,
      printableHeightMm,
      gutterMm
    );

    if (grid.total > best.maxSlots) {
      best = {
        maxSlots: grid.total,
        cols: grid.cols,
        rows: grid.rows,
        orientation: ori,
      };
    }
  }

  // Also check mixed-orientation T-cut guillotine layout when rotation is allowed
  const tCut = findBestTCutPlan(
    normalizedJob.orientations,
    printableWidthMm,
    printableHeightMm,
    gutterMm
  );
  if (tCut && tCut.totalSlots > best.maxSlots) {
    best = {
      maxSlots: tCut.totalSlots,
      cols: tCut.primaryCols,
      rows: tCut.primaryRows,
      orientation: tCut.primaryOri,
    };
  }

  return best;
}

function getOrientationForJob(
  normalizedJob: NormalizedJob,
  useRotated: boolean
): GeometryOrientation {
  const exact = normalizedJob.orientations.find((o) => o.rotated === useRotated);
  if (exact) return exact;
  return normalizedJob.orientations[0];
}

function packDirectionalCandidate(
  slotRequests: SlotRequest[],
  groupRotationChoice: Map<string, boolean>,
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number,
  direction: CutDirection,
  strategy: PackingStrategy
): InternalPackedCandidate {
  interface PendingFrame {
    job: PrintJobItem;
    geometryKey: string;
    spaceWidthMm: number;
    spaceHeightMm: number;
    rotated: boolean;
  }

  const isVertical = direction === 'vertical';
  const spaceW = isVertical ? printableHeightMm : printableWidthMm;
  const spaceH = isVertical ? printableWidthMm : printableHeightMm;

  const pending: PendingFrame[] = [];
  for (const req of slotRequests) {
    if (req.count <= 0) continue;
    const useRotated = groupRotationChoice.get(req.normalizedJob.geometryKey) ?? false;
    const ori = getOrientationForJob(req.normalizedJob, useRotated);

    // Transpose dimensions only in packing coordinate space; NEVER alter ori.rotated
    const spaceWidthMm = isVertical ? ori.heightMm : ori.widthMm;
    const spaceHeightMm = isVertical ? ori.widthMm : ori.heightMm;

    for (let i = 0; i < req.count; i += 1) {
      pending.push({
        job: req.normalizedJob.job,
        geometryKey: req.normalizedJob.geometryKey,
        spaceWidthMm,
        spaceHeightMm,
        rotated: ori.rotated,
      });
    }
  }

  // Tallest first in packing space, then widest, then grouped by geometryKey & job id
  pending.sort((a, b) => {
    if (Math.abs(b.spaceHeightMm - a.spaceHeightMm) > 0.05) {
      return b.spaceHeightMm - a.spaceHeightMm;
    }
    if (Math.abs(b.spaceWidthMm - a.spaceWidthMm) > 0.05) {
      return b.spaceWidthMm - a.spaceWidthMm;
    }
    if (a.geometryKey !== b.geometryKey) {
      return a.geometryKey.localeCompare(b.geometryKey);
    }
    return a.job.id.localeCompare(b.job.id);
  });

  const shelves: Shelf[] = [];
  const allowMixedSubRows = strategy === 'mixed';

  for (const item of pending) {
    let placed = false;

    // 1. Try existing shelf with matching cross-dimension (homogeneous strip)
    for (const shelf of shelves) {
      if (Math.abs(shelf.heightMm - item.spaceHeightMm) <= HEIGHT_MATCH_TOLERANCE_MM) {
        const nextX = shelf.columns.length === 0 ? 0 : shelf.usedWidthMm + gutterMm;
        if (nextX + item.spaceWidthMm <= spaceW + EPS) {
          shelf.columns.push({
            xMm: nextX,
            widthMm: item.spaceWidthMm,
            usedHeightMm: item.spaceHeightMm,
            items: [
              {
                job: item.job,
                yOffsetMm: 0,
                widthMm: item.spaceWidthMm,
                heightMm: item.spaceHeightMm,
                rotated: item.rotated,
              },
            ],
          });
          shelf.usedWidthMm = nextX + item.spaceWidthMm;
          placed = true;
          break;
        }
      }
    }

    // 2. Mixed sub-strip packing: stack in tightest compatible column or fit in tightest shelf tail
    if (!placed && allowMixedSubRows) {
      let bestColTarget: { col: ShelfColumn; slackW: number; nextSubY: number } | null =
        null;

      for (const shelf of shelves) {
        for (const col of shelf.columns) {
          if (item.spaceWidthMm <= col.widthMm + EPS) {
            const nextSubY = col.usedHeightMm + gutterMm;
            if (nextSubY + item.spaceHeightMm <= shelf.heightMm + EPS) {
              const slackW = col.widthMm - item.spaceWidthMm;
              if (!bestColTarget || slackW < bestColTarget.slackW - 0.05) {
                bestColTarget = { col, slackW, nextSubY };
              }
            }
          }
        }
      }

      if (bestColTarget) {
        bestColTarget.col.items.push({
          job: item.job,
          yOffsetMm: bestColTarget.nextSubY,
          widthMm: item.spaceWidthMm,
          heightMm: item.spaceHeightMm,
          rotated: item.rotated,
        });
        bestColTarget.col.usedHeightMm = bestColTarget.nextSubY + item.spaceHeightMm;
        placed = true;
      }
    }

    if (!placed && allowMixedSubRows) {
      let bestTailShelf: { shelf: Shelf; nextX: number; slackH: number } | null = null;
      for (const shelf of shelves) {
        if (item.spaceHeightMm <= shelf.heightMm + EPS) {
          const nextX = shelf.columns.length === 0 ? 0 : shelf.usedWidthMm + gutterMm;
          if (nextX + item.spaceWidthMm <= spaceW + EPS) {
            const slackH = shelf.heightMm - item.spaceHeightMm;
            if (!bestTailShelf || slackH < bestTailShelf.slackH - 0.05) {
              bestTailShelf = { shelf, nextX, slackH };
            }
          }
        }
      }

      if (bestTailShelf) {
        bestTailShelf.shelf.columns.push({
          xMm: bestTailShelf.nextX,
          widthMm: item.spaceWidthMm,
          usedHeightMm: item.spaceHeightMm,
          items: [
            {
              job: item.job,
              yOffsetMm: 0,
              widthMm: item.spaceWidthMm,
              heightMm: item.spaceHeightMm,
              rotated: item.rotated,
            },
          ],
        });
        bestTailShelf.shelf.usedWidthMm = bestTailShelf.nextX + item.spaceWidthMm;
        placed = true;
      }
    }

    // 3. Open a new primary shelf/column
    if (!placed) {
      const nextY =
        shelves.length === 0
          ? 0
          : shelves[shelves.length - 1].yMm +
            shelves[shelves.length - 1].heightMm +
            gutterMm;

      if (
        item.spaceWidthMm <= spaceW + EPS &&
        nextY + item.spaceHeightMm <= spaceH + EPS
      ) {
        shelves.push({
          yMm: nextY,
          heightMm: item.spaceHeightMm,
          usedWidthMm: item.spaceWidthMm,
          columns: [
            {
              xMm: 0,
              widthMm: item.spaceWidthMm,
              usedHeightMm: item.spaceHeightMm,
              items: [
                {
                  job: item.job,
                  yOffsetMm: 0,
                  widthMm: item.spaceWidthMm,
                  heightMm: item.spaceHeightMm,
                  rotated: item.rotated,
                },
              ],
            },
          ],
        });
      }
    }
  }

  // Compute used bounding box in packing space & inverse-map to sheet printable area
  let maxUsedSpaceW = 0;
  let maxUsedSpaceH = 0;
  for (const shelf of shelves) {
    if (shelf.usedWidthMm > maxUsedSpaceW) maxUsedSpaceW = shelf.usedWidthMm;
    const shelfEnd = shelf.yMm + shelf.heightMm;
    if (shelfEnd > maxUsedSpaceH) maxUsedSpaceH = shelfEnd;
  }

  const maxUsedRealW = isVertical ? maxUsedSpaceH : maxUsedSpaceW;
  const maxUsedRealH = isVertical ? maxUsedSpaceW : maxUsedSpaceH;

  const originX = round1(
    preset.margins.left + floor1(Math.max(0, (printableWidthMm - maxUsedRealW) / 2))
  );
  const originY = round1(
    preset.margins.top + floor1(Math.max(0, (printableHeightMm - maxUsedRealH) / 2))
  );

  const frames: PlacedFrame[] = [];
  const placedCountsByJobId = new Map<string, number>();
  const cutLines: GuillotineCutLine[] = [];
  const seenCuts = new Set<string>();
  let subCutCount = 0;

  const addCutLine = (
    orientation: 'horizontal' | 'vertical',
    positionMm: number,
    startMm: number,
    endMm: number,
    isPrimaryShelfCut: boolean
  ) => {
    const pos = round1(positionMm);
    const s = round1(startMm);
    const e = round1(endMm);
    if (e <= s) return;
    const key = `${orientation}:${pos}:${s}:${e}:${isPrimaryShelfCut ? 1 : 0}`;
    if (seenCuts.has(key)) return;
    seenCuts.add(key);
    cutLines.push({
      id: `cut-${cutLines.length + 1}`,
      orientation,
      positionMm: pos,
      startMm: s,
      endMm: e,
      isPrimaryShelfCut,
    });
  };

  let frameIndex = 0;
  let totalTrimAreaMm2 = 0;

  for (let sIdx = 0; sIdx < shelves.length; sIdx += 1) {
    const shelf = shelves[sIdx];

    if (!isVertical) {
      const shelfTop = round1(originY + shelf.yMm);
      const shelfBottom = round1(originY + shelf.yMm + shelf.heightMm);

      // Edge-to-edge primary horizontal cuts
      addCutLine('horizontal', shelfTop, 0, preset.widthMm, true);
      addCutLine('horizontal', shelfBottom, 0, preset.widthMm, true);

      for (let cIdx = 0; cIdx < shelf.columns.length; cIdx += 1) {
        const col = shelf.columns[cIdx];
        const colLeft = round1(originX + col.xMm);
        const colRight = round1(originX + col.xMm + col.widthMm);

        addCutLine('vertical', colLeft, shelfTop, shelfBottom, false);
        addCutLine('vertical', colRight, shelfTop, shelfBottom, false);

        for (let iIdx = 0; iIdx < col.items.length; iIdx += 1) {
          const sub = col.items[iIdx];
          frameIndex += 1;
          const fx = round1(originX + col.xMm);
          const fy = round1(originY + shelf.yMm + sub.yOffsetMm);
          const fw = round1(sub.widthMm);
          const fh = round1(sub.heightMm);

          frames.push({
            id: `frame-${frameIndex}`,
            indexOnForm: frameIndex,
            jobId: sub.job.id,
            fileName: sub.job.fileName,
            xMm: fx,
            yMm: fy,
            widthMm: fw,
            heightMm: fh,
            trimWidthMm: sub.job.trimWidthMm,
            trimHeightMm: sub.job.trimHeightMm,
            bleedMm: sub.job.bleedMm,
            rotated: sub.rotated,
            shelfIndex: sIdx,
            colorTag: sub.job.colorTag,
          });

          placedCountsByJobId.set(
            sub.job.id,
            (placedCountsByJobId.get(sub.job.id) ?? 0) + 1
          );
          totalTrimAreaMm2 += fw * fh;

          if (col.items.length > 1 || fh < shelf.heightMm - 0.1) {
            subCutCount += 1;
            addCutLine('horizontal', fy, colLeft, colRight, false);
            addCutLine('horizontal', fy + fh, colLeft, colRight, false);
            if (fw < col.widthMm - 0.1) {
              subCutCount += 1;
              addCutLine('vertical', fx + fw, fy, fy + fh, false);
            }
          }
        }
      }
    } else {
      // Transposed vertical primary columns mapped back to sheet coordinates
      const stripLeft = round1(originX + shelf.yMm);
      const stripRight = round1(originX + shelf.yMm + shelf.heightMm);

      // Edge-to-edge primary vertical cuts
      addCutLine('vertical', stripLeft, 0, preset.heightMm, true);
      addCutLine('vertical', stripRight, 0, preset.heightMm, true);

      for (let cIdx = 0; cIdx < shelf.columns.length; cIdx += 1) {
        const col = shelf.columns[cIdx];
        const rowTop = round1(originY + col.xMm);
        const rowBottom = round1(originY + col.xMm + col.widthMm);

        addCutLine('horizontal', rowTop, stripLeft, stripRight, false);
        addCutLine('horizontal', rowBottom, stripLeft, stripRight, false);

        for (let iIdx = 0; iIdx < col.items.length; iIdx += 1) {
          const sub = col.items[iIdx];
          frameIndex += 1;
          const fx = round1(originX + shelf.yMm + sub.yOffsetMm);
          const fy = round1(originY + col.xMm);
          const fw = round1(sub.heightMm);
          const fh = round1(sub.widthMm);

          frames.push({
            id: `frame-${frameIndex}`,
            indexOnForm: frameIndex,
            jobId: sub.job.id,
            fileName: sub.job.fileName,
            xMm: fx,
            yMm: fy,
            widthMm: fw,
            heightMm: fh,
            trimWidthMm: sub.job.trimWidthMm,
            trimHeightMm: sub.job.trimHeightMm,
            bleedMm: sub.job.bleedMm,
            rotated: sub.rotated,
            shelfIndex: sIdx,
            colorTag: sub.job.colorTag,
          });

          placedCountsByJobId.set(
            sub.job.id,
            (placedCountsByJobId.get(sub.job.id) ?? 0) + 1
          );
          totalTrimAreaMm2 += fw * fh;

          if (col.items.length > 1 || fw < shelf.heightMm - 0.1) {
            subCutCount += 1;
            addCutLine('vertical', fx, rowTop, rowBottom, false);
            addCutLine('vertical', fx + fw, rowTop, rowBottom, false);
            if (fh < col.widthMm - 0.1) {
              subCutCount += 1;
              addCutLine('horizontal', fy + fh, fx, fx + fw, false);
            }
          }
        }
      }
    }
  }

  const printableAreaMm2 = Math.max(1, printableWidthMm * printableHeightMm);
  const fillRatio = Math.min(1, totalTrimAreaMm2 / printableAreaMm2);
  const utilizationPercent = round1(fillRatio * 100);
  const wastePercent = round1(Math.max(0, 100 - utilizationPercent));
  const isHomogeneous = subCutCount === 0;
  const cutComplexity =
    cutLines.length +
    (isHomogeneous ? 0 : 8 + subCutCount * 2) +
    shelves.length * 0.5;

  return {
    result: {
      frames,
      cutLines,
      placedCountsByJobId,
      totalPlaced: frames.length,
      utilizationPercent,
      wastePercent,
      shelfCount: shelves.length,
    },
    fillRatio,
    isHomogeneous,
    subCutCount,
    cutComplexity,
  };
}

function packMixedOrientationTCutCandidate(
  slotRequests: SlotRequest[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number
): InternalPackedCandidate | null {
  const activeReqs = slotRequests.filter((r) => r.count > 0);
  if (activeReqs.length === 0) return null;

  // Applies when all requested jobs share the same geometry class and allow rotation
  const firstKey = activeReqs[0].normalizedJob.geometryKey;
  if (!activeReqs.every((r) => r.normalizedJob.geometryKey === firstKey)) {
    return null;
  }
  const orientations = activeReqs[0].normalizedJob.orientations;
  if (orientations.length < 2) return null;

  const tCut = findBestTCutPlan(
    orientations,
    printableWidthMm,
    printableHeightMm,
    gutterMm
  );
  if (!tCut) return null;

  // Build flat job list up to totalSlots
  const jobQueue: PrintJobItem[] = [];
  for (const req of activeReqs) {
    for (let i = 0; i < req.count; i += 1) {
      jobQueue.push(req.normalizedJob.job);
    }
  }

  interface RawRect {
    job: PrintJobItem;
    x: number;
    y: number;
    w: number;
    h: number;
    rotated: boolean;
    zone: 0 | 1;
  }

  const rawRects: RawRect[] = [];
  let cursor = 0;

  // Fill primary zone
  for (let r = 0; r < tCut.primaryRows && cursor < jobQueue.length; r += 1) {
    for (let c = 0; c < tCut.primaryCols && cursor < jobQueue.length; c += 1) {
      rawRects.push({
        job: jobQueue[cursor++],
        x: c * (tCut.primaryOri.widthMm + gutterMm),
        y: r * (tCut.primaryOri.heightMm + gutterMm),
        w: tCut.primaryOri.widthMm,
        h: tCut.primaryOri.heightMm,
        rotated: tCut.primaryOri.rotated,
        zone: 0,
      });
    }
  }

  const primaryUsedW =
    tCut.primaryCols * tCut.primaryOri.widthMm +
    Math.max(0, tCut.primaryCols - 1) * gutterMm;
  const primaryUsedH =
    tCut.primaryRows * tCut.primaryOri.heightMm +
    Math.max(0, tCut.primaryRows - 1) * gutterMm;

  const secOffsetX = tCut.splitAxis === 'vertical' ? primaryUsedW + gutterMm : 0;
  const secOffsetY = tCut.splitAxis === 'horizontal' ? primaryUsedH + gutterMm : 0;

  // Fill secondary rotated zone
  for (let r = 0; r < tCut.secondaryRows && cursor < jobQueue.length; r += 1) {
    for (let c = 0; c < tCut.secondaryCols && cursor < jobQueue.length; c += 1) {
      rawRects.push({
        job: jobQueue[cursor++],
        x: secOffsetX + c * (tCut.secondaryOri.widthMm + gutterMm),
        y: secOffsetY + r * (tCut.secondaryOri.heightMm + gutterMm),
        w: tCut.secondaryOri.widthMm,
        h: tCut.secondaryOri.heightMm,
        rotated: tCut.secondaryOri.rotated,
        zone: 1,
      });
    }
  }

  if (rawRects.length === 0) return null;

  let maxW = 0;
  let maxH = 0;
  for (const r of rawRects) {
    if (r.x + r.w > maxW) maxW = r.x + r.w;
    if (r.y + r.h > maxH) maxH = r.y + r.h;
  }

  const originX = round1(
    preset.margins.left + floor1(Math.max(0, (printableWidthMm - maxW) / 2))
  );
  const originY = round1(
    preset.margins.top + floor1(Math.max(0, (printableHeightMm - maxH) / 2))
  );

  const frames: PlacedFrame[] = [];
  const placedCountsByJobId = new Map<string, number>();
  const cutLines: GuillotineCutLine[] = [];
  const seenCuts = new Set<string>();

  const addCut = (
    orientation: 'horizontal' | 'vertical',
    positionMm: number,
    startMm: number,
    endMm: number,
    isPrimaryShelfCut: boolean
  ) => {
    const pos = round1(positionMm);
    const s = round1(startMm);
    const e = round1(endMm);
    if (e <= s) return;
    const key = `${orientation}:${pos}:${s}:${e}:${isPrimaryShelfCut ? 1 : 0}`;
    if (seenCuts.has(key)) return;
    seenCuts.add(key);
    cutLines.push({
      id: `cut-t-${cutLines.length + 1}`,
      orientation,
      positionMm: pos,
      startMm: s,
      endMm: e,
      isPrimaryShelfCut,
    });
  };

  for (let i = 0; i < rawRects.length; i += 1) {
    const r = rawRects[i];
    const xMm = round1(originX + r.x);
    const yMm = round1(originY + r.y);
    frames.push({
      id: `frame-t-${i + 1}`,
      indexOnForm: i + 1,
      jobId: r.job.id,
      fileName: r.job.fileName,
      xMm,
      yMm,
      widthMm: round1(r.w),
      heightMm: round1(r.h),
      trimWidthMm: r.job.trimWidthMm,
      trimHeightMm: r.job.trimHeightMm,
      bleedMm: r.job.bleedMm,
      rotated: r.rotated,
      shelfIndex: r.zone,
      colorTag: r.job.colorTag,
    });
    placedCountsByJobId.set(r.job.id, (placedCountsByJobId.get(r.job.id) ?? 0) + 1);
  }

  // Primary through-cut separating zone 0 and zone 1 + outer bounding cuts
  if (tCut.splitAxis === 'horizontal') {
    addCut('horizontal', originY, 0, preset.widthMm, true);
    addCut('horizontal', originY + primaryUsedH, 0, preset.widthMm, true);
    if (gutterMm > 0) {
      addCut('horizontal', originY + primaryUsedH + gutterMm, 0, preset.widthMm, true);
    }
    addCut('horizontal', originY + maxH, 0, preset.widthMm, true);
  } else {
    addCut('vertical', originX, 0, preset.heightMm, true);
    addCut('vertical', originX + primaryUsedW, 0, preset.heightMm, true);
    if (gutterMm > 0) {
      addCut('vertical', originX + primaryUsedW + gutterMm, 0, preset.heightMm, true);
    }
    addCut('vertical', originX + maxW, 0, preset.heightMm, true);
  }

  // Internal grid cuts inside each zone
  for (const f of frames) {
    const zoneSpanStartX = f.shelfIndex === 1 && tCut.splitAxis === 'vertical' ? originX + secOffsetX : originX;
    const zoneSpanEndX = f.shelfIndex === 0 && tCut.splitAxis === 'vertical' ? originX + primaryUsedW : originX + maxW;
    const zoneSpanStartY = f.shelfIndex === 1 && tCut.splitAxis === 'horizontal' ? originY + secOffsetY : originY;
    const zoneSpanEndY = f.shelfIndex === 0 && tCut.splitAxis === 'horizontal' ? originY + primaryUsedH : originY + maxH;

    addCut('vertical', f.xMm, zoneSpanStartY, zoneSpanEndY, false);
    addCut('vertical', f.xMm + f.widthMm, zoneSpanStartY, zoneSpanEndY, false);
    addCut('horizontal', f.yMm, zoneSpanStartX, zoneSpanEndX, false);
    addCut('horizontal', f.yMm + f.heightMm, zoneSpanStartX, zoneSpanEndX, false);
  }

  const printableAreaMm2 = Math.max(1, printableWidthMm * printableHeightMm);
  const usedAreaMm2 = frames.reduce((sum, f) => sum + f.widthMm * f.heightMm, 0);
  const fillRatio = Math.min(1, usedAreaMm2 / printableAreaMm2);
  const utilizationPercent = Math.min(100, round1(fillRatio * 100));
  const wastePercent = Math.max(0, round1(100 - utilizationPercent));

  return {
    result: {
      frames,
      cutLines,
      placedCountsByJobId,
      totalPlaced: frames.length,
      utilizationPercent,
      wastePercent,
      shelfCount: 2,
    },
    fillRatio,
    isHomogeneous: false,
    subCutCount: 2,
    cutComplexity: cutLines.length + 4,
  };
}

function packGuillotine2DCandidate(
  slotRequests: SlotRequest[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number,
  splitMode: 'shorter-axis' | 'longer-axis',
  sortMode: 'area-desc' | 'maxside-desc'
): InternalPackedCandidate {
  interface FreeRect {
    x: number;
    y: number;
    w: number;
    h: number;
  }

  interface Pending2D {
    job: PrintJobItem;
    orientations: GeometryOrientation[];
    area: number;
    maxSide: number;
  }

  const pending: Pending2D[] = [];
  for (const req of slotRequests) {
    if (req.count <= 0) continue;
    const w = req.normalizedJob.job.trimWidthMm;
    const h = req.normalizedJob.job.trimHeightMm;
    for (let i = 0; i < req.count; i += 1) {
      pending.push({
        job: req.normalizedJob.job,
        orientations: req.normalizedJob.orientations,
        area: w * h,
        maxSide: Math.max(w, h),
      });
    }
  }

  pending.sort((a, b) => {
    if (sortMode === 'maxside-desc') {
      if (Math.abs(b.maxSide - a.maxSide) > 0.1) return b.maxSide - a.maxSide;
      if (Math.abs(b.area - a.area) > 0.1) return b.area - a.area;
    } else {
      if (Math.abs(b.area - a.area) > 0.1) return b.area - a.area;
      if (Math.abs(b.maxSide - a.maxSide) > 0.1) return b.maxSide - a.maxSide;
    }
    return a.job.id.localeCompare(b.job.id);
  });

  const freeRects: FreeRect[] = [{ x: 0, y: 0, w: printableWidthMm, h: printableHeightMm }];
  const placedRaw: Array<{
    job: PrintJobItem;
    x: number;
    y: number;
    w: number;
    h: number;
    rotated: boolean;
  }> = [];
  const rawCuts: Array<{
    orientation: 'horizontal' | 'vertical';
    pos: number;
    start: number;
    end: number;
    primary: boolean;
  }> = [];

  for (const item of pending) {
    let bestRectIdx = -1;
    let bestOri: GeometryOrientation | null = null;
    let bestShortSide = Infinity;
    let bestLongSide = Infinity;

    for (let rIdx = 0; rIdx < freeRects.length; rIdx += 1) {
      const rect = freeRects[rIdx];
      for (const ori of item.orientations) {
        if (ori.widthMm <= rect.w + EPS && ori.heightMm <= rect.h + EPS) {
          const leftoverH = rect.w - ori.widthMm;
          const leftoverV = rect.h - ori.heightMm;
          const shortSide = Math.min(leftoverH, leftoverV);
          const longSide = Math.max(leftoverH, leftoverV);

          if (
            shortSide < bestShortSide - 0.05 ||
            (Math.abs(shortSide - bestShortSide) <= 0.05 && longSide < bestLongSide - 0.05)
          ) {
            bestShortSide = shortSide;
            bestLongSide = longSide;
            bestRectIdx = rIdx;
            bestOri = ori;
          }
        }
      }
    }

    if (bestRectIdx < 0 || !bestOri) continue;

    const chosen = freeRects[bestRectIdx];
    freeRects.splice(bestRectIdx, 1);

    placedRaw.push({
      job: item.job,
      x: chosen.x,
      y: chosen.y,
      w: bestOri.widthMm,
      h: bestOri.heightMm,
      rotated: bestOri.rotated,
    });

    const remRight = chosen.w - bestOri.widthMm - gutterMm;
    const remBottom = chosen.h - bestOri.heightMm - gutterMm;

    // Guillotine split: decide whether to split horizontally first or vertically first
    const splitHorizontalFirst =
      splitMode === 'shorter-axis' ? remRight >= remBottom : remRight < remBottom;

    if (splitHorizontalFirst) {
      // Horizontal cut along bottom of placed frame spans chosen.w
      if (remBottom > EPS) {
        rawCuts.push({
          orientation: 'horizontal',
          pos: chosen.y + bestOri.heightMm,
          start: chosen.x,
          end: chosen.x + chosen.w,
          primary: chosen.x <= EPS && chosen.w >= printableWidthMm - 1,
        });
        freeRects.push({
          x: chosen.x,
          y: chosen.y + bestOri.heightMm + gutterMm,
          w: chosen.w,
          h: remBottom,
        });
      }
      if (remRight > EPS) {
        rawCuts.push({
          orientation: 'vertical',
          pos: chosen.x + bestOri.widthMm,
          start: chosen.y,
          end: chosen.y + bestOri.heightMm,
          primary: false,
        });
        freeRects.push({
          x: chosen.x + bestOri.widthMm + gutterMm,
          y: chosen.y,
          w: remRight,
          h: bestOri.heightMm,
        });
      }
    } else {
      // Vertical cut along right of placed frame spans chosen.h
      if (remRight > EPS) {
        rawCuts.push({
          orientation: 'vertical',
          pos: chosen.x + bestOri.widthMm,
          start: chosen.y,
          end: chosen.y + chosen.h,
          primary: chosen.y <= EPS && chosen.h >= printableHeightMm - 1,
        });
        freeRects.push({
          x: chosen.x + bestOri.widthMm + gutterMm,
          y: chosen.y,
          w: remRight,
          h: chosen.h,
        });
      }
      if (remBottom > EPS) {
        rawCuts.push({
          orientation: 'horizontal',
          pos: chosen.y + bestOri.heightMm,
          start: chosen.x,
          end: chosen.x + bestOri.widthMm,
          primary: false,
        });
        freeRects.push({
          x: chosen.x,
          y: chosen.y + bestOri.heightMm + gutterMm,
          w: bestOri.widthMm,
          h: remBottom,
        });
      }
    }
  }

  let maxW = 0;
  let maxH = 0;
  for (const r of placedRaw) {
    if (r.x + r.w > maxW) maxW = r.x + r.w;
    if (r.y + r.h > maxH) maxH = r.y + r.h;
  }

  const originX = round1(
    preset.margins.left + floor1(Math.max(0, (printableWidthMm - maxW) / 2))
  );
  const originY = round1(
    preset.margins.top + floor1(Math.max(0, (printableHeightMm - maxH) / 2))
  );

  const frames: PlacedFrame[] = [];
  const placedCountsByJobId = new Map<string, number>();

  for (let i = 0; i < placedRaw.length; i += 1) {
    const r = placedRaw[i];
    frames.push({
      id: `frame-2d-${i + 1}`,
      indexOnForm: i + 1,
      jobId: r.job.id,
      fileName: r.job.fileName,
      xMm: round1(originX + r.x),
      yMm: round1(originY + r.y),
      widthMm: round1(r.w),
      heightMm: round1(r.h),
      trimWidthMm: r.job.trimWidthMm,
      trimHeightMm: r.job.trimHeightMm,
      bleedMm: r.job.bleedMm,
      rotated: r.rotated,
      shelfIndex: 0,
      colorTag: r.job.colorTag,
    });
    placedCountsByJobId.set(r.job.id, (placedCountsByJobId.get(r.job.id) ?? 0) + 1);
  }

  const cutLines: GuillotineCutLine[] = [];
  const seenCuts = new Set<string>();
  const addCut = (
    orientation: 'horizontal' | 'vertical',
    positionMm: number,
    startMm: number,
    endMm: number,
    isPrimaryShelfCut: boolean
  ) => {
    const pos = round1(positionMm);
    const s = round1(startMm);
    const e = round1(endMm);
    if (e <= s) return;
    const key = `${orientation}:${pos}:${s}:${e}:${isPrimaryShelfCut ? 1 : 0}`;
    if (seenCuts.has(key)) return;
    seenCuts.add(key);
    cutLines.push({
      id: `cut-2d-${cutLines.length + 1}`,
      orientation,
      positionMm: pos,
      startMm: s,
      endMm: e,
      isPrimaryShelfCut,
    });
  };

  if (frames.length > 0) {
    addCut('horizontal', originY, 0, preset.widthMm, true);
    addCut('horizontal', originY + maxH, 0, preset.widthMm, true);
    addCut('vertical', originX, originY, originY + maxH, false);
    addCut('vertical', originX + maxW, originY, originY + maxH, false);

    for (const c of rawCuts) {
      if (c.orientation === 'horizontal') {
        const yPos = originY + c.pos;
        const x1 = c.primary ? 0 : originX + c.start;
        const x2 = c.primary ? preset.widthMm : originX + Math.min(c.end, maxW);
        addCut('horizontal', yPos, x1, x2, c.primary);
        if (gutterMm > 0) {
          addCut('horizontal', yPos + gutterMm, x1, x2, c.primary);
        }
      } else {
        const xPos = originX + c.pos;
        const y1 = c.primary ? 0 : originY + c.start;
        const y2 = c.primary ? preset.heightMm : originY + Math.min(c.end, maxH);
        addCut('vertical', xPos, y1, y2, c.primary);
        if (gutterMm > 0) {
          addCut('vertical', xPos + gutterMm, y1, y2, c.primary);
        }
      }
    }
  }

  const printableAreaMm2 = Math.max(1, printableWidthMm * printableHeightMm);
  const usedAreaMm2 = frames.reduce((sum, f) => sum + f.widthMm * f.heightMm, 0);
  const fillRatio = Math.min(1, usedAreaMm2 / printableAreaMm2);
  const utilizationPercent = Math.min(100, round1(fillRatio * 100));
  const wastePercent = Math.max(0, round1(100 - utilizationPercent));

  return {
    result: {
      frames,
      cutLines,
      placedCountsByJobId,
      totalPlaced: frames.length,
      utilizationPercent,
      wastePercent,
      shelfCount: 1,
    },
    fillRatio,
    isHomogeneous: false,
    subCutCount: rawCuts.length,
    cutComplexity: cutLines.length + 6,
  };
}

function selectBestCandidate(
  candidates: InternalPackedCandidate[],
  layoutPriority: number
): PackedSheetResult {
  const nonEmpty = candidates.filter((c) => c.result.totalPlaced > 0);
  if (nonEmpty.length === 0) {
    return candidates[0].result;
  }

  // Always prefer candidates that fit the maximum number of requested frames
  // (never drop frames just to simplify cuts when more frames fit cleanly!)
  const maxPlaced = nonEmpty.reduce((m, c) => Math.max(m, c.result.totalPlaced), 0);
  const maxPlacedPool =
    layoutPriority >= 95
      ? nonEmpty
      : nonEmpty.filter((c) => c.result.totalPlaced === maxPlaced);

  const pool = maxPlacedPool.length > 0 ? maxPlacedPool : nonEmpty;
  const w = Math.max(0, Math.min(100, layoutPriority)) / 100;

  if (w === 0) {
    let best = pool[0];
    for (let i = 1; i < pool.length; i += 1) {
      const c = pool[i];
      if (Math.abs(c.fillRatio - best.fillRatio) > 1e-5) {
        if (c.fillRatio > best.fillRatio) best = c;
        continue;
      }
      if (c.result.totalPlaced !== best.result.totalPlaced) {
        if (c.result.totalPlaced > best.result.totalPlaced) best = c;
        continue;
      }
      if (c.isHomogeneous !== best.isHomogeneous) {
        if (c.isHomogeneous) best = c;
        continue;
      }
      if (c.cutComplexity < best.cutComplexity) {
        best = c;
      }
    }
    return best.result;
  }

  let minCuts = Infinity;
  let maxCuts = 0;
  for (const c of pool) {
    if (c.cutComplexity < minCuts) minCuts = c.cutComplexity;
    if (c.cutComplexity > maxCuts) maxCuts = c.cutComplexity;
  }

  let best = pool[0];
  let bestScore = -Infinity;

  for (const c of pool) {
    const cutDeltaRatio = maxCuts > 0 ? (c.cutComplexity - minCuts) / maxCuts : 0;
    const mixedPenalty = c.isHomogeneous ? 0 : 0.08;
    const score =
      c.fillRatio -
      w * (0.28 * cutDeltaRatio + mixedPenalty) -
      1e-5 * c.cutComplexity +
      1e-7 * c.result.totalPlaced;

    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = c;
    }
  }

  return best.result;
}

function generatePackedCandidates(
  slotRequests: SlotRequest[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number
): InternalPackedCandidate[] {
  const freeGroupKeys: string[] = [];
  const defaultRotationChoice = new Map<string, boolean>();

  for (const req of slotRequests) {
    if (req.count <= 0) continue;
    const key = req.normalizedJob.geometryKey;
    if (!defaultRotationChoice.has(key)) {
      const canRotate = req.normalizedJob.orientations.length > 1;
      const cap = calculateMaxCapacityOnSheet(
        req.normalizedJob,
        printableWidthMm,
        printableHeightMm,
        gutterMm
      );
      defaultRotationChoice.set(key, cap.orientation.rotated);
      if (canRotate) {
        freeGroupKeys.push(key);
      }
    }
  }

  const orientationMaps: Array<Map<string, boolean>> = [];

  if (freeGroupKeys.length > 0 && freeGroupKeys.length <= 4) {
    const combos = 1 << freeGroupKeys.length;
    for (let mask = 0; mask < combos; mask += 1) {
      const choice = new Map(defaultRotationChoice);
      for (let bit = 0; bit < freeGroupKeys.length; bit += 1) {
        choice.set(freeGroupKeys[bit], Boolean((mask >> bit) & 1));
      }
      orientationMaps.push(choice);
    }
  } else if (freeGroupKeys.length > 4) {
    orientationMaps.push(defaultRotationChoice);
    const allUnrotated = new Map(defaultRotationChoice);
    const allRotated = new Map(defaultRotationChoice);
    for (const key of freeGroupKeys) {
      allUnrotated.set(key, false);
      allRotated.set(key, true);
    }
    orientationMaps.push(allUnrotated, allRotated);
  } else {
    orientationMaps.push(defaultRotationChoice);
  }

  const directions: CutDirection[] = ['horizontal', 'vertical'];
  const strategies: PackingStrategy[] = ['homogeneous', 'mixed'];
  const candidates: InternalPackedCandidate[] = [];

  for (const choice of orientationMaps) {
    for (const direction of directions) {
      for (const strategy of strategies) {
        candidates.push(
          packDirectionalCandidate(
            slotRequests,
            choice,
            preset,
            printableWidthMm,
            printableHeightMm,
            gutterMm,
            direction,
            strategy
          )
        );
      }
    }
  }

  // Add mixed-orientation T-cut guillotine candidate (e.g. horizontal rows + rotated side/bottom strip)
  const tCutCandidate = packMixedOrientationTCutCandidate(
    slotRequests,
    preset,
    printableWidthMm,
    printableHeightMm,
    gutterMm
  );
  if (tCutCandidate) {
    candidates.push(tCutCandidate);
  }

  // Add true 2D recursive guillotine candidates with independent per-frame 0°/90° rotation
  const splitModes: Array<'shorter-axis' | 'longer-axis'> = ['shorter-axis', 'longer-axis'];
  const sortModes: Array<'area-desc' | 'maxside-desc'> = ['area-desc', 'maxside-desc'];
  for (const splitMode of splitModes) {
    for (const sortMode of sortModes) {
      candidates.push(
        packGuillotine2DCandidate(
          slotRequests,
          preset,
          printableWidthMm,
          printableHeightMm,
          gutterMm,
          splitMode,
          sortMode
        )
      );
    }
  }

  return candidates;
}

function layoutGeometrySignature(packed: PackedSheetResult): string {
  const parts = packed.frames
    .map(
      (f) =>
        `${f.jobId}@${Math.round(f.xMm)}:${Math.round(f.yMm)}:${Math.round(f.widthMm)}x${Math.round(f.heightMm)}`
    )
    .sort();
  return parts.join('|');
}

function mirrorPackedLayout(
  packed: PackedSheetResult,
  preset: SheetPreset,
  axis: 'x' | 'y'
): PackedSheetResult {
  const workLeft = preset.margins.left;
  const workTop = preset.margins.top;
  const workRight = preset.widthMm - preset.margins.right;
  const workBottom = preset.heightMm - preset.margins.bottom;

  const frames: PlacedFrame[] = packed.frames.map((f, idx) => {
    const xMm =
      axis === 'x'
        ? round1(workLeft + (workRight - (f.xMm + f.widthMm)))
        : f.xMm;
    const yMm =
      axis === 'y'
        ? round1(workTop + (workBottom - (f.yMm + f.heightMm)))
        : f.yMm;
    return {
      ...f,
      id: `frame-m${axis}-${idx + 1}`,
      indexOnForm: idx + 1,
      xMm,
      yMm,
    };
  });

  const cutLines: GuillotineCutLine[] = packed.cutLines.map((c, idx) => {
    if (axis === 'x') {
      if (c.orientation === 'vertical') {
        return {
          ...c,
          id: `cut-mx-${idx + 1}`,
          positionMm: round1(workLeft + (workRight - c.positionMm)),
        };
      }
      if (!c.isPrimaryShelfCut) {
        const s = round1(workLeft + (workRight - c.endMm));
        const e = round1(workLeft + (workRight - c.startMm));
        return { ...c, id: `cut-mx-${idx + 1}`, startMm: s, endMm: e };
      }
    } else {
      if (c.orientation === 'horizontal') {
        return {
          ...c,
          id: `cut-my-${idx + 1}`,
          positionMm: round1(workTop + (workBottom - c.positionMm)),
        };
      }
      if (!c.isPrimaryShelfCut) {
        const s = round1(workTop + (workBottom - c.endMm));
        const e = round1(workTop + (workBottom - c.startMm));
        return { ...c, id: `cut-my-${idx + 1}`, startMm: s, endMm: e };
      }
    }
    return { ...c, id: `cut-m${axis}-${idx + 1}` };
  });

  return {
    ...packed,
    frames,
    cutLines,
  };
}

export function packSlotsOnSheet(
  slotRequests: SlotRequest[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number,
  layoutPriority: number
): PackedSheetResult {
  const candidates = generatePackedCandidates(
    slotRequests,
    preset,
    printableWidthMm,
    printableHeightMm,
    gutterMm
  );
  return selectBestCandidate(candidates, layoutPriority);
}

export function packSlotsOnSheetVariants(
  slotRequests: SlotRequest[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number,
  layoutPriority: number
): PackedSheetResult[] {
  const candidates = generatePackedCandidates(
    slotRequests,
    preset,
    printableWidthMm,
    printableHeightMm,
    gutterMm
  );

  const maxPlaced = candidates.reduce(
    (max, c) => Math.max(max, c.result.totalPlaced),
    0
  );
  if (maxPlaced <= 0) return [];

  const fullCandidates = candidates.filter((c) => c.result.totalPlaced === maxPlaced);
  const best = selectBestCandidate(fullCandidates, layoutPriority);

  const unique: PackedSheetResult[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: PackedSheetResult) => {
    const sig = layoutGeometrySignature(item);
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(item);
    }
  };

  pushUnique(best);

  const sortedOthers = [...fullCandidates].sort((a, b) => {
    if (Math.abs(b.fillRatio - a.fillRatio) > 1e-4) return b.fillRatio - a.fillRatio;
    return a.cutComplexity - b.cutComplexity;
  });

  for (const c of sortedOthers) {
    pushUnique(c.result);
    if (unique.length >= 6) break;
  }

  // Also offer horizontal/vertical mirrored arrangements if unique variants are few
  if (unique.length < 3) {
    pushUnique(mirrorPackedLayout(best, preset, 'x'));
  }
  if (unique.length < 4) {
    pushUnique(mirrorPackedLayout(best, preset, 'y'));
  }

  return unique;
}
