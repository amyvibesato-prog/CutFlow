import {
  getPrintableArea,
  type FormJobBreakdown,
  type ImpositionForm,
  type ImpositionResult,
  type ImpositionSettings,
  type PlacedFrame,
  type PrintJobItem,
  type SheetPreset,
} from '../types/cutflow';
import { normalizeAndGroupJobs } from '../engine/geometryGroups';
import {
  packSlotsOnSheetVariants,
  type SlotRequest,
} from '../engine/guillotinePacker';
import { normalizeColorChannels } from './colorChannels';

const SIZE_TOLERANCE_MM = 0.5;

export interface SlotFitCheck {
  fits: boolean;
  rotated: boolean;
}

export function checkJobFitsSlot(
  slot: Pick<PlacedFrame, 'widthMm' | 'heightMm'>,
  job: Pick<PrintJobItem, 'trimWidthMm' | 'trimHeightMm' | 'lockRotation'>,
  toleranceMm: number = SIZE_TOLERANCE_MM
): SlotFitCheck {
  const directMatch =
    Math.abs(job.trimWidthMm - slot.widthMm) <= toleranceMm &&
    Math.abs(job.trimHeightMm - slot.heightMm) <= toleranceMm;
  if (directMatch) {
    return { fits: true, rotated: false };
  }

  if (!job.lockRotation) {
    const rotatedMatch =
      Math.abs(job.trimHeightMm - slot.widthMm) <= toleranceMm &&
      Math.abs(job.trimWidthMm - slot.heightMm) <= toleranceMm;
    if (rotatedMatch) {
      return { fits: true, rotated: true };
    }
  }

  return { fits: false, rotated: false };
}

export function canSwapFrames(
  frameA: PlacedFrame,
  frameB: PlacedFrame,
  jobsById: Map<string, PrintJobItem>
): boolean {
  if (frameA.id === frameB.id) return false;
  const jobA = jobsById.get(frameA.jobId);
  const jobB = jobsById.get(frameB.jobId);

  const specA = jobA ?? {
    trimWidthMm: frameA.trimWidthMm,
    trimHeightMm: frameA.trimHeightMm,
    lockRotation: false,
  };
  const specB = jobB ?? {
    trimWidthMm: frameB.trimWidthMm,
    trimHeightMm: frameB.trimHeightMm,
    lockRotation: false,
  };

  return (
    checkJobFitsSlot(frameA, specB).fits &&
    checkJobFitsSlot(frameB, specA).fits
  );
}

export function getCompatibleJobsForSlot(
  slot: PlacedFrame,
  queue: PrintJobItem[]
): PrintJobItem[] {
  return queue.filter(
    (job) => job.id !== slot.jobId && checkJobFitsSlot(slot, job).fits
  );
}

function recalculateResultWithUpdatedForm(
  result: ImpositionResult,
  formIndex: number,
  nextFrames: PlacedFrame[],
  preset: SheetPreset,
  jobsById: Map<string, PrintJobItem>,
  settings: ImpositionSettings
): ImpositionResult {
  const targetForm = result.forms[formIndex];
  if (!targetForm) return result;

  const reindexedFrames: PlacedFrame[] = nextFrames.map((f, idx) => ({
    ...f,
    indexOnForm: idx + 1,
  }));

  const printable = getPrintableArea(preset);
  const printableAreaMm2 = Math.max(1, printable.widthMm * printable.heightMm);
  const usedAreaMm2 = reindexedFrames.reduce(
    (sum, f) => sum + f.widthMm * f.heightMm,
    0
  );
  const utilizationPercent = Math.min(
    100,
    Math.round((usedAreaMm2 / printableAreaMm2) * 1000) / 10
  );
  const wastePercent = Math.max(
    0,
    Math.round((100 - utilizationPercent) * 10) / 10
  );

  const breakdownMap = new Map<string, FormJobBreakdown>();
  const channelSets: string[][] = [];
  for (const frame of reindexedFrames) {
    const existing = breakdownMap.get(frame.jobId);
    if (existing) {
      existing.slotsOnForm += 1;
      existing.totalProduced = existing.slotsOnForm * targetForm.copies;
    } else {
      breakdownMap.set(frame.jobId, {
        jobId: frame.jobId,
        fileName: frame.fileName,
        colorTag: frame.colorTag,
        slotsOnForm: 1,
        totalProduced: targetForm.copies,
      });
    }
    const job = jobsById.get(frame.jobId);
    if (job?.colorChannels?.length) {
      channelSets.push(job.colorChannels);
    }
  }

  const colorChannels =
    channelSets.length > 0
      ? normalizeColorChannels(channelSets.flat())
      : targetForm.colorChannels;
  const plateCount = settings.considerColorChannels
    ? Math.max(1, colorChannels.length)
    : 1;

  const updatedForm: ImpositionForm = {
    ...targetForm,
    frames: reindexedFrames,
    utilizationPercent,
    wastePercent,
    breakdown: Array.from(breakdownMap.values()),
    colorChannels,
    plateCount,
  };

  const nextForms = result.forms.map((f, idx) =>
    idx === formIndex ? updatedForm : f
  );

  const totalNetSheets = nextForms.reduce((sum, f) => sum + f.copies, 0);
  const weightedUtil =
    totalNetSheets > 0
      ? nextForms.reduce((sum, f) => sum + f.utilizationPercent * f.copies, 0) /
        totalNetSheets
      : 0;
  const averageUtilizationPercent = Math.round(weightedUtil * 10) / 10;
  const averageWastePercent = Math.max(
    0,
    Math.round((100 - averageUtilizationPercent) * 10) / 10
  );
  const totalPlates = nextForms.reduce((sum, f) => sum + f.plateCount, 0);

  return {
    ...result,
    forms: nextForms,
    totalForms: nextForms.length,
    totalNetSheets,
    totalPlates,
    averageUtilizationPercent,
    averageWastePercent,
  };
}

