import type { PrintJobItem, UnfittedJobWarning } from '../types/cutflow';

export interface GeometryOrientation {
  widthMm: number;
  heightMm: number;
  rotated: boolean;
}

export interface NormalizedJob {
  job: PrintJobItem;
  geometryKey: string;
  orientations: GeometryOrientation[];
}

export interface GeometryGroup {
  geometryKey: string;
  lockRotation: boolean;
  jobs: NormalizedJob[];
}

export interface NormalizationResult {
  validJobs: NormalizedJob[];
  groups: GeometryGroup[];
  unfittedJobs: UnfittedJobWarning[];
}

const GROUP_TOLERANCE_MM = 0.5;
const FIT_EPSILON_MM = 0.01;

function fitsRect(w: number, h: number, maxW: number, maxH: number): boolean {
  return w <= maxW + FIT_EPSILON_MM && h <= maxH + FIT_EPSILON_MM;
}

function calcGridCapacity(
  w: number,
  h: number,
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number
): number {
  if (!fitsRect(w, h, printableWidthMm, printableHeightMm)) return 0;
  const cols = Math.floor((printableWidthMm + gutterMm + FIT_EPSILON_MM) / (w + gutterMm));
  const rows = Math.floor((printableHeightMm + gutterMm + FIT_EPSILON_MM) / (h + gutterMm));
  return Math.max(0, cols) * Math.max(0, rows);
}

