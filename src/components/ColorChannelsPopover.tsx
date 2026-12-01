import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import {
  getChannelDotColor,
  normalizeColorChannels,
} from '../utils/colorChannels';
import { useI18n } from '../i18n/I18nContext';

interface ColorChannelsPopoverProps {
  anchorEl: HTMLElement | null;
  channels: string[];
  colorDetectedAuto?: boolean;
  onChange: (nextChannels: string[]) => void;
  onClose: () => void;
}

const CMYK_PILLS: Array<{ code: 'C' | 'M' | 'Y' | 'K'; label: string; hex: string }> = [
  { code: 'C', label: 'C', hex: '#06B6D4' },
  { code: 'M', label: 'M', hex: '#EC4899' },
  { code: 'Y', label: 'Y', hex: '#EAB308' },
  { code: 'K', label: 'K', hex: '#94A3B8' },
];

export const ColorChannelsPopover: React.FC<ColorChannelsPopoverProps> = ({
  anchorEl,
  channels,
  colorDetectedAuto,
  onChange,
  onClose,
}) => {
  const { t } = useI18n();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [spotDraft, setSpotDraft] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const norm = normalizeColorChannels(channels);
  const spots = norm.filter(
    (c) => c !== 'C' && c !== 'M' && c !== 'Y' && c !== 'K'
  );

  useLayoutEffect(() => {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const width = 264;
    const estHeight = 250;

    let left = rect.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12);
    }

    let top = rect.bottom + 6;
    if (top + estHeight > window.innerHeight - 12) {
      top = Math.max(12, rect.top - estHeight - 6);
    }

    setCoords({ top, left });
  }, [anchorEl, norm.length]);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        popoverRef.current?.contains(target) ||
        anchorEl?.contains(target)
      ) {
        return;
      }
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [anchorEl, onClose]);

  const toggleChannel = (code: string) => {
    const exists = norm.includes(code);
    if (exists) {
      if (norm.length <= 1) return; // Keep at least 1 channel
      onChange(norm.filter((c) => c !== code));
    } else {
      onChange([...norm, code]);
    }
  };

  const applyPreset = (preset: 'K' | 'K+Spot' | 'CMYK') => {
    if (preset === 'K') {
      onChange(['K']);
    } else if (preset === 'K+Spot') {
      const firstSpot = spots[0] ?? 'Pantone 485';
      onChange(['K', firstSpot]);
    } else {
      onChange(['C', 'M', 'Y', 'K']);
    }
  };

  const handleAddSpot = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = spotDraft.trim();
    if (!clean) return;
    if (!norm.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      onChange([...norm, clean]);
    }
    setSpotDraft('');
  };

  if (!anchorEl) return null;

  return createPortal(
    <div
      ref={popoverRef}
      style={{ top: coords.top, left: coords.left }}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label={t('colors.dialogAria')}
      className="fixed z-50 w-[264px] rounded-lg bg-[#1C2128] border border-[#30363D] shadow-2xl p-3 space-y-2.5 text-[#E6EDF3]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[#E6EDF3]">
          {t('colors.title')}
        </span>
        <span className="text-[10px] text-[#8B949E]">
          {colorDetectedAuto === false ? t('common.manual') : t('common.auto')}
        </span>
      </div>

      {/* Quick Presets */}
      <div className="grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => applyPreset('K')}
          className={`h-6 px-1.5 rounded border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            norm.length === 1 && norm[0] === 'K'
              ? 'bg-[#3B82F6]/20 border-[#3B82F6] text-[#93C5FD]'
              : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3]'
          }`}
        >
          1+0 (K)
        </button>
        <button
          type="button"
          onClick={() => applyPreset('K+Spot')}
          className={`h-6 px-1.5 rounded border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            norm.length === 2 && norm.includes('K') && spots.length === 1
              ? 'bg-[#3B82F6]/20 border-[#3B82F6] text-[#93C5FD]'
              : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3]'
          }`}
        >
          2+0 (K+Spot)
        </button>
        <button
          type="button"
          onClick={() => applyPreset('CMYK')}
          className={`h-6 px-1.5 rounded border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            norm.length === 4 &&
            norm.includes('C') &&
            norm.includes('M') &&
            norm.includes('Y') &&
            norm.includes('K')
              ? 'bg-[#3B82F6]/20 border-[#3B82F6] text-[#93C5FD]'
              : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3]'
          }`}
        >
          4+0 (CMYK)
        </button>
      </div>

      {/* CMYK Toggle Pills */}
      <div className="grid grid-cols-4 gap-1.5">
        {CMYK_PILLS.map((pill) => {
          const active = norm.includes(pill.code);
          const isLast = active && norm.length <= 1;
          return (
            <button
              key={pill.code}
              type="button"
              disabled={isLast}
              onClick={() => toggleChannel(pill.code)}
              title={
                isLast
                  ? t('colors.needAtLeastOne')
                  : active
                    ? t('colors.disableChannel', { code: pill.code })
                    : t('colors.enableChannel', { code: pill.code })
              }
              className={`h-7 rounded border flex items-center justify-center gap-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                active
                  ? 'bg-[#21262D] border-[#3B82F6]/70 text-[#E6EDF3]'
                  : 'bg-[#0D1117] border-[#30363D] text-[#8B949E] opacity-60 hover:opacity-100'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: pill.hex }}
              />
              <span>{pill.label}</span>
            </button>
          );
        })}
      </div>

      {/* Custom Spot / Pantone Chips */}
      {spots.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {spots.map((spot) => {
            const isLast = norm.length <= 1;
            return (
              <span
                key={spot}
                className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded bg-[#0D1117] border border-[#30363D] text-[11px] text-[#E6EDF3]"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: getChannelDotColor(spot) }}
                />
                <span className="max-w-[160px] truncate">{spot}</span>
                <button
                  type="button"
                  disabled={isLast}
                  onClick={() => toggleChannel(spot)}
                  aria-label={t('colors.removeSpotAria', { spot })}
                  className="p-0.5 rounded text-[#8B949E] hover:text-[#EF4444] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Add Custom Spot Input */}
      <form onSubmit={handleAddSpot} className="flex items-center gap-1.5">
        <input
          type="text"
          value={spotDraft}
          onChange={(e) => setSpotDraft(e.target.value)}
          placeholder={t('colors.addSpotPlaceholder')}
          className="flex-1 min-w-0 h-7 px-2 rounded bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[11.5px] text-[#E6EDF3] placeholder:text-[#484F58]"
        />
        <button
          type="submit"
          disabled={!spotDraft.trim()}
          aria-label={t('colors.addSpotAria')}
          className="w-7 h-7 rounded bg-[#21262D] hover:bg-[#30363D] disabled:opacity-40 border border-[#30363D] flex items-center justify-center text-[#E6EDF3] transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>,
    document.body
  );
};
