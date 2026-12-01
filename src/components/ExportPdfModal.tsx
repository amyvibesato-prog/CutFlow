import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  FileDown,
  Files,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import type {
  ImpositionResult,
  ImpositionSettings,
  PrintJobItem,
  SheetPreset,
  ToastType,
} from '../types/cutflow';
import {
  exportImpositionToPdf,
  formatSlugLine,
  type ExportPdfOptions,
} from '../utils/pdfExporter';
import { useI18n } from '../i18n/I18nContext';

interface ExportPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  impositionResult: ImpositionResult | null;
  jobsById: Map<string, PrintJobItem>;
  activePreset: SheetPreset;
  settings: ImpositionSettings;
  isResultStale: boolean;
  onNotify: (type: ToastType, message: string) => void;
}

export const ExportPdfModal: React.FC<ExportPdfModalProps> = ({
  isOpen,
  onClose,
  impositionResult,
  jobsById,
  activePreset,
  settings,
  isResultStale,
  onNotify,
}) => {
  const { t } = useI18n();
  const [mode, setMode] = useState<'single' | 'separate'>('single');
  const [includeCropMarks, setIncludeCropMarks] = useState(
    settings.cropMarks.enabled
  );
  const [includeSlugLine, setIncludeSlugLine] = useState(true);
  const [includeBleed, setIncludeBleed] = useState(true);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setIncludeCropMarks(settings.cropMarks.enabled);
    setIncludeSlugLine(true);
    setIncludeBleed(true);
    setIsExporting(false);
  }, [isOpen, settings.cropMarks.enabled]);

  useEffect(() => {
    if (!isOpen || isExporting) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isExporting, onClose]);

  const slugPreview = useMemo(() => {
    if (!impositionResult || impositionResult.forms.length === 0) return '';
    return formatSlugLine(
      impositionResult.forms[0],
      impositionResult.totalForms,
      activePreset
    );
  }, [impositionResult, activePreset]);

  if (!isOpen || !impositionResult || impositionResult.forms.length === 0) {
    return null;
  }

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);

    try {
      const options: ExportPdfOptions = {
        mode,
        includeCropMarks,
        includeSlugLine,
        includeBleed,
      };
      const jobsRecord = Object.fromEntries(jobsById.entries());
      const fileCount = await exportImpositionToPdf(
        impositionResult.forms,
        jobsRecord,
        activePreset,
        settings,
        options
      );
      onNotify(
        'success',
        mode === 'single'
          ? t('toast.pdfExportSingle', { pages: impositionResult.totalForms })
          : t('toast.pdfExportSeparate', { count: fileCount })
      );
      onClose();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t('toast.pdfExportFallbackErr');
      onNotify('error', t('toast.pdfExportErr', { message }));
    } finally {
      setIsExporting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-pdf-modal-title"
        className="w-full max-w-lg rounded-lg bg-[#161B22] border border-[#30363D] shadow-2xl shadow-black/70 overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#21262D]">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileDown className="w-4 h-4 text-[#3B82F6] shrink-0" />
            <h2
              id="export-pdf-modal-title"
              className="text-[15px] font-semibold text-[#E6EDF3] truncate"
            >
              {t('exportPdf.title')}
            </h2>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1.5 rounded-md text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto cutflow-scroll max-h-[75vh]">
          {/* Mandatory Beta / Work-in-Progress Warning Banner */}
          <div
            role="alert"
            className="rounded-md bg-amber-500/10 border border-amber-500/40 px-3.5 py-3 flex items-start gap-2.5 text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-[12px] leading-relaxed">
              <div className="font-semibold text-amber-100">
                {t('exportPdf.betaTitle')}
              </div>
              <p className="text-amber-200/90">
                {t('exportPdf.betaBody')}
              </p>
            </div>
          </div>

          {/* Stale Calculation Notice */}
          {isResultStale && (
            <div className="rounded-md bg-[#F59E0B]/10 border border-[#F59E0B]/35 px-3 py-2 flex items-center gap-2 text-[12px] text-[#FBBF24]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{t('exportPdf.staleWarning')}</span>
            </div>
          )}

          {/* Export Mode Cards */}
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-[#8B949E]">
              {t('exportPdf.fileModeLabel')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMode('single')}
                className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                  mode === 'single'
                    ? 'bg-[#1C2128] border-[#3B82F6]'
                    : 'bg-[#11161D] border-[#30363D] hover:border-[#484F58]'
                }`}
              >
                <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#E6EDF3]">
                  <FileText
                    className={`w-4 h-4 shrink-0 ${
                      mode === 'single' ? 'text-[#3B82F6]' : 'text-[#8B949E]'
                    }`}
                  />
                  <span>{t('exportPdf.singleTitle')}</span>
                </div>
                <p className="mt-1 text-[11.5px] text-[#8B949E] leading-snug">
                  {t('exportPdf.singleDesc')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('separate')}
                className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                  mode === 'separate'
                    ? 'bg-[#1C2128] border-[#3B82F6]'
                    : 'bg-[#11161D] border-[#30363D] hover:border-[#484F58]'
                }`}
              >
                <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#E6EDF3]">
                  <Files
                    className={`w-4 h-4 shrink-0 ${
                      mode === 'separate' ? 'text-[#3B82F6]' : 'text-[#8B949E]'
                    }`}
                  />
                  <span>{t('exportPdf.separateTitle')}</span>
                </div>
                <p className="mt-1 text-[11.5px] text-[#8B949E] leading-snug">
                  {t('exportPdf.separateDesc')}
                </p>
              </button>
            </div>
          </div>

          {/* Options Checkboxes */}
          <div className="space-y-2.5 pt-1">
            <div className="text-[12px] font-medium text-[#8B949E]">
              {t('exportPdf.optionsLabel')}
            </div>

            <button
              type="button"
              role="checkbox"
              aria-checked={includeCropMarks}
              onClick={() => setIncludeCropMarks((prev) => !prev)}
              className="w-full flex items-center gap-2.5 text-left cursor-pointer group"
            >
              <span
                className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                  includeCropMarks
                    ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                    : 'bg-[#0D1117] border-[#484F58] group-hover:border-[#8B949E]'
                }`}
              >
                {includeCropMarks && <Check className="w-3 h-3 stroke-[2.5]" />}
              </span>
              <span className="text-[12.5px] text-[#E6EDF3]">
                {t('exportPdf.optCropMarks')}
              </span>
            </button>

            <div className="space-y-1.5">
              <button
                type="button"
                role="checkbox"
                aria-checked={includeSlugLine}
                onClick={() => setIncludeSlugLine((prev) => !prev)}
                className="w-full flex items-center gap-2.5 text-left cursor-pointer group"
              >
                <span
                  className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                    includeSlugLine
                      ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                      : 'bg-[#0D1117] border-[#484F58] group-hover:border-[#8B949E]'
                  }`}
                >
                  {includeSlugLine && <Check className="w-3 h-3 stroke-[2.5]" />}
                </span>
                <span className="text-[12.5px] text-[#E6EDF3]">
                  {t('exportPdf.optSlugLine')}
                </span>
              </button>

              {includeSlugLine && slugPreview && (
                <div className="ml-6 px-2.5 py-1.5 rounded bg-[#0D1117] border border-[#21262D] font-mono text-[10.5px] text-[#8B949E] truncate tabular-nums">
                  {slugPreview}
                </div>
              )}
            </div>

            <button
              type="button"
              role="checkbox"
              aria-checked={includeBleed}
              onClick={() => setIncludeBleed((prev) => !prev)}
              className="w-full flex items-center gap-2.5 text-left cursor-pointer group"
            >
              <span
                className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                  includeBleed
                    ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                    : 'bg-[#0D1117] border-[#484F58] group-hover:border-[#8B949E]'
                }`}
              >
                {includeBleed && <Check className="w-3 h-3 stroke-[2.5]" />}
              </span>
              <span className="text-[12.5px] text-[#E6EDF3]">
                {t('exportPdf.optBleed')}
              </span>
            </button>
          </div>

          {/* Summary Strip */}
          <div className="rounded-md bg-[#11161D] border border-[#21262D] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#8B949E] tabular-nums">
            <span>
              {t('exportPdf.summaryFormat')}{' '}
              <strong className="font-medium text-[#E6EDF3]">
                {activePreset.name} ({activePreset.widthMm}×{activePreset.heightMm} {t('common.mm')})
              </strong>
            </span>
            <span>
              {t('exportPdf.summaryForms')}{' '}
              <strong className="font-medium text-[#E6EDF3]">
                {impositionResult.totalForms} {t('common.pcs')}
              </strong>
              <span className="mx-1.5 text-[#484F58]">·</span>
              {t('exportPdf.summaryRun')}{' '}
              <strong className="font-medium text-[#E6EDF3]">
                {impositionResult.totalNetSheets} {t('common.sheets')}
              </strong>
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-[#11161D] border-t border-[#21262D]">
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            className="h-8 px-3.5 rounded-md border border-[#30363D] bg-[#1C2128] text-[12.5px] font-medium text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer disabled:opacity-45"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleExport()}
            className="h-8 px-4 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[12.5px] font-medium text-white flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t('exportPdf.generating')}</span>
              </>
            ) : (
              <>
                <FileDown className="w-3.5 h-3.5" />
                <span>{t('exportPdf.submit')}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
