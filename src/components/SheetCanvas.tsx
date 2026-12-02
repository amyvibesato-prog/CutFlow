import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Bookmark,
  Crosshair,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import {
  getPrintableArea,
  type CanvasViewMode,
  type CropMarkSettings,
  type ImpositionForm,
  type PlacedFrame,
  type PrintJobItem,
  type SheetPreset,
} from '../types/cutflow';
import { generateCropMarks } from '../utils/cropMarks';
import { canSwapFrames, getCompatibleJobsForSlot } from '../utils/formMutations';
import { useI18n } from '../i18n/I18nContext';
import {
  SavedLayoutsPopover,
  type SavedLayoutSnapshot,
} from './canvas/SavedLayoutsPopover';
import { SheetFrameLayer } from './canvas/SheetFrameLayer';
import { CustomSelect } from './ui/CustomSelect';

export interface CanvasCommand {
  id: number;
  type: 'fit' | 'zoom-in' | 'zoom-out';
}

interface SheetCanvasProps {
  preset: SheetPreset;
  viewMode: CanvasViewMode;
  onChangeViewMode: (mode: CanvasViewMode) => void;
  forms: ImpositionForm[];
  activeFormIndex: number;
  onSelectForm: (index: number) => void;
  queue: PrintJobItem[];
  jobsById: Map<string, PrintJobItem>;
  selectedJobId: string | null;
  onSelectJob: (jobId: string | null) => void;
  onSwapFrames: (frameIdA: string, frameIdB: string) => void;
  onReplaceFrameJob: (frameId: string, targetJobId: string) => void;
  onRemoveFrame: (frameId: string) => void;
  onCycleFormLayout: () => void;
  onCycleAllFormsLayout: () => void;
  savedSnapshots: SavedLayoutSnapshot[];
  onSaveSnapshot: () => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onClearSnapshots: () => void;
  cropMarks: CropMarkSettings;
  showCutLines: boolean;
  onToggleCutLines: () => void;
  showCropMarks: boolean;
  onToggleCropMarks: () => void;
  canvasCommand?: CanvasCommand | null;
  onOpenShortcuts: () => void;
}

const BASE_PX_PER_MM = 1.35;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 6.0;

interface ViewportTransform {
  zoom: number;
  panX: number;
  panY: number;
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export const SheetCanvas: React.FC<SheetCanvasProps> = ({
  preset,
  viewMode,
  onChangeViewMode,
  forms,
  activeFormIndex,
  onSelectForm,
  queue,
  jobsById,
  selectedJobId,
  onSelectJob,
  onSwapFrames,
  onReplaceFrameJob,
  onRemoveFrame,
  onCycleFormLayout,
  onCycleAllFormsLayout,
  savedSnapshots,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onClearSnapshots,
  cropMarks,
  showCutLines,
  onToggleCutLines,
  showCropMarks,
  onToggleCropMarks,
  canvasCommand,
  onOpenShortcuts,
}) => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({
    clientX: 0,
    clientY: 0,
    panX: 0,
    panY: 0,
    clickedJobId: null as string | null,
    clickedFrameId: null as string | null,
  });
  const hasInitializedRef = useRef(false);
  const lastPresetIdRef = useRef<string>(preset.id);

  const [isPanning, setIsPanning] = useState(false);
  const [cursorMm, setCursorMm] = useState<{ x: number; y: number } | null>(null);
  const [hoveredFrame, setHoveredFrame] = useState<PlacedFrame | null>(null);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [swapSourceFrameId, setSwapSourceFrameId] = useState<string | null>(null);
  const [isSnapshotsOpen, setIsSnapshotsOpen] = useState(false);
  const restoreBtnRef = useRef<HTMLButtonElement | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [transform, setTransform] = useState<ViewportTransform>({
    zoom: 1,
    panX: 80,
    panY: 48,
  });

  const printable = getPrintableArea(preset);
  const activeForm = forms.length > 0 ? forms[activeFormIndex] ?? forms[0] : null;

  // Clear hover tooltip and frame selection when switching forms or clearing layout
  useEffect(() => {
    setHoveredFrame(null);
    setSelectedFrameId(null);
    setSwapSourceFrameId(null);
  }, [activeForm?.id, forms.length]);

