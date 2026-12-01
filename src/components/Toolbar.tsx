import React, { useEffect, useRef } from 'react';
import { Plus, Settings } from 'lucide-react';
import type { SheetPreset } from '../types/cutflow';
import { ACCEPTED_FILE_INPUT } from '../utils/fileParser';
import { useI18n } from '../i18n/I18nContext';
import { CustomSelect, type CustomSelectOption } from './ui/CustomSelect';

interface ToolbarProps {
  presets: SheetPreset[];
  activePresetId: string;
  onSelectPreset: (id: string) => void;
  onOpenFormats: () => void;
  onAddFiles: (files: File[]) => void;
  onRequestClearQueue: () => void;
  queueCount: number;
  enabledCount: number;
  hasLayout: boolean;
  onCalculateLayout: () => void;
  onExportPdf: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  presets,
  activePresetId,
  onSelectPreset,
  onOpenFormats,
  onAddFiles,
  onRequestClearQueue,
  queueCount,
  enabledCount,
  hasLayout,
  onCalculateLayout,
  onExportPdf,
}) => {
  const { locale, setLocale, t } = useI18n();
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  const presetOptions: CustomSelectOption[] = presets.map((preset) => {
    const workW = Number((preset.widthMm - preset.margins.left - preset.margins.right).toFixed(1));
    const workH = Number((preset.heightMm - preset.margins.top - preset.margins.bottom).toFixed(1));
    return {
      value: preset.id,
      label: `${preset.name} (${preset.widthMm}×${preset.heightMm} ${t('common.mm')})`,
      sublabel: t('toolbar.printableAreaSub', { w: workW, h: workH }),
    };
  });

  const isQueueEmpty = queueCount === 0;
  const canCalculate = enabledCount > 0;

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (fileList && fileList.length > 0) {
      onAddFiles(Array.from(fileList));
    }
    event.target.value = '';
  };

  return (
    <header className="h-12 shrink-0 bg-[#161B22] border-b border-[#21262D] px-3.5 flex items-center justify-between gap-3 select-none">
      {/* Hidden native file inputs triggered by custom toolbar buttons */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
        tabIndex={-1}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_INPUT}
        onChange={handleFileInputChange}
        className="hidden"
        tabIndex={-1}
      />

      {/* Left: Brand & File Actions */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 pr-2 shrink-0">
          <div className="w-6 h-6 rounded bg-[#21262D] border border-[#30363D] flex items-center justify-center shrink-0">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path d="M2.5 13.5L12.5 3.5V9.5L6.5 13.5H2.5Z" fill="#E6EDF3" />
              <path
                d="M2.5 2.5H13.5"
                stroke="#3B82F6"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-[#E6EDF3] whitespace-nowrap">
            CutFlow
          </span>
        </div>

        <button
          type="button"
          onClick={() => folderInputRef.current?.click()}
          className="h-8 px-2.5 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-[#8B949E]" />
          <span>{t('toolbar.pickFolder')}</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="h-8 px-2.5 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-[#8B949E]" />
          <span>{t('toolbar.addFiles')}</span>
        </button>

        <button
          type="button"
          onClick={onRequestClearQueue}
          disabled={isQueueEmpty}
          title={isQueueEmpty ? t('toolbar.clearDisabledTitle') : t('toolbar.clearTitle')}
          className="h-8 px-2.5 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#1C2128] disabled:hover:border-[#30363D]"
        >
          {t('toolbar.clear')}
        </button>
      </div>

      {/* Center: Sheet Preset Selector & Format Manager */}
      <div className="flex items-center gap-1.5 min-w-0">
        <CustomSelect
          options={presetOptions}
          value={activePresetId}
          onChange={onSelectPreset}
          ariaLabel={t('toolbar.sheetPresetAria')}
          className="min-w-[220px] max-w-[290px]"
        />
        <button
          type="button"
          onClick={onOpenFormats}
          className="h-8 px-2.5 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Settings className="w-3.5 h-3.5 text-[#8B949E]" />
          <span>{t('toolbar.formats')}</span>
        </button>
      </div>

      {/* Right: Primary Calculate, Export Actions & Language Switcher */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onCalculateLayout}
          disabled={!canCalculate}
          title={
            isQueueEmpty
              ? t('toolbar.calculateNeedFiles')
              : !canCalculate
                ? t('toolbar.calculateNeedEnabled')
                : t('toolbar.calculateTitle')
          }
          className="h-8 px-3.5 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[12.5px] font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#3B82F6]"
        >
          {t('toolbar.calculate')}
        </button>

        <button
          type="button"
          onClick={onExportPdf}
          disabled={!hasLayout}
          title={
            !hasLayout
              ? t('toolbar.exportPdfDisabled')
              : t('toolbar.exportPdfTitle')
          }
          className="h-8 px-3 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#1C2128] disabled:hover:border-[#30363D]"
        >
          {t('toolbar.exportPdf')}
        </button>

        <div
          role="group"
          aria-label={t('toolbar.languageAria')}
          className="h-8 flex items-center p-0.5 rounded-md bg-[#0D1117] border border-[#30363D] shrink-0"
        >
          <button
            type="button"
            onClick={() => setLocale('uk')}
            aria-pressed={locale === 'uk'}
            className={`h-full px-2 rounded-[4px] text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              locale === 'uk'
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#8B949E] hover:text-[#E6EDF3]'
            }`}
          >
            UK
          </button>
          <button
            type="button"
            onClick={() => setLocale('en')}
            aria-pressed={locale === 'en'}
            className={`h-full px-2 rounded-[4px] text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              locale === 'en'
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#8B949E] hover:text-[#E6EDF3]'
            }`}
          >
            EN
          </button>
        </div>
      </div>
    </header>
  );
};
