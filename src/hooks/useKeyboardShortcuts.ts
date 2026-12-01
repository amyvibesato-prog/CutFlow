import { useEffect } from 'react';

export interface KeyboardShortcutsConfig {
  hasOpenModal: boolean;
  canCalculate: boolean;
  canExportPdf: boolean;
  canOpenReport: boolean;
  formsCount: number;
  onCalculateLayout: () => void;
  onOpenExportPdf: () => void;
  onFitCanvas: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onToggleViewMode: () => void;
  onPrevForm: () => void;
  onNextForm: () => void;
  onToggleCutLines: () => void;
  onToggleCropMarks: () => void;
  onOpenDetailedReport: () => void;
  onOpenShortcuts: () => void;
  onEscape?: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  if (target.isContentEditable || target.closest('[contenteditable="true"]')) {
    return true;
  }
  return false;
}

export function useKeyboardShortcuts(config: KeyboardShortcutsConfig): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const hasPrimaryMod = e.ctrlKey || e.metaKey;
      const inEditable = isEditableElement(e.target);

      // Escape closes active modal if handler provided
      if (e.code === 'Escape') {
        if (config.hasOpenModal && config.onEscape) {
          e.preventDefault();
          config.onEscape();
        }
        return;
      }

      // When a modal is open, suppress all workspace shortcuts
      if (config.hasOpenModal) {
        return;
      }

      // Ctrl/Cmd + Enter -> Calculate layout (works even from non-modal inputs)
      if (hasPrimaryMod && !e.altKey && !e.shiftKey && e.code === 'Enter') {
        if (config.canCalculate) {
          e.preventDefault();
          config.onCalculateLayout();
        }
        return;
      }

      // Ctrl/Cmd + E -> Export PDF (works even from non-modal inputs)
      if (hasPrimaryMod && !e.altKey && !e.shiftKey && e.code === 'KeyE') {
        e.preventDefault();
        if (config.canExportPdf) {
          config.onOpenExportPdf();
        }
        return;
      }

      // Ignore canvas/single-key shortcuts when typing inside inputs/textareas/contenteditable
      if (inEditable) {
        return;
      }

      // Ctrl/Cmd + 0 -> Fit canvas to viewport
      if (
        hasPrimaryMod &&
        !e.altKey &&
        (e.code === 'Digit0' || e.code === 'Numpad0')
      ) {
        e.preventDefault();
        config.onFitCanvas();
        return;
      }

      // Ctrl/Cmd + = / NumpadAdd -> Zoom in
      if (
        hasPrimaryMod &&
        !e.altKey &&
        (e.code === 'Equal' || e.code === 'NumpadAdd')
      ) {
        e.preventDefault();
        config.onZoomIn();
        return;
      }

      // Ctrl/Cmd + - / NumpadSubtract -> Zoom out
      if (
        hasPrimaryMod &&
        !e.altKey &&
        (e.code === 'Minus' || e.code === 'NumpadSubtract')
      ) {
        e.preventDefault();
        config.onZoomOut();
        return;
      }

      // Do not handle un-modified shortcuts if any modifier is pressed (except Shift+Slash below)
      if (hasPrimaryMod || e.altKey) {
        return;
      }

      // Shift + Slash (?) -> Open Keyboard Shortcuts modal
      if (e.shiftKey && e.code === 'Slash') {
        e.preventDefault();
        config.onOpenShortcuts();
        return;
      }

      if (e.shiftKey) {
        return;
      }

      switch (e.code) {
        case 'Tab': {
          e.preventDefault();
          config.onToggleViewMode();
          break;
        }
        case 'BracketLeft': {
          if (config.formsCount > 0) {
            e.preventDefault();
            config.onPrevForm();
          }
          break;
        }
        case 'BracketRight': {
          if (config.formsCount > 0) {
            e.preventDefault();
            config.onNextForm();
          }
          break;
        }
        case 'KeyC': {
          e.preventDefault();
          config.onToggleCutLines();
          break;
        }
        case 'KeyM': {
          e.preventDefault();
          config.onToggleCropMarks();
          break;
        }
        case 'KeyR': {
          if (config.canOpenReport) {
            e.preventDefault();
            config.onOpenDetailedReport();
          }
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [config]);
}
