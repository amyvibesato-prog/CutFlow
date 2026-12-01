import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutRow[];
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { t } = useI18n();

  const shortcutGroups = useMemo<ShortcutGroup[]>(
    () => [
      {
        title: t('shortcuts.groupLayout'),
        items: [
          { keys: ['Ctrl / Cmd', 'Enter'], description: t('shortcuts.calcLayout') },
          { keys: ['Ctrl / Cmd', 'E'], description: t('shortcuts.exportPdf') },
        ],
      },
      {
        title: t('shortcuts.groupCanvas'),
        items: [
          { keys: ['Ctrl / Cmd', '0'], description: t('shortcuts.fitSheet') },
          { keys: ['Ctrl / Cmd', '+ / -'], description: t('shortcuts.zoomInOut') },
          { keys: ['Tab'], description: t('shortcuts.toggleView') },
          { keys: ['C'], description: t('shortcuts.toggleCuts') },
          { keys: ['M'], description: t('shortcuts.toggleMarks') },
        ],
      },
      {
        title: t('shortcuts.groupForms'),
        items: [
          { keys: ['['], description: t('shortcuts.prevForm') },
          { keys: [']'], description: t('shortcuts.nextForm') },
          { keys: ['R'], description: t('shortcuts.openReport') },
          { keys: ['Shift', '?'], description: t('shortcuts.openShortcuts') },
          { keys: ['Esc'], description: t('shortcuts.closeModal') },
        ],
      },
    ],
    [t]
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
        className="w-full max-w-lg rounded-lg bg-[#161B22] border border-[#30363D] shadow-2xl shadow-black/70 overflow-hidden text-[#E6EDF3]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#21262D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-md bg-[#1C2128] border border-[#30363D] flex items-center justify-center text-[#3B82F6]">
              <Keyboard className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="shortcuts-modal-title"
                className="text-[14.5px] font-semibold text-[#E6EDF3]"
              >
                {t('shortcuts.title')}
              </h2>
              <p className="text-[11.5px] text-[#8B949E]">
                {t('shortcuts.subtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('shortcuts.closeAria')}
            className="p-1.5 rounded-md text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto cutflow-scroll">
          {shortcutGroups.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[#8B949E]">
                {group.title}
              </h3>
              <div className="rounded-md bg-[#0D1117] border border-[#21262D] divide-y divide-[#21262D]">
                {group.items.map((item) => (
                  <div
                    key={item.description}
                    className="px-3.5 py-2 flex items-center justify-between gap-3 text-[12.5px]"
                  >
                    <span className="text-[#E6EDF3]/90">{item.description}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((keyLabel, idx) => (
                        <React.Fragment key={`${item.description}-${keyLabel}`}>
                          {idx > 0 && (
                            <span className="text-[11px] text-[#6E7681]">+</span>
                          )}
                          <kbd className="px-1.5 py-0.5 rounded bg-[#1C2128] border border-[#30363D] text-[11px] font-mono font-medium text-[#E6EDF3] shadow-sm">
                            {keyLabel}
                          </kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="rounded-md bg-[#3B82F6]/10 border border-[#3B82F6]/30 px-3.5 py-2 text-[11.5px] text-[#93C5FD]">
            {t('shortcuts.layoutNote')}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#21262D] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-md bg-[#3B82F6] hover:bg-[#2563EB] text-[12.5px] font-medium text-white transition-colors cursor-pointer"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
