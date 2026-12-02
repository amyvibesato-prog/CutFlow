import React from 'react';
import type {
  CanvasViewMode,
  PlacedFrame,
  PrintJobItem,
} from '../../types/cutflow';
import { useI18n } from '../../i18n/I18nContext';

interface SheetFrameLayerProps {
  frames: PlacedFrame[];
  jobsById: Map<string, PrintJobItem>;
  viewMode: CanvasViewMode;
  selectedJobId: string | null;
  selectedFrameId: string | null;
  swapSourceFrameId: string | null;
  swapEligibleFrameIds: Set<string>;
  hoveredFrameId: string | null;
  effectiveScale: number;
  onHoverFrame: (
    frame: PlacedFrame | null,
    event?: React.PointerEvent<SVGGElement>
  ) => void;
}

function truncateMiddle(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  if (maxLen <= 5) return text.slice(0, maxLen);
  const keep = maxLen - 1;
  const front = Math.ceil(keep * 0.65);
  const back = keep - front;
  return `${text.slice(0, front)}…${text.slice(text.length - back)}`;
}

export const SheetFrameLayer: React.FC<SheetFrameLayerProps> = ({
  frames,
  jobsById,
  viewMode,
  selectedJobId,
  selectedFrameId,
  swapSourceFrameId,
  swapEligibleFrameIds,
  hoveredFrameId,
  effectiveScale,
  onHoverFrame,
}) => {
  const { t } = useI18n();
  const px = (screenPx: number) => screenPx / effectiveScale;

  return (
    <g>
      <defs>
        {frames.map((frame) => (
          <clipPath key={`clip-${frame.id}`} id={`frame-clip-${frame.id}`}>
            <rect
              x={frame.xMm}
              y={frame.yMm}
              width={frame.widthMm}
              height={frame.heightMm}
            />
          </clipPath>
        ))}
      </defs>

      {frames.map((frame) => {
        const job = jobsById.get(frame.jobId);
        const imgHref = job?.previewDataUrl || job?.thumbnailDataUrl || '';
        const isExactSelected = selectedFrameId === frame.id;
        const isSwapTarget = swapEligibleFrameIds.has(frame.id);
        const isSwapSource = swapSourceFrameId === frame.id;
        const isSelected = selectedJobId !== null && frame.jobId === selectedJobId;
        const isHovered = hoveredFrameId === frame.id;
        const isHighlighted = isExactSelected || isSelected || isHovered;

        const cx = frame.xMm + frame.widthMm / 2;
        const cy = frame.yMm + frame.heightMm / 2;

        // Keep original source proportions (with bleed clipped away cleanly at trim box)
        const artW = Math.max(
          frame.trimWidthMm,
          job?.sourceWidthMm ?? frame.trimWidthMm
        );
        const artH = Math.max(
          frame.trimHeightMm,
          job?.sourceHeightMm ?? frame.trimHeightMm
        );

        const minDim = Math.min(frame.widthMm, frame.heightMm);
        const titleSize = Math.min(4.8, Math.max(2.2, minDim * 0.145));
        const subSize = Math.min(3.6, Math.max(1.8, minDim * 0.105));
        const maxChars = Math.max(8, Math.floor(frame.widthMm / (titleSize * 0.6)));
        const shortLabel = `#${frame.indexOnForm} ${truncateMiddle(
          frame.fileName,
          maxChars
        )}`;
        const dimLabel = `${frame.trimWidthMm}×${frame.trimHeightMm} ${t('common.mm')}${
          frame.rotated ? ' ↻ 90°' : ''
        }`;

        return (
          <g
            key={frame.id}
            data-frame-id={frame.id}
            data-frame-job-id={frame.jobId}
            onPointerEnter={(e) => onHoverFrame(frame, e)}
            onPointerMove={(e) => onHoverFrame(frame, e)}
            onPointerLeave={() => onHoverFrame(null)}
            className="cursor-pointer"
          >
            {viewMode === 'preview' ? (
              <>
                {/* Crisp white/paper frame backing */}
                <rect
                  x={frame.xMm}
                  y={frame.yMm}
                  width={frame.widthMm}
                  height={frame.heightMm}
                  fill="#F8FAFC"
                />

                {/* Clipped Artwork Image (rotated cleanly 90° around center if rotated) */}
                {imgHref && (
                  <g clipPath={`url(#frame-clip-${frame.id})`}>
                    <image
                      href={imgHref}
                      x={cx - artW / 2}
                      y={cy - artH / 2}
                      width={artW}
                      height={artH}
                      preserveAspectRatio="none"
                      transform={
                        frame.rotated ? `rotate(90 ${cx} ${cy})` : undefined
                      }
                    />
                  </g>
                )}

                {/* Subtle hover tint */}
                {isHovered && (
                  <rect
                    x={frame.xMm}
                    y={frame.yMm}
                    width={frame.widthMm}
                    height={frame.heightMm}
                    fill="#3B82F6"
                    fillOpacity={0.1}
                    pointerEvents="none"
                  />
                )}

                {/* Trim border */}
                <rect
                  x={frame.xMm}
                  y={frame.yMm}
                  width={frame.widthMm}
                  height={frame.heightMm}
                  fill={isSwapTarget ? '#10B981' : 'none'}
                  fillOpacity={isSwapTarget ? (isHovered ? 0.22 : 0.12) : 0}
                  stroke={
                    isSwapTarget
                      ? '#10B981'
                      : isSwapSource || isExactSelected || isHighlighted
                        ? '#3B82F6'
                        : '#30363D'
                  }
                  strokeDasharray={isSwapTarget ? `${px(5)} ${px(3)}` : undefined}
                  strokeWidth={
                    isSwapTarget || isSwapSource || isExactSelected
                      ? Math.max(0.85, px(2.4))
                      : isHovered
                        ? Math.max(0.75, px(2.2))
                        : isSelected
                          ? Math.max(0.55, px(1.6))
                          : Math.max(0.25, px(0.8))
                  }
                  pointerEvents="none"
                />
              </>
            ) : (
              <>
                {/* Blocks Mode: Color-coded geometry block */}
                <rect
                  x={frame.xMm}
                  y={frame.yMm}
                  width={frame.widthMm}
                  height={frame.heightMm}
                  fill={isSwapTarget ? '#10B981' : frame.colorTag}
                  fillOpacity={isSwapTarget ? 0.28 : isHighlighted ? 0.35 : 0.22}
                  stroke={
                    isSwapTarget
                      ? '#10B981'
                      : isSwapSource || isExactSelected || isHighlighted
                        ? '#3B82F6'
                        : frame.colorTag
                  }
                  strokeDasharray={isSwapTarget ? `${px(5)} ${px(3)}` : undefined}
                  strokeWidth={
                    isSwapTarget || isSwapSource || isExactSelected
                      ? Math.max(0.85, px(2.4))
                      : isHovered
                        ? Math.max(0.75, px(2.2))
                        : isSelected
                          ? Math.max(0.6, px(1.6))
                          : Math.max(0.35, px(1))
                  }
                />

                {/* Clipped responsive labels inside block */}
                <g clipPath={`url(#frame-clip-${frame.id})`} pointerEvents="none">
                  <text
                    x={cx}
                    y={cy - subSize * 0.72}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#E6EDF3"
                    fontSize={titleSize}
                    fontWeight={600}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {shortLabel}
                  </text>
                  <text
                    x={cx}
                    y={cy + titleSize * 0.72}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#CBD5E1"
                    fontSize={subSize}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {dimLabel}
                  </text>
                </g>
              </>
            )}
          </g>
        );
      })}
    </g>
  );
};
