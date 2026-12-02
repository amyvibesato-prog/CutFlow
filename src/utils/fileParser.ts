import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { translate } from '../i18n/translations';
import type { Locale } from '../i18n/types';
import type {
  PrintJobFileType,
  PrintJobItem,
  RasterSizeMode,
} from '../types/cutflow';
import { analyzeFileColorChannels } from './colorAnalyzer';

// Configure pdfjs-dist worker via Vite local bundled URL.
// In packaged Electron, the app is served over custom standard origin cutflow://app/
// so ES-module workers load natively with zero CORS or file:// restrictions.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const SUPPORTED_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.tif',
  '.tiff',
] as const;

export const ACCEPTED_FILE_INPUT = SUPPORTED_EXTENSIONS.join(',');

export const JOB_COLOR_PALETTE = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#06B6D4',
  '#EF4444',
  '#84CC16',
];

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function ptToMm(pt: number): number {
  return round1((pt * 25.4) / 72);
}

export function pxToMmAtDpi(pixels: number, dpi: number): number {
  if (!Number.isFinite(dpi) || dpi <= 0) return round1((pixels / 300) * 25.4);
  return round1((pixels / dpi) * 25.4);
}

/**
 * Extracts print quantity from file name if specified with a quantity unit
 * (e.g. "_ 5 шт_", "10000шт_Накл.pdf", "10 000 шт", "500pcs", "250 екз.").
 * Handles regular spaces, non-breaking spaces (\u00A0), underscores, hyphens, etc.
 */
export function extractQuantityFromFileName(fileName: string): number | null {
  const baseName = fileName.replace(/\.[^.]+$/, '');
  const match = baseName.match(
    /(?:^|[\s\u00A0_\-(.,])(\d{1,3}(?:[\s\u00A0]\d{3})+|\d+)[\s\u00A0_\-]*(?:шт\.?|екз\.?|pcs\.?|copies|copy)(?=$|[\s\u00A0_\-).,])/iu
  );
  if (!match) return null;
  const digits = match[1].replace(/[\s\u00A0]/g, '');
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10_000_000) {
    return null;
  }
  return parsed;
}

function getFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';
}

function mapExtensionToFileType(ext: string): PrintJobFileType | null {
  switch (ext) {
    case '.pdf':
      return 'PDF';
    case '.png':
      return 'PNG';
    case '.jpg':
    case '.jpeg':
      return 'JPG';
    case '.webp':
      return 'WEBP';
    case '.tif':
    case '.tiff':
      return 'TIFF';
    default:
      return null;
  }
}

export function partitionSupportedFiles(files: File[]): {
  supported: File[];
  skippedCount: number;
} {
  const supported: File[] = [];
  let skippedCount = 0;

  for (const file of files) {
    const ext = getFileExtension(file.name);
    if (mapExtensionToFileType(ext)) {
      supported.push(file);
    } else {
      skippedCount += 1;
    }
  }

  return { supported, skippedCount };
}

type WebkitEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: WebkitEntry[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
};

async function readAllDirectoryEntries(entry: WebkitEntry): Promise<WebkitEntry[]> {
  if (!entry.createReader) return [];
  const reader = entry.createReader();
  const entries: WebkitEntry[] = [];

  while (true) {
    const batch = await new Promise<WebkitEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    entries.push(...batch);
  }

  return entries;
}

async function traverseEntry(entry: WebkitEntry): Promise<File[]> {
  if (entry.isFile && entry.file) {
    return await new Promise<File[]>((resolve) => {
      entry.file!(
        (file) => resolve([file]),
        () => resolve([])
      );
    });
  }

  if (entry.isDirectory) {
    try {
      const children = await readAllDirectoryEntries(entry);
      const nested = await Promise.all(children.map((child) => traverseEntry(child)));
      return nested.flat();
    } catch {
      return [];
    }
  }

  return [];
}

/**
 * Recursively extracts files from Drag & Drop DataTransfer (supporting folders via webkitGetAsEntry)
 */