export function swapFramesOnForm(
  result: ImpositionResult,
  formIndex: number,
  frameIdA: string,
  frameIdB: string,
  preset: SheetPreset,
  jobsById: Map<string, PrintJobItem>,
  settings: ImpositionSettings
): ImpositionResult {
  const form = result.forms[formIndex];
  if (!form) return result;
  const frameA = form.frames.find((f) => f.id === frameIdA);
  const frameB = form.frames.find((f) => f.id === frameIdB);
  if (!frameA || !frameB || !canSwapFrames(frameA, frameB, jobsById)) {
    return result;
  }

  const jobA = jobsById.get(frameA.jobId);
  const jobB = jobsById.get(frameB.jobId);
  const fitBInA = checkJobFitsSlot(
    frameA,
    jobB ?? {
      trimWidthMm: frameB.trimWidthMm,
      trimHeightMm: frameB.trimHeightMm,
      lockRotation: false,
    }
  );
  const fitAInB = checkJobFitsSlot(
    frameB,
    jobA ?? {
      trimWidthMm: frameA.trimWidthMm,
      trimHeightMm: frameA.trimHeightMm,
      lockRotation: false,
    }
  );

  const nextFrames = form.frames.map((f) => {
    if (f.id === frameIdA) {
      return {
        ...f,
        jobId: frameB.jobId,
        fileName: frameB.fileName,
        trimWidthMm: frameB.trimWidthMm,
        trimHeightMm: frameB.trimHeightMm,
        bleedMm: frameB.bleedMm,
        rotated: fitBInA.rotated,
        colorTag: frameB.colorTag,
      };
    }
    if (f.id === frameIdB) {
      return {
        ...f,
        jobId: frameA.jobId,
        fileName: frameA.fileName,
        trimWidthMm: frameA.trimWidthMm,
        trimHeightMm: frameA.trimHeightMm,
        bleedMm: frameA.bleedMm,
        rotated: fitAInB.rotated,
        colorTag: frameA.colorTag,
      };
    }
    return f;
  });

  return recalculateResultWithUpdatedForm(
    result,
    formIndex,
    nextFrames,
    preset,
    jobsById,
    settings
  );
}

export function replaceFrameJobOnForm(
  result: ImpositionResult,
  formIndex: number,
  frameId: string,
  targetJob: PrintJobItem,
  preset: SheetPreset,
  jobsById: Map<string, PrintJobItem>,
  settings: ImpositionSettings
): ImpositionResult {
  const form = result.forms[formIndex];
  if (!form) return result;
  const frame = form.frames.find((f) => f.id === frameId);
  if (!frame) return result;

  const fit = checkJobFitsSlot(frame, targetJob);
  if (!fit.fits) return result;

  const nextFrames = form.frames.map((f) =>
    f.id === frameId
      ? {
          ...f,
          jobId: targetJob.id,
          fileName: targetJob.fileName,
          trimWidthMm: targetJob.trimWidthMm,
          trimHeightMm: targetJob.trimHeightMm,
          bleedMm: targetJob.bleedMm,
          rotated: fit.rotated,
          colorTag: targetJob.colorTag,
        }
      : f
  );

  return recalculateResultWithUpdatedForm(
    result,
    formIndex,
    nextFrames,
    preset,
    jobsById,
    settings
  );
}

export function removeFrameFromForm(
  result: ImpositionResult,
  formIndex: number,
  frameId: string,
  preset: SheetPreset,
  jobsById: Map<string, PrintJobItem>,
  settings: ImpositionSettings
): ImpositionResult {
  const form = result.forms[formIndex];
  if (!form || form.frames.length <= 1) return result;

  const nextFrames = form.frames.filter((f) => f.id !== frameId);
  if (nextFrames.length === form.frames.length) return result;

  return recalculateResultWithUpdatedForm(
    result,
    formIndex,
    nextFrames,
    preset,
    jobsById,
    settings
  );
}

