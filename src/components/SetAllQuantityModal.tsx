import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Layers, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';

interface SetAllQuantityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (quantity: number, onlyEnabled: boolean) => void;
}

const PRESET_QUANTITIES = [100, 250, 500, 1000];

export const SetAllQuantityModal: React.FC<SetAllQuantityModalProps> = ({
  isOpen,
  onClose,
  onApply,
}) => {
  const { t } = useI18n();
  const [quantityDraft, setQuantityDraft] = useState('500');
  const [onlyEnabled, setOnlyEnabled] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setQuantityDraft('500');
    setOnlyEnabled(true);
  }, [isOpen]);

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

  if (!isOpen) return null;

  const parsedQty = parseInt(quantityDraft.trim(), 10);
  const isValid = Number.isFinite(parsedQty) && parsedQty >= 1;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isValid) return;
    onApply(parsedQty, onlyEnabled);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="set-all-qty-title"
        className="w-full max-w-sm rounded-lg bg-[#161B22] border border-[#30363D] shadow-2xl shadow-black/60 overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#21262D]">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[#3B82F6] shrink-0" />
            <h3
              id="set-all-qty-title"
              className="text-sm font-semibold text-[#E6EDF3] truncate"
            >
              {t('batchQty.title')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1 rounded text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="batch-quantity-input"
              className="block text-[12px] font-medium text-[#8B949E]"
            >
              {t('batchQty.label')}
            </label>
            <input
              id="batch-quantity-input"
              type="number"
              min={1}
              value={quantityDraft}
              onChange={(e) => setQuantityDraft(e.target.value)}
              autoFocus
              className="no-spinner w-full h-9 px-3 rounded-md bg-[#0D1117] border border-[#30363D] focus:border-[#3B82F6] focus:outline-none text-[14px] font-semibold text-[#E6EDF3] tabular-nums"
            />
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {PRESET_QUANTITIES.map((preset) => {
              const isSelected = parsedQty === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setQuantityDraft(String(preset))}
                  className={`h-7 rounded-md text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#3B82F6] text-white border border-[#3B82F6]'
                      : 'bg-[#1C2128] text-[#E6EDF3] border border-[#30363D] hover:bg-[#21262D]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            role="checkbox"
            aria-checked={onlyEnabled}
            onClick={() => setOnlyEnabled((prev) => !prev)}
            className="flex items-center gap-2.5 text-left cursor-pointer group"
          >
            <span
              className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                onlyEnabled
                  ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                  : 'bg-[#0D1117] border-[#484F58] group-hover:border-[#8B949E]'
              }`}
            >
              {onlyEnabled && <Check className="w-3 h-3 stroke-[2.5]" />}
            </span>
            <span className="text-[12.5px] text-[#E6EDF3]/90">
              {t('batchQty.onlyEnabled')}
            </span>
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 bg-[#11161D] border-t border-[#21262D]">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-md border border-[#30363D] bg-[#1C2128] text-[12.5px] font-medium text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={!isValid}
            className="h-8 px-4 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[12.5px] font-medium text-white transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {t('common.apply')}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
