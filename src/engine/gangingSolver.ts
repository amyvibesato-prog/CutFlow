import type {
  FormJobBreakdown,
  ImpositionForm,
  ImpositionSettings,
  SheetPreset,
} from '../types/cutflow';
import {
  colorChannelsSignature,
  normalizeColorChannels,
} from '../utils/colorChannels';
import type { NormalizedJob } from './geometryGroups';
import {
  calculateMaxCapacityOnSheet,
  packSlotsOnSheet,
  type PackedSheetResult,
  type SlotRequest,
} from './guillotinePacker';

interface JobRunState {
  normalizedJob: NormalizedJob;
  maxCap: number;
  areaMm2: number;
  remainingQty: number;
  channels: string[];
  colorSig: string;
}

interface EconomicParams {
  economyFactor: number; // 0..1
  formSetupPenalty: number;
  plateUnitPenalty: number;
  considerColorChannels: boolean;
  maxOverrunRatio: number;
  overrunWeight: number;
  makeReadySheets: number;
  minSheetsPerForm: number;
  printableAreaMm2: number;
  layoutPriority: number;
}

interface EvaluatedFormCandidate {
  packed: PackedSheetResult;
  copies: number;
  isGangRemainder: boolean;
  isOverrunAcceptable: boolean;
  usefulSheets: number;
  overrunSheetEquivalent: number;
  effectiveSheetCost: number;
  plateCount: number;
  score: number;
}

const MAX_FORMS = 50;
const TINY_JOB_OVERRUN_THRESHOLD = 25;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function deriveEconomicParams(
  settings: ImpositionSettings,
  printableAreaMm2: number
): EconomicParams {
  const e = clamp01((settings.formEconomyPriority ?? 50) / 100);
  const mr = Math.max(0, settings.makereadySheets);

  let formSetupPenalty: number;
  let maxOverrunRatio: number;
  let overrunWeight: number;

  if (e <= 0.5) {
    const t = e / 0.5;
    formSetupPenalty = mr * (0.5 + 1.5 * t) + (3 + 15 * t);
    maxOverrunRatio = 0.08 + 0.2 * t;
    overrunWeight = 2.2 - 1.55 * t;
  } else {
    const t = (e - 0.5) / 0.5;
    formSetupPenalty = mr * (2.0 + 6.0 * t) + (18 + 92 * t);
    maxOverrunRatio = 0.28 + 1.22 * t;
    overrunWeight = 0.65 - 0.57 * t;
  }

  // Apply explicit user-configured overrun tolerance (maxOverrunPercent)
  if (typeof settings.maxOverrunPercent === 'number' && Number.isFinite(settings.maxOverrunPercent)) {
    const userRatio = Math.max(0, Math.min(5, settings.maxOverrunPercent / 100));
    maxOverrunRatio = userRatio;
    // Higher explicit tolerance reduces overrun penalty so the solver actively merges forms
    const tolScale = Math.min(1, userRatio / 1.0);
    overrunWeight = Math.max(0.05, overrunWeight * (1 - 0.72 * tolScale));
    if (userRatio >= 0.3) {
      formSetupPenalty = Math.max(formSetupPenalty, mr * 3 + 28 + userRatio * 40);
    }
  }

  const considerColorChannels = Boolean(settings.considerColorChannels);
  const plateUnitPenalty = formSetupPenalty / 2.5;

  return {
    economyFactor: e,
    formSetupPenalty,
    plateUnitPenalty,
    considerColorChannels,
    maxOverrunRatio,
    overrunWeight,
    makeReadySheets: mr,
    minSheetsPerForm: Math.max(0, Math.round(settings.minSheetsPerForm ?? 0)),
    printableAreaMm2,
    layoutPriority: settings.priority,
  };
}

function computeFormColorChannels(
  packed: PackedSheetResult,
  jobLookup: Map<string, NormalizedJob>
): string[] {
  const rawChannels: string[] = [];
  for (const [jobId, slots] of packed.placedCountsByJobId.entries()) {
    if (slots <= 0) continue;
    const nj = jobLookup.get(jobId);
    if (!nj) continue;
    const jobChannels = normalizeColorChannels(nj.job.colorChannels);
    for (const ch of jobChannels) {
      rawChannels.push(ch);
    }
  }
  return normalizeColorChannels(rawChannels);
}

function buildImpositionForm(
  formNumber: number,
  copies: number,
  packed: PackedSheetResult,
  jobLookup: Map<string, NormalizedJob>,
  isGangRemainder: boolean,
  considerColorChannels: boolean
): ImpositionForm {
  const breakdown: FormJobBreakdown[] = [];
  for (const [jobId, slotsOnForm] of packed.placedCountsByJobId.entries()) {
    const nj = jobLookup.get(jobId);
    if (!nj || slotsOnForm <= 0) continue;
    breakdown.push({
      jobId,
      fileName: nj.job.fileName,
      colorTag: nj.job.colorTag,
      slotsOnForm,
      totalProduced: slotsOnForm * copies,
    });
  }

  breakdown.sort((a, b) => {
    if (b.slotsOnForm !== a.slotsOnForm) return b.slotsOnForm - a.slotsOnForm;
    return a.fileName.localeCompare(b.fileName);
  });

  const colorChannels = computeFormColorChannels(packed, jobLookup);
  const plateCount = considerColorChannels ? colorChannels.length : 1;

  return {
    id: `form-${formNumber}`,
    formNumber,
    name: `Форма ${formNumber}`,
    copies,
    frames: packed.frames,
    cutLines: packed.cutLines,
    utilizationPercent: packed.utilizationPercent,
    wastePercent: packed.wastePercent,
    breakdown,
    colorChannels,
    plateCount,
    isGangRemainder: isGangRemainder || undefined,
  };
}

function allocateSlotsProportionally(
  items: JobRunState[],
  totalSlots: number
): Map<string, number> {
  const result = new Map<string, number>();
  if (items.length === 0 || totalSlots <= 0) return result;

  const totalWeight = items.reduce((sum, s) => sum + s.remainingQty, 0);
  if (totalWeight <= 0) return result;

  const quotas = items.map((item) => {
    const exact = (item.remainingQty / totalWeight) * totalSlots;
    const base = Math.floor(exact);
    return {
      item,
      base,
      remainder: exact - base,
    };
  });

  let used = quotas.reduce((sum, q) => sum + q.base, 0);
  quotas.sort((a, b) => b.remainder - a.remainder);

  for (const q of quotas) {
    let slots = q.base;
    if (used < totalSlots) {
      slots += 1;
      used += 1;
    }
    if (slots > 0) {
      result.set(q.item.normalizedJob.job.id, slots);
    }
  }

  return result;
}

