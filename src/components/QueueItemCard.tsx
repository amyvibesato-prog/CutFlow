import React, { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, Lock, Minus, Plus, RotateCw, Trash2 } from 'lucide-react';
import type { PrintJobItem, RasterSizeMode } from '../types/cutflow';
import {
  formatChannelsShortLabel,
  getChannelDotColor,
  normalizeColorChannels,
} from '../utils/colorChannels';
import { useI18n } from '../i18n/I18nContext';
import { ColorChannelsPopover } from './ColorChannelsPopover';

interface QueueItemCardProps {
  item: PrintJobItem;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onToggleEnabled: (id: string) => void;
  onUpdateQuantity: (id: string, quantity: number) => void;
  onToggleLockRotation: (id: string) => void;
  onUpdateColorChannels: (id: string, channels: string[]) => void;
  onUpdateRasterSize: (
    id: string,
    mode: RasterSizeMode,
    dpi?: number,
    widthMm?: number,
    heightMm?: number
  ) => void;
  onOpenOriginal: (item: PrintJobItem) => void;
  onDelete: (id: string) => void;
}

export const QueueItemCard: React.FC<QueueItemCardProps> = ({
  item,
  isSelected,
  onSelect,
  onToggleEnabled,
  onUpdateQuantity,
  onToggleLockRotation,
  onUpdateColorChannels,
  onUpdateRasterSize,
  onOpenOriginal,
  onDelete,
}) => {
  const { locale, t } = useI18n();
  const [qtyDraft, setQtyDraft] = useState(String(item.quantity));
  const [widthDraft, setWidthDraft] = useState(String(item.trimWidthMm));
  const [heightDraft, setHeightDraft] = useState(String(item.trimHeightMm));
  const [isColorOpen, setIsColorOpen] = useState(false);
  const colorBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setQtyDraft(String(item.quantity));
  }, [item.quantity]);

  useEffect(() => {
    setWidthDraft(String(item.trimWidthMm));
    setHeightDraft(String(item.trimHeightMm));
  }, [item.trimWidthMm, item.trimHeightMm]);

  const commitQuantity = (raw: string) => {
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setQtyDraft(String(item.quantity));
      return;
    }
    const clamped = Math.min(1_000_000, Math.max(1, parsed));
    setQtyDraft(String(clamped));
    onUpdateQuantity(item.id, clamped);
  };

  const handleRasterDimChange = (axis: 'w' | 'h', raw: string) => {
    if (axis === 'w') {
      setWidthDraft(raw);
    } else {
      setHeightDraft(raw);
    }
    const val = Number(raw.trim().replace(',', '.'));
    if (Number.isFinite(val) && val > 0) {
      if (axis === 'w') {
        onUpdateRasterSize(item.id, 'custom', item.dpi, val, item.trimHeightMm);
      } else {
        onUpdateRasterSize(item.id, 'custom', item.dpi, item.trimWidthMm, val);
      }
    }
  };

  const isRaster = item.fileType !== 'PDF';
  const sizeMode = item.sizeMode ?? 'dpi';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            onSelect(item.id);
          }
        }
      }}
      className={`group rounded-lg border p-2.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
        isSelected
          ? 'bg-[#1C2128] border-[#3B82F6]'
          : 'bg-[#161B22] border-[#30363D] hover:border-[#484F58] hover:bg-[#1C2128]/70'
      } ${item.enabled ? 'opacity-100' : 'opacity-50'}`}
    >
      {/* Top Row: Checkbox + Filename + Type Badge + Delete */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          role="checkbox"
          aria-checked={item.enabled}
          aria-label={item.enabled ? t('queue.excludeJob') : t('queue.includeJob')}
          onClick={(e) => {
            e.stopPropagation();
            onToggleEnabled(item.id);
          }}
          className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            item.enabled
              ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
              : 'bg-[#0D1117] border-[#484F58] hover:border-[#8B949E]'
          }`}
        >
          {item.enabled && <Check className="w-3 h-3 stroke-[2.5]" />}
        </button>

        <span
          title={item.fileName}
          className="flex-1 min-w-0 truncate text-[12.5px] font-medium text-[#E6EDF3]"
        >
          {item.fileName}
        </span>

        <span className="px-1.5 py-0.5 rounded bg-[#21262D] border border-[#30363D] text-[10px] font-semibold text-[#8B949E] shrink-0">
          {item.fileType}
        </span>

        <button
          type="button"
          aria-label={t('queue.openOriginalTitle')}
          title={t('queue.openOriginalTitle')}
          onClick={(e) => {
            e.stopPropagation();
            onOpenOriginal(item);
          }}
          className="p-1 rounded text-[#8B949E] hover:text-[#60A5FA] hover:bg-[#3B82F6]/15 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          aria-label={t('queue.deleteJobAria', { name: item.fileName })}
          title={t('queue.deleteJobTitle')}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(item.id);
          }}
          className="p-1 rounded text-[#8B949E] hover:text-[#EF4444] hover:bg-[#EF4444]/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Middle Row: Thumbnail + Geometry & Raster DPI Controls */}
      <div className="mt-2 flex items-start gap-2.5">
        <div
          className="w-12 h-11 rounded border border-[#30363D] shrink-0 overflow-hidden flex items-center justify-center p-0.5"
          style={{
            backgroundColor: '#11161D',
            backgroundImage:
              'linear-gradient(45deg, #161B22 25%, transparent 25%), linear-gradient(-45deg, #161B22 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #161B22 75%), linear-gradient(-45deg, transparent 75%, #161B22 75%)',
            backgroundSize: '10px 10px',
            backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0px',
          }}
        >
          {item.thumbnailDataUrl ? (
            <img
              src={item.thumbnailDataUrl}
              alt={item.fileName}
              className="max-w-full max-h-full object-contain"
              draggable={false}
            />
          ) : (
            <span className="text-[10px] font-semibold text-[#8B949E]">{item.fileType}</span>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="text-[11.5px] font-mono text-[#8B949E] tabular-nums leading-snug">
            {item.trimWidthMm}×{item.trimHeightMm} {t('common.mm')}
            <span className="mx-1 text-[#484F58]">·</span>
            {isRaster
              ? sizeMode === 'custom'
                ? t('common.manual')
                : `${item.dpi ?? 300} DPI`
              : item.bleedMm > 0
                ? t('queue.bleedBadge', { mm: item.bleedMm })
                : t('queue.noBleedBadge')}
          </div>

          <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5">
            {(() => {
              const channels = normalizeColorChannels(item.colorChannels);
              const visibleDots = channels.slice(0, 5);
              return (
                <button
                  ref={colorBtnRef}
                  type="button"
                  onClick={() => setIsColorOpen((prev) => !prev)}
                  title={t('queue.colorBadgeTitle')}
                  className={`h-5 px-1.5 rounded border inline-flex items-center gap-1.5 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isColorOpen
                      ? 'bg-[#21262D] border-[#3B82F6] text-[#E6EDF3]'
                      : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#484F58]'
                  }`}
                >
                  <span className="inline-flex items-center gap-0.5">
                    {visibleDots.map((ch) => (
                      <span
                        key={ch}
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: getChannelDotColor(ch) }}
                      />
                    ))}
                  </span>
                  <span>{formatChannelsShortLabel(channels, locale)}</span>
                </button>
              );
            })()}
          </div>

          {isColorOpen && (
            <ColorChannelsPopover
              anchorEl={colorBtnRef.current}
              channels={item.colorChannels}
              colorDetectedAuto={item.colorDetectedAuto}
              onChange={(next) => onUpdateColorChannels(item.id, next)}
              onClose={() => setIsColorOpen(false)}
            />
          )}

          {isRaster && (
            <div
              className="space-y-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateRasterSize(item.id, 'dpi', 300)}
                  className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    sizeMode === 'dpi' && (item.dpi ?? 300) === 300
                      ? 'bg-[#3B82F6] text-white'
                      : 'bg-[#0D1117] border border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  300 DPI
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateRasterSize(item.id, 'dpi', 600)}
                  className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    sizeMode === 'dpi' && item.dpi === 600
                      ? 'bg-[#3B82F6] text-white'
                      : 'bg-[#0D1117] border border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  600 DPI
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateRasterSize(item.id, 'custom')}
                  className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    sizeMode === 'custom'
                      ? 'bg-[#3B82F6] text-white'
                      : 'bg-[#0D1117] border border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  {t('common.manual')}
                </button>
              </div>

              {sizeMode === 'custom' && (
                <div className="flex items-center gap-1 text-[11px] text-[#8B949E]">
                  <span className="shrink-0">{t('queue.rasterDimW')}</span>
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={widthDraft}
                    onChange={(e) => handleRasterDimChange('w', e.target.value)}
                    aria-label={t('queue.rasterWidthAria')}
                    className="no-spinner w-12 h-6 px-1.5 rounded bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[11px] text-[#E6EDF3] text-center tabular-nums"
                  />
                  <span className="shrink-0">{t('queue.rasterDimH')}</span>
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={heightDraft}
                    onChange={(e) => handleRasterDimChange('h', e.target.value)}
                    aria-label={t('queue.rasterHeightAria')}
                    className="no-spinner w-12 h-6 px-1.5 rounded bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[11px] text-[#E6EDF3] text-center tabular-nums"
                  />
                  <span className="shrink-0">{t('common.mm')}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Quantity Stepper + Rotation Lock */}
      <div
        className="mt-2.5 pt-2 border-t border-[#21262D] flex items-center justify-between gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1.5">
          <div className="flex items-center h-6 rounded bg-[#0D1117] border border-[#30363D] overflow-hidden">
            <button
              type="button"
              aria-label={t('queue.qtyDecrease')}
              onClick={() => onUpdateQuantity(item.id, Math.max(1, item.quantity - 50))}
              className="w-6 h-full flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              type="number"
              min={1}
              value={qtyDraft}
              onChange={(e) => {
                setQtyDraft(e.target.value);
                const parsed = parseInt(e.target.value, 10);
                if (Number.isFinite(parsed) && parsed >= 1) {
                  onUpdateQuantity(item.id, parsed);
                }
              }}
              onBlur={() => commitQuantity(qtyDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitQuantity(qtyDraft);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              aria-label={t('queue.qtyAria', { name: item.fileName })}
              className="no-spinner w-14 h-full px-1 bg-transparent border-x border-[#21262D] text-center text-[12px] font-medium text-[#E6EDF3] focus:outline-none focus:bg-[#161B22] tabular-nums"
            />
            <button
              type="button"
              aria-label={t('queue.qtyIncrease')}
              onClick={() => onUpdateQuantity(item.id, item.quantity + 50)}
              className="w-6 h-full flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          <span className="text-[11.5px] text-[#8B949E]">{t('common.pcs')}</span>
        </div>

        <button
          type="button"
          onClick={() => onToggleLockRotation(item.id)}
          title={
            item.lockRotation
              ? t('queue.lockRotationTitle')
              : t('queue.freeRotationTitle')
          }
          aria-label={
            item.lockRotation
              ? t('queue.lockRotationAria')
              : t('queue.freeRotationAria')
          }
          className={`h-6 px-2 rounded border flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            item.lockRotation
              ? 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FBBF24]'
              : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#484F58]'
          }`}
        >
          {item.lockRotation ? (
            <>
              <Lock className="w-3 h-3" />
              <span>{t('queue.lockShort')}</span>
            </>
          ) : (
            <>
              <RotateCw className="w-3 h-3" />
              <span>90°</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
