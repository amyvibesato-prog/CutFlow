import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Copy,
  Eye,
  FileSpreadsheet,
  Layers,
  Printer,
  X,
} from 'lucide-react';
import type {
  ImpositionResult,
  ImpositionSettings,
  PrintJobItem,
  SheetPreset,
  ToastType,
} from '../types/cutflow';
import { getPrintableArea } from '../types/cutflow';
import {
  formatChannelsShortLabel,
  getChannelDotColor,
  normalizeColorChannels,
} from '../utils/colorChannels';
import { openOrDownloadCuttingSheet } from '../utils/cuttingSheetExporter';
import { useI18n } from '../i18n/I18nContext';
import { formatUnfittedReason } from '../i18n/translations';

interface DetailedReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  impositionResult: ImpositionResult | null;
  queue: PrintJobItem[];
  activePreset: SheetPreset;
  settings: ImpositionSettings;
  isResultStale: boolean;
  onSelectForm: (index: number) => void;
  onNotify: (type: ToastType, message: string) => void;
}

type ReportTab = 'forms' | 'jobs';

interface JobPlacementRef {
  formNumber: number;
  slotsOnForm: number;
  copies: number;
}

interface AggregatedJobRow {
  jobId: string;
  fileName: string;
  colorTag: string;
  trimWidthMm: number;
  trimHeightMm: number;
  colorChannels: string[];
  ordered: number;
  produced: number;
  placements: JobPlacementRef[];
}

