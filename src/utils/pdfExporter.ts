import {
  cmyk,
  clip,
  degrees,
  endPath,
  PDFDocument,
  PDFEmbeddedPage,
  PDFImage,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  StandardFonts,
} from 'pdf-lib';
import type {
  ImpositionForm,
  ImpositionSettings,
  PrintJobItem,
  SheetPreset,
} from '../types/cutflow';
import { generateCropMarks } from './cropMarks';

export const MM_TO_PT = 72 / 25.4;

export interface ExportPdfOptions {
  mode: 'single' | 'separate';
  includeCropMarks: boolean;
  includeSlugLine: boolean;
  includeBleed: boolean;
}

const CYRILLIC_MAP: Record<string, string> = {
  А: 'A',
  Б: 'B',
  В: 'V',
  Г: 'H',
  Ґ: 'G',
  Д: 'D',
  Е: 'E',
  Є: 'Ye',
  Ж: 'Zh',
  З: 'Z',
  И: 'Y',
  І: 'I',
  Ї: 'Yi',
  Й: 'Y',
  К: 'K',
  Л: 'L',
  М: 'M',
  Н: 'N',
  О: 'O',
  П: 'P',
  Р: 'R',
  С: 'S',
  Т: 'T',
  У: 'U',
  Ф: 'F',
  Х: 'Kh',
  Ц: 'Ts',
  Ч: 'Ch',
  Ш: 'Sh',
  Щ: 'Shch',
  Ь: '',
  Ю: 'Yu',
  Я: 'Ya',
  Ы: 'Y',
  Э: 'E',
  Ё: 'Yo',
  Ъ: '',
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'iu',
  я: 'ia',
  ы: 'y',
  э: 'e',
  ё: 'yo',
  ъ: '',
  '×': 'x',
  '—': '-',
  '–': '-',
  '«': '"',
  '»': '"',
  '’': "'",
  '№': 'No',
};

