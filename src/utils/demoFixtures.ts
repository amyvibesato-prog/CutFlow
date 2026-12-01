import { PDFDocument, rgb } from 'pdf-lib';
import type { PrintJobItem } from '../types/cutflow';
import { JOB_COLOR_PALETTE, pxToMmAtDpi } from './fileParser';

function mmToPt(mm: number): number {
  return (mm * 72) / 25.4;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function scaleCanvasDataUrl(source: HTMLCanvasElement, maxDim: number): string {
  const ratio = Math.min(1, maxDim / Math.max(source.width, source.height, 1));
  const w = Math.max(1, Math.round(source.width * ratio));
  const h = Math.max(1, Math.round(source.height * ratio));
  const out = createCanvas(w, h);
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, 0, 0, w, h);
  }
  return out.toDataURL('image/png');
}

async function canvasToBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return await new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode PNG'));
          return;
        }
        const buf = await blob.arrayBuffer();
        resolve(new Uint8Array(buf));
      },
      'image/png'
    );
  });
}

function drawCoffeeCardArtwork(w: number, h: number): HTMLCanvasElement {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Left cream panel & right warm kraft/latte panel
  ctx.fillStyle = '#F7F5F0';
  ctx.fillRect(0, 0, w * 0.56, h);

  ctx.fillStyle = '#C9A882';
  ctx.fillRect(w * 0.56, 0, w * 0.44, h);

  // Subtle accent bar
  ctx.fillStyle = '#4B2E1E';
  ctx.fillRect(w * 0.08, h * 0.28, w * 0.14, h * 0.04);

  // Typography lines
  ctx.fillStyle = '#1F1A17';
  ctx.font = `700 ${Math.round(h * 0.11)}px sans-serif`;
  ctx.fillText('Vizytka_Coffee', w * 0.08, h * 0.48);

  ctx.fillStyle = '#6B5B4D';
  ctx.font = `400 ${Math.round(h * 0.07)}px sans-serif`;
  ctx.fillText('Specialty Roasters', w * 0.08, h * 0.61);
  ctx.fillText('90 × 50 mm · +380 67 000 00 00', w * 0.08, h * 0.74);

  // Stylized coffee cup on right half
  const cx = w * 0.76;
  const cy = h * 0.54;
  const cupW = w * 0.18;
  const cupH = h * 0.36;

  // Lid
  ctx.fillStyle = '#E6E1D8';
  ctx.fillRect(cx - cupW * 0.56, cy - cupH * 0.58, cupW * 1.12, cupH * 0.14);
  ctx.fillStyle = '#D2C9BC';
  ctx.fillRect(cx - cupW * 0.48, cy - cupH * 0.68, cupW * 0.96, cupH * 0.1);

  // Cup body
  ctx.fillStyle = '#F3EFEA';
  ctx.beginPath();
  ctx.moveTo(cx - cupW * 0.5, cy - cupH * 0.44);
  ctx.lineTo(cx + cupW * 0.5, cy - cupH * 0.44);
  ctx.lineTo(cx + cupW * 0.38, cy + cupH * 0.52);
  ctx.lineTo(cx - cupW * 0.38, cy + cupH * 0.52);
  ctx.closePath();
  ctx.fill();

  // Kraft sleeve
  ctx.fillStyle = '#8C5E3C';
  ctx.beginPath();
  ctx.moveTo(cx - cupW * 0.47, cy - cupH * 0.18);
  ctx.lineTo(cx + cupW * 0.47, cy - cupH * 0.18);
  ctx.lineTo(cx + cupW * 0.42, cy + cupH * 0.24);
  ctx.lineTo(cx - cupW * 0.42, cy + cupH * 0.24);
  ctx.closePath();
  ctx.fill();

  return canvas;
}

