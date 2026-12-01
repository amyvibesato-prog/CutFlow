import { translate } from '../i18n/translations';
import type { Locale } from '../i18n/types';
import { sanitizeSettings } from '../storage/StorageAdapter';
import {
  getPrintableArea,
  type ImpositionSettings,
  type SheetPreset,
} from '../types/cutflow';

export interface CutFlowConfigBackup {
  app: 'CutFlow';
  version: 1;
  exportedAt: string;
  presets: SheetPreset[];
  settings: ImpositionSettings;
}

export type ConfigImportResult =
  | {
      ok: true;
      presets: SheetPreset[];
      settings: ImpositionSettings;
    }
  | {
      ok: false;
      error: string;
    };

function isFiniteNonNeg(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function isFinitePos(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

export function buildConfigBackupObject(
  presets: SheetPreset[],
  settings: ImpositionSettings
): CutFlowConfigBackup {
  return {
    app: 'CutFlow',
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: presets.map((p) => ({
      ...p,
      margins: { ...p.margins },
    })),
    settings: sanitizeSettings(settings),
  };
}

export function exportConfigJson(
  presets: SheetPreset[],
  settings: ImpositionSettings
): string {
  const payload = buildConfigBackupObject(presets, settings);
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = `cutflow-config-${dateStr}.json`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return fileName;
}

export function parseAndValidateConfigJson(
  rawText: string,
  locale: Locale = 'uk'
): ConfigImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: translate(locale, 'backup.errInvalidJson'),
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: translate(locale, 'backup.errInvalidRoot'),
    };
  }

  const record = parsed as Record<string, unknown>;
  if (record.app !== 'CutFlow' || record.version !== 1) {
    return {
      ok: false,
      error: translate(locale, 'backup.errUnsupported'),
    };
  }

  if (!Array.isArray(record.presets) || record.presets.length === 0) {
    return {
      ok: false,
      error: translate(locale, 'backup.errNoPresets'),
    };
  }

  const validatedPresets: SheetPreset[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < record.presets.length; i += 1) {
    const rawPreset = record.presets[i];
    if (!rawPreset || typeof rawPreset !== 'object' || Array.isArray(rawPreset)) {
      return {
        ok: false,
        error: translate(locale, 'backup.errBadPresetItem', { index: i + 1 }),
      };
    }

    const p = rawPreset as Record<string, unknown>;
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (!name) {
      return {
        ok: false,
        error: translate(locale, 'backup.errNoPresetName', { index: i + 1 }),
      };
    }

    if (!isFinitePos(p.widthMm) || !isFinitePos(p.heightMm)) {
      return {
        ok: false,
        error: translate(locale, 'backup.errBadPresetDims', { name }),
      };
    }

    const rawMargins = p.margins;
    if (!rawMargins || typeof rawMargins !== 'object' || Array.isArray(rawMargins)) {
      return {
        ok: false,
        error: translate(locale, 'backup.errNoMargins', { name }),
      };
    }

    const m = rawMargins as Record<string, unknown>;
    if (
      !isFiniteNonNeg(m.top) ||
      !isFiniteNonNeg(m.bottom) ||
      !isFiniteNonNeg(m.left) ||
      !isFiniteNonNeg(m.right)
    ) {
      return {
        ok: false,
        error: translate(locale, 'backup.errBadMargins', { name }),
      };
    }

    let id =
      typeof p.id === 'string' && p.id.trim().length > 0
        ? p.id.trim()
        : `preset-imported-${i + 1}`;
    if (usedIds.has(id)) {
      id = `${id}-${i + 1}`;
    }
    usedIds.add(id);

    const candidate: SheetPreset = {
      id,
      name,
      widthMm: Number(p.widthMm.toFixed(2)),
      heightMm: Number(p.heightMm.toFixed(2)),
      margins: {
        top: Number(m.top.toFixed(2)),
        bottom: Number(m.bottom.toFixed(2)),
        left: Number(m.left.toFixed(2)),
        right: Number(m.right.toFixed(2)),
      },
    };

    const printable = getPrintableArea(candidate);
    if (printable.widthMm <= 0 || printable.heightMm <= 0) {
      return {
        ok: false,
        error: translate(locale, 'backup.errZeroPrintable', { name }),
      };
    }

    validatedPresets.push(candidate);
  }

  if (!record.settings || typeof record.settings !== 'object' || Array.isArray(record.settings)) {
    return {
      ok: false,
      error: translate(locale, 'backup.errNoSettings'),
    };
  }

  const sanitized = sanitizeSettings(record.settings as Partial<ImpositionSettings>);
  const hasActive = validatedPresets.some((p) => p.id === sanitized.activePresetId);
  const finalSettings: ImpositionSettings = hasActive
    ? sanitized
    : { ...sanitized, activePresetId: validatedPresets[0].id };

  return {
    ok: true,
    presets: validatedPresets,
    settings: finalSettings,
  };
}