export async function collectFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<File[]> {
  const items = dataTransfer.items;
  if (items && items.length > 0) {
    const entries: WebkitEntry[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i] as DataTransferItem & {
        webkitGetAsEntry?: () => WebkitEntry | null;
      };
      if (typeof item.webkitGetAsEntry === 'function') {
        const entry = item.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }

    if (entries.length > 0) {
      const nestedFiles = await Promise.all(entries.map((entry) => traverseEntry(entry)));
      const flat = nestedFiles.flat();
      if (flat.length > 0) {
        return flat;
      }
    }
  }

  return Array.from(dataTransfer.files ?? []);
}

function createPdfFallbackDataUrl(
  fileName: string,
  widthMm: number,
  heightMm: number,
  locale: Locale
): string {
  const safeName = fileName
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const unitMm = translate(locale, 'common.mm');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220" viewBox="0 0 220 220">
    <rect width="220" height="220" rx="12" fill="#1C2128"/>
    <rect x="24" y="20" width="172" height="180" rx="8" fill="#11161D" stroke="#30363D" stroke-width="2"/>
    <rect x="74" y="64" width="72" height="32" rx="6" fill="#3B82F6" fill-opacity="0.18" stroke="#3B82F6" stroke-width="1.5"/>
    <text x="110" y="85" text-anchor="middle" fill="#60A5FA" font-family="sans-serif" font-size="16" font-weight="700">PDF</text>
    <text x="110" y="128" text-anchor="middle" fill="#E6EDF3" font-family="sans-serif" font-size="13" font-weight="600">${widthMm}×${heightMm} ${unitMm}</text>
    <text x="110" y="152" text-anchor="middle" fill="#8B949E" font-family="sans-serif" font-size="10">${safeName.slice(0, 22)}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function renderPdfPageToDataUrl(
  pdfPage: pdfjsLib.PDFPageProxy,
  maxDimensionPx: number
): Promise<string> {
  const baseViewport = pdfPage.getViewport({ scale: 1 });
  const maxSide = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = maxDimensionPx / maxSide;
  const viewport = pdfPage.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  await pdfPage.render({
    canvas,
    viewport,
  }).promise;

  return canvas.toDataURL('image/png');
}

async function parsePdfFile(
  file: File,
  colorTag: string,
  locale: Locale = 'uk'
): Promise<PrintJobItem> {
  const buffer = await file.arrayBuffer();
  const sourceBytes = new Uint8Array(buffer);

  let trimWidthMm = 0;
  let trimHeightMm = 0;
  let sourceWidthMm = 0;
  let sourceHeightMm = 0;
  let bleedMm = 0;

  try {
    const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    if (pdfDoc.getPageCount() < 1) {
      throw new Error(translate(locale, 'parser.emptyPdf'));
    }

    const page = pdfDoc.getPage(0);
    const mediaBox = page.getMediaBox();
    const cropBox = page.getCropBox();
    const trimBox = page.getTrimBox();
    const bleedBox = page.getBleedBox();

    const effectiveTrim =
      trimBox && trimBox.width > 0 && trimBox.height > 0
        ? trimBox
        : cropBox && cropBox.width > 0 && cropBox.height > 0
          ? cropBox
          : mediaBox;

    const effectiveBleed =
      bleedBox && bleedBox.width > 0 && bleedBox.height > 0 ? bleedBox : mediaBox;

    trimWidthMm = ptToMm(effectiveTrim.width);
    trimHeightMm = ptToMm(effectiveTrim.height);

    const bleedWidthMm = ptToMm(effectiveBleed.width);
    const bleedHeightMm = ptToMm(effectiveBleed.height);
    const mediaWidthMm = ptToMm(mediaBox.width);
    const mediaHeightMm = ptToMm(mediaBox.height);

    sourceWidthMm = Math.max(trimWidthMm, bleedWidthMm, mediaWidthMm);
    sourceHeightMm = Math.max(trimHeightMm, bleedHeightMm, mediaHeightMm);

    const diffW = (bleedWidthMm - trimWidthMm) / 2;
    bleedMm = Math.max(0, round1(diffW));
  } catch (err) {
    const message =
      err instanceof Error ? err.message : translate(locale, 'parser.unknownPdfErr');
    throw new Error(
      translate(locale, 'parser.pdfReadErr', { name: file.name, message })
    );
  }

  let thumbnailDataUrl = '';
  let previewDataUrl = '';

  try {
    // Pass a copy because pdfjs worker transfers/detaches the underlying buffer
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(sourceBytes),
      useSystemFonts: true,
    });
    const pdf = await loadingTask.promise;
    try {
      const page = await pdf.getPage(1);
      thumbnailDataUrl = await renderPdfPageToDataUrl(page, 220);
      previewDataUrl = await renderPdfPageToDataUrl(page, 900);
      page.cleanup();
    } finally {
      await pdf.cleanup();
      await loadingTask.destroy();
    }
  } catch (err) {
    console.error(
      '[CutFlow] PDF preview render failed:',
      file.name,
      err instanceof Error ? `${err.name}: ${err.message}` : JSON.stringify(err)
    );
    const fallback = createPdfFallbackDataUrl(file.name, trimWidthMm, trimHeightMm, locale);
    thumbnailDataUrl = fallback;
    previewDataUrl = fallback;
  }

  const colorChannels = await analyzeFileColorChannels('PDF', sourceBytes, previewDataUrl);

  const detectedQuantity = extractQuantityFromFileName(file.name) ?? 100;
  const sourceFilePath = window.cutflowDesktop?.getPathForFile?.(file) || undefined;

  return {
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fileName: file.name,
    fileType: 'PDF',
    mimeType: file.type || 'application/pdf',
    trimWidthMm,
    trimHeightMm,
    bleedMm,
    sourceWidthMm,
    sourceHeightMm,
    quantity: detectedQuantity,
    lockRotation: false,
    enabled: true,
    thumbnailDataUrl,
    previewDataUrl,
    colorTag,
    colorChannels,
    colorDetectedAuto: true,
    sourceBytes,
    sourceFilePath,
  };
}

