import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Maximize2 } from 'lucide-react';
import type { ImpositionResult, ImpositionSettings } from '../types/cutflow';
import { getChannelDotColor, normalizeColorChannels } from '../utils/colorChannels';
import { useI18n } from '../i18n/I18nContext';
import { formatUnfittedReason } from '../i18n/translations';

interface SettingsReportPanelProps {
  settings: ImpositionSettings;
  onUpdateSettings: (next: ImpositionSettings) => void;
  impositionResult: ImpositionResult | null;
  activeFormIndex: number;
  onSelectForm: (index: number) => void;
  isResultStale: boolean;
  onOpenDetailedReport: () => void;
}

const GUTTER_PRESETS = [0, 2, 3, 4];

export const SettingsReportPanel: React.FC<SettingsReportPanelProps> = ({
  settings,
  onUpdateSettings,
  impositionResult,
  activeFormIndex,
  onSelectForm,
  isResultStale,
  onOpenDetailedReport,
}) => {
  const { locale, t } = useI18n();
  const isStandardGutter = GUTTER_PRESETS.includes(settings.gutterMm);
  const [showCustomGutter, setShowCustomGutter] = useState<boolean>(!isStandardGutter);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(true);
  const [isReportOpen, setIsReportOpen] = useState<boolean>(true);

  const handleGutterPreset = (value: number) => {
    setShowCustomGutter(false);
    onUpdateSettings({
      ...settings,
      gutterMm: value,
    });
  };

  const handleCustomGutterToggle = () => {
    setShowCustomGutter((prev) => !prev);
  };

  const handleNumberChange = (
    raw: string,
    min: number,
    max: number | undefined,
    apply: (val: number) => void
  ) => {
    if (raw.trim() === '') {
      apply(min);
      return;
    }
    const parsed = Number(raw.replace(',', '.'));
    if (!Number.isFinite(parsed)) return;
    let clamped = Math.max(min, parsed);
    if (typeof max === 'number') {
      clamped = Math.min(max, clamped);
    }
    apply(clamped);
  };

  const totalForms = impositionResult?.totalForms ?? 0;
  const totalPlates = impositionResult?.totalPlates ?? 0;
  const totalNetSheets = impositionResult?.totalNetSheets ?? 0;
  const totalMakeReady = totalForms * settings.makereadySheets;
  const totalGrossSheets = totalForms > 0 ? totalNetSheets + totalMakeReady : 0;

  const avgFill = impositionResult && totalForms > 0 ? impositionResult.averageUtilizationPercent : null;
  const avgWaste = impositionResult && totalForms > 0 ? impositionResult.averageWastePercent : null;

  return (
    <aside className="w-[24%] min-w-[270px] max-w-[340px] shrink-0 bg-[#161B22] border-l border-[#21262D] flex flex-col h-full overflow-hidden">
      {/* Panel Header */}
      <div className="px-4 pt-3.5 pb-2.5 border-b border-[#21262D] shrink-0">
        <h2 className="text-[13.5px] font-semibold text-[#E6EDF3]">
          {t('panel.title')}
        </h2>
      </div>

      {/* Independent Scroll Area */}
      <div className="flex-1 overflow-y-auto cutflow-scroll px-4 py-3.5 space-y-5">
        {/* Block A: Imposition Settings */}
        <section aria-labelledby="section-imposition-settings" className="space-y-3.5">
          <button
            type="button"
            onClick={() => setIsSettingsOpen((prev) => !prev)}
            aria-expanded={isSettingsOpen}
            aria-controls="block-a-content"
            title={t(isSettingsOpen ? 'panel.collapseSection' : 'panel.expandSection', {
              title: t('panel.blockATitle'),
            })}
            className="w-full -mx-1.5 px-1.5 py-1 rounded-md hover:bg-[#1C2128] transition-colors flex items-center justify-between gap-2 cursor-pointer text-left"
          >
            <span className="flex items-center gap-2 min-w-0">
              {isSettingsOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />
              )}
              <span className="w-5 h-5 rounded bg-[#21262D] border border-[#30363D] text-[11px] font-semibold text-[#8B949E] flex items-center justify-center shrink-0">
                A
              </span>
              <h3
                id="section-imposition-settings"
                className="text-[13px] font-semibold text-[#E6EDF3] truncate"
              >
                {t('panel.blockATitle')}
              </h3>
            </span>
            {!isSettingsOpen && (
              <span className="px-1.5 py-0.5 rounded bg-[#1C2128] border border-[#30363D] text-[10.5px] font-medium text-[#8B949E] tabular-nums whitespace-nowrap shrink-0">
                Gutter {settings.gutterMm} {t('common.mm')}
              </span>
            )}
          </button>

          {isSettingsOpen && (
            <div id="block-a-content" className="space-y-3.5">

          {/* Gutter */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[12px] text-[#E6EDF3]/90">
                {t('panel.gutterLabel')}
              </label>
              <button
                type="button"
                onClick={handleCustomGutterToggle}
                className={`text-[11px] font-medium transition-colors cursor-pointer ${
                  showCustomGutter || !isStandardGutter
                    ? 'text-[#3B82F6]'
                    : 'text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                {showCustomGutter ? t('panel.gutterHideCustom') : t('panel.gutterShowCustom')}
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {GUTTER_PRESETS.map((val) => {
                const isActive = settings.gutterMm === val && !showCustomGutter;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleGutterPreset(val)}
                    className={`h-8 rounded-md text-[12px] font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#3B82F6] text-white border border-[#3B82F6]'
                        : 'bg-[#1C2128] text-[#E6EDF3]/90 border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58]'
                    }`}
                  >
                    {val === 4 ? `4 ${t('common.mm')}` : String(val)}
                  </button>
                );
              })}
            </div>

            {(showCustomGutter || !isStandardGutter) && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[12px] text-[#8B949E]">{t('panel.gutterCustomLabel')}</span>
                <div className="relative w-24">
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={settings.gutterMm}
                    onChange={(e) =>
                      handleNumberChange(e.target.value, 0, 50, (val) =>
                        onUpdateSettings({ ...settings, gutterMm: val })
                      )
                    }
                    aria-label={t('panel.gutterCustomAria')}
                    className="no-spinner w-full h-7 pl-2.5 pr-8 rounded bg-[#1C2128] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[12px] text-[#E6EDF3] text-right tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[#8B949E]">
                    {t('common.mm')}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Crop Marks */}
          <div className="space-y-2.5 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={settings.cropMarks.enabled}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    cropMarks: {
                      ...settings.cropMarks,
                      enabled: !settings.cropMarks.enabled,
                    },
                  })
                }
                className="flex items-center gap-2.5 cursor-pointer group focus-visible:outline-none"
              >
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    settings.cropMarks.enabled ? 'bg-[#3B82F6]' : 'bg-[#30363D]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-150 ${
                      settings.cropMarks.enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                    }`}
                  />
                </span>
                <span className="text-[12.5px] font-medium text-[#E6EDF3] group-hover:text-white">
                  {t('panel.cropMarks')}
                </span>
              </button>
            </div>

            {settings.cropMarks.enabled && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="crop-length" className="text-[12px] text-[#8B949E]">
                    {t('panel.cropLength')}
                  </label>
                  <div className="relative w-24">
                    <input
                      id="crop-length"
                      type="number"
                      min={0.5}
                      max={25}
                      step={0.5}
                      value={settings.cropMarks.lengthMm}
                      onChange={(e) =>
                        handleNumberChange(e.target.value, 0.5, 25, (val) =>
                          onUpdateSettings({
                            ...settings,
                            cropMarks: { ...settings.cropMarks, lengthMm: val },
                          })
                        )
                      }
                      className="no-spinner w-full h-7 pl-2.5 pr-7 rounded bg-[#1C2128] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[12px] text-[#E6EDF3] text-right tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[#8B949E]">
                      {t('common.mm')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="crop-thickness" className="text-[12px] text-[#8B949E]">
                    {t('panel.cropThickness')}
                  </label>
                  <div className="relative w-24">
                    <input
                      id="crop-thickness"
                      type="number"
                      min={0.05}
                      max={2}
                      step={0.05}
                      value={settings.cropMarks.thicknessMm}
                      onChange={(e) =>
                        handleNumberChange(e.target.value, 0.05, 2, (val) =>
                          onUpdateSettings({
                            ...settings,
                            cropMarks: { ...settings.cropMarks, thicknessMm: val },
                          })
                        )
                      }
                      className="no-spinner w-full h-7 pl-2.5 pr-7 rounded bg-[#1C2128] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[12px] text-[#E6EDF3] text-right tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[#8B949E]">
                      {t('common.mm')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="crop-offset" className="text-[12px] text-[#8B949E]">
                    {t('panel.cropOffset')}
                  </label>
                  <div className="relative w-24">
                    <input
                      id="crop-offset"
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      value={settings.cropMarks.offsetMm}
                      onChange={(e) =>
                        handleNumberChange(e.target.value, 0, 20, (val) =>
                          onUpdateSettings({
                            ...settings,
                            cropMarks: { ...settings.cropMarks, offsetMm: val },
                          })
                        )
                      }
                      className="no-spinner w-full h-7 pl-2.5 pr-7 rounded bg-[#1C2128] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[12px] text-[#E6EDF3] text-right tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[#8B949E]">
                      {t('common.mm')}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Minimum Sheets Per Form */}
          <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#21262D]">
            <div className="min-w-0">
              <label
                htmlFor="min-sheets-per-form"
                className="block text-[12px] font-medium text-[#E6EDF3]"
              >
                {t('panel.minSheetsLabel')}
              </label>
              <span className="block text-[10.5px] text-[#8B949E]">
                {t('panel.minSheetsHint')}
              </span>
            </div>
            <div className="relative w-24 shrink-0">
              <input
                id="min-sheets-per-form"
                type="number"
                min={0}
                max={100000}
                step={10}
                value={settings.minSheetsPerForm}
                onChange={(e) =>
                  handleNumberChange(e.target.value, 0, 100000, (val) =>
                    onUpdateSettings({
                      ...settings,
                      minSheetsPerForm: Math.round(val),
                    })
                  )
                }
                className="no-spinner w-full h-7 pl-2.5 pr-9 rounded bg-[#1C2128] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[12px] text-[#E6EDF3] text-right tabular-nums"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10.5px] text-[#8B949E]">
                {t('common.sheets')}
              </span>
            </div>
          </div>

          {/* Allowed Overrun Tolerance (%) */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="min-w-0">
              <label
                htmlFor="max-overrun-percent"
                className="block text-[12px] font-medium text-[#E6EDF3]"
              >
                {t('panel.maxOverrunLabel')}
              </label>
              <span className="block text-[10.5px] text-[#8B949E]">
                {t('panel.maxOverrunHint')}
              </span>
            </div>
            <div className="relative w-24 shrink-0">
              <input
                id="max-overrun-percent"
                type="number"
                min={0}
                max={500}
                step={5}
                value={settings.maxOverrunPercent}
                onChange={(e) =>
                  handleNumberChange(e.target.value, 0, 500, (val) =>
                    onUpdateSettings({
                      ...settings,
                      maxOverrunPercent: Math.round(val),
                    })
                  )
                }
                className="no-spinner w-full h-7 pl-2.5 pr-7 rounded bg-[#1C2128] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[12px] text-[#E6EDF3] text-right tabular-nums"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10.5px] text-[#8B949E]">
                %
              </span>
            </div>
          </div>

          {/* Priority Slider */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="algorithm-priority"
                className="text-[12.5px] font-medium text-[#E6EDF3]"
              >
                {t('panel.cutDensityLabel')}
              </label>
              <span className="text-[11px] text-[#8B949E] tabular-nums">
                {settings.priority}%
              </span>
            </div>

            <input
              id="algorithm-priority"
              type="range"
              min={0}
              max={100}
              step={1}
              value={settings.priority}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  priority: Number(e.target.value),
                })
              }
              style={{
                background: `linear-gradient(to right, #3B82F6 0%, #3B82F6 ${settings.priority}%, #30363D ${settings.priority}%, #30363D 100%)`,
              }}
              className="cutflow-range"
            />

            <div className="flex items-start justify-between text-[11px] leading-tight text-[#8B949E]">
              <span>{t('panel.maxDensity')}</span>
              <span className="text-right">{t('panel.simpleCut')}</span>
            </div>
          </div>

          {/* Form Economy Priority Slider */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="form-economy-priority"
                className="text-[12.5px] font-medium text-[#E6EDF3]"
              >
                {t('panel.economyLabel')}
              </label>
              <span className="px-1.5 py-0.5 rounded bg-[#1C2128] border border-[#30363D] text-[10.5px] font-medium text-[#8B949E] tabular-nums whitespace-nowrap">
                {settings.formEconomyPriority <= 25
                  ? t('panel.economyMinWaste')
                  : settings.formEconomyPriority >= 75
                    ? t('panel.economySaveForms')
                    : t('panel.economyBalance')}{' '}
                · {settings.formEconomyPriority}%
              </span>
            </div>

            <input
              id="form-economy-priority"
              type="range"
              min={0}
              max={100}
              step={1}
              value={settings.formEconomyPriority}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  formEconomyPriority: Number(e.target.value),
                })
              }
              style={{
                background: `linear-gradient(to right, #3B82F6 0%, #3B82F6 ${settings.formEconomyPriority}%, #30363D ${settings.formEconomyPriority}%, #30363D 100%)`,
              }}
              className="cutflow-range"
            />

            <div className="flex items-start justify-between text-[11px] leading-tight text-[#8B949E]">
              <span>{t('panel.economyMinWaste')}</span>
              <span className="text-right">{t('panel.economySaveForms')}</span>
            </div>
          </div>

          {/* Consider Color Channels Toggle */}
          <div className="space-y-1 pt-1">
            <button
              type="button"
              role="switch"
              aria-checked={settings.considerColorChannels}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  considerColorChannels: !settings.considerColorChannels,
                })
              }
              className="flex items-center gap-2.5 cursor-pointer group focus-visible:outline-none text-left"
            >
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  settings.considerColorChannels ? 'bg-[#3B82F6]' : 'bg-[#30363D]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-150 ${
                    settings.considerColorChannels ? 'translate-x-[18px]' : 'translate-x-[3px]'
                  }`}
                />
              </span>
              <span className="text-[12.5px] font-medium text-[#E6EDF3] group-hover:text-white leading-tight">
                {t('panel.colorChannelsToggle')}
              </span>
            </button>
            <p className="pl-[46px] text-[11px] leading-snug text-[#8B949E]">
              {t('panel.colorChannelsHint')}
            </p>
          </div>
            </div>
          )}
        </section>

        <div className="border-t border-[#21262D]" />

        {/* Block B: Print Run Report */}
        <section aria-labelledby="section-print-report" className="space-y-3">
          <div className="-mx-1.5 rounded-md hover:bg-[#1C2128] transition-colors flex items-center justify-between gap-1.5 pr-1.5">
            <button
              type="button"
              onClick={() => setIsReportOpen((prev) => !prev)}
              aria-expanded={isReportOpen}
              aria-controls="block-b-content"
              title={t(isReportOpen ? 'panel.collapseSection' : 'panel.expandSection', {
                title: t('panel.blockBTitle'),
              })}
              className="flex-1 min-w-0 pl-1.5 py-1 flex items-center justify-between gap-2 text-left cursor-pointer focus-visible:outline-none"
            >
              <span className="flex items-center gap-2 min-w-0">
                {isReportOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#8B949E] shrink-0" />
                )}
                <span className="w-5 h-5 rounded bg-[#21262D] border border-[#30363D] text-[11px] font-semibold text-[#8B949E] flex items-center justify-center shrink-0">
                  B
                </span>
                <h3
                  id="section-print-report"
                  className="text-[13px] font-semibold text-[#E6EDF3] truncate"
                >
                  {t('panel.blockBTitle')}
                </h3>
              </span>
              {!isReportOpen && impositionResult && totalForms > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#1C2128] border border-[#30363D] text-[10.5px] font-medium text-[#8B949E] tabular-nums whitespace-nowrap shrink-0">
                  {t('panel.collapsedReportSummary', {
                    forms: totalForms,
                    sheets: totalGrossSheets,
                  })}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetailedReport();
              }}
              disabled={!impositionResult || totalForms === 0}
              className="h-6 px-2 rounded bg-[#21262D] hover:bg-[#30363D] disabled:opacity-40 disabled:hover:bg-[#21262D] border border-[#30363D] text-[11px] font-medium text-[#E6EDF3] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              title={t('panel.openDetailedTitle')}
            >
              <Maximize2 className="w-3 h-3 text-[#8B949E]" />
              <span>{t('panel.detailsBtn')}</span>
            </button>
          </div>

          {isReportOpen && (
            <div id="block-b-content" className="space-y-3">

          {/* Stale Warning Notice */}
          {isResultStale && impositionResult && (
            <div className="rounded-md bg-[#F59E0B]/10 border border-[#F59E0B]/40 px-2.5 py-2 flex items-center gap-2 text-[11.5px] text-[#FBBF24]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{t('panel.staleNotice')}</span>
            </div>
          )}

          {/* Metric Cards */}
          <div
            className={`grid ${
              settings.considerColorChannels ? 'grid-cols-3 gap-1.5' : 'grid-cols-2 gap-2'
            }`}
          >
            <div className="rounded-md bg-[#1C2128] border border-[#30363D] px-2.5 py-2.5 text-center">
              <div className="text-[11px] text-[#8B949E]">{t('panel.formsMetric')}</div>
              <div className="mt-0.5 text-[13.5px] font-semibold text-[#E6EDF3] tabular-nums">
                {totalForms} {t('common.pcs')}
              </div>
            </div>
            {settings.considerColorChannels && (
              <div className="rounded-md bg-[#1C2128] border border-[#30363D] px-2.5 py-2.5 text-center">
                <div className="text-[11px] text-[#8B949E]">{t('panel.platesMetric')}</div>
                <div className="mt-0.5 text-[13.5px] font-semibold text-[#E6EDF3] tabular-nums">
                  {totalPlates} {t('common.pcs')}
                </div>
              </div>
            )}
            <div className="rounded-md bg-[#1C2128] border border-[#30363D] px-2.5 py-2.5 text-center">
              <div className="text-[11px] text-[#8B949E]">{t('panel.sheetsMetric')}</div>
              <div className="mt-0.5 text-[13.5px] font-semibold text-[#E6EDF3] tabular-nums">
                {totalGrossSheets} {t('common.sheets')}
              </div>
            </div>
          </div>

          {totalForms > 0 && (
            <div className="text-center text-[11px] text-[#8B949E] tabular-nums -mt-1">
              {t('panel.sheetsBreakdown', {
                net: totalNetSheets,
                makeready: totalMakeReady,
              })}
            </div>
          )}

          {/* Makeready Bar */}
          <div className="rounded-md bg-[#1C2128] border border-[#30363D] px-3 py-2 flex items-center justify-center gap-1.5 text-[12px] text-[#E6EDF3]">
            <label htmlFor="makeready-input" className="text-[#8B949E]">
              {t('panel.makereadyLabel')}
            </label>
            <span className="text-[#E6EDF3] font-medium">+</span>
            <input
              id="makeready-input"
              type="number"
              min={0}
              max={999}
              step={1}
              value={settings.makereadySheets}
              onChange={(e) =>
                handleNumberChange(e.target.value, 0, 999, (val) =>
                  onUpdateSettings({
                    ...settings,
                    makereadySheets: Math.round(val),
                  })
                )
              }
              className="no-spinner w-11 h-6 px-1.5 rounded bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-center text-[12px] font-semibold text-[#E6EDF3] tabular-nums"
            />
            <span className="text-[#8B949E]">{t('panel.makereadyUnit')}</span>
          </div>

          {/* Fill / Waste Progress Bar */}
          <div className="space-y-1.5 pt-0.5">
            <div className="h-1.5 w-full rounded-full bg-[#21262D] overflow-hidden">
              <div
                className="h-full bg-[#10B981] rounded-full transition-all duration-200"
                style={{ width: `${avgFill ?? 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11.5px] tabular-nums">
              <span className="text-[#8B949E]">
                {t('panel.utilization')}{' '}
                <strong className="font-medium text-[#E6EDF3]">
                  {avgFill !== null ? `${avgFill}%` : '—'}
                </strong>
              </span>
              <span className="text-[#8B949E]">
                {t('panel.waste')}{' '}
                <strong className="font-medium text-[#E6EDF3]">
                  {avgWaste !== null ? `${avgWaste}%` : '—'}
                </strong>
              </span>
            </div>
          </div>

          {/* Below Minimum Sheets Warning Box */}
          {impositionResult &&
            settings.minSheetsPerForm > 0 &&
            impositionResult.forms.some((f) => f.copies < settings.minSheetsPerForm) && (
              <div className="rounded-md bg-amber-500/10 border border-amber-500/35 px-3 py-2 text-[11.5px] text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {t('panel.belowMinWarning', {
                    min: settings.minSheetsPerForm,
                    list: impositionResult.forms
                      .filter((f) => f.copies < settings.minSheetsPerForm)
                      .map(
                        (f) =>
                          `${t('common.formNumber', { n: f.formNumber })} (${f.copies} ${t('common.sheets')})`
                      )
                      .join(', '),
                  })}
                </span>
              </div>
            )}

          {/* Unfitted Jobs Warning Box */}
          {impositionResult && impositionResult.unfittedJobs.length > 0 && (
            <div
              role="alert"
              className="rounded-md bg-[#EF4444]/10 border border-[#EF4444]/35 p-2.5 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#FCA5A5]">
                <AlertTriangle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                <span>{t('panel.unfittedTitle')}</span>
              </div>
              <ul className="space-y-1 text-[11.5px] text-[#FCA5A5]/90">
                {impositionResult.unfittedJobs.map((u) => (
                  <li key={u.jobId} className="leading-snug">
                    <span className="font-medium text-[#FEE2E2]">{u.fileName}:</span>{' '}
                    {formatUnfittedReason(u, locale)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Form Breakdown List or Empty Prompt */}
          {!impositionResult || totalForms === 0 ? (
            <div className="rounded-md bg-[#11161D] border border-[#21262D] px-3 py-3 text-[12px] leading-relaxed text-[#8B949E] text-center">
              {t('panel.emptyPrompt')}
            </div>
          ) : (
            <div className="space-y-2">
              {impositionResult.forms.map((form, idx) => {
                const isActive = idx === activeFormIndex;
                const localizedFormName = t('common.formNumber', { n: form.formNumber });
                return (
                  <div
                    key={form.id}
                    className={`rounded-md border transition-colors ${
                      isActive
                        ? 'bg-[#1C2128] border-[#3B82F6]'
                        : 'bg-[#11161D] border-[#21262D] hover:border-[#30363D]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectForm(idx)}
                      className="w-full px-3 py-2 text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-[#E6EDF3] tabular-nums truncate">
                          {t('panel.formRow', {
                            formName: localizedFormName,
                            copies: form.copies,
                            frames: form.frames.length,
                          })}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {settings.minSheetsPerForm > 0 &&
                            form.copies < settings.minSheetsPerForm && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-medium text-amber-300 shrink-0">
                                {t('panel.belowMinBadge', {
                                  min: settings.minSheetsPerForm,
                                })}
                              </span>
                            )}
                          {form.isGangRemainder && (
                            <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/15 text-[10px] font-medium text-[#60A5FA] shrink-0">
                              {t('panel.gangBadge')}
                            </span>
                          )}
                        </div>
                      </div>
                      {settings.considerColorChannels && (
                        <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-[#8B949E] tabular-nums">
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
                          <span className="truncate">
                            {form.plateCount} {t('common.platesShort')} ·{' '}
                            {normalizeColorChannels(form.colorChannels).join(' ')}
                          </span>
                        </div>
                      )}
                    </button>

                    {isActive && form.breakdown.length > 0 && (
                      <div className="px-3 pb-2.5 pt-1 border-t border-[#21262D] space-y-1">
                        {form.breakdown.map((entry) => (
                          <div
                            key={entry.jobId}
                            className="flex items-center justify-between gap-2 text-[11px] text-[#8B949E]"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: entry.colorTag }}
                              />
                              <span className="truncate text-[#E6EDF3]/85" title={entry.fileName}>
                                {entry.fileName}
                              </span>
                            </div>
                            <span className="shrink-0 tabular-nums font-medium text-[#8B949E]">
                              {t('panel.slotsPerSheet', { slots: entry.slotsOnForm })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={onOpenDetailedReport}
                className="w-full h-8 rounded-md bg-[#1C2128] hover:bg-[#21262D] border border-[#30363D] text-[12px] font-medium text-[#93C5FD] hover:text-[#BFDBFE] transition-colors cursor-pointer"
              >
                {t('panel.openDetailedLink')}
              </button>
            </div>
          )}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