function evaluateCandidateForm(
  packed: PackedSheetResult,
  rawCopies: number,
  activeStates: JobRunState[],
  econ: EconomicParams,
  existingFormCount: number
): EvaluatedFormCandidate {
  const copies = Math.max(1, rawCopies);
  let usefulAreaMm2 = 0;
  let overrunAreaMm2 = 0;
  let totalUsedSheetAreaMm2 = 0;

  const placedJobs = activeStates.filter(
    (s) => (packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0) > 0
  );

  const allActiveCleared = activeStates.every((s) => {
    const placed = packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0;
    return placed * copies >= s.remainingQty;
  });

  const unionRaw: string[] = [];
  for (const s of placedJobs) {
    const placed = packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0;
    totalUsedSheetAreaMm2 += placed * s.areaMm2;
    for (const ch of s.channels) unionRaw.push(ch);
  }
  const formChannels = normalizeColorChannels(unionRaw);
  const plateCount = econ.considerColorChannels ? formChannels.length : 1;

  const isSingleJobForm = placedJobs.length <= 1;
  const isFinalRemainder = placedJobs.length > 1 && allActiveCleared;

  let isOverrunAcceptable = true;
  let residualTailPenalty = 0;
  let extraInkMixPenalty = 0;

  for (const s of placedJobs) {
    const placed = packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0;
    const produced = placed * copies;
    const usefulQty = Math.min(s.remainingQty, produced);
    const overrunQty = Math.max(0, produced - s.remainingQty);
    const leftoverQty = Math.max(0, s.remainingQty - produced);

    usefulAreaMm2 += usefulQty * s.areaMm2;
    overrunAreaMm2 += overrunQty * s.areaMm2;

    if (econ.considerColorChannels) {
      const extraPlatesForJob = Math.max(0, plateCount - s.channels.length);
      if (extraPlatesForJob > 0 && totalUsedSheetAreaMm2 > 0) {
        const share = (placed * s.areaMm2) / totalUsedSheetAreaMm2;
        extraInkMixPenalty += extraPlatesForJob * econ.plateUnitPenalty * 0.35 * share;
      }
    }

    if (
      !isSingleJobForm &&
      leftoverQty > 0 &&
      leftoverQty <= s.maxCap * 1.5 &&
      econ.formSetupPenalty > 0
    ) {
      const tailFactor = Math.max(0.2, 1 - leftoverQty / (s.maxCap * 2));
      residualTailPenalty += econ.formSetupPenalty * 0.35 * tailFactor;
    }

    if (!isSingleJobForm && !(copies === 1 && allActiveCleared) && overrunQty > 0) {
      const overrunRatio = s.remainingQty > 0 ? overrunQty / s.remainingQty : 1;
      const isTinyJob = s.remainingQty <= TINY_JOB_OVERRUN_THRESHOLD;
      const effectiveCap = isFinalRemainder
        ? Math.max(econ.maxOverrunRatio, 0.25)
        : econ.maxOverrunRatio;

      if (!isTinyJob && overrunRatio > effectiveCap) {
        isOverrunAcceptable = false;
      }
    }
  }

  const usefulSheets = usefulAreaMm2 / econ.printableAreaMm2;
  const overrunSheetEquivalent = overrunAreaMm2 / econ.printableAreaMm2;
  const effectiveSheetCost = copies + econ.makeReadySheets + overrunSheetEquivalent;

  const setupCost = econ.considerColorChannels
    ? plateCount * econ.plateUnitPenalty + extraInkMixPenalty
    : econ.formSetupPenalty;

  const w = clamp01(econ.layoutPriority / 100);
  const cutsPerFrame =
    packed.totalPlaced > 0 ? packed.cutLines.length / packed.totalPlaced : 0;

  const belowMinSheetsPenalty =
    econ.minSheetsPerForm > 0 && copies < econ.minSheetsPerForm
      ? (econ.minSheetsPerForm - copies) * 2.5 + Math.max(25, econ.formSetupPenalty * 1.5)
      : 0;

  const costPerUseful =
    (copies +
      setupCost +
      overrunSheetEquivalent * econ.overrunWeight +
      residualTailPenalty +
      belowMinSheetsPenalty) /
    Math.max(0.05, usefulSheets);

  const cutComplexityPenalty = w * 0.004 * cutsPerFrame;
  const score = costPerUseful + cutComplexityPenalty;

  const isGangRemainder =
    placedJobs.length > 1 &&
    existingFormCount > 0 &&
    placedJobs.every((s) => {
      const placed = packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 1;
      return s.remainingQty <= placed * copies;
    });

  return {
    packed,
    copies,
    isGangRemainder,
    isOverrunAcceptable,
    usefulSheets,
    overrunSheetEquivalent,
    effectiveSheetCost,
    plateCount,
    score,
  };
}

function pickBestCopiesForPacked(
  packed: PackedSheetResult,
  activeStates: JobRunState[],
  econ: EconomicParams,
  existingFormCount: number,
  forceExactFinishAll = false
): EvaluatedFormCandidate | null {
  const placedJobs = activeStates.filter(
    (s) => (packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0) > 0
  );
  if (placedJobs.length === 0) return null;

  if (placedJobs.length === 1) {
    const solo = placedJobs[0];
    const placed = packed.placedCountsByJobId.get(solo.normalizedJob.job.id) ?? 1;
    const exactCopies = Math.max(1, Math.ceil(solo.remainingQty / placed));
    return evaluateCandidateForm(
      packed,
      exactCopies,
      activeStates,
      econ,
      existingFormCount
    );
  }

  const copySet = new Set<number>();
  const exactNeeds: number[] = [];
  const cappedRuns: number[] = [];

  for (const s of placedJobs) {
    const placed = packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 1;
    const exact = Math.max(1, Math.ceil(s.remainingQty / placed));
    exactNeeds.push(exact);
    copySet.add(exact);

    const capped =
      s.remainingQty <= TINY_JOB_OVERRUN_THRESHOLD
        ? exact
        : Math.max(
            1,
            Math.floor((s.remainingQty * (1 + econ.maxOverrunRatio)) / placed)
          );
    cappedRuns.push(capped);
    copySet.add(capped);
  }

  const maxNeed = Math.max(...exactNeeds);
  if (forceExactFinishAll) {
    return evaluateCandidateForm(
      packed,
      maxNeed,
      activeStates,
      econ,
      existingFormCount
    );
  }

  const minNeed = Math.min(...exactNeeds);
  copySet.add(minNeed);
  const minCap = Math.min(...cappedRuns);
  if (minCap >= 1) copySet.add(minCap);

  const evaluated: EvaluatedFormCandidate[] = [];
  for (const copies of copySet) {
    if (copies <= 0) continue;
    evaluated.push(
      evaluateCandidateForm(
        packed,
        copies,
        activeStates,
        econ,
        existingFormCount
      )
    );
  }

  const acceptable = evaluated.filter((e) => e.isOverrunAcceptable);
  const pool = acceptable.length > 0 ? acceptable : evaluated;

  pool.sort((a, b) => a.score - b.score);
  return pool[0] ?? null;
}