export function transliterateToAscii(text: string): string {
  let out = '';
  for (const ch of text) {
    if (ch in CYRILLIC_MAP) {
      out += CYRILLIC_MAP[ch];
    } else if (ch >= '\x20' && ch <= '\x7E') {
      out += ch;
    } else {
      out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function formatSlugLine(
  form: ImpositionForm,
  totalForms: number,
  preset: SheetPreset
): string {
  const safePreset = transliterateToAscii(preset.name) || 'Sheet';
  return `Form ${form.formNumber} of ${totalForms} | Qty: ${form.copies} sheets | Sheet: ${safePreset} (${preset.widthMm}x${preset.heightMm} mm) | Fill: ${form.utilizationPercent.toFixed(1)}%`;
}

type CachedAsset =
  | { kind: 'pdf'; page: PDFEmbeddedPage }
  | { kind: 'image'; image: PDFImage };

async function convertDataUrlToPngBytes(dataUrl: string): Promise<Uint8Array> {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Uint8Array>((resolve, reject) => {
      canvas.toBlob((outBlob) => {
        if (!outBlob) {
          reject(new Error('Failed to encode PNG fallback'));
          return;
        }
        outBlob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      }, 'image/png');
    });
  } finally {
    bitmap.close();
  }
}

async function rasterBytesToPngBytes(
  bytes: Uint8Array,
  mimeType: string
): Promise<Uint8Array> {
  const blob = new Blob([bytes.slice().buffer], { type: mimeType });
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Uint8Array>((resolve, reject) => {
      canvas.toBlob((outBlob) => {
        if (!outBlob) {
          reject(new Error('Failed to convert raster to PNG'));
          return;
        }
        outBlob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      }, 'image/png');
    });
  } finally {
    bitmap.close();
  }
}

async function embedJobAsset(
  outDoc: PDFDocument,
  job: PrintJobItem
): Promise<CachedAsset | null> {
  if (job.fileType === 'PDF' && job.sourceBytes && job.sourceBytes.length > 0) {
    try {
      const [embeddedPage] = await outDoc.embedPdf(job.sourceBytes, [0]);
      if (embeddedPage) {
        return { kind: 'pdf', page: embeddedPage };
      }
    } catch {
      try {
        const srcDoc = await PDFDocument.load(job.sourceBytes, {
          ignoreEncryption: true,
        });
        const [embeddedPage] = await outDoc.embedPages([srcDoc.getPage(0)]);
        if (embeddedPage) {
          return { kind: 'pdf', page: embeddedPage };
        }
      } catch {
        // Fall through to rendered previewDataUrl fallback
      }
    }
  }

  if (job.sourceBytes && job.sourceBytes.length > 0) {
    if (job.fileType === 'PNG') {
      const image = await outDoc.embedPng(job.sourceBytes);
      return { kind: 'image', image };
    }
    if (job.fileType === 'JPG') {
      const image = await outDoc.embedJpg(job.sourceBytes);
      return { kind: 'image', image };
    }
    if (job.fileType === 'WEBP' || job.fileType === 'TIFF') {
      const pngBytes = await rasterBytesToPngBytes(job.sourceBytes, job.mimeType);
      const image = await outDoc.embedPng(pngBytes);
      return { kind: 'image', image };
    }
  }

  // Fallback to previewDataUrl if raw bytes were missing or unreadable
  const fallbackUrl = job.previewDataUrl || job.thumbnailDataUrl;
  if (fallbackUrl) {
    const pngBytes = await convertDataUrlToPngBytes(fallbackUrl);
    const image = await outDoc.embedPng(pngBytes);
    return { kind: 'image', image };
  }

  return null;
}

export async function buildFormPdfDocument(
  forms: ImpositionForm[],
  jobsById: Record<string, PrintJobItem>,
  preset: SheetPreset,
  settings: ImpositionSettings,
  options: ExportPdfOptions,
  totalFormsInRun: number
): Promise<Uint8Array> {
  const outDoc = await PDFDocument.create();
  const helveticaFont = await outDoc.embedFont(StandardFonts.Helvetica);
  const assetCache = new Map<string, CachedAsset | null>();

  const sheetWPt = preset.widthMm * MM_TO_PT;
  const sheetHPt = preset.heightMm * MM_TO_PT;

  for (const form of forms) {
    const page = outDoc.addPage([sheetWPt, sheetHPt]);

    for (const frame of form.frames) {
      const job = jobsById[frame.jobId];
      if (!job) continue;

      let asset = assetCache.get(job.id);
      if (asset === undefined) {
        asset = await embedJobAsset(outDoc, job);
        assetCache.set(job.id, asset);
      }
      if (!asset) continue;

      const trimXPt = frame.xMm * MM_TO_PT;
      const trimYPt = (preset.heightMm - frame.yMm - frame.heightMm) * MM_TO_PT;
      const trimWPt = frame.widthMm * MM_TO_PT;
      const trimHPt = frame.heightMm * MM_TO_PT;

      const effectiveBleedMm = options.includeBleed
        ? Math.min(frame.bleedMm, settings.gutterMm / 2)
        : 0;

      const clipXMm = Math.max(0, frame.xMm - effectiveBleedMm);
      const clipYMm = Math.max(0, frame.yMm - effectiveBleedMm);
      const clipRightMm = Math.min(
        preset.widthMm,
        frame.xMm + frame.widthMm + effectiveBleedMm
      );
      const clipBottomMm = Math.min(
        preset.heightMm,
        frame.yMm + frame.heightMm + effectiveBleedMm
      );

      const clipXPt = clipXMm * MM_TO_PT;
      const clipYPt = (preset.heightMm - clipBottomMm) * MM_TO_PT;
      const clipWPt = Math.max(0.1, (clipRightMm - clipXMm) * MM_TO_PT);
      const clipHPt = Math.max(0.1, (clipBottomMm - clipYMm) * MM_TO_PT);

      const srcWMm = Math.max(frame.trimWidthMm, job.sourceWidthMm || frame.trimWidthMm);
      const srcHMm = Math.max(frame.trimHeightMm, job.sourceHeightMm || frame.trimHeightMm);
      const srcWPt = srcWMm * MM_TO_PT;
      const srcHPt = srcHMm * MM_TO_PT;

      const cxPt = trimXPt + trimWPt / 2;
      const cyPt = trimYPt + trimHPt / 2;

      // In pdf-lib, rotate: degrees(-90) rotates clockwise around (x, y):
      // local [0..srcW] x [0..srcH] maps to [x..x+srcH] x [y-srcW..y]
      const drawXPt = frame.rotated ? cxPt - srcHPt / 2 : cxPt - srcWPt / 2;
      const drawYPt = frame.rotated ? cyPt + srcWPt / 2 : cyPt - srcHPt / 2;
      const drawRotate = frame.rotated ? degrees(-90) : degrees(0);

      page.pushOperators(
        pushGraphicsState(),
        rectangle(clipXPt, clipYPt, clipWPt, clipHPt),
        clip(),
        endPath()
      );

      if (asset.kind === 'pdf') {
        page.drawPage(asset.page, {
          x: drawXPt,
          y: drawYPt,
          width: srcWPt,
          height: srcHPt,
          rotate: drawRotate,
        });
      } else {
        page.drawImage(asset.image, {
          x: drawXPt,
          y: drawYPt,
          width: srcWPt,
          height: srcHPt,
          rotate: drawRotate,
        });
      }

      page.pushOperators(popGraphicsState());
    }

    // Vector Crop Marks reusing Stage 4 generator
    if (options.includeCropMarks) {
      const segments = generateCropMarks(form.frames, preset, {
        ...settings.cropMarks,
        enabled: true,
      });
      const markThicknessPt = Math.max(0.1, settings.cropMarks.thicknessMm) * MM_TO_PT;

      for (const seg of segments) {
        page.drawLine({
          start: {
            x: seg.x1 * MM_TO_PT,
            y: (preset.heightMm - seg.y1) * MM_TO_PT,
          },
          end: {
            x: seg.x2 * MM_TO_PT,
            y: (preset.heightMm - seg.y2) * MM_TO_PT,
          },
          thickness: markThicknessPt,
          color: cmyk(0, 0, 0, 1),
        });
      }
    }

    // Technical Slug Line inside non-printable margin strip
    if (options.includeSlugLine) {
      const slugText = formatSlugLine(form, totalFormsInRun, preset);
      const slugXPt = Math.max(4, preset.margins.left) * MM_TO_PT;
      const useTopMargin = preset.margins.bottom < 3 && preset.margins.top >= 4;
      const slugYPt = useTopMargin
        ? (preset.heightMm - 2.6) * MM_TO_PT
        : 1.5 * MM_TO_PT;

      page.drawText(slugText, {
        x: slugXPt,
        y: slugYPt,
        size: 6.5,
        font: helveticaFont,
        color: cmyk(0, 0, 0, 0.75),
      });
    }
  }

  return await outDoc.save();
}

function sanitizeFileNamePart(name: string): string {
  const ascii = transliterateToAscii(name)
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return ascii || 'CutFlow';
}

function triggerBlobDownload(bytes: Uint8Array, fileName: string): void {
  const buffer = bytes.slice().buffer;
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export async function exportImpositionToPdf(
  forms: ImpositionForm[],
  jobsById: Record<string, PrintJobItem>,
  preset: SheetPreset,
  settings: ImpositionSettings,
  options: ExportPdfOptions
): Promise<number> {
  if (forms.length === 0) return 0;

  const dateStr = new Date().toISOString().slice(0, 10);
  const safePresetName = sanitizeFileNamePart(preset.name);

  if (options.mode === 'single') {
    const pdfBytes = await buildFormPdfDocument(
      forms,
      jobsById,
      preset,
      settings,
      options,
      forms.length
    );
    triggerBlobDownload(pdfBytes, `CutFlow_${safePresetName}_${dateStr}.pdf`);
    return 1;
  }

  for (let i = 0; i < forms.length; i += 1) {
    const form = forms[i];
    const pdfBytes = await buildFormPdfDocument(
      [form],
      jobsById,
      preset,
      settings,
      options,
      forms.length
    );
    triggerBlobDownload(
      pdfBytes,
      `CutFlow_Form${form.formNumber}_${form.copies}sh.pdf`
    );
    if (i < forms.length - 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 180));
    }
  }

  return forms.length;
}