export const DetailedReportModal: React.FC<DetailedReportModalProps> = ({
  isOpen,
  onClose,
  impositionResult,
  queue,
  activePreset,
  settings,
  isResultStale,
  onSelectForm,
  onNotify,
}) => {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<ReportTab>('forms');

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const printableArea = useMemo(
    () => getPrintableArea(activePreset),
    [activePreset]
  );

  const jobsById = useMemo(() => {
    const map = new Map<string, PrintJobItem>();
    for (const item of queue) {
      map.set(item.id, item);
    }
    return map;
  }, [queue]);

  const aggregatedJobRows = useMemo<AggregatedJobRow[]>(() => {
    if (!impositionResult) return [];

    const producedByJob = new Map<
      string,
      {
        produced: number;
        placements: JobPlacementRef[];
        fallbackName: string;
        fallbackColor: string;
        fallbackWidth: number;
        fallbackHeight: number;
        fallbackChannels: string[];
      }
    >();

    for (const form of impositionResult.forms) {
      for (const entry of form.breakdown) {
        const sampleFrame = form.frames.find((f) => f.jobId === entry.jobId);
        const existing = producedByJob.get(entry.jobId);
        if (existing) {
          existing.produced += entry.totalProduced;
          existing.placements.push({
            formNumber: form.formNumber,
            slotsOnForm: entry.slotsOnForm,
            copies: form.copies,
          });
        } else {
          producedByJob.set(entry.jobId, {
            produced: entry.totalProduced,
            placements: [
              {
                formNumber: form.formNumber,
                slotsOnForm: entry.slotsOnForm,
                copies: form.copies,
              },
            ],
            fallbackName: entry.fileName,
            fallbackColor: entry.colorTag,
            fallbackWidth: sampleFrame?.trimWidthMm ?? 0,
            fallbackHeight: sampleFrame?.trimHeightMm ?? 0,
            fallbackChannels: normalizeColorChannels(form.colorChannels),
          });
        }
      }
    }

    const unfittedIds = new Set(
      impositionResult.unfittedJobs.map((u) => u.jobId)
    );

    const rows: AggregatedJobRow[] = [];
    const seenIds = new Set<string>();

    for (const item of queue) {
      if (!item.enabled || item.quantity <= 0 || unfittedIds.has(item.id)) {
        continue;
      }
      const stats = producedByJob.get(item.id);
      if (!stats && isResultStale) {
        continue;
      }
      seenIds.add(item.id);
      rows.push({
        jobId: item.id,
        fileName: item.fileName,
        colorTag: item.colorTag,
        trimWidthMm: item.trimWidthMm,
        trimHeightMm: item.trimHeightMm,
        colorChannels: normalizeColorChannels(item.colorChannels),
        ordered: item.quantity,
        produced: stats?.produced ?? 0,
        placements: stats?.placements ?? [],
      });
    }

    for (const [jobId, stats] of producedByJob.entries()) {
      if (seenIds.has(jobId)) continue;
      const queueItem = jobsById.get(jobId);
      rows.push({
        jobId,
        fileName: queueItem?.fileName ?? stats.fallbackName,
        colorTag: queueItem?.colorTag ?? stats.fallbackColor,
        trimWidthMm: queueItem?.trimWidthMm ?? stats.fallbackWidth,
        trimHeightMm: queueItem?.trimHeightMm ?? stats.fallbackHeight,
        colorChannels: normalizeColorChannels(
          queueItem?.colorChannels ?? stats.fallbackChannels
        ),
        ordered: queueItem?.quantity ?? 0,
        produced: stats.produced,
        placements: stats.placements,
      });
    }

    return rows;
  }, [impositionResult, queue, jobsById, isResultStale]);

  const disabledJobs = useMemo(
    () => queue.filter((item) => !item.enabled),
    [queue]
  );

  if (!isOpen || !impositionResult || impositionResult.forms.length === 0) {
    return null;
  }

  const totalForms = impositionResult.totalForms;
  const totalPlates = impositionResult.totalPlates ?? totalForms;
  const totalNetSheets = impositionResult.totalNetSheets;
  const totalMakeReady = totalForms * settings.makereadySheets;
  const totalGrossSheets = totalNetSheets + totalMakeReady;
  const avgFill = Number(impositionResult.averageUtilizationPercent.toFixed(1));
  const avgWaste = Number(impositionResult.averageWastePercent.toFixed(1));
  const totalWasteSheets =
    Math.round(
      impositionResult.forms.reduce(
        (sum, f) => sum + (f.copies * f.wastePercent) / 100,
        0
      ) * 10
    ) / 10;
  const totalOverrunPcs = aggregatedJobRows.reduce(
    (sum, row) => sum + Math.max(0, row.produced - row.ordered),
    0
  );
  const unfittedJobs = impositionResult.unfittedJobs;

  const handleCopyPlainText = async () => {
    const mm = t('common.mm');
    const pcs = t('common.pcs');
    const sheets = t('common.sheets');
    const lines: string[] = [
      t('report.textHeader'),
      t('report.textSheet', {
        name: activePreset.name,
        w: activePreset.widthMm,
        h: activePreset.heightMm,
        pw: printableArea.widthMm,
        ph: printableArea.heightMm,
      }),
      t('report.textParams', {
        gutter: settings.gutterMm,
        crop: settings.cropMarks.enabled ? t('common.enabled') : t('common.disabled'),
        priority: settings.priority,
        economy: settings.formEconomyPriority,
        channels: settings.considerColorChannels
          ? t('common.enabled')
          : t('common.disabled'),
      }),
      '',
      `${t('report.kpiForms')}: ${totalForms} ${pcs}`,
      ...(settings.considerColorChannels
        ? [`${t('report.kpiPlates')}: ${totalPlates} ${pcs}`]
        : []),
      `${t('report.kpiNetSheets')}: ${totalNetSheets} ${sheets}`,
      `${t('report.kpiMakeready')}: +${totalMakeReady} ${sheets} (${settings.makereadySheets} ${t('panel.makereadyUnit')})`,
      `${t('report.kpiGrossPaper')}: ${totalGrossSheets} ${sheets}`,
      `${t('report.kpiFillWaste')}: ${avgFill}% / ${avgWaste}% (~${totalWasteSheets} ${sheets}${
        totalOverrunPcs > 0 ? `, +${totalOverrunPcs} ${pcs}` : ''
      })`,
      '',
      t('report.textFormsSection'),
    ];

    for (const form of impositionResult.forms) {
      const formMakeReady = settings.makereadySheets;
      const formGross = form.copies + formMakeReady;
      const primaryCuts = form.cutLines.filter((c) => c.isPrimaryShelfCut).length;
      const totalCuts = form.cutLines.length;
      const plateInfo = settings.considerColorChannels
        ? ` | ${form.plateCount} ${t('common.platesShort')} (${normalizeColorChannels(form.colorChannels).join(' ')})`
        : '';
      lines.push(
        t('report.textFormLine', {
          name: t('common.formNumber', { n: form.formNumber }),
          gang: form.isGangRemainder ? ` [${t('panel.gangBadge')}]` : '',
          copies: form.copies,
          mr: formMakeReady,
          gross: formGross,
          frames: form.frames.length,
          plates: plateInfo,
          util: form.utilizationPercent.toFixed(1),
          waste: form.wastePercent.toFixed(1),
          primary: primaryCuts,
          total: totalCuts,
        })
      );
      for (const entry of form.breakdown) {
        const job = jobsById.get(entry.jobId);
        const sampleFrame = form.frames.find((f) => f.jobId === entry.jobId);
        const w = job?.trimWidthMm ?? sampleFrame?.trimWidthMm ?? 0;
        const h = job?.trimHeightMm ?? sampleFrame?.trimHeightMm ?? 0;
        const framesForJob = form.frames.filter((f) => f.jobId === entry.jobId);
        const has0 = framesForJob.some((f) => !f.rotated);
        const has90 = framesForJob.some((f) => f.rotated);
        const orientation = has0 && has90 ? '0° / 90°' : has90 ? '90°' : '0°';
        lines.push(
          `  • ${entry.fileName} (${w}×${h} ${mm}, ${orientation}): ${t('panel.slotsPerSheet', { slots: entry.slotsOnForm })} → ${entry.totalProduced} ${pcs}`
        );
      }
    }

    lines.push('', t('report.textJobsSection'));
    for (const row of aggregatedJobRows) {
      const diff = row.produced - row.ordered;
      const pct =
        row.ordered > 0 ? Math.round((Math.abs(diff) / row.ordered) * 100) : 0;
      const diffLabel =
        diff > 0
          ? `+${diff} ${pcs} (+${pct}%)`
          : diff < 0
            ? `${diff} ${pcs} (-${pct}%)`
            : `0 ${pcs} (0%)`;
      const placementStr = row.placements
        .map(
          (p) =>
            `${t('report.placementChip', { num: p.formNumber, slots: p.slotsOnForm })} → ${p.slotsOnForm * p.copies} ${pcs}`
        )
        .join(', ');
      lines.push(
        t('report.textJobSummaryLine', {
          name: row.fileName,
          w: row.trimWidthMm,
          h: row.trimHeightMm,
          channels: row.colorChannels.join(' '),
          ordered: row.ordered,
          produced: row.produced,
          diff: diffLabel,
          placements: placementStr || '—',
        })
      );
    }

    if (unfittedJobs.length > 0) {
      lines.push('', t('report.textUnfittedSection'));
      for (const u of unfittedJobs) {
        lines.push(`• ${u.fileName}: ${formatUnfittedReason(u, locale)}`);
      }
    }

    if (disabledJobs.length > 0) {
      lines.push('', t('report.textDisabledSection'));
      for (const d of disabledJobs) {
        lines.push(
          `• ${d.fileName} (${d.trimWidthMm}×${d.trimHeightMm} ${mm} · ${d.quantity} ${pcs})`
        );
      }
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onNotify('success', t('toast.reportCopied'));
    } catch {
      onNotify('error', t('toast.reportCopyErr'));
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="detailed-report-title"
    >
      <div
        className="w-full max-w-5xl max-h-[86vh] flex flex-col rounded-xl bg-[#161B22] border border-[#30363D] shadow-2xl overflow-hidden text-[#E6EDF3]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-[#21262D] bg-[#161B22] flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="detailed-report-title"
                className="text-[16px] font-semibold text-[#E6EDF3] tracking-tight"
              >
                {t('report.title')}
              </h2>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#1C2128] border border-[#30363D] text-[11.5px] text-[#8B949E] tabular-nums">
                {t('report.headerMeta', {
                  name: activePreset.name,
                  w: activePreset.widthMm,
                  h: activePreset.heightMm,
                  pw: printableArea.widthMm,
                  ph: printableArea.heightMm,
                })}
              </span>
              {isResultStale && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#F59E0B]/10 border border-[#F59E0B]/40 text-[11.5px] font-medium text-[#FBBF24]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('panel.staleNotice')}</span>
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors shrink-0 cursor-pointer"
            aria-label={t('report.closeAria')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {/* Top KPI Summary Strip */}
          <div
            className={`grid grid-cols-2 sm:grid-cols-3 ${
              settings.considerColorChannels ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
            } gap-2.5 tabular-nums`}
          >
            <div className="rounded-lg bg-[#1C2128] border border-[#30363D] px-3.5 py-2.5">
              <div className="text-[11px] text-[#8B949E]">{t('report.kpiForms')}</div>
              <div className="mt-1 text-[17px] font-semibold text-[#E6EDF3]">
                {totalForms} {t('common.pcs')}
              </div>
            </div>

            {settings.considerColorChannels && (
              <div className="rounded-lg bg-[#1C2128] border border-[#30363D] px-3.5 py-2.5">
                <div className="text-[11px] text-[#8B949E]">{t('report.kpiPlates')}</div>
                <div className="mt-1 text-[17px] font-semibold text-[#E6EDF3]">
                  {totalPlates} {t('common.pcs')}
                </div>
              </div>
            )}

            <div className="rounded-lg bg-[#1C2128] border border-[#30363D] px-3.5 py-2.5">
              <div className="text-[11px] text-[#8B949E]">{t('report.kpiNetSheets')}</div>
              <div className="mt-1 text-[17px] font-semibold text-[#E6EDF3]">
                {totalNetSheets} {t('common.sheets')}
              </div>
            </div>

            <div className="rounded-lg bg-[#1C2128] border border-[#30363D] px-3.5 py-2.5">
              <div className="text-[11px] text-[#8B949E]">{t('report.kpiMakeready')}</div>
              <div className="mt-1 text-[17px] font-semibold text-[#E6EDF3]">
                +{totalMakeReady} {t('common.sheets')}
              </div>
              <div className="mt-0.5 text-[10.5px] text-[#8B949E]">
                {t('report.kpiMakereadySub', {
                  mr: settings.makereadySheets,
                  forms: totalForms,
                })}
              </div>
            </div>

            <div className="rounded-lg bg-[#3B82F6]/10 border border-[#3B82F6]/40 px-3.5 py-2.5">
              <div className="text-[11px] text-[#93C5FD]">{t('report.kpiGrossPaper')}</div>
              <div className="mt-1 text-[17px] font-semibold text-[#3B82F6]">
                {totalGrossSheets} {t('common.sheets')}
              </div>
            </div>

            <div className="rounded-lg bg-[#1C2128] border border-[#30363D] px-3.5 py-2.5 col-span-2 sm:col-span-1">
              <div className="text-[11px] text-[#8B949E]">{t('report.kpiFillWaste')}</div>
              <div className="mt-1 flex items-baseline gap-1.5 text-[15px] font-semibold">
                <span className="text-[#10B981]">{avgFill}%</span>
                <span className="text-[#8B949E] font-normal">/</span>
                <span className="text-[#E6EDF3]">{avgWaste}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#21262D] overflow-hidden">
                <div
                  className="h-full bg-[#10B981] rounded-full"
                  style={{ width: `${Math.min(100, Math.max(0, avgFill))}%` }}
                />
              </div>
              <div className="mt-1 text-[10.5px] text-[#8B949E] truncate">
                ~{totalWasteSheets} {t('common.sheets')}
                {totalOverrunPcs > 0 && (
                  <span className="text-amber-300/90">
                    {' '}
                    · +{totalOverrunPcs} {t('common.pcs')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Segmented Tab Switch */}
          <div className="flex items-center justify-between gap-3">
            <div
              className="inline-flex p-0.5 rounded-lg bg-[#0D1117] border border-[#30363D]"
              role="tablist"
              aria-label={t('report.tabsAria')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'forms'}
                onClick={() => setActiveTab('forms')}
                className={`px-3.5 py-1.5 rounded-md text-[12.5px] font-medium flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'forms'
                    ? 'bg-[#21262D] text-[#E6EDF3] border border-[#30363D]'
                    : 'text-[#8B949E] hover:text-[#E6EDF3] border border-transparent'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{t('report.tabForms', { count: totalForms })}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'jobs'}
                onClick={() => setActiveTab('jobs')}
                className={`px-3.5 py-1.5 rounded-md text-[12.5px] font-medium flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'jobs'
                    ? 'bg-[#21262D] text-[#E6EDF3] border border-[#30363D]'
                    : 'text-[#8B949E] hover:text-[#E6EDF3] border border-transparent'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{t('report.tabJobs', { count: aggregatedJobRows.length })}</span>
              </button>
            </div>
          </div>

          {/* Tab Content */}
          {activeTab === 'forms' ? (
            <div className="space-y-3">
              {impositionResult.forms.map((form, idx) => {
                const formMakeReady = settings.makereadySheets;
                const formGross = form.copies + formMakeReady;
                const formWasteSheets =
                  Math.round(((form.copies * form.wastePercent) / 100) * 10) / 10;
                const primaryCuts = form.cutLines.filter(
                  (c) => c.isPrimaryShelfCut
                ).length;
                const totalCuts = form.cutLines.length;

                return (
                  <div
                    key={form.id}
                    className="rounded-lg bg-[#0D1117] border border-[#30363D] overflow-hidden"
                  >
                    {/* Form Card Header */}
                    <div className="px-4 py-2.5 bg-[#1C2128] border-b border-[#21262D] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] tabular-nums">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#E6EDF3]">
                            {t('common.formNumber', { n: form.formNumber })}
                          </span>
                          {form.isGangRemainder && (
                            <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/15 border border-[#3B82F6]/30 text-[10.5px] font-medium text-[#60A5FA]">
                              {t('panel.gangBadge')}
                            </span>
                          )}
                          {settings.minSheetsPerForm > 0 &&
                            form.copies < settings.minSheetsPerForm && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10.5px] font-medium text-amber-300">
                                {t('panel.belowMinBadge', {
                                  min: settings.minSheetsPerForm,
                                })}
                              </span>
                            )}
                        </div>

                        <span className="text-[#30363D]">•</span>
                        <span className="text-[#E6EDF3]">
                          {t('report.formLine', {
                            copies: form.copies,
                            mr: formMakeReady,
                          })}{' '}
                          <strong className="font-semibold text-[#3B82F6]">
                            {formGross} {t('common.sheets')}
                          </strong>
                        </span>

                        <span className="text-[#30363D]">•</span>
                        <span className="text-[#8B949E]">
                          {form.frames.length} {t('common.framesShort')}
                        </span>

                        <span className="text-[#30363D]">•</span>
                        <span className="text-[#8B949E]">
                          {t('panel.utilization')}{' '}
                          <strong className="font-medium text-[#10B981]">
                            {form.utilizationPercent.toFixed(1)}%
                          </strong>{' '}
                          / {t('panel.waste')}{' '}
                          <strong className="font-medium text-[#E6EDF3]">
                            {form.wastePercent.toFixed(1)}%
                          </strong>{' '}
                          <span className="text-[#8B949E]">
                            (~{formWasteSheets} {t('common.sheets')})
                          </span>
                        </span>

                        <span className="text-[#30363D]">•</span>
                        <span className="text-[#8B949E]">
                          {t('report.cutsRatio', {
                            primary: primaryCuts,
                            total: totalCuts,
                          })}
                        </span>

                        {settings.considerColorChannels && (
                          <>
                            <span className="text-[#30363D]">•</span>
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0D1117] border border-[#30363D] text-[11px] text-[#E6EDF3]">
                              <span className="inline-flex items-center gap-0.5 shrink-0">
                                {normalizeColorChannels(form.colorChannels)
                                  .slice(0, 6)
                                  .map((ch) => (
                                    <span
                                      key={ch}
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: getChannelDotColor(ch) }}
                                    />
                                  ))}
                              </span>
                              <span>
                                {form.plateCount} {t('common.platesShort')} ·{' '}
                                {normalizeColorChannels(form.colorChannels).join(' ')}
                              </span>
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onSelectForm(idx);
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-md bg-[#21262D] hover:bg-[#30363D] border border-[#30363D] text-[11.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#3B82F6]" />
                        <span>{t('report.showOnCanvas')}</span>
                      </button>
                    </div>

                    {/* Compact Form Breakdown Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[12px] tabular-nums">
                        <thead>
                          <tr className="border-b border-[#21262D] text-[11px] font-medium text-[#8B949E] bg-[#11161D]">
                            <th className="py-2 px-4">{t('report.colJob')}</th>
                            <th className="py-2 px-3">{t('report.colFormatMm')}</th>
                            <th className="py-2 px-3">{t('report.colOrientation')}</th>
                            <th className="py-2 px-3 text-right">{t('report.colPerSheet')}</th>
                            <th className="py-2 px-4 text-right">{t('report.colProduced')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#21262D]">
                          {form.breakdown.map((entry) => {
                            const job = jobsById.get(entry.jobId);
                            const framesForJob = form.frames.filter(
                              (f) => f.jobId === entry.jobId
                            );
                            const sampleFrame = framesForJob[0];
                            const trimW =
                              job?.trimWidthMm ?? sampleFrame?.trimWidthMm ?? 0;
                            const trimH =
                              job?.trimHeightMm ?? sampleFrame?.trimHeightMm ?? 0;

                            const has0 = framesForJob.some((f) => !f.rotated);
                            const has90 = framesForJob.some((f) => f.rotated);
                            const orientationLabel =
                              has0 && has90 ? '0° / 90°' : has90 ? '90°' : '0°';

                            return (
                              <tr
                                key={entry.jobId}
                                className="hover:bg-[#161B22]/70 transition-colors"
                              >
                                <td className="py-2 px-4 max-w-[280px]">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full shrink-0"
                                      style={{ backgroundColor: entry.colorTag }}
                                    />
                                    <span
                                      className="truncate font-medium text-[#E6EDF3]"
                                      title={entry.fileName}
                                    >
                                      {entry.fileName}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-[#8B949E] whitespace-nowrap">
                                  {trimW}×{trimH} {t('common.mm')}
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap">
                                  <span className="inline-flex px-1.5 py-0.5 rounded bg-[#1C2128] border border-[#30363D] text-[11px] text-[#E6EDF3]">
                                    {orientationLabel}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-right text-[#E6EDF3] whitespace-nowrap">
                                  {entry.slotsOnForm} {t('common.pcs')}
                                </td>
                                <td className="py-2 px-4 text-right font-semibold text-[#E6EDF3] whitespace-nowrap">
                                  {entry.totalProduced} {t('common.pcs')}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Plan vs Produced Aggregated Table */}
              <div className="rounded-lg bg-[#0D1117] border border-[#30363D] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[12px] tabular-nums">
                    <thead>
                      <tr className="border-b border-[#21262D] text-[11px] font-medium text-[#8B949E] bg-[#1C2128]">
                        <th className="py-2.5 px-4">{t('report.colJob')}</th>
                        <th className="py-2.5 px-3">{t('report.colSizeMm')}</th>
                        <th className="py-2.5 px-3">{t('report.colInks')}</th>
                        <th className="py-2.5 px-3 text-right">{t('report.colOrdered')}</th>
                        <th className="py-2.5 px-3 text-right">{t('report.colProduced')}</th>
                        <th className="py-2.5 px-3 text-right">
                          {t('report.colDiff')}
                        </th>
                        <th className="py-2.5 px-4">{t('report.colPlacement')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#21262D]">
                      {aggregatedJobRows.map((row) => {
                        const diff = row.produced - row.ordered;
                        const pct =
                          row.ordered > 0
                            ? Math.round((Math.abs(diff) / row.ordered) * 100)
                            : 0;
                        const pcs = t('common.pcs');

                        let diffColorClass = 'text-[#8B949E]';
                        let diffText = `0 ${pcs} (0%)`;

                        if (diff === 0) {
                          diffColorClass = 'text-[#10B981]';
                          diffText = `0 ${pcs} (0%)`;
                        } else if (diff > 0) {
                          diffColorClass =
                            pct > 10 ? 'text-[#FBBF24]' : 'text-[#8B949E]';
                          diffText = `+${diff} ${pcs} (+${pct}%)`;
                        } else {
                          diffColorClass = 'text-[#FCA5A5]';
                          diffText = `${diff} ${pcs} (-${pct}%)`;
                        }

                        return (
                          <tr
                            key={row.jobId}
                            className="hover:bg-[#161B22]/70 transition-colors"
                          >
                            <td className="py-2.5 px-4 max-w-[240px]">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: row.colorTag }}
                                />
                                <span
                                  className="truncate font-medium text-[#E6EDF3]"
                                  title={row.fileName}
                                >
                                  {row.fileName}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-[#8B949E] whitespace-nowrap">
                              {row.trimWidthMm}×{row.trimHeightMm} {t('common.mm')}
                            </td>
                            <td
                              className="py-2.5 px-3 whitespace-nowrap"
                              title={row.colorChannels.join(', ')}
                            >
                              <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-[#1C2128] border border-[#30363D] text-[11px] text-[#E6EDF3]">
                                <span className="inline-flex items-center gap-0.5 shrink-0">
                                  {row.colorChannels.slice(0, 5).map((ch) => (
                                    <span
                                      key={ch}
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: getChannelDotColor(ch) }}
                                    />
                                  ))}
                                </span>
                                <span>{formatChannelsShortLabel(row.colorChannels, locale)}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right text-[#E6EDF3] whitespace-nowrap">
                              {row.ordered} {t('common.pcs')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-[#E6EDF3] whitespace-nowrap">
                              {row.produced} {t('common.pcs')}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-medium whitespace-nowrap ${diffColorClass}`}
                            >
                              {diffText}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {row.placements.length > 0 ? (
                                  row.placements.map((p) => {
                                    const formProduced = p.slotsOnForm * p.copies;
                                    return (
                                      <span
                                        key={p.formNumber}
                                        title={`${t('common.formNumber', { n: p.formNumber })}: ${p.slotsOnForm} × ${p.copies} ${t('common.sheets')} = ${formProduced} ${t('common.pcs')}`}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1C2128] border border-[#30363D] text-[11px] text-[#E6EDF3] whitespace-nowrap"
                                      >
                                        <span>
                                          {t('report.placementChip', {
                                            num: p.formNumber,
                                            slots: p.slotsOnForm,
                                          })}
                                        </span>
                                        <span className="text-[#484F58]">→</span>
                                        <span className="font-semibold text-[#93C5FD]">
                                          {formProduced} {t('common.pcs')}
                                        </span>
                                      </span>
                                    );
                                  })
                                ) : (
                                  <span className="text-[#8B949E]">—</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Unfitted Jobs Block */}
              {unfittedJobs.length > 0 && (
                <div className="rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 px-4 py-3 space-y-1.5">
                  <div className="flex items-center gap-2 text-[12px] font-semibold text-[#FCA5A5]">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                    <span>{t('report.unfittedBlockTitle', { count: unfittedJobs.length })}</span>
                  </div>
                  <ul className="space-y-1 text-[11.5px] text-[#FCA5A5]/90">
                    {unfittedJobs.map((u) => (
                      <li key={u.jobId}>
                        <span className="font-medium text-[#FEE2E2]">
                          {u.fileName}:
                        </span>{' '}
                        {formatUnfittedReason(u, locale)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Disabled Queue Jobs Block */}
              {disabledJobs.length > 0 && (
                <div className="rounded-lg bg-[#11161D] border border-[#21262D] px-4 py-3 space-y-1.5">
                  <div className="text-[12px] font-medium text-[#8B949E]">
                    {t('report.disabledBlockTitle', { count: disabledJobs.length })}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {disabledJobs.map((d) => (
                      <span
                        key={d.id}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#1C2128] border border-[#30363D] text-[11.5px] text-[#8B949E] tabular-nums"
                      >
                        <span
                          className="w-2 h-2 rounded-full opacity-60 shrink-0"
                          style={{ backgroundColor: d.colorTag }}
                        />
                        <span className="truncate max-w-[200px]">{d.fileName}</span>
                        <span>
                          · {d.trimWidthMm}×{d.trimHeightMm} {t('common.mm')} · {d.quantity}{' '}
                          {t('common.pcs')}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-[#21262D] bg-[#161B22] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12px] text-[#8B949E] tabular-nums">
            {t('report.footerSummaryPrefix')}{' '}
            <strong className="font-medium text-[#E6EDF3]">
              {settings.gutterMm} {t('common.mm')}
            </strong>{' '}
            · {t('report.footerCropMarks')}{' '}
            <strong className="font-medium text-[#E6EDF3]">
              {settings.cropMarks.enabled ? t('common.enabled') : t('common.disabled')}
            </strong>{' '}
            · {t('report.footerCut')}{' '}
            <strong className="font-medium text-[#E6EDF3]">{settings.priority}%</strong>{' '}
            · {t('report.footerEconomy')}{' '}
            <strong className="font-medium text-[#E6EDF3]">
              {settings.formEconomyPriority <= 25
                ? t('panel.economyMinWaste')
                : settings.formEconomyPriority >= 75
                  ? t('panel.economySaveForms')
                  : t('panel.economyBalance')}{' '}
              ({settings.formEconomyPriority}%)
            </strong>{' '}
            · {t('report.footerChannels')}{' '}
            <strong className="font-medium text-[#E6EDF3]">
              {settings.considerColorChannels
                ? t('report.footerChannelsOn', { plates: totalPlates })
                : t('common.disabled')}
            </strong>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const { mode } = openOrDownloadCuttingSheet(
                  impositionResult,
                  activePreset,
                  settings,
                  locale
                );
                if (mode === 'tab') {
                  onNotify('success', t('toast.cuttingSheetTab'));
                } else {
                  onNotify('info', t('toast.cuttingSheetDownload'));
                }
              }}
              className="h-8 px-3 rounded-md bg-[#21262D] hover:bg-[#30363D] border border-[#30363D] text-[12.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#10B981]" />
              <span>{t('report.cuttingSheetBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPlainText()}
              className="h-8 px-3 rounded-md bg-[#21262D] hover:bg-[#30363D] border border-[#30363D] text-[12.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#8B949E]" />
              <span>{t('report.copyReportBtn')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3.5 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[12.5px] font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