function drawFlayerArtwork(w: number, h: number): HTMLCanvasElement {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, w, h);

  // Bauhaus geometric composition
  ctx.fillStyle = '#2563EB';
  ctx.fillRect(w * 0.12, h * 0.1, w * 0.42, h * 0.28);

  ctx.fillStyle = '#10B981';
  ctx.fillRect(w * 0.12, h * 0.42, w * 0.26, h * 0.22);

  ctx.fillStyle = '#EF4444';
  ctx.beginPath();
  ctx.arc(w * 0.72, h * 0.26, w * 0.16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.moveTo(w * 0.45, h * 0.64);
  ctx.lineTo(w * 0.88, h * 0.64);
  ctx.lineTo(w * 0.66, h * 0.41);
  ctx.closePath();
  ctx.fill();

  // Text block
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${Math.round(h * 0.065)}px sans-serif`;
  ctx.fillText('Business print', w * 0.12, h * 0.77);

  ctx.fillStyle = '#475569';
  ctx.font = `400 ${Math.round(h * 0.036)}px sans-serif`;
  ctx.fillText('A6 Promo · 105 × 148 мм', w * 0.12, h * 0.84);
  ctx.fillText('Офсетний та цифровий друк', w * 0.12, h * 0.89);

  return canvas;
}

function drawRoundStickerArtwork(size: number): HTMLCanvasElement {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const r = size * 0.46;
  const cx = size / 2;
  const cy = size / 2;

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#1D4ED8';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
  ctx.strokeStyle = '#93C5FD';
  ctx.lineWidth = Math.max(2, size * 0.015);
  ctx.stroke();

  ctx.fillStyle = '#FDE047';
  ctx.beginPath();
  ctx.arc(cx, cy - size * 0.06, size * 0.17, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(size * 0.095)}px sans-serif`;
  ctx.fillText('CRAFT', cx, cy + size * 0.21);
  ctx.font = `500 ${Math.round(size * 0.06)}px sans-serif`;
  ctx.fillText('60 × 60 MM', cx, cy + size * 0.3);

  return canvas;
}

