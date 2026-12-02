import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, RotateCcw, Trash2, X } from 'lucide-react';
import type { ImpositionResult } from '../../types/cutflow';
import { useI18n } from '../../i18n/I18nContext';

export interface SavedLayoutSnapshot {
  id: string;
  index: number;
  savedAt: number;
  presetName: string;
  activeFormIndex: number;
  result: ImpositionResult;
}

interface SavedLayoutsPopoverProps {
  isOpen: boolean;
  anchorEl: HTMLElement | null;
  snapshots: SavedLayoutSnapshot[];
  onClose: () => void;
  onRestore: (snapshotId: string) => void;
  onDelete: (snapshotId: string) => void;
  onClearAll: () => void;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const SavedLayoutsPopover: React.FC<SavedLayoutsPopoverProps> = ({
  isOpen,
  anchorEl,
  snapshots,
  onClose,
  onRestore,
  onDelete,
  onClearAll,
}) => {
  const { t } = useI18n();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 90, left: 200 });

  useEffect(() => {
    if (!isOpen || !anchorEl) return;

    const updatePosition = () => {
      const rect = anchorEl.getBoundingClientRect();
      const width = 330;
      const margin = 12;
      let left = rect.right - width;
      if (left < margin) left = margin;
      if (left + width > window.innerWidth - margin) {
        left = window.innerWidth - width - margin;
      }
      const top = rect.bottom + 6;
      setPos({ top, left });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [isOpen, anchorEl]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        popoverRef.current &&
        target &&
        !popoverRef.current.contains(target) &&
        anchorEl &&
        !anchorEl.contains(target)
      ) {
        onClose();
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, anchorEl, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      ref={popoverRef}
      style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: '330px' }}
      className="fixed z-[130] rounded-lg bg-[#161B22] border border-[#30363D] shadow-2xl shadow-black/75 overflow-hidden"
    >
      {/* Header */}
      <div className="px-3 py-2 border-b border-[#21262D] flex items-center justify-between gap-2 bg-[#1C2128]">
        <div className="flex items-center gap-1.5 min-w-0">
          <RotateCcw className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span className="text-[12px] font-semibold text-[#E6EDF3] truncate">
            {t('canvas.snapshotsTitle', { count: snapshots.length })}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {snapshots.length > 1 && (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[10.5px] text-[#8B949E] hover:text-red-400 px-1.5 py-0.5 rounded hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              {t('canvas.snapshotsClearAll')}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-0.5 rounded text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Snapshot list */}
      <div className="max-h-[300px] overflow-y-auto p-2 space-y-1.5">
        {snapshots.length === 0 ? (
          <div className="px-3 py-5 text-center text-[12px] text-[#8B949E]">
            {t('canvas.snapshotsEmpty')}
          </div>
        ) : (
          snapshots.map((snap) => (
            <div
              key={snap.id}
              className="group rounded-md border border-[#21262D] bg-[#0D1117] hover:border-[#3B82F6]/60 hover:bg-[#1C2128]/70 transition-colors flex items-center justify-between gap-2 p-2"
            >
              <button
                type="button"
                onClick={() => {
                  onRestore(snap.id);
                  onClose();
                }}
                className="flex-1 min-w-0 text-left cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#E6EDF3] truncate">
                    {t('canvas.snapshotItemName', { n: snap.index })}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-mono tabular-nums text-[#8B949E] shrink-0">
                    <Clock className="w-3 h-3" />
                    {formatTime(snap.savedAt)}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-[11px] tabular-nums text-[#8B949E]">
                  <span>
                    {snap.result.totalForms} {t('common.pcs')}
                  </span>
                  <span className="text-[#30363D]">·</span>
                  <span className="text-[#E6EDF3]">
                    {snap.result.totalNetSheets} {t('common.sheets')}
                  </span>
                  <span className="text-[#30363D]">·</span>
                  <span className="text-[#10B981] font-medium">
                    {snap.result.averageUtilizationPercent.toFixed(1)}%
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onDelete(snap.id)}
                title={t('common.delete')}
                aria-label={t('common.delete')}
                className="p-1.5 rounded text-[#8B949E] hover:text-red-400 hover:bg-red-500/10 opacity-60 group-hover:opacity-100 transition-all cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>,
    document.body
  );
};
