import { ArrowDownToLine, Copy, Minus, Square, X } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { UpdaterStatusPayload } from '../types/desktop';

interface TitleBarProps {
  appVersion: string;
  isElectron: boolean;
  isMaximized: boolean;
  updaterStatus: UpdaterStatusPayload;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  onOpenUpdates: () => void;
}

const dragStyle = { WebkitAppRegion: 'drag' } as CSSProperties;
const noDragStyle = { WebkitAppRegion: 'no-drag' } as CSSProperties;

export function TitleBar({
  appVersion,
  isElectron,
  isMaximized,
  updaterStatus,
  onMinimize,
  onToggleMaximize,
  onClose,
  onOpenUpdates,
}: TitleBarProps) {
  const { t } = useI18n();

  const hasUpdateBadge =
    updaterStatus.state === 'available' || updaterStatus.state === 'downloaded';
  const isDownloading = updaterStatus.state === 'downloading';

  return (
    <div
      style={dragStyle}
      className="h-8 shrink-0 bg-[#0A0D12] border-b border-[#21262D] flex items-center justify-between select-none pl-3"
    >
      {/* Left: version badge + optional update pill */}
      <div style={noDragStyle} className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenUpdates}
          title={t('updater.checkTooltip')}
          className="text-[11px] font-mono tabular-nums text-[#8B949E] hover:text-[#E6EDF3] transition-colors px-1.5 py-0.5 rounded hover:bg-[#161B22] cursor-pointer"
        >
          {appVersion}v
        </button>

        {hasUpdateBadge && (
          <button
            type="button"
            onClick={onOpenUpdates}
            className="flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#3B82F6]/15 text-[#60A5FA] border border-[#3B82F6]/30 hover:bg-[#3B82F6]/25 transition-colors cursor-pointer"
          >
            <ArrowDownToLine className="w-3 h-3" />
            <span>
              {updaterStatus.state === 'downloaded'
                ? t('updater.readyPill')
                : t('updater.availablePill', { version: updaterStatus.version ?? '' })}
            </span>
          </button>
        )}

        {isDownloading && (
          <button
            type="button"
            onClick={onOpenUpdates}
            className="text-[11px] font-mono tabular-nums text-[#10B981] px-2 py-0.5 rounded-full bg-[#10B981]/10 border border-[#10B981]/30 cursor-pointer"
          >
            {t('updater.downloadingPill', { percent: updaterStatus.percent ?? 0 })}
          </button>
        )}
      </div>

      {/* Right: update button + native-feel custom window controls */}
      <div style={noDragStyle} className="flex items-center h-full">
        <button
          type="button"
          onClick={onOpenUpdates}
          title={t('updater.title')}
          className="h-full px-2.5 flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#161B22] transition-colors cursor-pointer relative"
        >
          <ArrowDownToLine className="w-3.5 h-3.5" />
          {hasUpdateBadge && (
            <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#10B981]" />
          )}
        </button>

        {isElectron && (
          <>
            <button
              type="button"
              onClick={onMinimize}
              title={t('window.minimize')}
              aria-label={t('window.minimize')}
              className="h-full w-11 flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleMaximize}
              title={isMaximized ? t('window.restore') : t('window.maximize')}
              aria-label={isMaximized ? t('window.restore') : t('window.maximize')}
              className="h-full w-11 flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#21262D] transition-colors cursor-pointer"
            >
              {isMaximized ? (
                <Copy className="w-3 h-3 rotate-90" />
              ) : (
                <Square className="w-3 h-3" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              title={t('window.close')}
              aria-label={t('window.close')}
              className="h-full w-11 flex items-center justify-center text-[#8B949E] hover:text-white hover:bg-[#E81123] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