function drawKraftTagArtwork(w: number, h: number): HTMLCanvasElement {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Kraft cardboard gradient + subtle fiber lines
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#C7A27A');
  grad.addColorStop(1, '#B58D63');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(78, 52, 28, 0.14)';
  ctx.lineWidth = 1;
  for (let y = 10; y < h; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y + 3);
    ctx.stroke();
  }

  // Hang hole
  ctx.fillStyle = '#1C2128';
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.11, w * 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = Math.max(2, w * 0.015);
  ctx.stroke();

  // Inner frame & typography in crisp black ink (K 1+0)
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = Math.max(2, w * 0.012);
  ctx.strokeRect(w * 0.12, h * 0.23, w * 0.76, h * 0.67);

  ctx.fillStyle = '#0D0D0D';
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(w * 0.13)}px sans-serif`;
  ctx.fillText('CRAFT', w / 2, h * 0.52);
  ctx.font = `500 ${Math.round(w * 0.09)}px sans-serif`;
  ctx.fillText('50 × 90 мм', w / 2, h * 0.62);
  ctx.fillText('350 г/м²', w / 2, h * 0.71);

  return canvas;
}

async function createDemoPdfBytes(
  trimWidthMm: number,
  trimHeightMm: number,
  bleedMm: number,
  artworkCanvas: HTMLCanvasElement
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const totalW = trimWidthMm + bleedMm * 2;
  const totalH = trimHeightMm + bleedMm * 2;

  const page = doc.addPage([mmToPt(totalW), mmToPt(totalH)]);
  const bleedPt = mmToPt(bleedMm);
  const trimWPt = mmToPt(trimWidthMm);
  const trimHPt = mmToPt(trimHeightMm);

  page.setBleedBox(0, 0, mmToPt(totalW), mmToPt(totalH));
  page.setTrimBox(bleedPt, bleedPt, trimWPt, trimHPt);

  const pngBytes = await canvasToBytes(artworkCanvas);
  const embedded = await doc.embedPng(pngBytes);
  page.drawImage(embedded, {
    x: 0,
    y: 0,
    width: mmToPt(totalW),
    height: mmToPt(totalH),
  });

  // Subtle trim outline inside PDF for clean vector proof
  page.drawRectangle({
    x: bleedPt,
    y: bleedPt,
    width: trimWPt,
    height: trimHPt,
    borderColor: rgb(0.2, 0.2, 0.2),
    borderWidth: 0.25,
    borderOpacity: 0.25,
  });

  return await doc.save();
}

export async function createDemoQueueItems(): Promise<PrintJobItem[]> {
  const stamp = Date.now();

  // 1. Vizytka_Coffee_90x50.pdf
  const coffeeArt = drawCoffeeCardArtwork(900, 500);
  const coffeePdfBytes = await createDemoPdfBytes(90, 50, 2, coffeeArt);

  // 2. Flayer_A6_Promo.pdf
  const flayerArt = drawFlayerArtwork(630, 888);
  const flayerPdfBytes = await createDemoPdfBytes(105, 148, 2, flayerArt);

  // 3. Sticker_Round_60x60.png (709x709 px @ 300 DPI = 60.0x60.0 mm)
  const stickerPx = 709;
  const stickerArt = drawRoundStickerArtwork(stickerPx);
  const stickerPngBytes = await canvasToBytes(stickerArt);
  const stickerWmm = pxToMmAtDpi(stickerPx, 300);
  const stickerHmm = pxToMmAtDpi(stickerPx, 300);

  // 4. Birka_Craft_50x90.pdf
  const kraftArt = drawKraftTagArtwork(500, 900);
  const kraftPdfBytes = await createDemoPdfBytes(50, 90, 2, kraftArt);

  return [
    {
      id: `demo-coffee-${stamp}`,
      fileName: 'Vizytka_Coffee_90x50.pdf',
      fileType: 'PDF',
      mimeType: 'application/pdf',
      trimWidthMm: 90,
      trimHeightMm: 50,
      bleedMm: 2,
      sourceWidthMm: 94,
      sourceHeightMm: 54,
      quantity: 500,
      lockRotation: false,
      enabled: true,
      thumbnailDataUrl: scaleCanvasDataUrl(coffeeArt, 220),
      previewDataUrl: scaleCanvasDataUrl(coffeeArt, 900),
      colorTag: JOB_COLOR_PALETTE[0],
      colorChannels: ['C', 'M', 'Y', 'K'],
      colorDetectedAuto: true,
      sourceBytes: coffeePdfBytes,
      isDemo: true,
    },
    {
      id: `demo-flayer-${stamp}`,
      fileName: 'Flayer_A6_Promo.pdf',
      fileType: 'PDF',
      mimeType: 'application/pdf',
      trimWidthMm: 105,
      trimHeightMm: 148,
      bleedMm: 2,
      sourceWidthMm: 109,
      sourceHeightMm: 152,
      quantity: 1000,
      lockRotation: false,
      enabled: true,
      thumbnailDataUrl: scaleCanvasDataUrl(flayerArt, 220),
      previewDataUrl: scaleCanvasDataUrl(flayerArt, 900),
      colorTag: JOB_COLOR_PALETTE[1],
      colorChannels: ['C', 'M', 'Y', 'K'],
      colorDetectedAuto: true,
      sourceBytes: flayerPdfBytes,
      isDemo: true,
    },
    {
      id: `demo-sticker-${stamp}`,
      fileName: 'Sticker_Round_60x60.png',
      fileType: 'PNG',
      mimeType: 'image/png',
      trimWidthMm: stickerWmm,
      trimHeightMm: stickerHmm,
      bleedMm: 0,
      sourceWidthMm: stickerWmm,
      sourceHeightMm: stickerHmm,
      pixelWidth: stickerPx,
      pixelHeight: stickerPx,
      dpi: 300,
      sizeMode: 'dpi',
      quantity: 300,
      lockRotation: false,
      enabled: true,
      thumbnailDataUrl: scaleCanvasDataUrl(stickerArt, 220),
      previewDataUrl: scaleCanvasDataUrl(stickerArt, 900),
      colorTag: JOB_COLOR_PALETTE[2],
      colorChannels: ['C', 'M', 'Y', 'K'],
      colorDetectedAuto: true,
      sourceBytes: stickerPngBytes,
      isDemo: true,
    },
    {
      id: `demo-birka-${stamp}`,
      fileName: 'Birka_Craft_50x90.pdf',
      fileType: 'PDF',
      mimeType: 'application/pdf',
      trimWidthMm: 50,
      trimHeightMm: 90,
      bleedMm: 2,
      sourceWidthMm: 54,
      sourceHeightMm: 94,
      quantity: 200,
      lockRotation: true,
      enabled: true,
      thumbnailDataUrl: scaleCanvasDataUrl(kraftArt, 220),
      previewDataUrl: scaleCanvasDataUrl(kraftArt, 900),
      colorTag: JOB_COLOR_PALETTE[3],
      colorChannels: ['K'],
      colorDetectedAuto: true,
      sourceBytes: kraftPdfBytes,
      isDemo: true,
    },
  ];
}
