import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { useEffect } from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { UpdaterStatusPayload } from '../types/desktop';

interface UpdateModalProps {
  isOpen: boolean;
  appVersion: string;
  isElectron: boolean;
  status: UpdaterStatusPayload;
  onClose: () => void;
  onCheck: () => void;
  onDownload: () => void;
  onInstall: () => void;
  onSkipVersion: (version: string) => void;
}

export function UpdateModal({
  isOpen,
  appVersion,
  isElectron,
  status,
  onClose,
  onCheck,
  onDownload,
  onInstall,
  onSkipVersion,
}: UpdateModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isChecking = status.state === 'checking';
  const isDownloading = status.state === 'downloading';
  const isAvailable = status.state === 'available';
  const isDownloaded = status.state === 'downloaded';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#161B22] border border-[#30363D] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#21262D] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="w-4 h-4 text-[#3B82F6]" />
            <h2 className="text-sm font-semibold text-[#E6EDF3]">
              {t('updater.title')}
            </h2>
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

        {/* Body */}
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between bg-[#0D1117] border border-[#21262D] rounded-md px-3 py-2.5">
            <span className="text-xs text-[#8B949E]">
              {t('updater.currentVersion')}
            </span>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#E6EDF3]">
              {appVersion}v
            </span>
          </div>

          {!isElectron && (
            <div className="text-xs text-[#8B949E] bg-[#0D1117] border border-[#21262D] rounded-md p-3">
              {t('updater.webModeNote')}
            </div>
          )}

          {isElectron && status.state === 'dev-mode' && (
            <div className="text-xs text-[#8B949E] bg-[#0D1117] border border-[#21262D] rounded-md p-3">
              {t('updater.devModeNote')}
            </div>
          )}

          {isElectron && isChecking && (
            <div className="flex items-center gap-2.5 text-xs text-[#E6EDF3] bg-[#0D1117] border border-[#21262D] rounded-md p-3">
              <Loader2 className="w-4 h-4 text-[#3B82F6] animate-spin shrink-0" />
              <span>{t('updater.checking')}</span>
            </div>
          )}

          {isElectron && status.state === 'not-available' && (
            <div className="flex items-center gap-2.5 text-xs text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/30 rounded-md p-3">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t('updater.upToDate', { version: `${appVersion}v` })}</span>
            </div>
          )}

          {isElectron && isAvailable && (
            <div className="space-y-2 bg-[#3B82F6]/10 border border-[#3B82F6]/30 rounded-md p-3">
              <div className="text-xs font-semibold text-[#E6EDF3]">
                {t('updater.availableTitle', { version: status.version ?? '' })}
              </div>
              <p className="text-xs text-[#8B949E]">
                {t('updater.availableHint')}
              </p>
            </div>
          )}

          {isElectron && isDownloading && (
            <div className="space-y-2 bg-[#0D1117] border border-[#21262D] rounded-md p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#E6EDF3]">{t('updater.downloading')}</span>
                <span className="font-mono tabular-nums text-[#10B981]">
                  {status.percent ?? 0}%
                </span>
              </div>
              <div className="h-1.5 w-full bg-[#21262D] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#10B981] transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, status.percent ?? 0))}%` }}
                />
              </div>
            </div>
          )}

          {isElectron && isDownloaded && (
            <div className="space-y-1.5 bg-[#10B981]/10 border border-[#10B981]/30 rounded-md p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#10B981]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {t('updater.downloadedTitle', { version: status.version ?? '' })}
                </span>
              </div>
              <p className="text-xs text-[#8B949E]">
                {t('updater.downloadedHint')}
              </p>
            </div>
          )}

          {isElectron && status.state === 'error' && (
            <div className="flex items-start gap-2.5 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-md p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <div className="space-y-0.5 min-w-0">
                <div className="font-medium">{t('updater.errorTitle')}</div>
                {status.message && (
                  <div className="text-[11px] text-amber-200/80 break-words">
                    {status.message}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#21262D] flex items-center justify-end gap-2 bg-[#0D1117]/60">
          {isElectron && isAvailable && status.version && (
            <button
              type="button"
              onClick={() => {
                onSkipVersion(status.version!);
                onClose();
              }}
              className="px-3 py-1.5 text-xs rounded border border-[#30363D] text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer mr-auto"
            >
              {t('updater.skipBtn')}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs rounded border border-[#30363D] text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
          >
            {isAvailable ? t('updater.laterBtn') : t('common.close')}
          </button>

          {isElectron && isAvailable && (
            <button
              type="button"
              onClick={onDownload}
              className="px-3 py-1.5 text-xs font-medium rounded bg-[#3B82F6] hover:bg-[#2563EB] text-white transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>{t('updater.downloadBtn')}</span>
            </button>
          )}

          {isElectron && isDownloaded && (
            <button
              type="button"
              onClick={onInstall}
              className="px-3 py-1.5 text-xs font-medium rounded bg-[#10B981] hover:bg-[#059669] text-white transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('updater.installBtn')}</span>
            </button>
          )}

          {isElectron && !isAvailable && !isDownloaded && !isDownloading && (
            <button
              type="button"
              disabled={isChecking}
              onClick={onCheck}
              className="px-3 py-1.5 text-xs font-medium rounded bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{t('updater.checkBtn')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
