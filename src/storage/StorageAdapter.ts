import type { ImpositionSettings, SheetPreset } from '../types/cutflow';

export const DEFAULT_PRESETS: SheetPreset[] = [
  {
    id: 'preset-sra3-digital',
    name: 'SRA3 Цифра',
    widthMm: 320,
    heightMm: 450,
    margins: {
      top: 4,
      bottom: 4,
      left: 4,
      right: 4,
    },
  },
  {
    id: 'preset-a3plus-sticker',
    name: 'A3+ Самоклейка',
    widthMm: 330,
    heightMm: 487,
    margins: {
      top: 5,
      bottom: 5,
      left: 5,
      right: 5,
    },
  },
  {
    id: 'preset-b2-offset',
    name: 'B2 Офсет',
    widthMm: 500,
    heightMm: 700,
    margins: {
      top: 10,
      bottom: 5,
      left: 5,
      right: 5,
    },
  },
];

export const DEFAULT_SETTINGS: ImpositionSettings = {
  gutterMm: 2,
  cropMarks: {
    enabled: true,
    lengthMm: 5,
    thicknessMm: 0.25,
    offsetMm: 2,
  },
  priority: 50,
  formEconomyPriority: 50,
  considerColorChannels: false,
  makereadySheets: 5,
  minSheetsPerForm: 0,
  maxOverrunPercent: 25,
  canvasViewMode: 'preview',
  activePresetId: DEFAULT_PRESETS[0].id,
  language: 'uk',
};

export interface StorageAdapter {
  getPresets(): Promise<SheetPreset[]>;
  savePresets(presets: SheetPreset[]): Promise<void>;
  getSettings(): Promise<ImpositionSettings>;
  saveSettings(settings: ImpositionSettings): Promise<void>;
}

const DB_NAME = 'cutflow_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'app_state';
const KEY_PRESETS = 'sheet_presets';
const KEY_SETTINGS = 'imposition_settings';
const LS_PREFIX = 'cutflow:';

function clonePresets(presets: SheetPreset[]): SheetPreset[] {
  return presets.map((p) => ({
    ...p,
    margins: { ...p.margins },
  }));
}

export function sanitizeSettings(
  raw: Partial<ImpositionSettings> | null | undefined
): ImpositionSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      cropMarks: { ...DEFAULT_SETTINGS.cropMarks },
    };
  }
  return {
    gutterMm:
      typeof raw.gutterMm === 'number' && Number.isFinite(raw.gutterMm) && raw.gutterMm >= 0
        ? raw.gutterMm
        : DEFAULT_SETTINGS.gutterMm,
    cropMarks: {
      enabled:
        typeof raw.cropMarks?.enabled === 'boolean'
          ? raw.cropMarks.enabled
          : DEFAULT_SETTINGS.cropMarks.enabled,
      lengthMm:
        typeof raw.cropMarks?.lengthMm === 'number' &&
        Number.isFinite(raw.cropMarks.lengthMm) &&
        raw.cropMarks.lengthMm >= 0
          ? raw.cropMarks.lengthMm
          : DEFAULT_SETTINGS.cropMarks.lengthMm,
      thicknessMm:
        typeof raw.cropMarks?.thicknessMm === 'number' &&
        Number.isFinite(raw.cropMarks.thicknessMm) &&
        raw.cropMarks.thicknessMm >= 0
          ? raw.cropMarks.thicknessMm
          : DEFAULT_SETTINGS.cropMarks.thicknessMm,
      offsetMm:
        typeof raw.cropMarks?.offsetMm === 'number' &&
        Number.isFinite(raw.cropMarks.offsetMm) &&
        raw.cropMarks.offsetMm >= 0
          ? raw.cropMarks.offsetMm
          : DEFAULT_SETTINGS.cropMarks.offsetMm,
    },
    priority:
      typeof raw.priority === 'number' && Number.isFinite(raw.priority)
        ? Math.min(100, Math.max(0, raw.priority))
        : DEFAULT_SETTINGS.priority,
    formEconomyPriority:
      typeof raw.formEconomyPriority === 'number' &&
      Number.isFinite(raw.formEconomyPriority)
        ? Math.min(100, Math.max(0, raw.formEconomyPriority))
        : DEFAULT_SETTINGS.formEconomyPriority,
    considerColorChannels:
      typeof raw.considerColorChannels === 'boolean'
        ? raw.considerColorChannels
        : DEFAULT_SETTINGS.considerColorChannels,
    makereadySheets:
      typeof raw.makereadySheets === 'number' &&
      Number.isFinite(raw.makereadySheets) &&
      raw.makereadySheets >= 0
        ? Math.round(raw.makereadySheets)
        : DEFAULT_SETTINGS.makereadySheets,
    minSheetsPerForm:
      typeof raw.minSheetsPerForm === 'number' &&
      Number.isFinite(raw.minSheetsPerForm) &&
      raw.minSheetsPerForm >= 0
        ? Math.round(raw.minSheetsPerForm)
        : DEFAULT_SETTINGS.minSheetsPerForm,
    maxOverrunPercent:
      typeof raw.maxOverrunPercent === 'number' &&
      Number.isFinite(raw.maxOverrunPercent) &&
      raw.maxOverrunPercent >= 0
        ? Math.min(500, Math.round(raw.maxOverrunPercent))
        : DEFAULT_SETTINGS.maxOverrunPercent,
    canvasViewMode:
      raw.canvasViewMode === 'blocks' || raw.canvasViewMode === 'preview'
        ? raw.canvasViewMode
        : DEFAULT_SETTINGS.canvasViewMode,
    activePresetId:
      typeof raw.activePresetId === 'string' && raw.activePresetId.length > 0
        ? raw.activePresetId
        : DEFAULT_SETTINGS.activePresetId,
    language: raw.language === 'en' ? 'en' : DEFAULT_SETTINGS.language,
  };
}

