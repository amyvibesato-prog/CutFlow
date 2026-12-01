import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Copy, Download, Plus, Trash2, Upload, X } from 'lucide-react';
import { getPrintableArea, type SheetPreset } from '../types/cutflow';
import { useI18n } from '../i18n/I18nContext';
import { ConfirmModal } from './ui/ConfirmModal';

interface SheetFormatModalProps {
  isOpen: boolean;
  presets: SheetPreset[];
  activePresetId: string;
  onClose: () => void;
  onSavePreset: (preset: SheetPreset, isNew: boolean) => void;
  onDuplicatePreset: (preset: SheetPreset) => SheetPreset;
  onDeletePreset: (id: string) => void;
  onSelectActivePreset: (id: string) => void;
  onExportConfig: () => void;
  onImportConfig: (rawText: string) => void;
}

interface PresetDraft {
  id: string;
  name: string;
  widthMm: string;
  heightMm: string;
  top: string;
  bottom: string;
  left: string;
  right: string;
}

function toDraft(preset: SheetPreset): PresetDraft {
  return {
    id: preset.id,
    name: preset.name,
    widthMm: String(preset.widthMm),
    heightMm: String(preset.heightMm),
    top: String(preset.margins.top),
    bottom: String(preset.margins.bottom),
    left: String(preset.margins.left),
    right: String(preset.margins.right),
  };
}

function createEmptyDraft(defaultName: string): PresetDraft {
  return {
    id: `preset-${Date.now()}`,
    name: defaultName,
    widthMm: '320',
    heightMm: '450',
    top: '5',
    bottom: '5',
    left: '5',
    right: '5',
  };
}

function parseNum(value: string): number {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return NaN;
  return Number(normalized);
}