export function cycleFormLayoutVariant(
  result: ImpositionResult,
  formIndex: number,
  preset: SheetPreset,
  queue: PrintJobItem[],
  jobsById: Map<string, PrintJobItem>,
  settings: ImpositionSettings
): {
  result: ImpositionResult;
  variantIndex: number;
  totalVariants: number;
  changed: boolean;
} {
  const form = result.forms[formIndex];
  if (!form || form.frames.length === 0) {
    return { result, variantIndex: 0, totalVariants: 1, changed: false };
  }

  const printable = getPrintableArea(preset);
  if (printable.widthMm <= 0 || printable.heightMm <= 0) {
    return { result, variantIndex: 0, totalVariants: 1, changed: false };
  }

  const countByJob = new Map<string, number>();
  for (const f of form.frames) {
    countByJob.set(f.jobId, (countByJob.get(f.jobId) ?? 0) + 1);
  }

  const formJobs: PrintJobItem[] = [];
  for (const jobId of countByJob.keys()) {
    const existing = jobsById.get(jobId) ?? queue.find((q) => q.id === jobId);
    if (existing) {
      formJobs.push({ ...existing, enabled: true, quantity: Math.max(1, existing.quantity) });
    }
  }
  if (formJobs.length === 0) {
    return { result, variantIndex: 0, totalVariants: 1, changed: false };
  }

  const { validJobs } = normalizeAndGroupJobs(
    formJobs,
    printable.widthMm,
    printable.heightMm,
    settings.gutterMm
  );

  const slotRequests: SlotRequest[] = [];
  for (const nj of validJobs) {
    const cnt = countByJob.get(nj.job.id) ?? 0;
    if (cnt > 0) {
      slotRequests.push({ normalizedJob: nj, count: cnt });
    }
  }
  if (slotRequests.length === 0) {
    return { result, variantIndex: 0, totalVariants: 1, changed: false };
  }

  const variants = packSlotsOnSheetVariants(
    slotRequests,
    preset,
    printable.widthMm,
    printable.heightMm,
    settings.gutterMm,
    settings.priority
  );

  if (variants.length <= 1) {
    return { result, variantIndex: 0, totalVariants: Math.max(1, variants.length), changed: false };
  }

  const sigOf = (frames: PlacedFrame[]) =>
    frames
      .map(
        (f) =>
          `${f.jobId}@${Math.round(f.xMm)}:${Math.round(f.yMm)}:${Math.round(f.widthMm)}x${Math.round(f.heightMm)}`
      )
      .sort()
      .join('|');

  const currentSig = sigOf(form.frames);
  let currentIdx = variants.findIndex((v) => sigOf(v.frames) === currentSig);
  if (currentIdx < 0) currentIdx = 0;

  const nextIdx = (currentIdx + 1) % variants.length;
  const chosen = variants[nextIdx];

  const updatedForm: ImpositionForm = {
    ...form,
    frames: chosen.frames.map((f, idx) => ({
      ...f,
      id: `form-${form.formNumber}-v${nextIdx}-f${idx + 1}`,
      indexOnForm: idx + 1,
    })),
    cutLines: chosen.cutLines,
    utilizationPercent: chosen.utilizationPercent,
    wastePercent: chosen.wastePercent,
  };

  const nextForms = result.forms.map((f, idx) =>
    idx === formIndex ? updatedForm : f
  );

  const totalNetSheets = nextForms.reduce((sum, f) => sum + f.copies, 0);
  const weightedUtil =
    totalNetSheets > 0
      ? nextForms.reduce((sum, f) => sum + f.utilizationPercent * f.copies, 0) /
        totalNetSheets
      : 0;
  const averageUtilizationPercent = Math.round(weightedUtil * 10) / 10;
  const averageWastePercent = Math.max(
    0,
    Math.round((100 - averageUtilizationPercent) * 10) / 10
  );

  return {
    result: {
      ...result,
      forms: nextForms,
      averageUtilizationPercent,
      averageWastePercent,
    },
    variantIndex: nextIdx,
    totalVariants: variants.length,
    changed: true,
  };
}

export function cycleAllFormsLayoutVariants(
  result: ImpositionResult,
  preset: SheetPreset,
  queue: PrintJobItem[],
  jobsById: Map<string, PrintJobItem>,
  settings: ImpositionSettings
): {
  result: ImpositionResult;
  changedFormsCount: number;
} {
  let current = result;
  let changedFormsCount = 0;

  for (let idx = 0; idx < current.forms.length; idx += 1) {
    const step = cycleFormLayoutVariant(
      current,
      idx,
      preset,
      queue,
      jobsById,
      settings
    );
    if (step.changed) {
      current = step.result;
      changedFormsCount += 1;
    }
  }

  return { result: current, changedFormsCount };
}