function requestSignature(requests: SlotRequest[]): string {
  return [...requests]
    .filter((r) => r.count > 0)
    .sort((a, b) => a.normalizedJob.job.id.localeCompare(b.normalizedJob.job.id))
    .map((r) => `${r.normalizedJob.job.id}:${r.count}`)
    .join('|');
}

function trySingleSheetRemainder(
  active: JobRunState[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings,
  printableAreaMm2: number,
  jobLookup: Map<string, NormalizedJob>,
  formNumber: number,
  considerColorChannels: boolean
): ImpositionForm | null {
  const totalRemainingArea = active.reduce(
    (sum, s) => sum + s.remainingQty * s.areaMm2,
    0
  );
  const totalRemainingCount = active.reduce((sum, s) => sum + s.remainingQty, 0);
  if (totalRemainingArea > printableAreaMm2 || totalRemainingCount > 120) {
    return null;
  }

  const exactRequests: SlotRequest[] = active.map((s) => ({
    normalizedJob: s.normalizedJob,
    count: s.remainingQty,
  }));
  const packedExact = packSlotsOnSheet(
    exactRequests,
    preset,
    printableWidthMm,
    printableHeightMm,
    settings.gutterMm,
    settings.priority
  );

  if (packedExact.totalPlaced !== totalRemainingCount) {
    return null;
  }

  return buildImpositionForm(
    formNumber,
    1,
    packedExact,
    jobLookup,
    active.length > 1,
    considerColorChannels
  );
}

function cloneInitialStates(
  validJobs: NormalizedJob[],
  printableWidthMm: number,
  printableHeightMm: number,
  gutterMm: number
): { states: JobRunState[]; jobLookup: Map<string, NormalizedJob> } {
  const jobLookup = new Map<string, NormalizedJob>();
  const states: JobRunState[] = [];

  for (const nj of validJobs) {
    const cap = calculateMaxCapacityOnSheet(
      nj,
      printableWidthMm,
      printableHeightMm,
      gutterMm
    );
    if (cap.maxSlots <= 0) continue;
    const channels = normalizeColorChannels(nj.job.colorChannels);
    jobLookup.set(nj.job.id, nj);
    states.push({
      normalizedJob: nj,
      maxCap: cap.maxSlots,
      areaMm2: nj.job.trimWidthMm * nj.job.trimHeightMm,
      remainingQty: nj.job.quantity,
      channels,
      colorSig: colorChannelsSignature(channels),
    });
  }

  return { states, jobLookup };
}

function greedyFillCohort(
  cohort: JobRunState[],
  initialRequests: SlotRequest[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings,
  requireAllPresent: boolean
): PackedSheetResult {
  let candidatePacked = packSlotsOnSheet(
    initialRequests,
    preset,
    printableWidthMm,
    printableHeightMm,
    settings.gutterMm,
    settings.priority
  );

  if (candidatePacked.utilizationPercent >= 95) {
    return candidatePacked;
  }

  const workingCounts = new Map<string, number>();
  for (const req of initialRequests) {
    workingCounts.set(
      req.normalizedJob.job.id,
      candidatePacked.placedCountsByJobId.get(req.normalizedJob.job.id) ?? 0
    );
  }

  let improved = true;
  while (improved) {
    improved = false;
    const sortedCohort = [...cohort].sort((a, b) => {
      const pa = Math.max(1, workingCounts.get(a.normalizedJob.job.id) ?? 0);
      const pb = Math.max(1, workingCounts.get(b.normalizedJob.job.id) ?? 0);
      return b.remainingQty / pb - a.remainingQty / pa;
    });

    for (const candidateJob of sortedCohort) {
      const jobId = candidateJob.normalizedJob.job.id;
      const currentCount = workingCounts.get(jobId) ?? 0;
      if (currentCount >= candidateJob.maxCap) continue;

      const trialRequests: SlotRequest[] = cohort.map((s) => ({
        normalizedJob: s.normalizedJob,
        count:
          s.normalizedJob.job.id === jobId
            ? currentCount + 1
            : workingCounts.get(s.normalizedJob.job.id) ?? 0,
      }));

      const trialPacked = packSlotsOnSheet(
        trialRequests,
        preset,
        printableWidthMm,
        printableHeightMm,
        settings.gutterMm,
        settings.priority
      );

      const trialJobPlaced = trialPacked.placedCountsByJobId.get(jobId) ?? 0;
      const allPreserved = cohort.every((s) => {
        const prev = workingCounts.get(s.normalizedJob.job.id) ?? 0;
        const next = trialPacked.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0;
        return requireAllPresent ? next >= Math.max(1, prev) : next >= prev;
      });

      if (trialJobPlaced > currentCount && allPreserved) {
        workingCounts.set(jobId, trialJobPlaced);
        candidatePacked = trialPacked;
        improved = true;
        break;
      }
    }
  }

  return candidatePacked;
}

/**
 * Strategy A: Cost-aware balanced iterative solver parameterized by economic & color settings
 */
function runStrategyBalanced(
  validJobs: NormalizedJob[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings,
  econ: EconomicParams
): ImpositionForm[] {
  const { states, jobLookup } = cloneInitialStates(
    validJobs,
    printableWidthMm,
    printableHeightMm,
    settings.gutterMm
  );
  const forms: ImpositionForm[] = [];

  while (forms.length < MAX_FORMS) {
    const active = states.filter((s) => s.remainingQty > 0);
    if (active.length === 0) break;

    active.sort((a, b) => {
      const sheetsA = a.remainingQty / a.maxCap;
      const sheetsB = b.remainingQty / b.maxCap;
      if (Math.abs(sheetsB - sheetsA) > 0.05) return sheetsB - sheetsA;
      return b.areaMm2 - a.areaMm2;
    });

    const singleSheet = trySingleSheetRemainder(
      active,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      econ.printableAreaMm2,
      jobLookup,
      forms.length + 1,
      econ.considerColorChannels
    );
    if (singleSheet && !econ.considerColorChannels) {
      forms.push(singleSheet);
      for (const s of active) s.remainingQty = 0;
      break;
    }

    const candidates: EvaluatedFormCandidate[] = [];
    if (singleSheet) {
      const singleEval = evaluateCandidateForm(
        {
          frames: singleSheet.frames,
          cutLines: singleSheet.cutLines,
          placedCountsByJobId: new Map(
            singleSheet.breakdown.map((b) => [b.jobId, b.slotsOnForm])
          ),
          totalPlaced: singleSheet.frames.length,
          utilizationPercent: singleSheet.utilizationPercent,
          wastePercent: singleSheet.wastePercent,
          shelfCount: 1,
        },
        1,
        active,
        econ,
        forms.length
      );
      candidates.push(singleEval);
    }

    const anchor = active[0];
    const anchorSoloSheets = anchor.remainingQty / anchor.maxCap;

    const sameGroup = active.filter(
      (s) => s.normalizedJob.geometryKey === anchor.normalizedJob.geometryKey
    );

    const minRatioBand = 0.35 - 0.25 * econ.economyFactor;
    const maxRatioBand = 1.9 + 2.5 * econ.economyFactor;
    const runCompatible = active.filter((s) => {
      if (s.normalizedJob.job.id === anchor.normalizedJob.job.id) return true;
      const solo = s.remainingQty / s.maxCap;
      return solo >= anchorSoloSheets * minRatioBand && solo <= anchorSoloSheets * maxRatioBand;
    });

    // Candidate A: Same-geometry proportional uniform grid (plus pure color-matched subcohort when color-aware)
    if (sameGroup.length > 1) {
      const cohortVariants: JobRunState[][] = [];
      const eligibleSameGroup = sameGroup.filter((s) => {
        const solo = s.remainingQty / s.maxCap;
        return solo >= anchorSoloSheets / Math.max(2, anchor.maxCap * 0.75);
      });
      cohortVariants.push(
        eligibleSameGroup.length > 0 ? eligibleSameGroup : sameGroup
      );
      if (eligibleSameGroup.length > 1 && eligibleSameGroup.length < sameGroup.length) {
        cohortVariants.push(sameGroup);
      }
      if (econ.considerColorChannels) {
        const sameColorGroup = sameGroup.filter(
          (s) => s.colorSig === anchor.colorSig
        );
        if (sameColorGroup.length >= 1 && sameColorGroup.length < sameGroup.length) {
          cohortVariants.push(sameColorGroup);
        }
      }

      for (const groupCohort of cohortVariants) {
        const slotMap = allocateSlotsProportionally(groupCohort, anchor.maxCap);
        const requests: SlotRequest[] = groupCohort
          .map((s) => ({
            normalizedJob: s.normalizedJob,
            count: slotMap.get(s.normalizedJob.job.id) ?? 0,
          }))
          .filter((r) => r.count > 0);

        const packedGroup = packSlotsOnSheet(
          requests,
          preset,
          printableWidthMm,
          printableHeightMm,
          settings.gutterMm,
          settings.priority
        );

        const evaluated = pickBestCopiesForPacked(
          packedGroup,
          active,
          econ,
          forms.length
        );
        if (evaluated) candidates.push(evaluated);
      }
    }

    // Candidate B: Cross-size ganging across multiple fill targets
    if (runCompatible.length > 1) {
      const cohortVariants: JobRunState[][] = [runCompatible.slice(0, 6)];
      if (econ.considerColorChannels) {
        const sameColorCompat = runCompatible.filter(
          (s) => s.colorSig === anchor.colorSig
        );
        if (
          sameColorCompat.length > 1 &&
          sameColorCompat.length < runCompatible.length
        ) {
          cohortVariants.push(sameColorCompat.slice(0, 6));
        }
      }

      for (const cohort of cohortVariants) {
        const cohortArea = cohort.reduce(
          (sum, s) => sum + s.remainingQty * s.areaMm2,
          0
        );

        const seenSignatures = new Set<string>();
        const fillTargets = [0.96, 0.86, 0.75];

        for (const fillTarget of fillTargets) {
          const targetSheetCount = Math.max(
            1,
            Math.round(cohortArea / (econ.printableAreaMm2 * fillTarget))
          );

          const initialRequests: SlotRequest[] = cohort.map((s) => ({
            normalizedJob: s.normalizedJob,
            count: Math.max(
              1,
              Math.min(s.maxCap, Math.round(s.remainingQty / targetSheetCount))
            ),
          }));

          const sig = requestSignature(initialRequests);
          if (seenSignatures.has(sig)) continue;
          seenSignatures.add(sig);

          const initialPacked = packSlotsOnSheet(
            initialRequests,
            preset,
            printableWidthMm,
            printableHeightMm,
            settings.gutterMm,
            settings.priority
          );
          const evalInitial = pickBestCopiesForPacked(
            initialPacked,
            active,
            econ,
            forms.length
          );
          if (evalInitial) candidates.push(evalInitial);

          const candidatePacked = greedyFillCohort(
            cohort,
            initialRequests,
            preset,
            printableWidthMm,
            printableHeightMm,
            settings,
            false
          );

          const evaluated = pickBestCopiesForPacked(
            candidatePacked,
            active,
            econ,
            forms.length
          );
          if (evaluated) candidates.push(evaluated);
        }
      }
    }

    // Candidate C: Dedicated solo form for anchor (+ optional overrun-safe residual fill)
    {
      const soloSlots = Math.min(anchor.maxCap, anchor.remainingQty);
      const pureSoloPacked = packSlotsOnSheet(
        [{ normalizedJob: anchor.normalizedJob, count: soloSlots }],
        preset,
        printableWidthMm,
        printableHeightMm,
        settings.gutterMm,
        settings.priority
      );

      const pureSoloEval = pickBestCopiesForPacked(
        pureSoloPacked,
        active,
        econ,
        forms.length
      );
      if (pureSoloEval) {
        candidates.push(pureSoloEval);
      }

      const placedAnchor =
        pureSoloPacked.placedCountsByJobId.get(anchor.normalizedJob.job.id) ??
        soloSlots;
      const soloCopies = Math.max(
        1,
        Math.ceil(anchor.remainingQty / Math.max(1, placedAnchor))
      );

      if (pureSoloPacked.utilizationPercent < 90 && active.length > 1) {
        let filledPacked = pureSoloPacked;
        const extraCounts = new Map<string, number>([
          [anchor.normalizedJob.job.id, placedAnchor],
        ]);

        const anchorChannelSet = new Set(anchor.channels);

        for (const other of active.slice(1)) {
          // When color channels matter, avoid adding jobs that introduce extra plates to a solo run
          if (
            econ.considerColorChannels &&
            other.channels.some((ch) => !anchorChannelSet.has(ch))
          ) {
            continue;
          }

          const otherId = other.normalizedJob.job.id;
          const maxSafeForRun =
            other.remainingQty <= TINY_JOB_OVERRUN_THRESHOLD
              ? Math.max(1, Math.ceil(other.remainingQty / soloCopies))
              : Math.floor(
                  (other.remainingQty * (1 + econ.maxOverrunRatio)) / soloCopies
                );
          if (maxSafeForRun <= 0) continue;

          const trialCount = Math.min(other.maxCap, maxSafeForRun);
          if (trialCount <= 0) continue;

          const trialRequests: SlotRequest[] = Array.from(
            extraCounts.entries()
          ).map(([id, count]) => ({
            normalizedJob: jobLookup.get(id)!,
            count,
          }));
          trialRequests.push({
            normalizedJob: other.normalizedJob,
            count: trialCount,
          });

          const trialPacked = packSlotsOnSheet(
            trialRequests,
            preset,
            printableWidthMm,
            printableHeightMm,
            settings.gutterMm,
            settings.priority
          );

          const preservedAnchor =
            (trialPacked.placedCountsByJobId.get(anchor.normalizedJob.job.id) ??
              0) >= placedAnchor;
          const addedOther = trialPacked.placedCountsByJobId.get(otherId) ?? 0;

          if (preservedAnchor && addedOther > 0) {
            extraCounts.set(otherId, addedOther);
            filledPacked = trialPacked;
          }
        }

        if (extraCounts.size > 1) {
          const filledEval = evaluateCandidateForm(
            filledPacked,
            soloCopies,
            active,
            econ,
            forms.length
          );
          candidates.push(filledEval);
        }
      }
    }

    if (candidates.length === 0) break;

    const acceptableCandidates = candidates.filter((c) => c.isOverrunAcceptable);
    const selectionPool =
      acceptableCandidates.length > 0 ? acceptableCandidates : candidates;

    selectionPool.sort((a, b) => {
      if (Math.abs(a.score - b.score) > 1e-6) return a.score - b.score;
      return b.packed.utilizationPercent - a.packed.utilizationPercent;
    });

    const chosen = selectionPool[0];
    if (!chosen || chosen.packed.totalPlaced === 0) break;

    let totalDeducted = 0;
    for (const s of states) {
      const placed =
        chosen.packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0;
      if (placed > 0 && s.remainingQty > 0) {
        const produced = placed * chosen.copies;
        const deducted = Math.min(s.remainingQty, produced);
        s.remainingQty = Math.max(0, s.remainingQty - produced);
        totalDeducted += deducted;
      }
    }

    if (totalDeducted === 0) break;

    forms.push(
      buildImpositionForm(
        forms.length + 1,
        chosen.copies,
        chosen.packed,
        jobLookup,
        chosen.isGangRemainder,
        econ.considerColorChannels
      )
    );
  }

  return forms;
}

/**
 * Strategy B: Aggressive Form-Consolidation Ganging
 */
function runStrategyConsolidate(
  validJobs: NormalizedJob[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings,
  econ: EconomicParams
): ImpositionForm[] {
  const { states, jobLookup } = cloneInitialStates(
    validJobs,
    printableWidthMm,
    printableHeightMm,
    settings.gutterMm
  );
  const forms: ImpositionForm[] = [];

  while (forms.length < MAX_FORMS) {
    const active = states.filter((s) => s.remainingQty > 0);
    if (active.length === 0) break;

    active.sort((a, b) => b.remainingQty * b.areaMm2 - a.remainingQty * a.areaMm2);

    const singleSheet = trySingleSheetRemainder(
      active,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      econ.printableAreaMm2,
      jobLookup,
      forms.length + 1,
      econ.considerColorChannels
    );
    if (singleSheet && !econ.considerColorChannels) {
      forms.push(singleSheet);
      for (const s of active) s.remainingQty = 0;
      break;
    }

    if (active.length === 1) {
      const solo = active[0];
      const soloPacked = packSlotsOnSheet(
        [{ normalizedJob: solo.normalizedJob, count: Math.min(solo.maxCap, solo.remainingQty) }],
        preset,
        printableWidthMm,
        printableHeightMm,
        settings.gutterMm,
        settings.priority
      );
      const placed = soloPacked.placedCountsByJobId.get(solo.normalizedJob.job.id) ?? 1;
      const copies = Math.max(1, Math.ceil(solo.remainingQty / placed));
      forms.push(
        buildImpositionForm(
          forms.length + 1,
          copies,
          soloPacked,
          jobLookup,
          false,
          econ.considerColorChannels
        )
      );
      solo.remainingQty = 0;
      break;
    }

    const candidatePool = active.slice(0, 8);
    const minOneRequests: SlotRequest[] = candidatePool.map((s) => ({
      normalizedJob: s.normalizedJob,
      count: 1,
    }));
    const minPacked = packSlotsOnSheet(
      minOneRequests,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings.gutterMm,
      settings.priority
    );

    const fittedCohort = candidatePool.filter(
      (s) => (minPacked.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0) > 0
    );

    if (fittedCohort.length <= 1) {
      const anchor = active[0];
      const soloPacked = packSlotsOnSheet(
        [{ normalizedJob: anchor.normalizedJob, count: Math.min(anchor.maxCap, anchor.remainingQty) }],
        preset,
        printableWidthMm,
        printableHeightMm,
        settings.gutterMm,
        settings.priority
      );
      const placed = soloPacked.placedCountsByJobId.get(anchor.normalizedJob.job.id) ?? 1;
      const copies = Math.max(1, Math.ceil(anchor.remainingQty / placed));
      forms.push(
        buildImpositionForm(
          forms.length + 1,
          copies,
          soloPacked,
          jobLookup,
          false,
          econ.considerColorChannels
        )
      );
      anchor.remainingQty = Math.max(0, anchor.remainingQty - placed * copies);
      continue;
    }

    const candidates: EvaluatedFormCandidate[] = [];
    const seenSignatures = new Set<string>();

    const greedyFromOne = greedyFillCohort(
      fittedCohort,
      fittedCohort.map((s) => ({ normalizedJob: s.normalizedJob, count: 1 })),
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      true
    );
    const evalFromOneBest = pickBestCopiesForPacked(
      greedyFromOne,
      active,
      econ,
      forms.length,
      false
    );
    if (evalFromOneBest) candidates.push(evalFromOneBest);

    const evalFromOneClearAll = pickBestCopiesForPacked(
      greedyFromOne,
      active,
      econ,
      forms.length,
      true
    );
    if (evalFromOneClearAll) candidates.push(evalFromOneClearAll);

    const cohortArea = fittedCohort.reduce(
      (sum, s) => sum + s.remainingQty * s.areaMm2,
      0
    );

    for (const fillTarget of [0.95, 0.85, 0.72]) {
      const targetSheetCount = Math.max(
        1,
        Math.round(cohortArea / (econ.printableAreaMm2 * fillTarget))
      );

      const propRequests: SlotRequest[] = fittedCohort.map((s) => ({
        normalizedJob: s.normalizedJob,
        count: Math.max(
          1,
          Math.min(s.maxCap, Math.round(s.remainingQty / targetSheetCount))
        ),
      }));

      const sig = requestSignature(propRequests);
      if (seenSignatures.has(sig)) continue;
      seenSignatures.add(sig);

      const initialPacked = packSlotsOnSheet(
        propRequests,
        preset,
        printableWidthMm,
        printableHeightMm,
        settings.gutterMm,
        settings.priority
      );

      const allPresent = fittedCohort.every(
        (s) => (initialPacked.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0) > 0
      );
      if (!allPresent) continue;

      const filledPacked = greedyFillCohort(
        fittedCohort,
        propRequests,
        preset,
        printableWidthMm,
        printableHeightMm,
        settings,
        true
      );

      const evalBest = pickBestCopiesForPacked(
        filledPacked,
        active,
        econ,
        forms.length,
        false
      );
      if (evalBest) candidates.push(evalBest);

      const evalClearAll = pickBestCopiesForPacked(
        filledPacked,
        active,
        econ,
        forms.length,
        true
      );
      if (evalClearAll) candidates.push(evalClearAll);
    }

    const acceptable = candidates.filter((c) => c.isOverrunAcceptable);
    const pool = acceptable.length > 0 ? acceptable : candidates;
    pool.sort((a, b) => a.score - b.score);

    const chosen = pool[0];
    if (!chosen || chosen.packed.totalPlaced === 0) break;

    let totalDeducted = 0;
    for (const s of states) {
      const placed =
        chosen.packed.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0;
      if (placed > 0 && s.remainingQty > 0) {
        const produced = placed * chosen.copies;
        const deducted = Math.min(s.remainingQty, produced);
        s.remainingQty = Math.max(0, s.remainingQty - produced);
        totalDeducted += deducted;
      }
    }

    if (totalDeducted === 0) break;

    forms.push(
      buildImpositionForm(
        forms.length + 1,
        chosen.copies,
        chosen.packed,
        jobLookup,
        chosen.isGangRemainder,
        econ.considerColorChannels
      )
    );
  }

  return forms;
}

/**
 * Strategy C: Waste-strict dedicated-first solver
 */
function runStrategyWasteStrict(
  validJobs: NormalizedJob[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings,
  econ: EconomicParams
): ImpositionForm[] {
  const { states, jobLookup } = cloneInitialStates(
    validJobs,
    printableWidthMm,
    printableHeightMm,
    settings.gutterMm
  );
  const forms: ImpositionForm[] = [];

  while (forms.length < MAX_FORMS) {
    const active = states.filter((s) => s.remainingQty > 0);
    if (active.length === 0) break;

    active.sort((a, b) => {
      const sheetsA = a.remainingQty / a.maxCap;
      const sheetsB = b.remainingQty / b.maxCap;
      if (Math.abs(sheetsB - sheetsA) > 0.05) return sheetsB - sheetsA;
      return b.areaMm2 - a.areaMm2;
    });

    if (!econ.considerColorChannels) {
      const singleSheet = trySingleSheetRemainder(
        active,
        preset,
        printableWidthMm,
        printableHeightMm,
        settings,
        econ.printableAreaMm2,
        jobLookup,
        forms.length + 1,
        false
      );
      if (singleSheet) {
        forms.push(singleSheet);
        for (const s of active) s.remainingQty = 0;
        break;
      }
    }

    const anchor = active[0];
    const sameGroup = active.filter(
      (s) =>
        s.normalizedJob.geometryKey === anchor.normalizedJob.geometryKey &&
        (!econ.considerColorChannels || s.colorSig === anchor.colorSig)
    );

    let chosenPacked: PackedSheetResult | null = null;
    let chosenCopies = 1;

    if (sameGroup.length > 1) {
      const slotMap = allocateSlotsProportionally(sameGroup, anchor.maxCap);
      const requests: SlotRequest[] = sameGroup
        .map((s) => ({
          normalizedJob: s.normalizedJob,
          count: slotMap.get(s.normalizedJob.job.id) ?? 0,
        }))
        .filter((r) => r.count > 0);
      const packedGroup = packSlotsOnSheet(
        requests,
        preset,
        printableWidthMm,
        printableHeightMm,
        settings.gutterMm,
        settings.priority
      );
      const evaluated = pickBestCopiesForPacked(
        packedGroup,
        active,
        econ,
        forms.length
      );
      if (evaluated && evaluated.isOverrunAcceptable) {
        chosenPacked = evaluated.packed;
        chosenCopies = evaluated.copies;
      }
    }

    if (!chosenPacked) {
      const soloSlots = Math.min(anchor.maxCap, anchor.remainingQty);
      let soloPacked = packSlotsOnSheet(
        [{ normalizedJob: anchor.normalizedJob, count: soloSlots }],
        preset,
        printableWidthMm,
        printableHeightMm,
        settings.gutterMm,
        settings.priority
      );
      const placedAnchor =
        soloPacked.placedCountsByJobId.get(anchor.normalizedJob.job.id) ?? soloSlots;
      const soloCopies = Math.max(
        1,
        Math.ceil(anchor.remainingQty / Math.max(1, placedAnchor))
      );

      if (soloPacked.utilizationPercent < 90 && active.length > 1) {
        const extraCounts = new Map<string, number>([
          [anchor.normalizedJob.job.id, placedAnchor],
        ]);
        const anchorChannelSet = new Set(anchor.channels);

        for (const other of active.slice(1)) {
          if (
            econ.considerColorChannels &&
            other.channels.some((ch) => !anchorChannelSet.has(ch))
          ) {
            continue;
          }
          const otherId = other.normalizedJob.job.id;
          const maxZeroOverrun = Math.floor(other.remainingQty / soloCopies);
          if (maxZeroOverrun <= 0) continue;

          const trialRequests: SlotRequest[] = Array.from(extraCounts.entries()).map(
            ([id, count]) => ({
              normalizedJob: jobLookup.get(id)!,
              count,
            })
          );
          trialRequests.push({
            normalizedJob: other.normalizedJob,
            count: Math.min(other.maxCap, maxZeroOverrun),
          });

          const trialPacked = packSlotsOnSheet(
            trialRequests,
            preset,
            printableWidthMm,
            printableHeightMm,
            settings.gutterMm,
            settings.priority
          );

          const preservedAnchor =
            (trialPacked.placedCountsByJobId.get(anchor.normalizedJob.job.id) ?? 0) >=
            placedAnchor;
          const addedOther = trialPacked.placedCountsByJobId.get(otherId) ?? 0;

          if (preservedAnchor && addedOther > 0) {
            extraCounts.set(otherId, addedOther);
            soloPacked = trialPacked;
          }
        }
      }

      chosenPacked = soloPacked;
      chosenCopies = soloCopies;
    }

    if (!chosenPacked || chosenPacked.totalPlaced === 0) break;

    let totalDeducted = 0;
    for (const s of states) {
      const placed =
        chosenPacked.placedCountsByJobId.get(s.normalizedJob.job.id) ?? 0;
      if (placed > 0 && s.remainingQty > 0) {
        const produced = placed * chosenCopies;
        const deducted = Math.min(s.remainingQty, produced);
        s.remainingQty = Math.max(0, s.remainingQty - produced);
        totalDeducted += deducted;
      }
    }

    if (totalDeducted === 0) break;

    forms.push(
      buildImpositionForm(
        forms.length + 1,
        chosenCopies,
        chosenPacked,
        jobLookup,
        false,
        econ.considerColorChannels
      )
    );
  }

  return forms;
}

/**
 * Strategy D (when considerColorChannels === true): Partition jobs into pure compatible color clusters
 * so each ink group (e.g. K, CMYK, K+Spot) solves cleanly with minimal printing plates.
 */
function runStrategyColorClustered(
  validJobs: NormalizedJob[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings,
  econ: EconomicParams
): ImpositionForm[] {
  const clusters = new Map<string, NormalizedJob[]>();
  for (const nj of validJobs) {
    const sig = colorChannelsSignature(nj.job.colorChannels);
    const list = clusters.get(sig);
    if (list) list.push(nj);
    else clusters.set(sig, [nj]);
  }

  if (clusters.size <= 1) return [];

  const combined: ImpositionForm[] = [];

  for (const clusterJobs of clusters.values()) {
    const subBalanced = runStrategyBalanced(
      clusterJobs,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      econ
    );
    const subConsolidate = runStrategyConsolidate(
      clusterJobs,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      econ
    );
    const subStrict = runStrategyWasteStrict(
      clusterJobs,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      econ
    );

    const subPlans = [subBalanced, subConsolidate, subStrict].filter(
      (p) => p.length > 0
    );
    if (subPlans.length === 0) continue;

    let bestSub = subPlans[0];
    let bestCost = computeWholeRunEconomicCost(bestSub, clusterJobs, econ);
    for (let i = 1; i < subPlans.length; i += 1) {
      const cost = computeWholeRunEconomicCost(subPlans[i], clusterJobs, econ);
      if (cost < bestCost - 1e-6) {
        bestCost = cost;
        bestSub = subPlans[i];
      }
    }

    combined.push(...bestSub);
  }

  if (combined.length > MAX_FORMS) {
    return [];
  }

  return combined.map((form, idx) => ({
    ...form,
    id: `form-${idx + 1}`,
    formNumber: idx + 1,
    name: `Форма ${idx + 1}`,
  }));
}

function computeWholeRunEconomicCost(
  forms: ImpositionForm[],
  validJobs: NormalizedJob[],
  econ: EconomicParams
): number {
  if (forms.length === 0) return Infinity;

  const producedByJob = new Map<string, number>();
  let totalNetSheets = 0;
  let totalPlates = 0;

  for (const form of forms) {
    totalNetSheets += form.copies;
    totalPlates += form.plateCount;
    for (const b of form.breakdown) {
      producedByJob.set(
        b.jobId,
        (producedByJob.get(b.jobId) ?? 0) + b.totalProduced
      );
    }
  }

  let totalOverrunAreaMm2 = 0;
  for (const nj of validJobs) {
    const produced = producedByJob.get(nj.job.id) ?? 0;
    const overrun = Math.max(0, produced - nj.job.quantity);
    if (overrun > 0) {
      totalOverrunAreaMm2 += overrun * nj.job.trimWidthMm * nj.job.trimHeightMm;
    }
  }

  const totalOverrunSheetEquiv = totalOverrunAreaMm2 / econ.printableAreaMm2;

  const setupCost = econ.considerColorChannels
    ? totalPlates * econ.plateUnitPenalty
    : forms.length * econ.formSetupPenalty;

  const belowMinPenalty =
    econ.minSheetsPerForm > 0
      ? forms.reduce(
          (sum, f) =>
            f.copies < econ.minSheetsPerForm
              ? sum + 100_000 + (econ.minSheetsPerForm - f.copies) * 10
              : sum,
          0
        )
      : 0;

  return (
    totalNetSheets +
    setupCost +
    totalOverrunSheetEquiv * econ.overrunWeight +
    belowMinPenalty
  );
}

export function solveGangedForms(
  validJobs: NormalizedJob[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings
): ImpositionForm[] {
  if (validJobs.length === 0) return [];

  const printableAreaMm2 = Math.max(1, printableWidthMm * printableHeightMm);
  const econ = deriveEconomicParams(settings, printableAreaMm2);

  const planA = runStrategyBalanced(
    validJobs,
    preset,
    printableWidthMm,
    printableHeightMm,
    settings,
    econ
  );

  const planB = runStrategyConsolidate(
    validJobs,
    preset,
    printableWidthMm,
    printableHeightMm,
    settings,
    econ
  );

  const planC = runStrategyWasteStrict(
    validJobs,
    preset,
    printableWidthMm,
    printableHeightMm,
    settings,
    econ
  );

  const plans: ImpositionForm[][] = [planA, planB, planC];

  if (econ.considerColorChannels) {
    const planD = runStrategyColorClustered(
      validJobs,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      econ
    );
    if (planD.length > 0) {
      plans.push(planD);
    }
  }

  if (econ.minSheetsPerForm > 0) {
    // Extra consolidation-focused candidate tuned specifically to eliminate short-run forms below minSheetsPerForm
    const minRunEcon: EconomicParams = {
      ...econ,
      formSetupPenalty: Math.max(econ.formSetupPenalty, econ.minSheetsPerForm * 1.6 + 60),
      plateUnitPenalty: Math.max(econ.plateUnitPenalty, (econ.minSheetsPerForm * 1.6 + 60) / 2.5),
      maxOverrunRatio: Math.max(econ.maxOverrunRatio, 1.2),
      overrunWeight: Math.min(econ.overrunWeight, 0.2),
    };
    const planE = runStrategyConsolidate(
      validJobs,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      minRunEcon
    );
    if (planE.length > 0) {
      plans.push(planE);
    }
  }

  const nonEmpty = plans.filter((p) => p.length > 0);
  if (nonEmpty.length === 0) return [];

  let bestPlan = nonEmpty[0];
  let bestCost = computeWholeRunEconomicCost(bestPlan, validJobs, econ);

  for (let i = 1; i < nonEmpty.length; i += 1) {
    const candidate = nonEmpty[i];
    const cost = computeWholeRunEconomicCost(candidate, validJobs, econ);
    if (cost < bestCost - 1e-6) {
      bestCost = cost;
      bestPlan = candidate;
    }
  }

  // Hard invariant: never output any form with copies < minSheetsPerForm
  if (econ.minSheetsPerForm > 0) {
    return bestPlan.map((form) => {
      if (form.copies >= econ.minSheetsPerForm) return form;
      const enforcedCopies = econ.minSheetsPerForm;
      return {
        ...form,
        copies: enforcedCopies,
        breakdown: form.breakdown.map((b) => ({
          ...b,
          totalProduced: b.slotsOnForm * enforcedCopies,
        })),
      };
    });
  }

  return bestPlan;
}

function planSignature(forms: ImpositionForm[]): string {
  return forms
    .map((f) => {
      const fSig = f.frames
        .map(
          (fr) =>
            `${fr.jobId}@${Math.round(fr.xMm)}:${Math.round(fr.yMm)}:${Math.round(fr.widthMm)}x${Math.round(fr.heightMm)}`
        )
        .sort()
        .join(',');
      return `${f.copies}[${fSig}]`;
    })
    .join('||');
}

export function solveGangedFormsVariants(
  validJobs: NormalizedJob[],
  preset: SheetPreset,
  printableWidthMm: number,
  printableHeightMm: number,
  settings: ImpositionSettings
): ImpositionForm[][] {
  if (validJobs.length === 0) return [];

  const printableAreaMm2 = Math.max(1, printableWidthMm * printableHeightMm);
  const econ = deriveEconomicParams(settings, printableAreaMm2);

  const rawPlans: ImpositionForm[][] = [];

  const pushPlan = (p: ImpositionForm[]) => {
    if (p.length > 0) rawPlans.push(p);
  };

  // Core strategy variations
  pushPlan(
    runStrategyBalanced(validJobs, preset, printableWidthMm, printableHeightMm, settings, econ)
  );
  pushPlan(
    runStrategyConsolidate(validJobs, preset, printableWidthMm, printableHeightMm, settings, econ)
  );
  pushPlan(
    runStrategyWasteStrict(validJobs, preset, printableWidthMm, printableHeightMm, settings, econ)
  );

  if (econ.considerColorChannels) {
    pushPlan(
      runStrategyColorClustered(
        validJobs,
        preset,
        printableWidthMm,
        printableHeightMm,
        settings,
        econ
      )
    );
  }

  // Alternative job orderings & cutting priorities to produce genuinely different frame groupings/sorting
  const byAreaDesc = [...validJobs].sort(
    (a, b) =>
      b.job.trimWidthMm * b.job.trimHeightMm - a.job.trimWidthMm * a.job.trimHeightMm
  );
  const byQtyAsc = [...validJobs].sort((a, b) => a.job.quantity - b.job.quantity);
  const reversed = [...validJobs].reverse();

  const altPrioritySettings: ImpositionSettings = {
    ...settings,
    priority: settings.priority >= 50 ? 0 : 100,
  };
  const altEcon = deriveEconomicParams(altPrioritySettings, printableAreaMm2);

  pushPlan(
    runStrategyBalanced(
      byAreaDesc,
      preset,
      printableWidthMm,
      printableHeightMm,
      altPrioritySettings,
      altEcon
    )
  );
  pushPlan(
    runStrategyConsolidate(
      byQtyAsc,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      econ
    )
  );
  pushPlan(
    runStrategyBalanced(
      reversed,
      preset,
      printableWidthMm,
      printableHeightMm,
      settings,
      { ...econ, maxOverrunRatio: Math.max(econ.maxOverrunRatio, 0.5) }
    )
  );

  // Deduplicate and sort by economic cost (best first)
  const unique: Array<{ plan: ImpositionForm[]; cost: number }> = [];
  const seen = new Set<string>();

  for (const plan of rawPlans) {
    const sig = planSignature(plan);
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push({
        plan,
        cost: computeWholeRunEconomicCost(plan, validJobs, econ),
      });
    }
  }

  unique.sort((a, b) => a.cost - b.cost);
  const topPlans = unique.slice(0, 8).map((u) => u.plan);

  if (econ.minSheetsPerForm > 0) {
    return topPlans.map((plan) =>
      plan.map((form) => {
        if (form.copies >= econ.minSheetsPerForm) return form;
        const enforcedCopies = econ.minSheetsPerForm;
        return {
          ...form,
          copies: enforcedCopies,
          breakdown: form.breakdown.map((b) => ({
            ...b,
            totalProduced: b.slotsOnForm * enforcedCopies,
          })),
        };
      })
    );
  }

  return topPlans;
}

export function computeAverageUtilization(forms: ImpositionForm[]): {
  averageUtilizationPercent: number;
  averageWastePercent: number;
} {
  if (forms.length === 0) {
    return { averageUtilizationPercent: 0, averageWastePercent: 0 };
  }

  const totalSheets = forms.reduce((sum, f) => sum + f.copies, 0);
  if (totalSheets <= 0) {
    return { averageUtilizationPercent: 0, averageWastePercent: 0 };
  }

  const weightedSum = forms.reduce(
    (sum, f) => sum + f.utilizationPercent * f.copies,
    0
  );
  const avg = round1(weightedSum / totalSheets);
  return {
    averageUtilizationPercent: avg,
    averageWastePercent: round1(Math.max(0, 100 - avg)),
  };
}