function drawRasterToDataUrl(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimensionPx: number
): string {
  const maxSide = Math.max(srcWidth, srcHeight, 1);
  const scale = Math.min(1, maxDimensionPx / maxSide);
  const targetW = Math.max(1, Math.round(srcWidth * scale));
  const targetH = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/png');
}

async function loadImageViaElement(
  blob: Blob
): Promise<{ width: number; height: number; source: HTMLImageElement; cleanup: () => void }> {
  const objectUrl = URL.createObjectURL(blob);
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        source: img,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Image decode failed'));
    };
    img.src = objectUrl;
  });
}

async function parseRasterFile(
  file: File,
  fileType: Exclude<PrintJobFileType, 'PDF'>,
  colorTag: string,
  locale: Locale = 'uk'
): Promise<PrintJobItem> {
  const buffer = await file.arrayBuffer();
  const sourceBytes = new Uint8Array(buffer);
  const blob = new Blob([sourceBytes], {
    type: file.type || `image/${fileType.toLowerCase()}`,
  });

  let pixelWidth = 0;
  let pixelHeight = 0;
  let thumbnailDataUrl = '';
  let previewDataUrl = '';

  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      try {
        pixelWidth = bitmap.width;
        pixelHeight = bitmap.height;
        thumbnailDataUrl = drawRasterToDataUrl(bitmap, pixelWidth, pixelHeight, 220);
        previewDataUrl = drawRasterToDataUrl(bitmap, pixelWidth, pixelHeight, 900);
      } finally {
        bitmap.close();
      }
    } else {
      throw new Error('createImageBitmap unavailable');
    }
  } catch {
    try {
      const loaded = await loadImageViaElement(blob);
      try {
        pixelWidth = loaded.width;
        pixelHeight = loaded.height;
        thumbnailDataUrl = drawRasterToDataUrl(loaded.source, pixelWidth, pixelHeight, 220);
        previewDataUrl = drawRasterToDataUrl(loaded.source, pixelWidth, pixelHeight, 900);
      } finally {
        loaded.cleanup();
      }
    } catch {
      const hint =
        fileType === 'TIFF'
          ? translate(locale, 'parser.tiffHint')
          : translate(locale, 'parser.rasterHint');
      throw new Error(
        translate(locale, 'parser.rasterOpenErr', { name: file.name, hint })
      );
    }
  }

  if (pixelWidth <= 0 || pixelHeight <= 0) {
    throw new Error(
      translate(locale, 'parser.invalidImageDim', { name: file.name })
    );
  }

  const defaultDpi = 300;
  const trimWidthMm = pxToMmAtDpi(pixelWidth, defaultDpi);
  const trimHeightMm = pxToMmAtDpi(pixelHeight, defaultDpi);
  const colorChannels = await analyzeFileColorChannels(fileType, sourceBytes, previewDataUrl);
  const detectedQuantity = extractQuantityFromFileName(file.name) ?? 100;
  const sourceFilePath = window.cutflowDesktop?.getPathForFile?.(file) || undefined;

  return {
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fileName: file.name,
    fileType,
    mimeType: file.type || `image/${fileType.toLowerCase()}`,
    trimWidthMm,
    trimHeightMm,
    bleedMm: 0,
    sourceWidthMm: trimWidthMm,
    sourceHeightMm: trimHeightMm,
    pixelWidth,
    pixelHeight,
    dpi: defaultDpi,
    sizeMode: 'dpi',
    quantity: detectedQuantity,
    lockRotation: false,
    enabled: true,
    thumbnailDataUrl,
    previewDataUrl,
    colorTag,
    colorChannels,
    colorDetectedAuto: true,
    sourceBytes,
    sourceFilePath,
  };
}