export const SheetFormatModal: React.FC<SheetFormatModalProps> = ({
  isOpen,
  presets,
  activePresetId,
  onClose,
  onSavePreset,
  onDuplicatePreset,
  onDeletePreset,
  onSelectActivePreset,
  onExportConfig,
  onImportConfig,
}) => {
  const { locale, t } = useI18n();
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedId, setSelectedId] = useState<string>(activePresetId);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [draft, setDraft] = useState<PresetDraft>(() => {
    const active = presets.find((p) => p.id === activePresetId) ?? presets[0];
    return active ? toDraft(active) : createEmptyDraft(t('formats.defaultNewName'));
  });
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Sync when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const current = presets.find((p) => p.id === activePresetId) ?? presets[0];
    if (current) {
      setSelectedId(current.id);
      setIsCreatingNew(false);
      setDraft(toDraft(current));
    }
    setConfirmDeleteOpen(false);
  }, [isOpen, activePresetId, presets]);

  // Escape closes modal if ConfirmModal isn't open
  useEffect(() => {
    if (!isOpen || confirmDeleteOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, confirmDeleteOpen, onClose]);

  const parsed = useMemo(() => {
    const widthMm = parseNum(draft.widthMm);
    const heightMm = parseNum(draft.heightMm);
    const top = parseNum(draft.top);
    const bottom = parseNum(draft.bottom);
    const left = parseNum(draft.left);
    const right = parseNum(draft.right);

    const printableW =
      Number.isFinite(widthMm) && Number.isFinite(left) && Number.isFinite(right)
        ? Number((widthMm - left - right).toFixed(2))
        : NaN;
    const printableH =
      Number.isFinite(heightMm) && Number.isFinite(top) && Number.isFinite(bottom)
        ? Number((heightMm - top - bottom).toFixed(2))
        : NaN;

    let error: string | null = null;
    if (!draft.name.trim()) {
      error = t('formats.errNoName');
    } else if (!Number.isFinite(widthMm) || widthMm <= 0 || !Number.isFinite(heightMm) || heightMm <= 0) {
      error = t('formats.errInvalidSize');
    } else if (
      !Number.isFinite(top) ||
      top < 0 ||
      !Number.isFinite(bottom) ||
      bottom < 0 ||
      !Number.isFinite(left) ||
      left < 0 ||
      !Number.isFinite(right) ||
      right < 0
    ) {
      error = t('formats.errNegativeMargins');
    } else if (!Number.isFinite(printableW) || printableW <= 0 || !Number.isFinite(printableH) || printableH <= 0) {
      error = t('formats.errZeroPrintable');
    }

    return {
      widthMm,
      heightMm,
      top,
      bottom,
      left,
      right,
      printableW,
      printableH,
      error,
    };
  }, [draft, t]);

  if (!isOpen) return null;

  const handleSelectListItem = (preset: SheetPreset) => {
    setIsCreatingNew(false);
    setSelectedId(preset.id);
    setDraft(toDraft(preset));
    onSelectActivePreset(preset.id);
  };

  const handleStartCreateNew = () => {
    const empty = createEmptyDraft(t('formats.defaultNewName'));
    setIsCreatingNew(true);
    setSelectedId(empty.id);
    setDraft(empty);
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (parsed.error) return;

    const nextPreset: SheetPreset = {
      id: draft.id,
      name: draft.name.trim(),
      widthMm: Number(parsed.widthMm.toFixed(2)),
      heightMm: Number(parsed.heightMm.toFixed(2)),
      margins: {
        top: Number(parsed.top.toFixed(2)),
        bottom: Number(parsed.bottom.toFixed(2)),
        left: Number(parsed.left.toFixed(2)),
        right: Number(parsed.right.toFixed(2)),
      },
    };

    onSavePreset(nextPreset, isCreatingNew);
    setIsCreatingNew(false);
    setSelectedId(nextPreset.id);
    setDraft(toDraft(nextPreset));
  };

  const handleDuplicate = () => {
    if (isCreatingNew) return;
    const source = presets.find((p) => p.id === selectedId);
    if (!source) return;
    const created = onDuplicatePreset(source);
    setIsCreatingNew(false);
    setSelectedId(created.id);
    setDraft(toDraft(created));
  };

  const canDelete = !isCreatingNew && presets.length > 1;

  // Schematic preview geometry
  const previewBoxW = 190;
  const previewBoxH = 170;
  const validPreviewDims =
    Number.isFinite(parsed.widthMm) &&
    parsed.widthMm > 0 &&
    Number.isFinite(parsed.heightMm) &&
    parsed.heightMm > 0;

  const previewScale = validPreviewDims
    ? Math.min((previewBoxW - 36) / parsed.widthMm, (previewBoxH - 36) / parsed.heightMm)
    : 1;
  const sheetDrawW = validPreviewDims ? parsed.widthMm * previewScale : 100;
  const sheetDrawH = validPreviewDims ? parsed.heightMm * previewScale : 130;
  const sheetDrawX = (previewBoxW - sheetDrawW) / 2;
  const sheetDrawY = (previewBoxH - sheetDrawH) / 2;

  const safeTop = Number.isFinite(parsed.top) && parsed.top >= 0 ? parsed.top : 0;
  const safeLeft = Number.isFinite(parsed.left) && parsed.left >= 0 ? parsed.left : 0;
  const validWorkArea =
    validPreviewDims &&
    Number.isFinite(parsed.printableW) &&
    parsed.printableW > 0 &&
    Number.isFinite(parsed.printableH) &&
    parsed.printableH > 0;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[105] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sheet-format-modal-title"
          className="w-full max-w-4xl max-h-[90vh] rounded-lg bg-[#161B22] border border-[#30363D] shadow-2xl shadow-black/70 flex flex-col overflow-hidden"
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#21262D] shrink-0">
            <div>
              <h2
                id="sheet-format-modal-title"
                className="text-[15px] font-semibold text-[#E6EDF3]"
              >
                {t('formats.title')}
              </h2>
              <p className="text-[12px] text-[#8B949E] mt-0.5">
                {t('formats.subtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('formats.closeAria')}
              className="p-1.5 rounded-md text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Modal Body: 2 Columns */}
          <div className="flex-1 min-h-0 grid grid-cols-[270px_1fr] overflow-hidden">
            {/* Left List of Saved Presets */}
            <div className="border-r border-[#21262D] bg-[#11161D] flex flex-col min-h-0">
              <div className="p-3 border-b border-[#21262D] shrink-0">
                <button
                  type="button"
                  onClick={handleStartCreateNew}
                  className="w-full h-8 px-3 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>{t('formats.newFormat')}</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto cutflow-scroll p-2.5 space-y-1.5">
                {presets.map((preset) => {
                  const area = getPrintableArea(preset);
                  const isSelected = !isCreatingNew && preset.id === selectedId;
                  const isActive = preset.id === activePresetId;

                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectListItem(preset)}
                      className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#1C2128] border-[#3B82F6]'
                          : 'bg-[#161B22]/70 border-[#21262D] hover:border-[#30363D] hover:bg-[#1C2128]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-[#E6EDF3] truncate">
                          {preset.name}
                        </span>
                        {isActive && (
                          <span className="text-[11px] font-medium text-[#3B82F6] shrink-0">
                            {t('formats.active')}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[11.5px] text-[#8B949E] tabular-nums">
                        {preset.widthMm}×{preset.heightMm} {t('common.mm')}
                        <span className="mx-1 text-[#484F58]">·</span>
                        {t('formats.workField', { w: area.widthMm, h: area.heightMm })}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="p-2.5 border-t border-[#21262D] shrink-0 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onExportConfig}
                  title={t('formats.exportJsonTitle')}
                  className="h-7 px-2 rounded bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[11.5px] font-medium text-[#E6EDF3] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#8B949E]" />
                  <span>{t('formats.exportJson')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  title={t('formats.importJsonTitle')}
                  className="h-7 px-2 rounded bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[11.5px] font-medium text-[#E6EDF3] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 text-[#8B949E]" />
                  <span>{t('formats.importJson')}</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    void file
                      .text()
                      .then((text) => onImportConfig(text))
                      .catch(() => onImportConfig(''));
                  }}
                />
              </div>
            </div>

            {/* Right Editor Form */}
            <form
              onSubmit={handleSave}
              className="flex-1 overflow-y-auto cutflow-scroll p-5 flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13.5px] font-semibold text-[#E6EDF3]">
                    {isCreatingNew ? t('formats.creatingTitle') : t('formats.editingTitle')}
                  </h3>
                  {!isCreatingNew && (
                    <span className="text-[11.5px] text-[#8B949E] tabular-nums">
                      {presets.length === 1
                        ? t('formats.dbCountOne', { count: presets.length })
                        : locale === 'uk' && presets.length % 10 >= 2 && presets.length % 10 <= 4 && (presets.length % 100 < 10 || presets.length % 100 >= 20)
                          ? t('formats.dbCountFew', { count: presets.length })
                          : t('formats.dbCountMany', { count: presets.length })}
                    </span>
                  )}
                </div>

                {/* Preset Name */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="preset-name"
                    className="block text-[12px] font-medium text-[#8B949E]"
                  >
                    {t('formats.presetNameLabel')}
                  </label>
                  <input
                    id="preset-name"
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    placeholder={t('formats.presetNamePlaceholder')}
                    className="w-full h-8 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[13px] text-[#E6EDF3]"
                  />
                </div>

                {/* Dimensions + Mini Preview Grid */}
                <div className="grid grid-cols-1 md:grid-cols-[1fr_200px] gap-4 items-start">
                  <div className="space-y-4">
                    {/* Physical Size */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="preset-width"
                          className="block text-[12px] font-medium text-[#8B949E]"
                        >
                          {t('formats.widthLabel')}
                        </label>
                        <input
                          id="preset-width"
                          type="number"
                          step="any"
                          min="1"
                          value={draft.widthMm}
                          onChange={(e) => setDraft((d) => ({ ...d, widthMm: e.target.value }))}
                          className="no-spinner w-full h-8 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[13px] text-[#E6EDF3] tabular-nums"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="preset-height"
                          className="block text-[12px] font-medium text-[#8B949E]"
                        >
                          {t('formats.heightLabel')}
                        </label>
                        <input
                          id="preset-height"
                          type="number"
                          step="any"
                          min="1"
                          value={draft.heightMm}
                          onChange={(e) => setDraft((d) => ({ ...d, heightMm: e.target.value }))}
                          className="no-spinner w-full h-8 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[13px] text-[#E6EDF3] tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Margins */}
                    <div className="space-y-2">
                      <div className="text-[12px] font-medium text-[#8B949E]">
                        {t('formats.marginsTitle')}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label
                            htmlFor="margin-top"
                            className="block text-[11.5px] text-[#8B949E]"
                          >
                            {t('formats.marginTop')}
                          </label>
                          <input
                            id="margin-top"
                            type="number"
                            step="any"
                            min="0"
                            value={draft.top}
                            onChange={(e) => setDraft((d) => ({ ...d, top: e.target.value }))}
                            className="no-spinner w-full h-8 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[13px] text-[#E6EDF3] tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor="margin-bottom"
                            className="block text-[11.5px] text-[#8B949E]"
                          >
                            {t('formats.marginBottom')}
                          </label>
                          <input
                            id="margin-bottom"
                            type="number"
                            step="any"
                            min="0"
                            value={draft.bottom}
                            onChange={(e) => setDraft((d) => ({ ...d, bottom: e.target.value }))}
                            className="no-spinner w-full h-8 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[13px] text-[#E6EDF3] tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor="margin-left"
                            className="block text-[11.5px] text-[#8B949E]"
                          >
                            {t('formats.marginLeft')}
                          </label>
                          <input
                            id="margin-left"
                            type="number"
                            step="any"
                            min="0"
                            value={draft.left}
                            onChange={(e) => setDraft((d) => ({ ...d, left: e.target.value }))}
                            className="no-spinner w-full h-8 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[13px] text-[#E6EDF3] tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor="margin-right"
                            className="block text-[11.5px] text-[#8B949E]"
                          >
                            {t('formats.marginRight')}
                          </label>
                          <input
                            id="margin-right"
                            type="number"
                            step="any"
                            min="0"
                            value={draft.right}
                            onChange={(e) => setDraft((d) => ({ ...d, right: e.target.value }))}
                            className="no-spinner w-full h-8 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[13px] text-[#E6EDF3] tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mini Live Schematic Preview */}
                  <div className="rounded-md bg-[#0D1117] border border-[#21262D] p-2 flex flex-col items-center">
                    <span className="text-[11px] text-[#8B949E] mb-1">
                      {t('formats.previewTitle')}
                    </span>
                    <svg
                      width={previewBoxW}
                      height={previewBoxH}
                      viewBox={`0 0 ${previewBoxW} ${previewBoxH}`}
                      className="block"
                    >
                      {validPreviewDims ? (
                        <>
                          <rect
                            x={sheetDrawX}
                            y={sheetDrawY}
                            width={sheetDrawW}
                            height={sheetDrawH}
                            fill="#9CA3AF"
                            stroke="#6E7681"
                            strokeWidth={1}
                          />
                          {validWorkArea ? (
                            <rect
                              x={sheetDrawX + safeLeft * previewScale}
                              y={sheetDrawY + safeTop * previewScale}
                              width={parsed.printableW * previewScale}
                              height={parsed.printableH * previewScale}
                              fill="#11161D"
                              stroke="#3B82F6"
                              strokeWidth={1}
                            />
                          ) : (
                            <line
                              x1={sheetDrawX}
                              y1={sheetDrawY}
                              x2={sheetDrawX + sheetDrawW}
                              y2={sheetDrawY + sheetDrawH}
                              stroke="#EF4444"
                              strokeWidth={1.5}
                            />
                          )}
                          <text
                            x={previewBoxW / 2}
                            y={sheetDrawY - 6}
                            textAnchor="middle"
                            fill="#8B949E"
                            fontSize="10"
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                          >
                            {`${parsed.widthMm}×${parsed.heightMm} ${t('common.mm')}`}
                          </text>
                        </>
                      ) : (
                        <text
                          x={previewBoxW / 2}
                          y={previewBoxH / 2}
                          textAnchor="middle"
                          fill="#8B949E"
                          fontSize="11"
                        >
                          {t('formats.invalidDims')}
                        </text>
                      )}
                    </svg>
                  </div>
                </div>

                {/* Live Printable Area Summary */}
                <div className="rounded-md bg-[#11161D] border border-[#21262D] px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[12.5px] text-[#8B949E]">
                    {t('formats.printableAreaLabel')}
                  </span>
                  <span
                    className={`text-[13px] font-semibold tabular-nums ${
                      validWorkArea ? 'text-[#10B981]' : 'text-[#EF4444]'
                    }`}
                  >
                    {Number.isFinite(parsed.printableW) && Number.isFinite(parsed.printableH)
                      ? `${parsed.printableW} × ${parsed.printableH} ${t('common.mm')}`
                      : '—'}
                  </span>
                </div>

                {/* Inline Validation Error */}
                {parsed.error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md bg-[#EF4444]/10 border border-[#EF4444]/35 px-3 py-2 text-[12px] text-[#FCA5A5]"
                  >
                    <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                    <span>{parsed.error}</span>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="pt-3 border-t border-[#21262D] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  {!isCreatingNew && (
                    <>
                      <button
                        type="button"
                        onClick={handleDuplicate}
                        className="h-8 px-3 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#8B949E]" />
                        <span>{t('common.duplicate')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={!canDelete}
                        onClick={() => canDelete && setConfirmDeleteOpen(true)}
                        title={
                          presets.length <= 1
                            ? t('formats.deleteDisabledTitle')
                            : t('formats.deleteTitle')
                        }
                        className="h-8 px-3 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#DC2626]/15 hover:border-[#EF4444]/50 hover:text-[#FCA5A5] text-[12.5px] font-medium text-[#E6EDF3] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#1C2128] disabled:hover:border-[#30363D] disabled:hover:text-[#E6EDF3]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('common.delete')}</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-8 px-3.5 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] text-[12.5px] font-medium text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {t('common.close')}
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(parsed.error)}
                    className="h-8 px-4 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[12.5px] font-medium text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {t('common.save')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmDeleteOpen}
        title={t('formats.confirmDeleteTitle')}
        message={t('formats.confirmDeleteMsg', { name: draft.name })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        variant="danger"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          onDeletePreset(selectedId);
        }}
      />
    </>,
    document.body
  );
};
