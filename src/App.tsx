import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DetailedReportModal } from './components/DetailedReportModal';
import { ExportPdfModal } from './components/ExportPdfModal';
import { QueuePanel } from './components/QueuePanel';
import { SetAllQuantityModal } from './components/SetAllQuantityModal';
import { SettingsReportPanel } from './components/SettingsReportPanel';
import { SheetCanvas, type CanvasCommand } from './components/SheetCanvas';
import type { SavedLayoutSnapshot } from './components/canvas/SavedLayoutsPopover';
import { SheetFormatModal } from './components/SheetFormatModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { TitleBar } from './components/TitleBar';
import { Toolbar } from './components/Toolbar';
import { UpdateModal } from './components/UpdateModal';
import { ConfirmModal } from './components/ui/ConfirmModal';
import { ToastContainer } from './components/ui/ToastContainer';
import { runImposition, runImpositionVariants } from './engine/impositionEngine';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { I18nProvider } from './i18n/I18nContext';
import { translate, type TranslationKey } from './i18n/translations';
import type { Locale } from './i18n/types';
import {
  DEFAULT_PRESETS,
  DEFAULT_SETTINGS,
  storageAdapter,
} from './storage/StorageAdapter';
import type {
  ImpositionResult,
  ImpositionSettings,
  PrintJobItem,
  RasterSizeMode,
  SheetPreset,
  ToastMessage,
  ToastType,
} from './types/cutflow';
import type { UpdaterStatusPayload } from './types/desktop';
import { normalizeColorChannels } from './utils/colorChannels';
import { exportConfigJson, parseAndValidateConfigJson } from './utils/configBackup';
import {
  collectFilesFromDataTransfer,
  parsePrintJobFile,
  partitionSupportedFiles,
  recalculateRasterItem,
} from './utils/fileParser';
import {
  cycleAllFormsLayoutVariants,
  cycleFormLayoutVariant,
  removeFrameFromForm,
  replaceFrameJobOnForm,
  swapFramesOnForm,
} from './utils/formMutations';