export async function parsePrintJobFile(
  file: File,
  colorIndex: number,
  locale: Locale = 'uk'
): Promise<PrintJobItem> {
  const ext = getFileExtension(file.name);
  const fileType = mapExtensionToFileType(ext);
  if (!fileType) {
    throw new Error(
      translate(locale, 'parser.unsupportedFormat', { name: file.name })
    );
  }

  const colorTag = JOB_COLOR_PALETTE[colorIndex % JOB_COLOR_PALETTE.length];

  if (fileType === 'PDF') {
    return await parsePdfFile(file, colorTag, locale);
  }

  return await parseRasterFile(file, fileType, colorTag, locale);
}

export function recalculateRasterItem(
  item: PrintJobItem,
  nextMode: RasterSizeMode,
  nextDpi?: number,
  customWidthMm?: number,
  customHeightMm?: number
): PrintJobItem {
  if (item.fileType === 'PDF') return item;

  const pxW = item.pixelWidth ?? 1;
  const pxH = item.pixelHeight ?? 1;

  if (nextMode === 'dpi') {
    const dpi = nextDpi && nextDpi > 0 ? nextDpi : item.dpi ?? 300;
    const widthMm = pxToMmAtDpi(pxW, dpi);
    const heightMm = pxToMmAtDpi(pxH, dpi);
    return {
      ...item,
      sizeMode: 'dpi',
      dpi,
      trimWidthMm: widthMm,
      trimHeightMm: heightMm,
      sourceWidthMm: widthMm,
      sourceHeightMm: heightMm,
    };
  }

  const widthMm =
    typeof customWidthMm === 'number' && Number.isFinite(customWidthMm) && customWidthMm > 0
      ? round1(customWidthMm)
      : item.trimWidthMm;
  const heightMm =
    typeof customHeightMm === 'number' && Number.isFinite(customHeightMm) && customHeightMm > 0
      ? round1(customHeightMm)
      : item.trimHeightMm;

  return {
    ...item,
    sizeMode: 'custom',
    trimWidthMm: widthMm,
    trimHeightMm: heightMm,
    sourceWidthMm: widthMm,
    sourceHeightMm: heightMm,
  };
}