export class IndexedDBAdapter implements StorageAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private memoryFallback = new Map<string, string>();

  private isIndexedDBAvailable(): boolean {
    try {
      return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
    } catch {
      return false;
    }
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise((resolve, reject) => {
      if (!this.isIndexedDBAvailable()) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }

      try {
        const request = window.indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };

        request.onsuccess = () => {
          resolve(request.result);
        };

        request.onerror = () => {
          reject(request.error ?? new Error('Failed to open IndexedDB'));
        };
      } catch (err) {
        reject(err);
      }
    });

    return this.dbPromise;
  }

  private readLocalFallback<T>(key: string): T | null {
    try {
      const raw =
        typeof window !== 'undefined' && window.localStorage
          ? window.localStorage.getItem(`${LS_PREFIX}${key}`)
          : this.memoryFallback.get(key) ?? null;
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  private writeLocalFallback<T>(key: string, value: T): void {
    const serialized = JSON.stringify(value);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(`${LS_PREFIX}${key}`, serialized);
        return;
      }
    } catch {
      // Ignore quota / security errors in sandboxed iframes
    }
    this.memoryFallback.set(key, serialized);
  }

  private async getRecord<T>(key: string): Promise<T | null> {
    try {
      const db = await this.openDatabase();
      return await new Promise<T | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return this.readLocalFallback<T>(key);
    }
  }

  private async setRecord<T>(key: string, value: T): Promise<void> {
    // Always mirror to localStorage fallback as well for maximum resilience
    this.writeLocalFallback(key, value);
    try {
      const db = await this.openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // Fallback already persisted above
    }
  }

  async getPresets(): Promise<SheetPreset[]> {
    const stored = await this.getRecord<SheetPreset[]>(KEY_PRESETS);
    if (Array.isArray(stored) && stored.length > 0) {
      return clonePresets(stored);
    }
    const seeded = clonePresets(DEFAULT_PRESETS);
    await this.savePresets(seeded);
    return seeded;
  }

  async savePresets(presets: SheetPreset[]): Promise<void> {
    await this.setRecord(KEY_PRESETS, clonePresets(presets));
  }

  async getSettings(): Promise<ImpositionSettings> {
    const stored = await this.getRecord<Partial<ImpositionSettings>>(KEY_SETTINGS);
    const sanitized = sanitizeSettings(stored);
    if (!stored) {
      await this.saveSettings(sanitized);
    }
    return sanitized;
  }

  async saveSettings(settings: ImpositionSettings): Promise<void> {
    await this.setRecord(KEY_SETTINGS, sanitizeSettings(settings));
  }
}

export const storageAdapter: StorageAdapter = new IndexedDBAdapter();
