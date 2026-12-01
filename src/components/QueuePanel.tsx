import React, { useEffect, useRef, useState } from 'react';
import { FolderPlus, Loader2, Plus, Sparkles, Upload } from 'lucide-react';
import type { PrintJobItem, RasterSizeMode } from '../types/cutflow';
import { ACCEPTED_FILE_INPUT } from '../utils/fileParser';
import { useI18n } from '../i18n/I18nContext';
import { QueueItemCard } from './QueueItemCard';

interface QueuePanelProps {
  items: PrintJobItem[];
  selectedJobId: string | null;
  processingProgress: { processed: number; total: number } | null;
  isLoadingDemo: boolean;
  onSelectJob: (id: string) => void;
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
  onDeleteJob: (id: string) => void;
  onAddFiles: (files: File[]) => void;
  onDropDataTransfer: (dataTransfer: DataTransfer) => void;
  onLoadDemo: () => void;
  onOpenSetAllQuantity: () => void;
}

export const QueuePanel: React.FC<QueuePanelProps> = ({
  items,
  selectedJobId,
  processingProgress,
  isLoadingDemo,
  onSelectJob,
  onToggleEnabled,
  onUpdateQuantity,
  onToggleLockRotation,
  onUpdateColorChannels,
  onUpdateRasterSize,
  onDeleteJob,
  onAddFiles,
  onDropDataTransfer,
  onLoadDemo,
  onOpenSetAllQuantity,
}) => {
  const { t } = useI18n();
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!selectedJobId || !listRef.current) return;
    const card = listRef.current.querySelector<HTMLElement>(
      `[data-job-id="${CSS.escape(selectedJobId)}"]`
    );
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedJobId]);

  const totalCount = items.length;
  const enabledCount = items.filter((item) => item.enabled).length;

  const handleDragOver = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setIsDragOver(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    if (event.dataTransfer) {
      onDropDataTransfer(event.dataTransfer);
    }
  };

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (fileList && fileList.length > 0) {
      onAddFiles(Array.from(fileList));
    }
    event.target.value = '';
  };

  return (
    <aside
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative w-[25%] min-w-[270px] max-w-[350px] shrink-0 bg-[#161B22] border-r border-[#21262D] flex flex-col h-full overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_INPUT}
        onChange={handleFileInputChange}
        className="hidden"
        tabIndex={-1}
      />

      {/* Header */}
      <div className="px-4 pt-3.5 pb-2.5 flex flex-col gap-1 shrink-0 border-b border-[#21262D]/60">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-[#E6EDF3] truncate">
            {t('queue.title')}{' '}
            <span className="font-normal text-[#8B949E] tabular-nums">
              {t('queue.fileCount', { count: totalCount })}
              {totalCount > 0 && enabledCount < totalCount
                ? ` ${t('queue.activeCount', { count: enabledCount })}`
                : ''}
            </span>
          </h2>
        </div>
        <div>
          <button
            type="button"
            disabled={totalCount === 0}
            onClick={onOpenSetAllQuantity}
            title={
              totalCount === 0
                ? t('queue.setAllQtyDisabled')
                : t('queue.setAllQtyTitle')
            }
            className={`text-[12px] font-medium text-[#3B82F6] underline underline-offset-2 transition-opacity ${
              totalCount === 0
                ? 'opacity-40 cursor-not-allowed'
                : 'hover:text-[#60A5FA] cursor-pointer'
            }`}
          >
            {t('queue.setAllQty')}
          </button>
        </div>
      </div>

      {/* Non-blocking ingestion progress banner */}
      {processingProgress && (
        <div className="mx-3 mt-2.5 px-3 py-2 rounded-md bg-[#1C2128] border border-[#3B82F6]/40 flex items-center gap-2 text-[12px] text-[#E6EDF3] shrink-0">
          <Loader2 className="w-3.5 h-3.5 text-[#3B82F6] animate-spin shrink-0" />
          <span className="tabular-nums truncate">
            {t('queue.processing', {
              processed: processingProgress.processed,
              total: processingProgress.total,
            })}
          </span>
        </div>
      )}

      {/* Body: Empty Dropzone or Populated Scrollable List */}
      {totalCount === 0 ? (
        <div className="flex-1 overflow-y-auto cutflow-scroll px-3.5 py-3.5 flex flex-col">
          <div
            className={`flex-1 min-h-[260px] rounded-lg border border-dashed transition-colors flex flex-col items-center justify-center text-center px-5 py-7 ${
              isDragOver
                ? 'border-[#3B82F6] bg-[#3B82F6]/10'
                : 'border-[#30363D] bg-[#11161D]/70'
            }`}
          >
            <div className="w-10 h-10 rounded-lg bg-[#1C2128] border border-[#30363D] flex items-center justify-center mb-3.5">
              <FolderPlus className="w-5 h-5 text-[#8B949E]" />
            </div>

            <p className="text-[13px] font-medium text-[#E6EDF3] leading-snug max-w-[220px]">
              {t('queue.dropTitle')}
            </p>

            <p className="mt-2 text-[11.5px] text-[#8B949E] leading-relaxed max-w-[220px]">
              {t('queue.dropSubtitle')}
            </p>

            <div className="mt-4 flex flex-col gap-2 w-full max-w-[210px]">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-8 px-3 rounded-md bg-[#1C2128] border border-[#30363D] hover:bg-[#21262D] hover:border-[#484F58] text-[12.5px] font-medium text-[#E6EDF3] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#8B949E]" />
                <span>{t('toolbar.addFiles')}</span>
              </button>

              <button
                type="button"
                onClick={onLoadDemo}
                disabled={isLoadingDemo}
                className="h-8 px-3 rounded-md bg-[#3B82F6]/12 border border-[#3B82F6]/35 hover:bg-[#3B82F6]/20 hover:border-[#3B82F6]/60 text-[12.5px] font-medium text-[#60A5FA] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoadingDemo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{t('queue.loadDemo')}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div ref={listRef} className="flex-1 overflow-y-auto cutflow-scroll p-3 space-y-2.5">
          {items.map((item) => (
            <div key={item.id} data-job-id={item.id}>
              <QueueItemCard
                item={item}
                isSelected={item.id === selectedJobId}
                onSelect={onSelectJob}
                onToggleEnabled={onToggleEnabled}
                onUpdateQuantity={onUpdateQuantity}
                onToggleLockRotation={onToggleLockRotation}
                onUpdateColorChannels={onUpdateColorChannels}
                onUpdateRasterSize={onUpdateRasterSize}
                onDelete={onDeleteJob}
              />
            </div>
          ))}
        </div>
      )}

      {/* Drag & Drop Overlay when queue is already populated */}
      {isDragOver && totalCount > 0 && (
        <div className="pointer-events-none absolute inset-2 z-30 rounded-lg border-2 border-dashed border-[#3B82F6] bg-[#0D1117]/88 backdrop-blur-[2px] flex flex-col items-center justify-center text-center p-4">
          <div className="w-10 h-10 rounded-lg bg-[#3B82F6]/20 border border-[#3B82F6]/50 flex items-center justify-center mb-2.5">
            <Upload className="w-5 h-5 text-[#60A5FA]" />
          </div>
          <p className="text-[13px] font-semibold text-[#E6EDF3]">
            {t('queue.dropActiveTitle')}
          </p>
          <p className="mt-1 text-[11.5px] text-[#8B949E]">
            {t('queue.dropActiveSubtitle')}
          </p>
        </div>
      )}
    </aside>
  );
};