  useEffect(() => {
    if (!swapSourceFrameId && !selectedFrameId) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (swapSourceFrameId) {
          setSwapSourceFrameId(null);
        } else {
          setSelectedFrameId(null);
        }
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [swapSourceFrameId, selectedFrameId]);

  const selectedFrame = useMemo(() => {
    if (!activeForm || !selectedFrameId) return null;
    return activeForm.frames.find((f) => f.id === selectedFrameId) ?? null;
  }, [activeForm, selectedFrameId]);

  const swapEligibleFrameIds = useMemo(() => {
    const ids = new Set<string>();
    if (!activeForm || !swapSourceFrameId) return ids;
    const src = activeForm.frames.find((f) => f.id === swapSourceFrameId);
    if (!src) return ids;
    for (const candidate of activeForm.frames) {
      if (canSwapFrames(src, candidate, jobsById)) {
        ids.add(candidate.id);
      }
    }
    return ids;
  }, [activeForm, swapSourceFrameId, jobsById]);

  const hasAnySwappableFrame = useMemo(() => {
    if (!activeForm || !selectedFrame) return false;
    return activeForm.frames.some((f) => canSwapFrames(selectedFrame, f, jobsById));
  }, [activeForm, selectedFrame, jobsById]);

  const compatibleReplaceJobs = useMemo(() => {
    if (!selectedFrame) return [];
    return getCompatibleJobsForSlot(selectedFrame, queue);
  }, [selectedFrame, queue]);

  const cropMarkSegments = useMemo(() => {
    if (!activeForm || !showCropMarks || !cropMarks.enabled) return [];
    return generateCropMarks(activeForm.frames, preset, cropMarks);
  }, [activeForm, showCropMarks, cropMarks, preset]);

  const fitToView = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const paddingX = 110;
    const paddingY = 96;
    const availW = Math.max(120, rect.width - paddingX);
    const availH = Math.max(120, rect.height - paddingY);

    const scaleX = availW / preset.widthMm;
    const scaleY = availH / preset.heightMm;
    const fitPxPerMm = Math.min(scaleX, scaleY);
    const nextZoom = clampZoom(fitPxPerMm / BASE_PX_PER_MM);
    const effectiveScale = nextZoom * BASE_PX_PER_MM;

    const sheetPxW = preset.widthMm * effectiveScale;
    const sheetPxH = preset.heightMm * effectiveScale;

    setTransform({
      zoom: nextZoom,
      panX: (rect.width - sheetPxW) / 2,
      panY: (rect.height - sheetPxH) / 2 + 6,
    });
  }, [preset.widthMm, preset.heightMm]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!hasInitializedRef.current || lastPresetIdRef.current !== preset.id) {
      lastPresetIdRef.current = preset.id;
      hasInitializedRef.current = true;
      fitToView();
    }

    const observer = new ResizeObserver(() => {
      if (!hasInitializedRef.current) {
        hasInitializedRef.current = true;
        fitToView();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [preset.id, fitToView]);

  const zoomAtPoint = useCallback(
    (nextZoomRaw: number, anchorX: number, anchorY: number) => {
      setTransform((prev) => {
        const nextZoom = clampZoom(nextZoomRaw);
        const prevScale = prev.zoom * BASE_PX_PER_MM;
        const nextScale = nextZoom * BASE_PX_PER_MM;

        const worldX = (anchorX - prev.panX) / prevScale;
        const worldY = (anchorY - prev.panY) / prevScale;

        return {
          zoom: nextZoom,
          panX: anchorX - worldX * nextScale,
          panY: anchorY - worldY * nextScale,
        };
      });
    },
    []
  );

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const anchorX = event.clientX - rect.left;
    const anchorY = event.clientY - rect.top;

    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomAtPoint(transform.zoom * factor, anchorX, anchorY);
  };

  const handleStepZoom = useCallback((direction: 1 | -1) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const anchorX = rect.width / 2;
    const anchorY = rect.height / 2;
    const factor = direction > 0 ? 1.2 : 1 / 1.2;

    setTransform((prev) => {
      const nextZoom = clampZoom(prev.zoom * factor);
      const prevScale = prev.zoom * BASE_PX_PER_MM;
      const nextScale = nextZoom * BASE_PX_PER_MM;

      const worldX = (anchorX - prev.panX) / prevScale;
      const worldY = (anchorY - prev.panY) / prevScale;

      return {
        zoom: nextZoom,
        panX: anchorX - worldX * nextScale,
        panY: anchorY - worldY * nextScale,
      };
    });
  }, []);

  useEffect(() => {
    if (!canvasCommand) return;
    if (canvasCommand.type === 'fit') {
      fitToView();
    } else if (canvasCommand.type === 'zoom-in') {
      handleStepZoom(1);
    } else if (canvasCommand.type === 'zoom-out') {
      handleStepZoom(-1);
    }
  }, [canvasCommand, fitToView, handleStepZoom]);

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const targetEl = event.target as Element | null;
    const frameGroup = targetEl?.closest('[data-frame-job-id]');
    const clickedJobId = frameGroup?.getAttribute('data-frame-job-id') ?? null;
    const clickedFrameId = frameGroup?.getAttribute('data-frame-id') ?? null;

    isPanningRef.current = true;
    setIsPanning(true);
    panStartRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      panX: transform.panX,
      panY: transform.panY,
      clickedJobId,
      clickedFrameId,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (svg) {
      const rect = svg.getBoundingClientRect();
      const scale = transform.zoom * BASE_PX_PER_MM;
      const xMm = (event.clientX - rect.left - transform.panX) / scale;
      const yMm = (event.clientY - rect.top - transform.panY) / scale;

      if (xMm >= 0 && xMm <= preset.widthMm && yMm >= 0 && yMm <= preset.heightMm) {
        setCursorMm({ x: xMm, y: yMm });
      } else {
        setCursorMm(null);
      }
    }

    if (!isPanningRef.current) return;
    const dx = event.clientX - panStartRef.current.clientX;
    const dy = event.clientY - panStartRef.current.clientY;
    if (Math.hypot(dx, dy) >= 4) {
      setHoveredFrame(null);
    }
    setTransform((prev) => ({
      ...prev,
      panX: panStartRef.current.panX + dx,
      panY: panStartRef.current.panY + dy,
    }));
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!isPanningRef.current) return;
    isPanningRef.current = false;
    setIsPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const dx = event.clientX - panStartRef.current.clientX;
    const dy = event.clientY - panStartRef.current.clientY;
    if (Math.hypot(dx, dy) < 4) {
      const { clickedFrameId, clickedJobId } = panStartRef.current;
      if (swapSourceFrameId) {
        if (clickedFrameId && swapEligibleFrameIds.has(clickedFrameId)) {
          onSwapFrames(swapSourceFrameId, clickedFrameId);
          setSelectedFrameId(clickedFrameId);
        }
        setSwapSourceFrameId(null);
        return;
      }
      setSelectedFrameId(clickedFrameId);
      onSelectJob(clickedJobId);
    }
  };

  const handleHoverFrame = useCallback(
    (frame: PlacedFrame | null, event?: React.PointerEvent<SVGGElement>) => {
      if (isPanningRef.current) {
        setHoveredFrame(null);
        return;
      }
      setHoveredFrame(frame);
      if (frame && event && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setTooltipPos({
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
        });
      }
    },
    []
  );

  const effectiveScale = transform.zoom * BASE_PX_PER_MM;
  const px = (screenPx: number) => screenPx / effectiveScale;
  const dimOffset = px(18);
  const tickLen = px(6);
  const arrowSize = px(4.5);
  const fontSize = px(12);

  const workW = Math.max(0, printable.widthMm);
  const workH = Math.max(0, printable.heightMm);
  const zoomPercent = Math.round(transform.zoom * 100);

  const containerW = containerRef.current?.clientWidth ?? 800;
  const containerH = containerRef.current?.clientHeight ?? 600;
  const tooltipLeft = Math.max(10, Math.min(tooltipPos.x + 14, containerW - 310));
  const tooltipTop = Math.max(10, Math.min(tooltipPos.y + 14, containerH - 64));

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-[#0D1117] h-full overflow-hidden">
      {/* Canvas Sub-header Strip */}
      <div className="h-10 shrink-0 bg-[#161B22] border-b border-[#21262D] px-4 flex items-center justify-between gap-3 select-none">
        {/* Form Tabs Strip */}
        <div className="flex items-center gap-5 h-full min-w-0 overflow-x-auto cutflow-scroll">
          {forms.length === 0 ? (
            <button
              type="button"
              className="relative h-full flex items-center text-[12.5px] font-medium text-[#E6EDF3] whitespace-nowrap shrink-0 cursor-default"
            >
              <span>{t('canvas.emptyTab')}</span>
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#3B82F6] rounded-t" />
            </button>
          ) : (
            forms.map((form, idx) => {
              const isActive = idx === activeFormIndex;
              const localizedFormName = t('common.formNumber', { n: form.formNumber });
              return (
                <button
                  key={form.id}
                  type="button"
                  onClick={() => onSelectForm(idx)}
                  className={`relative h-full flex items-center text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                    isActive
                      ? 'text-[#E6EDF3]'
                      : 'text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  <span>
                    {t('canvas.formTab', {
                      formName: localizedFormName,
                      copies: form.copies,
                    })}
                  </span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#3B82F6] rounded-t" />
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Right Controls: Layer Toggles + View Mode Switch */}
        <div className="flex items-center gap-2 shrink-0">
          {activeForm && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={onCycleFormLayout}
                title={t('canvas.cycleLayoutTitle')}
                className="h-7 px-2 rounded-md border border-[#30363D] bg-[#0D1117] hover:bg-[#1C2128] hover:border-[#3B82F6]/60 text-[11.5px] font-medium text-[#E6EDF3] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#3B82F6]" />
                <span>{t('canvas.cycleLayoutBtn')}</span>
              </button>
              <button
                type="button"
                onClick={onCycleAllFormsLayout}
                title={t('canvas.cycleAllLayoutsTitle')}
                className="h-7 px-2 rounded-md border border-[#30363D] bg-[#0D1117] hover:bg-[#1C2128] hover:border-[#10B981]/60 text-[11.5px] font-medium text-[#8B949E] hover:text-[#E6EDF3] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3 text-[#10B981]" />
                <span>{t('canvas.cycleAllLayoutsBtn')}</span>
              </button>
              <button
                type="button"
                onClick={onSaveSnapshot}
                title={t('canvas.saveSnapshotTitle')}
                className={`h-7 px-2 rounded-md border text-[11.5px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  savedSnapshots.length > 0
                    ? 'bg-[#3B82F6]/15 border-[#3B82F6]/45 text-[#93C5FD]'
                    : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#1C2128]'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>{t('canvas.saveSnapshotBtn')}</span>
              </button>
              {savedSnapshots.length > 0 && (
                <button
                  ref={restoreBtnRef}
                  type="button"
                  onClick={() => setIsSnapshotsOpen((prev) => !prev)}
                  title={t('canvas.snapshotsTitle', { count: savedSnapshots.length })}
                  className="h-7 px-2 rounded-md border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-[11.5px] font-medium text-amber-200 flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap tabular-nums"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {t('canvas.restoreSnapshotBtn')} ({savedSnapshots.length})
                  </span>
                </button>
              )}
            </div>
          )}

          <SavedLayoutsPopover
            isOpen={isSnapshotsOpen && savedSnapshots.length > 0}
            anchorEl={restoreBtnRef.current}
            snapshots={savedSnapshots}
            onClose={() => setIsSnapshotsOpen(false)}
            onRestore={onRestoreSnapshot}
            onDelete={onDeleteSnapshot}
            onClearAll={() => {
              onClearSnapshots();
              setIsSnapshotsOpen(false);
            }}
          />

          <button
            type="button"
            onClick={onToggleCutLines}
            title={t('canvas.cutsTitle')}
            className={`h-7 px-2 rounded-md border text-[11.5px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              showCutLines
                ? 'bg-[#10B981]/15 border-[#10B981]/45 text-[#34D399]'
                : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3]'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>{t('canvas.cutsBtn')}</span>
          </button>

          <button
            type="button"
            disabled={!cropMarks.enabled}
            onClick={onToggleCropMarks}
            title={
              !cropMarks.enabled
                ? t('canvas.marksDisabledTitle')
                : t('canvas.marksTitle')
            }
            className={`h-7 px-2 rounded-md border text-[11.5px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
              !cropMarks.enabled
                ? 'bg-[#0D1117] border-[#21262D] text-[#484F58] cursor-not-allowed'
                : showCropMarks
                  ? 'bg-[#1C2128] border-[#3B82F6]/60 text-[#E6EDF3] cursor-pointer'
                  : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>{t('canvas.marksBtn')}</span>
          </button>

          <div
            role="group"
            aria-label={t('canvas.viewModeAria')}
            className="flex items-center p-0.5 rounded-md bg-[#0D1117] border border-[#30363D] shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangeViewMode('preview')}
              className={`px-2.5 py-1 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'preview'
                  ? 'bg-[#21262D] text-[#E6EDF3]'
                  : 'text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              {t('canvas.previewMode')}
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('blocks')}
              className={`px-2.5 py-1 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'blocks'
                  ? 'bg-[#21262D] text-[#E6EDF3]'
                  : 'text-[#8B949E] hover:text-[#E6EDF3]'
              }`}
            >
              {t('canvas.blocksMode')}
            </button>
          </div>
        </div>
      </div>

      {/* Interactive SVG Viewport */}
      <div
        ref={containerRef}
        onWheel={handleWheel}
        className="relative flex-1 min-h-0 cutflow-dot-grid overflow-hidden select-none"
      >
        {/* Floating Zoom Controls */}
        <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
          <div className="flex items-center h-7 rounded-md bg-[#161B22]/95 border border-[#30363D] shadow-lg shadow-black/40 overflow-hidden">
            <button
              type="button"
              onClick={() => handleStepZoom(-1)}
              aria-label={t('canvas.zoomOut')}
              title={t('canvas.zoomOutShort')}
              className="w-7 h-full flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[12px] font-medium text-[#E6EDF3] tabular-nums min-w-[46px] text-center border-x border-[#21262D]">
              {zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => handleStepZoom(1)}
              aria-label={t('canvas.zoomIn')}
              title={t('canvas.zoomInShort')}
              className="w-7 h-full flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={fitToView}
            className="h-7 px-2.5 rounded-md bg-[#161B22]/95 border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12px] font-medium text-[#E6EDF3] shadow-lg shadow-black/40 transition-colors cursor-pointer whitespace-nowrap"
          >
            {t('canvas.fit')}
          </button>
        </div>

        {/* SVG Sheet Canvas */}
        <svg
          ref={svgRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (!isPanningRef.current) setCursorMm(null);
            setHoveredFrame(null);
          }}
          className={`w-full h-full block touch-none ${
            isPanning ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <defs>
            <filter id="sheet-shadow" x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#000000" floodOpacity="0.45" />
            </filter>
          </defs>

          <g
            transform={`translate(${transform.panX}, ${transform.panY}) scale(${effectiveScale})`}
          >
            {/* 1. Outer Physical Sheet & Non-printable Margin Band */}
            <rect
              x={0}
              y={0}
              width={preset.widthMm}
              height={preset.heightMm}
              fill="#9CA3AF"
              stroke="#6E7681"
              strokeWidth={px(1)}
              filter="url(#sheet-shadow)"
            />

            {/* Top Gripper Margin (Клапан) highlighted in red */}
            {preset.margins.top > 0 && (
              <g pointerEvents="none">
                <rect
                  x={0}
                  y={0}
                  width={preset.widthMm}
                  height={preset.margins.top}
                  fill="#DC2626"
                  fillOpacity={0.78}
                />
                <line
                  x1={0}
                  y1={preset.margins.top}
                  x2={preset.widthMm}
                  y2={preset.margins.top}
                  stroke="#EF4444"
                  strokeWidth={px(1.2)}
                />
              </g>
            )}

            {/* Inner Printable Working Field */}
            {workW > 0 && workH > 0 && (
              <rect
                x={preset.margins.left}
                y={preset.margins.top}
                width={workW}
                height={workH}
                fill="#11161D"
                stroke={!activeForm && viewMode === 'blocks' ? '#3B82F6' : '#484F58'}
                strokeWidth={px(!activeForm && viewMode === 'blocks' ? 1.25 : 1)}
                strokeDasharray={
                  !activeForm && viewMode === 'blocks'
                    ? `${px(5)} ${px(4)}`
                    : undefined
                }
              />
            )}

            {/* Empty-layout Blocks mode printable dimensions */}
            {!activeForm && viewMode === 'blocks' && workW > 0 && workH > 0 && (
              <g pointerEvents="none">
                <text
                  x={preset.margins.left + workW / 2}
                  y={preset.margins.top + workH / 2 - px(6)}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#8B949E"
                  fontSize={px(12.5)}
                  fontWeight={500}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {t('canvas.emptyPrintable', { w: workW, h: workH })}
                </text>
                <text
                  x={preset.margins.left + workW / 2}
                  y={preset.margins.top + workH / 2 + px(12)}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#6E7681"
                  fontSize={px(11)}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {t('canvas.emptyMargins', {
                    top: preset.margins.top,
                    bottom: preset.margins.bottom,
                    left: preset.margins.left,
                    right: preset.margins.right,
                  })}
                </text>
              </g>
            )}

            {/* 2. Placed Frames Layer */}
            {activeForm && (
              <SheetFrameLayer
                frames={activeForm.frames}
                jobsById={jobsById}
                viewMode={viewMode}
                selectedJobId={selectedJobId}
                selectedFrameId={selectedFrameId}
                swapSourceFrameId={swapSourceFrameId}
                swapEligibleFrameIds={swapEligibleFrameIds}
                hoveredFrameId={hoveredFrame?.id ?? null}
                effectiveScale={effectiveScale}
                onHoverFrame={handleHoverFrame}
              />
            )}

            {/* 3. Crop Marks Layer */}
            {cropMarkSegments.length > 0 && (
              <g pointerEvents="none">
                {cropMarkSegments.map((seg, idx) => (
                  <line
                    key={`cm-${idx}`}
                    x1={seg.x1}
                    y1={seg.y1}
                    x2={seg.x2}
                    y2={seg.y2}
                    stroke="#E6EDF3"
                    strokeOpacity={0.85}
                    strokeWidth={Math.max(cropMarks.thicknessMm, px(0.9))}
                    strokeLinecap="butt"
                  />
                ))}
              </g>
            )}

            {/* 4. Guillotine Cut Lines Layer */}
            {activeForm && showCutLines && activeForm.cutLines.length > 0 && (
              <g pointerEvents="none">
                {activeForm.cutLines.map((cut) => {
                  const x1 = cut.orientation === 'horizontal' ? cut.startMm : cut.positionMm;
                  const y1 = cut.orientation === 'horizontal' ? cut.positionMm : cut.startMm;
                  const x2 = cut.orientation === 'horizontal' ? cut.endMm : cut.positionMm;
                  const y2 = cut.orientation === 'horizontal' ? cut.positionMm : cut.endMm;

                  return (
                    <line
                      key={cut.id}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#10B981"
                      strokeOpacity={cut.isPrimaryShelfCut ? 0.9 : 0.55}
                      strokeWidth={cut.isPrimaryShelfCut ? px(1.5) : px(1.05)}
                      strokeDasharray={
                        cut.isPrimaryShelfCut
                          ? `${px(5)} ${px(3.5)}`
                          : `${px(3.5)} ${px(3)}`
                      }
                    />
                  );
                })}
              </g>
            )}

            {/* Top Technical Dimension Line */}
            <g pointerEvents="none" stroke="#484F58" strokeWidth={px(1)}>
              <line x1={0} y1={-px(4)} x2={0} y2={-dimOffset - tickLen / 2} />
              <line
                x1={preset.widthMm}
                y1={-px(4)}
                x2={preset.widthMm}
                y2={-dimOffset - tickLen / 2}
              />
              <line x1={0} y1={-dimOffset} x2={preset.widthMm} y2={-dimOffset} />
              <polyline
                points={`${arrowSize},${-dimOffset - arrowSize / 2} 0,${-dimOffset} ${arrowSize},${
                  -dimOffset + arrowSize / 2
                }`}
                fill="none"
              />
              <polyline
                points={`${preset.widthMm - arrowSize},${-dimOffset - arrowSize / 2} ${
                  preset.widthMm
                },${-dimOffset} ${preset.widthMm - arrowSize},${-dimOffset + arrowSize / 2}`}
                fill="none"
              />
            </g>
            <g pointerEvents="none">
              <rect
                x={preset.widthMm / 2 - px(32)}
                y={-dimOffset - px(9)}
                width={px(64)}
                height={px(18)}
                fill="#0D1117"
              />
              <text
                x={preset.widthMm / 2}
                y={-dimOffset}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#8B949E"
                fontSize={fontSize}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {`${preset.widthMm} ${t('common.mm')}`}
              </text>
            </g>

            {/* Left Technical Dimension Line */}
            <g pointerEvents="none" stroke="#484F58" strokeWidth={px(1)}>
              <line x1={-px(4)} y1={0} x2={-dimOffset - tickLen / 2} y2={0} />
              <line
                x1={-px(4)}
                y1={preset.heightMm}
                x2={-dimOffset - tickLen / 2}
                y2={preset.heightMm}
              />
              <line x1={-dimOffset} y1={0} x2={-dimOffset} y2={preset.heightMm} />
              <polyline
                points={`${-dimOffset - arrowSize / 2},${arrowSize} ${-dimOffset},0 ${
                  -dimOffset + arrowSize / 2
                },${arrowSize}`}
                fill="none"
              />
              <polyline
                points={`${-dimOffset - arrowSize / 2},${
                  preset.heightMm - arrowSize
                } ${-dimOffset},${preset.heightMm} ${-dimOffset + arrowSize / 2},${
                  preset.heightMm - arrowSize
                }`}
                fill="none"
              />
            </g>
            <g
              pointerEvents="none"
              transform={`translate(${-dimOffset}, ${preset.heightMm / 2}) rotate(-90)`}
            >
              <rect
                x={-px(32)}
                y={-px(9)}
                width={px(64)}
                height={px(18)}
                fill="#0D1117"
              />
              <text
                x={0}
                y={0}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#8B949E"
                fontSize={fontSize}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {`${preset.heightMm} ${t('common.mm')}`}
              </text>
            </g>
          </g>
        </svg>

        {/* Floating Manual Frame Edit Bar */}
        {activeForm && selectedFrame && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-lg bg-[#161B22]/95 border border-[#30363D] shadow-2xl shadow-black/70 px-3 py-1.5 backdrop-blur-sm max-w-[94%]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: selectedFrame.colorTag }}
              />
              <span className="text-[11.5px] font-mono text-[#3B82F6] font-semibold shrink-0">
                #{selectedFrame.indexOnForm}
              </span>
              <span className="text-[12px] text-[#E6EDF3] font-medium truncate max-w-[160px]">
                {selectedFrame.fileName}
              </span>
            </div>

            <div className="h-4 w-px bg-[#30363D] shrink-0" />

            {swapSourceFrameId === selectedFrame.id ? (
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] text-[#10B981] whitespace-nowrap">
                  {t('frameEdit.swapHint')}
                </span>
                <button
                  type="button"
                  onClick={() => setSwapSourceFrameId(null)}
                  className="px-2 py-1 text-[11px] rounded border border-[#30363D] text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {t('frameEdit.swapCancel')}
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!hasAnySwappableFrame}
                  onClick={() => setSwapSourceFrameId(selectedFrame.id)}
                  title={
                    hasAnySwappableFrame
                      ? t('frameEdit.swapBtn')
                      : t('frameEdit.swapUnavailable')
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium rounded border border-[#30363D] bg-[#0D1117] text-[#E6EDF3] hover:bg-[#21262D] hover:border-[#3B82F6]/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>{t('frameEdit.swapBtn')}</span>
                </button>

                {compatibleReplaceJobs.length > 0 && (
                  <CustomSelect
                    value=""
                    placeholder={t('frameEdit.replacePlaceholder')}
                    options={compatibleReplaceJobs.map((job) => ({
                      value: job.id,
                      label: job.fileName,
                      sublabel: `${job.trimWidthMm}×${job.trimHeightMm} ${t('common.mm')}`,
                    }))}
                    onChange={(targetJobId) => {
                      if (targetJobId) {
                        onReplaceFrameJob(selectedFrame.id, targetJobId);
                      }
                    }}
                    className="w-[175px] text-[11.5px]"
                  />
                )}

                <button
                  type="button"
                  disabled={activeForm.frames.length <= 1}
                  onClick={() => {
                    onRemoveFrame(selectedFrame.id);
                    setSelectedFrameId(null);
                  }}
                  title={
                    activeForm.frames.length > 1
                      ? t('frameEdit.removeBtn')
                      : t('frameEdit.removeLastHint')
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] rounded border border-[#30363D] bg-[#0D1117] text-[#8B949E] hover:text-red-400 hover:border-red-500/50 hover:bg-red-500/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setSwapSourceFrameId(null);
                setSelectedFrameId(null);
              }}
              aria-label={t('common.close')}
              className="p-1 rounded text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Floating Frame Hover Tooltip */}
        {hoveredFrame && !isPanning && (
          <div
            style={{
              left: `${tooltipLeft}px`,
              top: `${tooltipTop}px`,
            }}
            className="pointer-events-none absolute z-30 max-w-[300px] rounded-md bg-[#161B22]/95 border border-[#30363D] shadow-xl shadow-black/60 px-3 py-2 text-[12px] backdrop-blur-[2px]"
          >
            <div className="font-medium text-[#E6EDF3] truncate tabular-nums">
              {hoveredFrame.fileName} · X: {hoveredFrame.xMm.toFixed(1)} {t('common.mm')}, Y:{' '}
              {hoveredFrame.yMm.toFixed(1)} {t('common.mm')} · #{hoveredFrame.indexOnForm}
            </div>
            <div className="mt-0.5 text-[11px] text-[#8B949E] tabular-nums">
              {hoveredFrame.trimWidthMm}×{hoveredFrame.trimHeightMm} {t('common.mm')}
              {hoveredFrame.bleedMm > 0 &&
                t('canvas.tooltipBleed', { mm: hoveredFrame.bleedMm })}
              {hoveredFrame.rotated && t('canvas.tooltipRotated')}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Slim Status Bar */}
      <div className="h-7 shrink-0 bg-[#161B22] border-t border-[#21262D] px-3.5 flex items-center justify-between gap-3 text-[11.5px] text-[#8B949E] tabular-nums select-none">
        <span className="truncate">
          {preset.name}
          <span className="mx-1.5 text-[#484F58]">·</span>
          {t('canvas.statusPrintable', { w: workW, h: workH })}
          {activeForm && (
            <>
              <span className="mx-1.5 text-[#484F58]">·</span>
              {t('canvas.statusForm', {
                formName: t('common.formNumber', { n: activeForm.formNumber }),
                frames: activeForm.frames.length,
                util: activeForm.utilizationPercent,
              })}
            </>
          )}
          <span className="mx-1.5 text-[#484F58]">·</span>
          {t('canvas.statusCursor', {
            pos: cursorMm
              ? `${cursorMm.x.toFixed(1)}, ${cursorMm.y.toFixed(1)} ${t('common.mm')}`
              : '—',
          })}
        </span>

        <button
          type="button"
          onClick={onOpenShortcuts}
          title={t('canvas.shortcutsTitle')}
          className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0D1117] hover:bg-[#21262D] border border-[#30363D] text-[11px] font-medium text-[#8B949E] hover:text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="font-mono text-[#3B82F6]">?</span>
          <span>{t('canvas.shortcutsBtn')}</span>
        </button>
      </div>
    </main>
  );
};