export function normalizeAndGroupJobs(
  queue: PrintJobItem[],
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm = 0
): NormalizationResult {
  const unfittedJobs: UnfittedJobWarning[] = [];

  interface ParsedCandidate {
    queueIndex: number;
    job: PrintJobItem;
    orientations: GeometryOrientation[];
  }

  const lockCandidates: ParsedCandidate[] = [];
  const freeCandidates: ParsedCandidate[] = [];

  for (let i = 0; i < queue.length; i += 1) {
    const job = queue[i];
    if (!job.enabled || job.quantity <= 0) {
      continue;
    }

    const w = job.trimWidthMm;
    const h = job.trimHeightMm;

    if (w <= 0 || h <= 0) {
      unfittedJobs.push({
        jobId: job.id,
        fileName: job.fileName,
        reason: `Некоректний розмір макета (${w}×${h} мм).`,
        reasonCode: 'invalid_dimensions',
        jobWidthMm: w,
        jobHeightMm: h,
        printableWidthMm,
        printableHeightMm,
      });
      continue;
    }

    const orientations: GeometryOrientation[] = [];
    if (fitsRect(w, h, printableWidthMm, printableHeightMm)) {
      orientations.push({ widthMm: w, heightMm: h, rotated: false });
    }

    const isSquare = Math.abs(w - h) <= 0.01;
    if (
      !job.lockRotation &&
      !isSquare &&
      fitsRect(h, w, printableWidthMm, printableHeightMm)
    ) {
      orientations.push({ widthMm: h, heightMm: w, rotated: true });
    }

    if (orientations.length === 0) {
      const fitsIfRotated =
        job.lockRotation && fitsRect(h, w, printableWidthMm, printableHeightMm);
      const reason = fitsIfRotated
        ? `Макет ${w}×${h} мм не вміщується у робоче поле ${printableWidthMm}×${printableHeightMm} мм (поворот 90° заборонено).`
        : `Макет ${w}×${h} мм перевищує робоче поле аркуша ${printableWidthMm}×${printableHeightMm} мм.`;

      unfittedJobs.push({
        jobId: job.id,
        fileName: job.fileName,
        reason,
        reasonCode: fitsIfRotated ? 'rotation_locked' : 'exceeds_sheet',
        jobWidthMm: w,
        jobHeightMm: h,
        printableWidthMm,
        printableHeightMm,
      });
      continue;
    }

    const candidate: ParsedCandidate = { queueIndex: i, job, orientations };
    if (job.lockRotation) {
      lockCandidates.push(candidate);
    } else {
      freeCandidates.push(candidate);
    }
  }

  interface InternalGroup {
    key: string;
    a: number;
    b: number;
    lockRotation: boolean;
    jobs: NormalizedJob[];
  }

  const groupRegistry: InternalGroup[] = [];
  const normalizedByQueueIndex = new Map<number, NormalizedJob>();

  // Pass 1: Establish all lockRotation groups first (strictly unrotated)
  for (const item of lockCandidates) {
    const w = item.job.trimWidthMm;
    const h = item.job.trimHeightMm;

    let matchedGroup = groupRegistry.find(
      (g) =>
        g.lockRotation &&
        Math.abs(g.a - w) <= GROUP_TOLERANCE_MM &&
        Math.abs(g.b - h) <= GROUP_TOLERANCE_MM
    );

    if (!matchedGroup) {
      const key = `lock:${w.toFixed(1)}x${h.toFixed(1)}`;
      matchedGroup = {
        key,
        a: w,
        b: h,
        lockRotation: true,
        jobs: [],
      };
      groupRegistry.push(matchedGroup);
    }

    const normalized: NormalizedJob = {
      job: item.job,
      geometryKey: matchedGroup.key,
      orientations: [item.orientations[0]],
    };

    matchedGroup.jobs.push(normalized);
    normalizedByQueueIndex.set(item.queueIndex, normalized);
  }

  // Pass 2: Process free-rotation jobs; merge into compatible lock group if efficiency >= solo best
  for (const item of freeCandidates) {
    const w = item.job.trimWidthMm;
    const h = item.job.trimHeightMm;

    const bestFreeSlots = item.orientations.reduce(
      (best, ori) =>
        Math.max(
          best,
          calcGridCapacity(
            ori.widthMm,
            ori.heightMm,
            printableWidthMm,
            printableHeightMm,
            gutterMm
          )
        ),
      0
    );

    let bestLockMerge: {
      group: InternalGroup;
      orientation: GeometryOrientation;
      slots: number;
    } | null = null;

    for (const group of groupRegistry) {
      if (!group.lockRotation) continue;

      const directMatch =
        Math.abs(group.a - w) <= GROUP_TOLERANCE_MM &&
        Math.abs(group.b - h) <= GROUP_TOLERANCE_MM;
      const swappedMatch =
        Math.abs(group.a - h) <= GROUP_TOLERANCE_MM &&
        Math.abs(group.b - w) <= GROUP_TOLERANCE_MM;

      const candidates: GeometryOrientation[] = [];
      if (directMatch && fitsRect(w, h, printableWidthMm, printableHeightMm)) {
        candidates.push({ widthMm: w, heightMm: h, rotated: false });
      }
      if (
        swappedMatch &&
        Math.abs(w - h) > 0.01 &&
        fitsRect(h, w, printableWidthMm, printableHeightMm)
      ) {
        candidates.push({ widthMm: h, heightMm: w, rotated: true });
      }

      for (const ori of candidates) {
        const slots = calcGridCapacity(
          ori.widthMm,
          ori.heightMm,
          printableWidthMm,
          printableHeightMm,
          gutterMm
        );
        if (slots >= bestFreeSlots && slots > 0) {
          if (!bestLockMerge || slots > bestLockMerge.slots) {
            bestLockMerge = { group, orientation: ori, slots };
          }
        }
      }
    }

    if (bestLockMerge) {
      const normalized: NormalizedJob = {
        job: item.job,
        geometryKey: bestLockMerge.group.key,
        orientations: [bestLockMerge.orientation],
      };
      bestLockMerge.group.jobs.push(normalized);
      normalizedByQueueIndex.set(item.queueIndex, normalized);
      continue;
    }

    // Standard free geometry group
    const a = Math.min(w, h);
    const b = Math.max(w, h);

    let matchedGroup = groupRegistry.find(
      (g) =>
        !g.lockRotation &&
        Math.abs(g.a - a) <= GROUP_TOLERANCE_MM &&
        Math.abs(g.b - b) <= GROUP_TOLERANCE_MM
    );

    if (!matchedGroup) {
      const key = `free:${a.toFixed(1)}x${b.toFixed(1)}`;
      matchedGroup = {
        key,
        a,
        b,
        lockRotation: false,
        jobs: [],
      };
      groupRegistry.push(matchedGroup);
    }

    const normalized: NormalizedJob = {
      job: item.job,
      geometryKey: matchedGroup.key,
      orientations: item.orientations,
    };

    matchedGroup.jobs.push(normalized);
    normalizedByQueueIndex.set(item.queueIndex, normalized);
  }

  const validJobs: NormalizedJob[] = [];
  for (let i = 0; i < queue.length; i += 1) {
    const nj = normalizedByQueueIndex.get(i);
    if (nj) validJobs.push(nj);
  }

  const groups: GeometryGroup[] = groupRegistry.map((g) => ({
    geometryKey: g.key,
    lockRotation: g.lockRotation,
    jobs: g.jobs,
  }));

  return {
    validJobs,
    groups,
    unfittedJobs,
  };
}