export default function App() {
  const [presets, setPresets] = useState<SheetPreset[]>(DEFAULT_PRESETS);
  const [settings, setSettings] = useState<ImpositionSettings>(DEFAULT_SETTINGS);
  const [queue, setQueue] = useState<PrintJobItem[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [processingProgress, setProcessingProgress] = useState<{
    processed: number;
    total: number;
  } | null>(null);

  const [impositionResult, setImpositionResult] = useState<ImpositionResult | null>(
    null
  );
  const [savedSnapshots, setSavedSnapshots] = useState<SavedLayoutSnapshot[]>([]);
  const snapshotSeqRef = useRef(0);
  const planVariantsRef = useRef<{
    plans: ImpositionResult[];
    index: number;
  } | null>(null);
  const [activeFormIndex, setActiveFormIndex] = useState(0);
  const [isResultStale, setIsResultStale] = useState(false);

  const [isFormatsModalOpen, setIsFormatsModalOpen] = useState(false);
  const [isSetAllQtyOpen, setIsSetAllQtyOpen] = useState(false);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isDetailedReportOpen, setIsDetailedReportOpen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);

  const isElectron = Boolean(window.cutflowDesktop?.isElectron);
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [isMaximized, setIsMaximized] = useState(false);
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatusPayload>({
    state: 'idle',
  });

  useEffect(() => {
    const api = window.cutflowDesktop;
    if (!api) return;

    void api.getVersion().then((ver) => {
      if (ver) setAppVersion(ver);
    });
    void api.isMaximized().then(setIsMaximized);

    const unsubMax = api.onMaximizedChanged(setIsMaximized);
    const unsubUpd = api.onUpdaterStatus((payload) => {
      setUpdaterStatus(payload);
      if (payload.state === 'available' && payload.version) {
        const skipped = localStorage.getItem('cutflow_skipped_update_version');
        if (skipped !== payload.version) {
          setIsUpdateModalOpen(true);
        }
      }
    });

    return () => {
      unsubMax();
      unsubUpd();
    };
  }, []);

  const [showCutLines, setShowCutLines] = useState(true);
  const [showCropMarks, setShowCropMarks] = useState(true);
  const [canvasCommand, setCanvasCommand] = useState<CanvasCommand | null>(null);
  const canvasCommandSeqRef = useRef(0);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const colorCounterRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (type: ToastType, message: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, 3800);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(settings.language, key, params),
    [settings.language]
  );

  // Hydrate presets and settings from StorageAdapter (IndexedDB with localStorage fallback)
  useEffect(() => {
    let active = true;

    async function hydrate() {
      try {
        const [loadedPresets, loadedSettings] = await Promise.all([
          storageAdapter.getPresets(),
          storageAdapter.getSettings(),
        ]);

        if (!active) return;

        const safePresets = loadedPresets.length > 0 ? loadedPresets : DEFAULT_PRESETS;
        const activeExists = safePresets.some(
          (p) => p.id === loadedSettings.activePresetId
        );
        const reconciledSettings: ImpositionSettings = activeExists
          ? loadedSettings
          : { ...loadedSettings, activePresetId: safePresets[0].id };

        setPresets(safePresets);
        setSettings(reconciledSettings);
      } catch {
        // Keep defaults if storage read fails unexpectedly
      }
    }

    void hydrate();

    return () => {
      active = false;
      toastTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      toastTimersRef.current.clear();
    };
  }, []);

  const activePreset = useMemo(() => {
    return presets.find((p) => p.id === settings.activePresetId) ?? presets[0];
  }, [presets, settings.activePresetId]);

  const enabledCount = useMemo(() => {
    return queue.filter((item) => item.enabled).length;
  }, [queue]);

  const jobsById = useMemo(() => {
    return new Map(queue.map((item) => [item.id, item]));
  }, [queue]);

  const markStaleIfCalculated = useCallback(() => {
    setImpositionResult((current) => {
      if (current) setIsResultStale(true);
      return current;
    });
  }, []);

  const handleUpdateSettings = useCallback(
    (nextSettings: ImpositionSettings) => {
      const affectsLayout =
        nextSettings.gutterMm !== settings.gutterMm ||
        nextSettings.priority !== settings.priority ||
        nextSettings.formEconomyPriority !== settings.formEconomyPriority ||
        nextSettings.considerColorChannels !== settings.considerColorChannels ||
        nextSettings.cropMarks.enabled !== settings.cropMarks.enabled ||
        nextSettings.cropMarks.lengthMm !== settings.cropMarks.lengthMm ||
        nextSettings.cropMarks.thicknessMm !== settings.cropMarks.thicknessMm ||
        nextSettings.cropMarks.offsetMm !== settings.cropMarks.offsetMm;

      setSettings(nextSettings);
      void storageAdapter.saveSettings(nextSettings);

      if (affectsLayout) {
        markStaleIfCalculated();
      }
    },
    [settings, markStaleIfCalculated]
  );

  const handleChangeLanguage = useCallback(
    (nextLocale: Locale) => {
      if (nextLocale === settings.language) return;
      const nextSettings: ImpositionSettings = {
        ...settings,
        language: nextLocale,
      };
      setSettings(nextSettings);
      void storageAdapter.saveSettings(nextSettings);
    },
    [settings]
  );

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      if (presetId === settings.activePresetId) return;
      const nextSettings: ImpositionSettings = {
        ...settings,
        activePresetId: presetId,
      };
      setSettings(nextSettings);
      void storageAdapter.saveSettings(nextSettings);
      markStaleIfCalculated();
    },
    [settings, markStaleIfCalculated]
  );

  const handleSavePreset = useCallback(
    (preset: SheetPreset, isNew: boolean) => {
      setPresets((prev) => {
        const nextPresets = isNew
          ? [...prev, preset]
          : prev.map((item) => (item.id === preset.id ? preset : item));
        void storageAdapter.savePresets(nextPresets);
        return nextPresets;
      });

      if (isNew || settings.activePresetId !== preset.id) {
        const nextSettings: ImpositionSettings = {
          ...settings,
          activePresetId: preset.id,
        };
        setSettings(nextSettings);
        void storageAdapter.saveSettings(nextSettings);
      }

      if (preset.id === settings.activePresetId || isNew) {
        markStaleIfCalculated();
      }

      showToast(
        'success',
        isNew
          ? t('toast.presetAdded', { name: preset.name })
          : t('toast.presetSaved', { name: preset.name })
      );
    },
    [settings, showToast, markStaleIfCalculated, t]
  );

  const handleDuplicatePreset = useCallback(
    (source: SheetPreset): SheetPreset => {
      const copySuffix = settings.language === 'en' ? '(copy)' : '(копія)';
      const duplicate: SheetPreset = {
        ...source,
        id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${source.name} ${copySuffix}`,
        margins: { ...source.margins },
      };

      setPresets((prev) => {
        const nextPresets = [...prev, duplicate];
        void storageAdapter.savePresets(nextPresets);
        return nextPresets;
      });

      const nextSettings: ImpositionSettings = {
        ...settings,
        activePresetId: duplicate.id,
      };
      setSettings(nextSettings);
      void storageAdapter.saveSettings(nextSettings);
      markStaleIfCalculated();

      showToast('success', t('toast.presetDuplicated', { name: duplicate.name }));
      return duplicate;
    },
    [settings, showToast, markStaleIfCalculated, t]
  );

  const handleDeletePreset = useCallback(
    (id: string) => {
      if (presets.length <= 1) {
        showToast('error', t('toast.presetDeleteLastErr'));
        return;
      }

      const target = presets.find((p) => p.id === id);
      const nextPresets = presets.filter((p) => p.id !== id);
      setPresets(nextPresets);
      void storageAdapter.savePresets(nextPresets);

      if (settings.activePresetId === id && nextPresets[0]) {
        const nextSettings: ImpositionSettings = {
          ...settings,
          activePresetId: nextPresets[0].id,
        };
        setSettings(nextSettings);
        void storageAdapter.saveSettings(nextSettings);
        markStaleIfCalculated();
      }

      if (target) {
        showToast('info', t('toast.presetDeleted', { name: target.name }));
      }
    },
    [presets, settings, showToast, markStaleIfCalculated, t]
  );

  const handleExportConfig = useCallback(() => {
    const fileName = exportConfigJson(presets, settings);
    showToast('success', t('toast.configExported', { file: fileName }));
  }, [presets, settings, showToast, t]);

  const handleImportConfig = useCallback(
    (rawText: string) => {
      const result = parseAndValidateConfigJson(rawText, settings.language);
      if ('error' in result) {
        showToast('error', result.error);
        return;
      }

      setPresets(result.presets);
      setSettings(result.settings);
      void storageAdapter.savePresets(result.presets);
      void storageAdapter.saveSettings(result.settings);
      markStaleIfCalculated();
      showToast(
        'success',
        t('toast.configImported', { count: result.presets.length })
      );
    },
    [settings.language, showToast, markStaleIfCalculated, t]
  );

  const handleIngestFiles = useCallback(
    async (rawFiles: File[]) => {
      if (rawFiles.length === 0) return;

      const { supported, skippedCount } = partitionSupportedFiles(rawFiles);
      if (skippedCount > 0) {
        showToast('info', t('toast.skippedUnsupported', { count: skippedCount }));
      }

      if (supported.length === 0) {
        return;
      }

      setProcessingProgress({ processed: 0, total: supported.length });
      let addedCount = 0;
      let firstAddedId: string | null = null;

      for (let i = 0; i < supported.length; i += 1) {
        const file = supported[i];
        try {
          const parsedItem = await parsePrintJobFile(
            file,
            colorCounterRef.current,
            settings.language
          );
          colorCounterRef.current += 1;
          addedCount += 1;
          if (!firstAddedId) {
            firstAddedId = parsedItem.id;
          }
          setQueue((prev) => [...prev, parsedItem]);
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : t('toast.fileReadErr', { name: file.name });
          showToast('error', message);
        } finally {
          setProcessingProgress({ processed: i + 1, total: supported.length });
        }
      }

      setProcessingProgress(null);

      if (firstAddedId) {
        setSelectedJobId((prev) => prev ?? firstAddedId);
      }

      if (addedCount > 0) {
        markStaleIfCalculated();
        showToast(
          'success',
          addedCount === 1
            ? t('toast.addedOneJob')
            : t('toast.addedManyJobs', { count: addedCount })
        );
      }
    },
    [settings.language, showToast, markStaleIfCalculated, t]
  );

  const handleDropDataTransfer = useCallback(
    async (dataTransfer: DataTransfer) => {
      const files = await collectFilesFromDataTransfer(dataTransfer);
      await handleIngestFiles(files);
    },
    [handleIngestFiles]
  );

  const handleToggleEnabled = useCallback(
    (id: string) => {
      setQueue((prev) =>
        prev.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item))
      );
      markStaleIfCalculated();
    },
    [markStaleIfCalculated]
  );

  const handleUpdateQuantity = useCallback(
    (id: string, quantity: number) => {
      const safeQty = Math.max(1, Math.round(quantity));
      setQueue((prev) =>
        prev.map((item) => (item.id === id ? { ...item, quantity: safeQty } : item))
      );
      markStaleIfCalculated();
    },
    [markStaleIfCalculated]
  );

  const handleToggleLockRotation = useCallback(
    (id: string) => {
      setQueue((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, lockRotation: !item.lockRotation } : item
        )
      );
      markStaleIfCalculated();
    },
    [markStaleIfCalculated]
  );

  const handleUpdateColorChannels = useCallback(
    (id: string, channels: string[]) => {
      const normalized = normalizeColorChannels(channels);
      setQueue((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, colorChannels: normalized, colorDetectedAuto: false }
            : item
        )
      );
      markStaleIfCalculated();
    },
    [markStaleIfCalculated]
  );

  const handleUpdateRasterSize = useCallback(
    (
      id: string,
      mode: RasterSizeMode,
      dpi?: number,
      widthMm?: number,
      heightMm?: number
    ) => {
      setQueue((prev) =>
        prev.map((item) =>
          item.id === id
            ? recalculateRasterItem(item, mode, dpi, widthMm, heightMm)
            : item
        )
      );
      markStaleIfCalculated();
    },
    [markStaleIfCalculated]
  );

  const handleDeleteJob = useCallback(
    (id: string) => {
      setQueue((prev) => {
        const next = prev.filter((item) => item.id !== id);
        setSelectedJobId((currentSelected) => {
          if (currentSelected !== id) return currentSelected;
          return next[0]?.id ?? null;
        });
        return next;
      });
      markStaleIfCalculated();
    },
    [markStaleIfCalculated]
  );

  const handleApplyBatchQuantity = useCallback(
    (quantity: number, onlyEnabled: boolean) => {
      const safeQty = Math.max(1, Math.round(quantity));
      let updatedCount = 0;
      setQueue((prev) =>
        prev.map((item) => {
          if (onlyEnabled && !item.enabled) return item;
          updatedCount += 1;
          return { ...item, quantity: safeQty };
        })
      );
      markStaleIfCalculated();
      showToast('success', t('toast.batchQtyApplied', { qty: safeQty, count: updatedCount }));
    },
    [showToast, markStaleIfCalculated, t]
  );

  const handleConfirmClearQueue = useCallback(() => {
    setQueue([]);
    setSelectedJobId(null);
    setImpositionResult(null);
    setSavedSnapshots([]);
    snapshotSeqRef.current = 0;
    planVariantsRef.current = null;
    setActiveFormIndex(0);
    setIsResultStale(false);
    setIsClearConfirmOpen(false);
    showToast('info', t('toast.queueCleared'));
  }, [showToast, t]);

  const handleCalculateLayout = useCallback(() => {
    const result = runImposition(queue, activePreset, settings);
    setImpositionResult(result);
    planVariantsRef.current = null;
    setActiveFormIndex(0);
    setIsResultStale(false);

    if (result.forms.length === 0) {
      showToast(
        'error',
        result.unfittedJobs.length > 0
          ? t('toast.calcNoneFit')
          : t('toast.calcNoEnabled')
      );
      return;
    }

    const totalGross =
      result.totalNetSheets + result.totalForms * settings.makereadySheets;
    const belowMinForms =
      settings.minSheetsPerForm > 0
        ? result.forms.filter((f) => f.copies < settings.minSheetsPerForm)
        : [];

    if (belowMinForms.length > 0) {
      const list = belowMinForms
        .map(
          (f) =>
            `${t('common.formNumber', { n: f.formNumber })} (${f.copies} ${t('common.sheets')})`
        )
        .join(', ');
      showToast(
        'error',
        t('panel.belowMinWarning', { min: settings.minSheetsPerForm, list })
      );
    } else if (result.unfittedJobs.length > 0) {
      showToast(
        'info',
        t('toast.calcWithUnfitted', {
          forms: result.totalForms,
          gross: totalGross,
          unfitted: result.unfittedJobs.length,
        })
      );
    } else {
      showToast(
        'success',
        t('toast.calcSuccess', {
          forms: result.totalForms,
          gross: totalGross,
          util: result.averageUtilizationPercent,
        })
      );
    }
  }, [queue, activePreset, settings, showToast, t]);

  const hasLayout = Boolean(impositionResult && impositionResult.forms.length > 0);
  const formsCount = impositionResult?.forms.length ?? 0;
  const hasOpenModal =
    isFormatsModalOpen ||
    isSetAllQtyOpen ||
    isClearConfirmOpen ||
    isExportModalOpen ||
    isDetailedReportOpen ||
    isShortcutsModalOpen ||
    isUpdateModalOpen;

  const issueCanvasCommand = useCallback((type: CanvasCommand['type']) => {
    canvasCommandSeqRef.current += 1;
    setCanvasCommand({ id: canvasCommandSeqRef.current, type });
  }, []);

  const handleSwapFrames = useCallback(
    (frameIdA: string, frameIdB: string) => {
      setImpositionResult((prev) => {
        if (!prev) return prev;
        return swapFramesOnForm(
          prev,
          activeFormIndex,
          frameIdA,
          frameIdB,
          activePreset,
          jobsById,
          settings
        );
      });
      showToast('success', t('frameEdit.toastSwapped'));
    },
    [activeFormIndex, activePreset, jobsById, settings, showToast, t]
  );

  const handleReplaceFrameJob = useCallback(
    (frameId: string, targetJobId: string) => {
      const targetJob = jobsById.get(targetJobId);
      if (!targetJob) return;
      setImpositionResult((prev) => {
        if (!prev) return prev;
        return replaceFrameJobOnForm(
          prev,
          activeFormIndex,
          frameId,
          targetJob,
          activePreset,
          jobsById,
          settings
        );
      });
      setSelectedJobId(targetJob.id);
      showToast('success', t('frameEdit.toastReplaced', { name: targetJob.fileName }));
    },
    [activeFormIndex, activePreset, jobsById, settings, showToast, t]
  );

  const handleRemoveFrame = useCallback(
    (frameId: string) => {
      setImpositionResult((prev) => {
        if (!prev) return prev;
        return removeFrameFromForm(
          prev,
          activeFormIndex,
          frameId,
          activePreset,
          jobsById,
          settings
        );
      });
      showToast('info', t('frameEdit.toastRemoved'));
    },
    [activeFormIndex, activePreset, jobsById, settings, showToast, t]
  );

  const handleOpenOriginalJob = useCallback(
    async (item: PrintJobItem) => {
      const api = window.cutflowDesktop;
      if (api?.openExternalFile) {
        const res = await api.openExternalFile({
          filePath: item.sourceFilePath,
          fileName: item.fileName,
          bytes: item.sourceBytes,
        });
        if (!res.ok) {
          showToast('error', t('queue.openOriginalErr', { name: item.fileName }));
        }
        return;
      }
      // Browser fallback
      if (item.sourceBytes && item.sourceBytes.length > 0) {
        const blob = new Blob([new Uint8Array(item.sourceBytes)], {
          type: item.mimeType || 'application/octet-stream',
        });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener,noreferrer');
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        showToast('error', t('queue.openOriginalErr', { name: item.fileName }));
      }
    },
    [showToast, t]
  );

  const handleCycleFormLayout = useCallback(() => {
    if (!impositionResult) return;
    const outcome = cycleFormLayoutVariant(
      impositionResult,
      activeFormIndex,
      activePreset,
      queue,
      jobsById,
      settings
    );
    if (!outcome.changed) {
      showToast('info', t('canvas.toastLayoutSingle'));
      return;
    }
    setImpositionResult(outcome.result);
    const updatedForm = outcome.result.forms[activeFormIndex];
    showToast(
      'info',
      t('canvas.toastLayoutVariant', {
        current: outcome.variantIndex + 1,
        total: outcome.totalVariants,
        util: updatedForm?.utilizationPercent.toFixed(1) ?? '0',
        cuts: updatedForm?.cutLines.length ?? 0,
      })
    );
  }, [impositionResult, activeFormIndex, activePreset, queue, jobsById, settings, showToast, t]);

  const handleSaveSnapshot = useCallback(() => {
    if (!impositionResult || impositionResult.forms.length === 0) return;
    snapshotSeqRef.current += 1;
    const nextNumber = snapshotSeqRef.current;
    const cloned = structuredClone(impositionResult);
    const entry: SavedLayoutSnapshot = {
      id: `snap-${Date.now()}-${nextNumber}`,
      index: nextNumber,
      savedAt: Date.now(),
      presetName: activePreset.name,
      activeFormIndex,
      result: cloned,
    };
    setSavedSnapshots((prev) => [entry, ...prev]);
    showToast(
      'success',
      t('canvas.toastSnapshotSaved', {
        n: nextNumber,
        forms: cloned.totalForms,
        sheets: cloned.totalNetSheets,
      })
    );
  }, [impositionResult, activePreset.name, activeFormIndex, showToast, t]);

  const handleRestoreSnapshot = useCallback(
    (snapshotId: string) => {
      const target = savedSnapshots.find((s) => s.id === snapshotId);
      if (!target) return;
      const restored = structuredClone(target.result);
      setImpositionResult(restored);
      setActiveFormIndex(
        Math.min(
          target.activeFormIndex,
          Math.max(0, restored.forms.length - 1)
        )
      );
      planVariantsRef.current = null;
      setIsResultStale(false);
      showToast(
        'info',
        t('canvas.toastSnapshotRestored', {
          n: target.index,
          forms: restored.totalForms,
          sheets: restored.totalNetSheets,
        })
      );
    },
    [savedSnapshots, showToast, t]
  );

  const handleDeleteSnapshot = useCallback((snapshotId: string) => {
    setSavedSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
  }, []);

  const handleClearSnapshots = useCallback(() => {
    setSavedSnapshots([]);
  }, []);

  const handleCycleAllFormsLayout = useCallback(() => {
    if (!impositionResult) return;

    // Build full alternative multi-form plans (different sorting, ganging, and cutting orientations)
    let cache = planVariantsRef.current;
    if (!cache || cache.plans.length === 0) {
      const plans = runImpositionVariants(queue, activePreset, settings);
      cache = { plans, index: 0 };
      planVariantsRef.current = cache;
    }

    if (cache.plans.length > 1) {
      const nextIdx = (cache.index + 1) % cache.plans.length;
      cache.index = nextIdx;
      const nextPlan = structuredClone(cache.plans[nextIdx]);
      setImpositionResult(nextPlan);
      setActiveFormIndex((prev) => Math.min(prev, Math.max(0, nextPlan.forms.length - 1)));
      setIsResultStale(false);
      showToast(
        'info',
        t('canvas.toastAllPlansSwitched', {
          current: nextIdx + 1,
          total: cache.plans.length,
          forms: nextPlan.totalForms,
          sheets: nextPlan.totalNetSheets,
          util: nextPlan.averageUtilizationPercent.toFixed(1),
        })
      );
      return;
    }

    // Fallback: cycle frame placements inside each form if only 1 global plan exists
    const outcome = cycleAllFormsLayoutVariants(
      impositionResult,
      activePreset,
      queue,
      jobsById,
      settings
    );
    if (outcome.changedFormsCount === 0) {
      showToast('info', t('canvas.toastAllLayoutsNone'));
      return;
    }
    setImpositionResult(outcome.result);
    showToast(
      'info',
      t('canvas.toastAllLayoutsChanged', { count: outcome.changedFormsCount })
    );
  }, [impositionResult, activePreset, queue, jobsById, settings, showToast, t]);

  useKeyboardShortcuts({
    hasOpenModal,
    canCalculate: enabledCount > 0,
    canExportPdf: hasLayout,
    canOpenReport: hasLayout,
    formsCount,
    onCalculateLayout: handleCalculateLayout,
    onOpenExportPdf: () => setIsExportModalOpen(true),
    onFitCanvas: () => issueCanvasCommand('fit'),
    onZoomIn: () => issueCanvasCommand('zoom-in'),
    onZoomOut: () => issueCanvasCommand('zoom-out'),
    onToggleViewMode: () =>
      handleUpdateSettings({
        ...settings,
        canvasViewMode: settings.canvasViewMode === 'preview' ? 'blocks' : 'preview',
      }),
    onPrevForm: () => {
      if (formsCount <= 0) return;
      setActiveFormIndex((prev) => (prev - 1 + formsCount) % formsCount);
    },
    onNextForm: () => {
      if (formsCount <= 0) return;
      setActiveFormIndex((prev) => (prev + 1) % formsCount);
    },
    onToggleCutLines: () => setShowCutLines((prev) => !prev),
    onToggleCropMarks: () => {
      if (settings.cropMarks.enabled) {
        setShowCropMarks((prev) => !prev);
      }
    },
    onOpenDetailedReport: () => setIsDetailedReportOpen(true),
    onOpenShortcuts: () => setIsShortcutsModalOpen(true),
  });

  return (
    <I18nProvider locale={settings.language} onChangeLocale={handleChangeLanguage}>
      <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0D1117] text-[#E6EDF3]">
      <TitleBar
        appVersion={appVersion}
        isElectron={isElectron}
        isMaximized={isMaximized}
        updaterStatus={updaterStatus}
        onMinimize={() => void window.cutflowDesktop?.minimize()}
        onToggleMaximize={() => void window.cutflowDesktop?.toggleMaximize()}
        onClose={() => void window.cutflowDesktop?.close()}
        onOpenUpdates={() => setIsUpdateModalOpen(true)}
      />
      <Toolbar
        presets={presets}
        activePresetId={activePreset.id}
        onSelectPreset={handleSelectPreset}
        onOpenFormats={() => setIsFormatsModalOpen(true)}
        onAddFiles={(files) => void handleIngestFiles(files)}
        onRequestClearQueue={() => setIsClearConfirmOpen(true)}
        queueCount={queue.length}
        enabledCount={enabledCount}
        hasLayout={hasLayout}
        onCalculateLayout={handleCalculateLayout}
        onExportPdf={() => setIsExportModalOpen(true)}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <QueuePanel
          items={queue}
          selectedJobId={selectedJobId}
          processingProgress={processingProgress}
          onSelectJob={setSelectedJobId}
          onToggleEnabled={handleToggleEnabled}
          onUpdateQuantity={handleUpdateQuantity}
          onToggleLockRotation={handleToggleLockRotation}
          onUpdateColorChannels={handleUpdateColorChannels}
          onUpdateRasterSize={handleUpdateRasterSize}
          onOpenOriginalJob={(item) => void handleOpenOriginalJob(item)}
          onDeleteJob={handleDeleteJob}
          onAddFiles={(files) => void handleIngestFiles(files)}
          onDropDataTransfer={(dt) => void handleDropDataTransfer(dt)}
          onOpenSetAllQuantity={() => setIsSetAllQtyOpen(true)}
        />

        <SheetCanvas
          preset={activePreset}
          viewMode={settings.canvasViewMode}
          onChangeViewMode={(mode) =>
            handleUpdateSettings({
              ...settings,
              canvasViewMode: mode,
            })
          }
          forms={impositionResult?.forms ?? []}
          activeFormIndex={activeFormIndex}
          onSelectForm={setActiveFormIndex}
          queue={queue}
          jobsById={jobsById}
          selectedJobId={selectedJobId}
          onSelectJob={setSelectedJobId}
          onSwapFrames={handleSwapFrames}
          onReplaceFrameJob={handleReplaceFrameJob}
          onRemoveFrame={handleRemoveFrame}
          onCycleFormLayout={handleCycleFormLayout}
          onCycleAllFormsLayout={handleCycleAllFormsLayout}
          savedSnapshots={savedSnapshots}
          onSaveSnapshot={handleSaveSnapshot}
          onRestoreSnapshot={handleRestoreSnapshot}
          onDeleteSnapshot={handleDeleteSnapshot}
          onClearSnapshots={handleClearSnapshots}
          cropMarks={settings.cropMarks}
          showCutLines={showCutLines}
          onToggleCutLines={() => setShowCutLines((prev) => !prev)}
          showCropMarks={showCropMarks}
          onToggleCropMarks={() => setShowCropMarks((prev) => !prev)}
          canvasCommand={canvasCommand}
          onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
        />

        <SettingsReportPanel
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          impositionResult={impositionResult}
          activeFormIndex={activeFormIndex}
          onSelectForm={setActiveFormIndex}
          isResultStale={isResultStale}
          onOpenDetailedReport={() => setIsDetailedReportOpen(true)}
        />
      </div>

      <SheetFormatModal
        isOpen={isFormatsModalOpen}
        presets={presets}
        activePresetId={activePreset.id}
        onClose={() => setIsFormatsModalOpen(false)}
        onSavePreset={handleSavePreset}
        onDuplicatePreset={handleDuplicatePreset}
        onDeletePreset={handleDeletePreset}
        onSelectActivePreset={handleSelectPreset}
        onExportConfig={handleExportConfig}
        onImportConfig={handleImportConfig}
      />

      <SetAllQuantityModal
        isOpen={isSetAllQtyOpen}
        onClose={() => setIsSetAllQtyOpen(false)}
        onApply={handleApplyBatchQuantity}
      />

      <ConfirmModal
        isOpen={isClearConfirmOpen}
        title={t('confirm.clearQueueTitle')}
        message={t('confirm.clearQueueMsg')}
        confirmLabel={t('confirm.clearQueueBtn')}
        cancelLabel={t('common.cancel')}
        variant="danger"
        onCancel={() => setIsClearConfirmOpen(false)}
        onConfirm={handleConfirmClearQueue}
      />

      <ExportPdfModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        impositionResult={impositionResult}
        jobsById={jobsById}
        activePreset={activePreset}
        settings={settings}
        isResultStale={isResultStale}
        onNotify={showToast}
      />

      <DetailedReportModal
        isOpen={isDetailedReportOpen}
        onClose={() => setIsDetailedReportOpen(false)}
        impositionResult={impositionResult}
        queue={queue}
        activePreset={activePreset}
        settings={settings}
        isResultStale={isResultStale}
        onSelectForm={setActiveFormIndex}
        onNotify={showToast}
      />

      <ShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      <UpdateModal
        isOpen={isUpdateModalOpen}
        appVersion={appVersion}
        isElectron={isElectron}
        status={updaterStatus}
        onClose={() => setIsUpdateModalOpen(false)}
        onCheck={() => void window.cutflowDesktop?.checkForUpdates()}
        onDownload={() => void window.cutflowDesktop?.downloadUpdate()}
        onInstall={() => void window.cutflowDesktop?.installUpdate()}
        onSkipVersion={(version) => {
          localStorage.setItem('cutflow_skipped_update_version', version);
        }}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    </I18nProvider>
  );
}
