import type {
  CropMarkSettings,
  PlacedFrame,
  SheetPreset,
} from '../types/cutflow';

export interface CropMarkSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const EPS = 0.05;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeSegment(seg: CropMarkSegment): CropMarkSegment {
  const isHoriz = Math.abs(seg.y1 - seg.y2) <= EPS;
  if (isHoriz) {
    const y = round2((seg.y1 + seg.y2) / 2);
    return {
      x1: round2(Math.min(seg.x1, seg.x2)),
      y1: y,
      x2: round2(Math.max(seg.x1, seg.x2)),
      y2: y,
    };
  }
  const x = round2((seg.x1 + seg.x2) / 2);
  return {
    x1: x,
    y1: round2(Math.min(seg.y1, seg.y2)),
    x2: x,
    y2: round2(Math.max(seg.y1, seg.y2)),
  };
}

function clampToSheet(
  seg: CropMarkSegment,
  sheetWidthMm: number,
  sheetHeightMm: number
): CropMarkSegment | null {
  const x1 = round2(Math.min(sheetWidthMm, Math.max(0, seg.x1)));
  const y1 = round2(Math.min(sheetHeightMm, Math.max(0, seg.y1)));
  const x2 = round2(Math.min(sheetWidthMm, Math.max(0, seg.x2)));
  const y2 = round2(Math.min(sheetHeightMm, Math.max(0, seg.y2)));

  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < EPS) return null;

  return { x1, y1, x2, y2 };
}

function segmentIntersectsFrame(
  seg: CropMarkSegment,
  frame: PlacedFrame
): boolean {
  const fx1 = frame.xMm;
  const fy1 = frame.yMm;
  const fx2 = frame.xMm + frame.widthMm;
  const fy2 = frame.yMm + frame.heightMm;

  const isHoriz = Math.abs(seg.y1 - seg.y2) <= EPS;

  if (isHoriz) {
    const y = seg.y1;
    // Check if segment overlaps horizontally inside frame and lies inside/along frame's Y span
    const overlapX = Math.min(seg.x2, fx2 - EPS) - Math.max(seg.x1, fx1 + EPS);
    if (overlapX <= EPS) return false;
    return y >= fy1 - 0.02 && y <= fy2 + 0.02;
  }

  // Vertical segment
  const x = seg.x1;
  const overlapY = Math.min(seg.y2, fy2 - EPS) - Math.max(seg.y1, fy1 + EPS);
  if (overlapY <= EPS) return false;
  return x >= fx1 - 0.02 && x <= fx2 + 0.02;
}

export function generateCropMarks(
  frames: PlacedFrame[],
  sheet: SheetPreset,
  cropMarks: CropMarkSettings
): CropMarkSegment[] {
  if (!cropMarks.enabled || cropMarks.lengthMm <= 0 || frames.length === 0) {
    return [];
  }

  const offset = Math.max(0, cropMarks.offsetMm);
  const len = cropMarks.lengthMm;
  const candidates: CropMarkSegment[] = [];

  for (const frame of frames) {
    const left = frame.xMm;
    const right = frame.xMm + frame.widthMm;
    const top = frame.yMm;
    const bottom = frame.yMm + frame.heightMm;

    // Top-left corner
    candidates.push(
      { x1: left - offset - len, y1: top, x2: left - offset, y2: top },
      { x1: left, y1: top - offset - len, x2: left, y2: top - offset }
    );
    // Top-right corner
    candidates.push(
      { x1: right + offset, y1: top, x2: right + offset + len, y2: top },
      { x1: right, y1: top - offset - len, x2: right, y2: top - offset }
    );
    // Bottom-left corner
    candidates.push(
      { x1: left - offset - len, y1: bottom, x2: left - offset, y2: bottom },
      { x1: left, y1: bottom + offset, x2: left, y2: bottom + offset + len }
    );
    // Bottom-right corner
    candidates.push(
      { x1: right + offset, y1: bottom, x2: right + offset + len, y2: bottom },
      { x1: right, y1: bottom + offset, x2: right, y2: bottom + offset + len }
    );
  }

  const accepted: CropMarkSegment[] = [];

  for (const raw of candidates) {
    const normalized = normalizeSegment(raw);
    const clamped = clampToSheet(normalized, sheet.widthMm, sheet.heightMm);
    if (!clamped) continue;

    // Filter out any segment whose body/midpoint enters any placed frame's trim area
    let hitsFrame = false;
    for (const frame of frames) {
      if (segmentIntersectsFrame(clamped, frame)) {
        hitsFrame = true;
        break;
      }
    }
    if (hitsFrame) continue;

    // Deduplicate overlapping identical segments within 0.05 mm tolerance
    const isDuplicate = accepted.some(
      (existing) =>
        Math.abs(existing.x1 - clamped.x1) <= EPS &&
        Math.abs(existing.y1 - clamped.y1) <= EPS &&
        Math.abs(existing.x2 - clamped.x2) <= EPS &&
        Math.abs(existing.y2 - clamped.y2) <= EPS
    );

    if (!isDuplicate) {
      accepted.push(clamped);
    }
  }

  return accepted;
}
