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
    const cols =
      ori.widthMm <= printableWidthMm + EPS
        ? Math.floor((printableWidthMm + gutterMm + EPS) / (ori.widthMm + gutterMm))
        : 0;
    const rows =
      ori.heightMm <= printableHeightMm + EPS
        ? Math.floor((printableHeightMm + gutterMm + EPS) / (ori.heightMm + gutterMm))
        : 0;
    const slots = cols * rows;

    if (slots > best.maxSlots) {
      best = {
        maxSlots: slots,
        cols,
        rows,
        orientation: ori,
      };
    }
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

function selectBestCandidate(
  candidates: InternalPackedCandidate[],
  layoutPriority: number
): PackedSheetResult {
  const nonEmpty = candidates.filter((c) => c.result.totalPlaced > 0);
  if (nonEmpty.length === 0) {
    return candidates[0].result;
  }

  const w = Math.max(0, Math.min(100, layoutPriority)) / 100;

  if (w === 0) {
    // At priority = 0 ("Макс. щільність"): strictly prefer maximum fill/placed count
    let best = nonEmpty[0];
    for (let i = 1; i < nonEmpty.length; i += 1) {
      const c = nonEmpty[i];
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
  for (const c of nonEmpty) {
    if (c.cutComplexity < minCuts) minCuts = c.cutComplexity;
    if (c.cutComplexity > maxCuts) maxCuts = c.cutComplexity;
  }

  let best = nonEmpty[0];
  let bestScore = -Infinity;

  for (const c of nonEmpty) {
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

export function packSlotsOnSheet(
  slotRequests: SlotRequest[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number,
  layoutPriority: number
): PackedSheetResult {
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

  return selectBestCandidate(candidates, layoutPriority);
}
