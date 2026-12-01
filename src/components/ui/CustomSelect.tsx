import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

export interface CustomSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface CustomSelectProps {
  options: CustomSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  options,
  value,
  onChange,
  placeholder,
  ariaLabel,
  className = '',
  disabled = false,
}) => {
  const { t } = useI18n();
  const resolvedPlaceholder = placeholder ?? t('common.selectPlaceholder');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [menuPosition, setMenuPosition] = useState<MenuPosition>({ top: 0, left: 0, width: 240 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 42 + 12, 280);
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const openUpward = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    setMenuPosition({
      top: openUpward ? Math.max(8, rect.top - estimatedHeight - 4) : rect.bottom + 4,
      left: Math.min(rect.left, window.innerWidth - Math.max(rect.width, 240) - 8),
      width: Math.max(rect.width, 240),
    });
  };

  useEffect(() => {
    if (!isOpen) return;

    updateMenuPosition();
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleScrollOrResize = () => {
      updateMenuPosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, options.length, selectedIndex]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    const listEl = menuRef.current;
    if (!listEl) return;
    const activeEl = listEl.querySelector<HTMLElement>(`[data-index="${highlightedIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  const selectByIndex = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (
        event.key === 'Enter' ||
        event.key === ' ' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp'
      ) {
        event.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % Math.max(options.length, 1));
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          prev <= 0 ? Math.max(options.length - 1, 0) : prev - 1
        );
        break;
      }
      case 'Home': {
        event.preventDefault();
        setHighlightedIndex(0);
        break;
      }
      case 'End': {
        event.preventDefault();
        setHighlightedIndex(Math.max(options.length - 1, 0));
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        if (highlightedIndex >= 0 && highlightedIndex < options.length) {
          selectByIndex(highlightedIndex);
        }
        break;
      }
      case 'Escape': {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
        break;
      }
      case 'Tab': {
        setIsOpen(false);
        break;
      }
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`flex items-center justify-between gap-2.5 h-8 px-3 rounded-md bg-[#1C2128] border border-[#30363D] text-[13px] font-medium text-[#E6EDF3] hover:border-[#484F58] hover:bg-[#21262D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
      >
        <span className="truncate tabular-nums">
          {selectedOption ? selectedOption.label : resolvedPlaceholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#8B949E] shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: `${menuPosition.top}px`,
              left: `${menuPosition.left}px`,
              width: `${menuPosition.width}px`,
            }}
            className="z-[100] max-h-[280px] overflow-y-auto cutflow-scroll rounded-md bg-[#1C2128] border border-[#30363D] shadow-xl shadow-black/50 p-1"
          >
            {options.length === 0 ? (
              <div className="px-3 py-2 text-xs text-[#8B949E]">{t('common.noOptions')}</div>
            ) : (
              options.map((option, index) => {
                const isSelected = option.value === value;
                const isHighlighted = index === highlightedIndex;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-index={index}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => selectByIndex(index)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded text-left text-[13px] transition-colors cursor-pointer ${
                      isHighlighted
                        ? 'bg-[#21262D] text-[#E6EDF3]'
                        : 'text-[#E6EDF3]/90 hover:bg-[#21262D]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium tabular-nums">{option.label}</div>
                      {option.sublabel && (
                        <div className="truncate text-[11px] text-[#8B949E] tabular-nums">
                          {option.sublabel}
                        </div>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </>
  );
};
