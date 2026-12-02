import {
  getPrintableArea,
  type ImpositionResult,
  type ImpositionSettings,
  type PrintJobItem,
  type SheetPreset,
} from '../types/cutflow';
import {
  computeAverageUtilization,
  solveGangedForms,
  solveGangedFormsVariants,
} from './gangingSolver';
import { normalizeAndGroupJobs } from './geometryGroups';

export function runImposition(
  queue: PrintJobItem[],
  preset: SheetPreset,
  settings: ImpositionSettings
): ImpositionResult {
  const printable = getPrintableArea(preset);
  const printableWidthMm = Math.max(0, printable.widthMm);
  const printableHeightMm = Math.max(0, printable.heightMm);

  if (printableWidthMm <= 0 || printableHeightMm <= 0) {
    const enabledJobs = queue.filter((j) => j.enabled && j.quantity > 0);
    return {
      forms: [],
      totalForms: 0,
      totalPlates: 0,
      totalNetSheets: 0,
      averageUtilizationPercent: 0,
      averageWastePercent: 0,
      unfittedJobs: enabledJobs.map((j) => ({
        jobId: j.id,
        fileName: j.fileName,
        reason: `Некоректне робоче поле аркуша (${printableWidthMm}×${printableHeightMm} мм).`,
        reasonCode: 'invalid_printable',
        jobWidthMm: j.trimWidthMm,
        jobHeightMm: j.trimHeightMm,
        printableWidthMm,
        printableHeightMm,
      })),
      calculatedAt: Date.now(),
    };
  }

  const { validJobs, unfittedJobs } = normalizeAndGroupJobs(
    queue,
    printableWidthMm,
    printableHeightMm,
    settings.gutterMm
  );

  const forms = solveGangedForms(
    validJobs,
    preset,
    printableWidthMm,
    printableHeightMm,
    settings
  );

  const totalNetSheets = forms.reduce((sum, f) => sum + f.copies, 0);
  const totalPlates = forms.reduce((sum, f) => sum + f.plateCount, 0);
  const { averageUtilizationPercent, averageWastePercent } =
    computeAverageUtilization(forms);

  return {
    forms,
    totalForms: forms.length,
    totalPlates,
    totalNetSheets,
    averageUtilizationPercent,
    averageWastePercent,
    unfittedJobs,
    calculatedAt: Date.now(),
  };
}

export function runImpositionVariants(
  queue: PrintJobItem[],
  preset: SheetPreset,
  settings: ImpositionSettings
): ImpositionResult[] {
  const printable = getPrintableArea(preset);
  const printableWidthMm = Math.max(0, printable.widthMm);
  const printableHeightMm = Math.max(0, printable.heightMm);

  if (printableWidthMm <= 0 || printableHeightMm <= 0) {
    return [runImposition(queue, preset, settings)];
  }

  const { validJobs, unfittedJobs } = normalizeAndGroupJobs(
    queue,
    printableWidthMm,
    printableHeightMm,
    settings.gutterMm
  );

  const formPlans = solveGangedFormsVariants(
    validJobs,
    preset,
    printableWidthMm,
    printableHeightMm,
    settings
  );

  if (formPlans.length === 0) {
    return [runImposition(queue, preset, settings)];
  }

  const now = Date.now();
  return formPlans.map((forms) => {
    const totalNetSheets = forms.reduce((sum, f) => sum + f.copies, 0);
    const totalPlates = forms.reduce((sum, f) => sum + f.plateCount, 0);
    const { averageUtilizationPercent, averageWastePercent } =
      computeAverageUtilization(forms);
    return {
      forms,
      totalForms: forms.length,
      totalPlates,
      totalNetSheets,
      averageUtilizationPercent,
      averageWastePercent,
      unfittedJobs,
      calculatedAt: now,
    };
  });
}
