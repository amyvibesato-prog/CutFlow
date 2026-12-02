import type { Locale } from '../i18n/types';

export interface SheetMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface SheetPreset {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  margins: SheetMargins;
}

export interface CropMarkSettings {
  enabled: boolean;
  lengthMm: number;
  thicknessMm: number;
  offsetMm: number;
}

/**
 * 0 = максимальна щільність розкладки, 100 = найпростіша гільйотинна порізка
 */
export type LayoutPriority = number;

export type CanvasViewMode = 'preview' | 'blocks';

export interface ImpositionSettings {
  gutterMm: number;
  cropMarks: CropMarkSettings;
  priority: LayoutPriority;
  formEconomyPriority: number;
  considerColorChannels: boolean;
  makereadySheets: number;
  canvasViewMode: CanvasViewMode;
  activePresetId: string;
  minSheetsPerForm: number;
  maxOverrunPercent: number;
  language: Locale;
}

export type PrintJobFileType = 'PDF' | 'PNG' | 'JPG' | 'WEBP' | 'TIFF';

export type RasterSizeMode = 'dpi' | 'custom';

export interface PrintJobItem {
  id: string;
  fileName: string;
  fileType: PrintJobFileType;
  mimeType: string;
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  sourceWidthMm: number;
  sourceHeightMm: number;
  pixelWidth?: number;
  pixelHeight?: number;
  dpi?: number;
  sizeMode?: RasterSizeMode;
  quantity: number;
  lockRotation: boolean;
  enabled: boolean;
  thumbnailDataUrl: string;
  previewDataUrl: string;
  colorTag: string;
  colorChannels: string[];
  colorDetectedAuto?: boolean;
  sourceBytes?: Uint8Array;
  sourceFilePath?: string;
  isDemo?: boolean;
}

export interface PlacedFrame {
  id: string;
  indexOnForm: number;
  jobId: string;
  fileName: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  rotated: boolean;
  shelfIndex: number;
  colorTag: string;
}

export interface GuillotineCutLine {
  id: string;
  orientation: 'horizontal' | 'vertical';
  positionMm: number;
  startMm: number;
  endMm: number;
  isPrimaryShelfCut: boolean;
}

export interface FormJobBreakdown {
  jobId: string;
  fileName: string;
  colorTag: string;
  slotsOnForm: number;
  totalProduced: number;
}

export interface ImpositionForm {
  id: string;
  formNumber: number;
  name: string;
  copies: number;
  frames: PlacedFrame[];
  cutLines: GuillotineCutLine[];
  utilizationPercent: number;
  wastePercent: number;
  breakdown: FormJobBreakdown[];
  colorChannels: string[];
  plateCount: number;
  isGangRemainder?: boolean;
}

export type UnfittedReasonCode =
  | 'invalid_printable'
  | 'invalid_dimensions'
  | 'rotation_locked'
  | 'exceeds_sheet';

export interface UnfittedJobWarning {
  jobId: string;
  fileName: string;
  reason: string;
  reasonCode?: UnfittedReasonCode;
  jobWidthMm?: number;
  jobHeightMm?: number;
  printableWidthMm?: number;
  printableHeightMm?: number;
}

export interface ImpositionResult {
  forms: ImpositionForm[];
  totalForms: number;
  totalPlates: number;
  totalNetSheets: number;
  averageUtilizationPercent: number;
  averageWastePercent: number;
  unfittedJobs: UnfittedJobWarning[];
  calculatedAt: number;
}

export type ToastType = 'info' | 'success' | 'error';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

export function getPrintableArea(preset: SheetPreset): { widthMm: number; heightMm: number } {
  return {
    widthMm: Number((preset.widthMm - preset.margins.left - preset.margins.right).toFixed(2)),
    heightMm: Number((preset.heightMm - preset.margins.top - preset.margins.bottom).toFixed(2)),
  };
}
