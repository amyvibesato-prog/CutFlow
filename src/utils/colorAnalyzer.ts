import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import type { PrintJobFileType } from '../types/cutflow';
import { DEFAULT_CMYK_CHANNELS, normalizeColorChannels } from './colorChannels';

const TECHNICAL_INK_NAMES = new Set([
  'all',
  'none',
  'cyan',
  'magenta',
  'yellow',
  'black',
]);

type ColorSpaceInfo =
  | { kind: 'cmyk' }
  | { kind: 'rgb' }
  | { kind: 'gray' }
  | { kind: 'separation'; channel: string | null }
  | { kind: 'devicen'; channels: Array<string | null> };

type OperandToken =
  | { type: 'number'; value: number }
  | { type: 'name'; value: string }
  | { type: 'other' };

function extractPdfNameText(obj: unknown): string {
  if (obj instanceof PDFName) {
    return obj.decodeText().replace(/^\/+/, '').trim();
  }
  if (obj instanceof PDFString) {
    return obj.decodeText().trim();
  }
  return '';
}

function addSpotIfValid(name: string, target: Set<string>): void {
  const clean = name.trim();
  if (!clean) return;
  if (TECHNICAL_INK_NAMES.has(clean.toLowerCase())) return;
  target.add(clean);
}

function mapInkNameToChannel(rawName: string): string | null {
  const clean = rawName.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  if (lower === 'all' || lower === 'none') return null;
  if (lower === 'cyan') return 'C';
  if (lower === 'magenta') return 'M';
  if (lower === 'yellow') return 'Y';
  if (lower === 'black') return 'K';
  return clean;
}

function decodePdfStreamToLatin1(stream: unknown): string {
  if (stream instanceof PDFRawStream) {
    try {
      const decoded = decodePDFRawStream(stream).decode();
      return new TextDecoder('latin1').decode(decoded);
    } catch {
      return new TextDecoder('latin1').decode(stream.contents);
    }
  }
  if (stream instanceof PDFStream) {
    const maybeGetContents = stream as unknown as { getContents?: () => Uint8Array };
    if (typeof maybeGetContents.getContents === 'function') {
      return new TextDecoder('latin1').decode(maybeGetContents.getContents());
    }
  }
  return '';
}

function markCmykValues(
  c: number,
  m: number,
  y: number,
  k: number,
  channels: Set<string>
): void {
  if (c <= 0.01 && m <= 0.01 && y <= 0.01 && k <= 0.01) {
    return;
  }
  if (c > 0.01) channels.add('C');
  if (m > 0.01) channels.add('M');
  if (y > 0.01) channels.add('Y');
  if (k > 0.01) channels.add('K');
}

function markGrayValue(gray: number, channels: Set<string>): void {
  if (gray < 0.99) {
    channels.add('K');
  }
}

function rgbToPrintCmyk(r: number, g: number, b: number): {
  c: number;
  m: number;
  y: number;
  k: number;
} {
  // Calibrated absorption vectors for ISO Coated v2 / FOGRA39 process inks in sRGB:
  // C ≈ (0, 158, 227)  -> absorb (1.00, 0.38, 0.11)
  // M ≈ (230, 0, 126)  -> absorb (0.10, 1.00, 0.51)
  // Y ≈ (255, 237, 0)  -> absorb (0.00, 0.07, 1.00)
  // Solving [A] * [c, m, y]^T = [1-r, 1-g, 1-b]^T eliminates phantom Y on pure print Magenta
  // and phantom M on pure print Cyan after ICC RGB rendering.
  const ar = 1 - r;
  const ag = 1 - g;
  const ab = 1 - b;

  // Exact inverse of [[1.00, 0.10, 0.00], [0.38, 1.00, 0.07], [0.11, 0.51, 1.00]]
  // det = 1*(1 - 0.0357) - 0.10*(0.38 - 0.0077) = 0.9643 - 0.03723 = 0.92707
  let c = (0.9643 * ar - 0.1 * ag + 0.007 * ab) / 0.92707;
  let m = (-0.3723 * ar + 1.0 * ag - 0.07 * ab) / 0.92707;
  let y = (0.0838 * ar - 0.499 * ag + 0.962 * ab) / 0.92707;

  c = Math.max(0, Math.min(1, c));
  m = Math.max(0, Math.min(1, m));
  y = Math.max(0, Math.min(1, y));

  const k = Math.min(c, m, y);
  if (k > 0.05) {
    c = Math.max(0, c - k);
    m = Math.max(0, m - k);
    y = Math.max(0, y - k);
  }
  return { c, m, y, k };
}

function markRgbValues(
  r: number,
  g: number,
  b: number,
  channels: Set<string>
): void {
  if (r > 0.98 && g > 0.98 && b > 0.98) {
    return;
  }
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC - minC < 0.05) {
    channels.add('K');
    return;
  }

  const { c, m, y, k } = rgbToPrintCmyk(r, g, b);
  if (c >= 0.15) channels.add('C');
  if (m >= 0.15) channels.add('M');
  if (y >= 0.15) channels.add('Y');
  if (k >= 0.15) channels.add('K');
}

function resolveColorSpaceEntry(
  pdfDoc: PDFDocument,
  rawVal: unknown,
  spotSet: Set<string>
): ColorSpaceInfo | null {
  const resolved = pdfDoc.context.lookup(rawVal as Parameters<typeof pdfDoc.context.lookup>[0]);

  if (resolved instanceof PDFName) {
    const csName = resolved.decodeText().replace(/^\/+/, '');
    if (csName === 'DeviceCMYK') return { kind: 'cmyk' };
    if (csName === 'DeviceGray' || csName === 'CalGray') return { kind: 'gray' };
    if (csName === 'DeviceRGB' || csName === 'CalRGB') return { kind: 'rgb' };
    return null;
  }

  if (resolved instanceof PDFArray && resolved.size() > 0) {
    const typeObj = pdfDoc.context.lookup(resolved.get(0));
    const csType = typeObj instanceof PDFName ? typeObj.decodeText().replace(/^\/+/, '') : '';

    if (csType === 'Separation') {
      const inkObj = pdfDoc.context.lookup(resolved.get(1));
      const inkName = extractPdfNameText(inkObj);
      addSpotIfValid(inkName, spotSet);
      return { kind: 'separation', channel: mapInkNameToChannel(inkName) };
    }

    if (csType === 'DeviceN') {
      const inksObj = pdfDoc.context.lookup(resolved.get(1));
      const mapped: Array<string | null> = [];
      if (inksObj instanceof PDFArray) {
        for (let idx = 0; idx < inksObj.size(); idx += 1) {
          const entry = pdfDoc.context.lookup(inksObj.get(idx));
          const inkName = extractPdfNameText(entry);
          addSpotIfValid(inkName, spotSet);
          mapped.push(mapInkNameToChannel(inkName));
        }
      }
      return { kind: 'devicen', channels: mapped };
    }

    if (csType === 'DeviceCMYK') return { kind: 'cmyk' };
    if (csType === 'DeviceGray' || csType === 'CalGray') return { kind: 'gray' };
    if (csType === 'DeviceRGB' || csType === 'CalRGB') return { kind: 'rgb' };

    if (csType === 'ICCBased') {
      const profileObj = pdfDoc.context.lookup(resolved.get(1));
      if (profileObj instanceof PDFStream) {
        const nObj = pdfDoc.context.lookup(profileObj.dict.get(PDFName.of('N')));
        const n = nObj instanceof PDFNumber ? nObj.asNumber() : 4;
        if (n === 1) return { kind: 'gray' };
        if (n === 3) return { kind: 'rgb' };
        if (n === 4) return { kind: 'cmyk' };
      }
      return null;
    }

    if (csType === 'Indexed' && resolved.size() >= 2) {
      return resolveColorSpaceEntry(pdfDoc, resolved.get(1), spotSet);
    }
  }

  return null;
}

function buildResourceColorSpaces(
  pdfDoc: PDFDocument,
  resources: PDFDict | undefined,
  spotSet: Set<string>
): Map<string, ColorSpaceInfo> {
  const map = new Map<string, ColorSpaceInfo>();
  if (!resources) return map;

  const csRaw = resources.get(PDFName.of('ColorSpace'));
  const csDict = csRaw ? pdfDoc.context.lookup(csRaw) : undefined;
  if (!(csDict instanceof PDFDict)) return map;

  for (const [keyObj, rawVal] of csDict.entries()) {
    const keyName = extractPdfNameText(keyObj);
    const info = resolveColorSpaceEntry(pdfDoc, rawVal, spotSet);
    if (keyName && info) {
      map.set(keyName, info);
    }
  }
  return map;
}

function lookupNamedColorSpace(
  name: string,
  csMap: Map<string, ColorSpaceInfo>
): ColorSpaceInfo | null {
  if (name === 'DeviceCMYK') return { kind: 'cmyk' };
  if (name === 'DeviceRGB' || name === 'CalRGB') return { kind: 'rgb' };
  if (name === 'DeviceGray' || name === 'CalGray') return { kind: 'gray' };
  return csMap.get(name) ?? null;
}

function isPdfWhitespace(code: number): boolean {
  return (
    code === 0x00 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0x20
  );
}

function isPdfDelimiter(code: number): boolean {
  return (
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x2f || // /
    code === 0x25 // %
  );
}

function isNumericToken(token: string): boolean {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token);
}

function parseContentStreamChannels(
  content: string,
  csMap: Map<string, ColorSpaceInfo>,
  channels: Set<string>,
  state: { hasRasterImages: boolean }
): void {
  const len = content.length;
  const operands: OperandToken[] = [];
  const csStack: Array<{ fill: ColorSpaceInfo | null; stroke: ColorSpaceInfo | null }> = [];
  let fillCs: ColorSpaceInfo | null = null;
  let strokeCs: ColorSpaceInfo | null = null;

  let i = 0;

  while (i < len) {
    const code = content.charCodeAt(i);

    if (isPdfWhitespace(code)) {
      i += 1;
      continue;
    }

    // Comment % ...
    if (code === 0x25) {
      while (i < len && content.charCodeAt(i) !== 0x0a && content.charCodeAt(i) !== 0x0d) {
        i += 1;
      }
      continue;
    }

    // String literal (...)
    if (code === 0x28) {
      let depth = 1;
      i += 1;
      while (i < len && depth > 0) {
        const ch = content.charCodeAt(i);
        if (ch === 0x5c) {
          i += 2;
          continue;
        }
        if (ch === 0x28) depth += 1;
        else if (ch === 0x29) depth -= 1;
        i += 1;
      }
      operands.push({ type: 'other' });
      continue;
    }

    // Dictionary << ... >> or Hex string < ... >
    if (code === 0x3c) {
      if (i + 1 < len && content.charCodeAt(i + 1) === 0x3c) {
        let depth = 1;
        i += 2;
        while (i < len && depth > 0) {
          if (content.charCodeAt(i) === 0x3c && content.charCodeAt(i + 1) === 0x3c) {
            depth += 1;
            i += 2;
          } else if (content.charCodeAt(i) === 0x3e && content.charCodeAt(i + 1) === 0x3e) {
            depth -= 1;
            i += 2;
          } else {
            i += 1;
          }
        }
      } else {
        i += 1;
        while (i < len && content.charCodeAt(i) !== 0x3e) {
          i += 1;
        }
        if (i < len) i += 1;
      }
      operands.push({ type: 'other' });
      continue;
    }

    // Array [ ... ]
    if (code === 0x5b) {
      let depth = 1;
      i += 1;
      while (i < len && depth > 0) {
        const ch = content.charCodeAt(i);
        if (ch === 0x28) {
          let sDepth = 1;
          i += 1;
          while (i < len && sDepth > 0) {
            const sc = content.charCodeAt(i);
            if (sc === 0x5c) {
              i += 2;
              continue;
            }
            if (sc === 0x28) sDepth += 1;
            else if (sc === 0x29) sDepth -= 1;
            i += 1;
          }
          continue;
        }
        if (ch === 0x5b) depth += 1;
        else if (ch === 0x5d) depth -= 1;
        i += 1;
      }
      operands.push({ type: 'other' });
      continue;
    }

    // Name /Foo
    if (code === 0x2f) {
      i += 1;
      const start = i;
      while (i < len) {
        const c = content.charCodeAt(i);
        if (isPdfWhitespace(c) || isPdfDelimiter(c)) break;
        i += 1;
      }
      operands.push({ type: 'name', value: content.slice(start, i) });
      continue;
    }

    // Stray delimiter
    if (isPdfDelimiter(code)) {
      i += 1;
      continue;
    }

    // Regular token (number, boolean/null, or operator)
    const start = i;
    while (i < len) {
      const c = content.charCodeAt(i);
      if (isPdfWhitespace(c) || isPdfDelimiter(c)) break;
      i += 1;
    }
    const token = content.slice(start, i);

    if (isNumericToken(token)) {
      operands.push({ type: 'number', value: Number(token) });
      continue;
    }

    if (token === 'true' || token === 'false' || token === 'null') {
      operands.push({ type: 'other' });
      continue;
    }

    // Inline image: BI ... ID <binary> EI
    if (token === 'BI') {
      state.hasRasterImages = true;
      const idIdx = content.indexOf('ID', i);
      if (idIdx >= 0) {
        let scan = idIdx + 2;
        if (scan < len && isPdfWhitespace(content.charCodeAt(scan))) {
          scan += 1;
        }
        while (scan < len) {
          const eiIdx = content.indexOf('EI', scan);
          if (eiIdx < 0) {
            i = len;
            break;
          }
          const prevWhite = eiIdx === 0 || isPdfWhitespace(content.charCodeAt(eiIdx - 1));
          const nextCode = eiIdx + 2 < len ? content.charCodeAt(eiIdx + 2) : 0x20;
          const nextEnd =
            eiIdx + 2 >= len || isPdfWhitespace(nextCode) || isPdfDelimiter(nextCode);
          if (prevWhite && nextEnd) {
            i = eiIdx + 2;
            break;
          }
          scan = eiIdx + 2;
        }
      }
      operands.length = 0;
      continue;
    }

    // Handle PDF operators
    if (token === 'q') {
      csStack.push({ fill: fillCs, stroke: strokeCs });
    } else if (token === 'Q') {
      const prev = csStack.pop();
      if (prev) {
        fillCs = prev.fill;
        strokeCs = prev.stroke;
      }
    } else if (token === 'cs' || token === 'CS') {
      const last = operands[operands.length - 1];
      if (last && last.type === 'name') {
        const resolvedCs = lookupNamedColorSpace(last.value, csMap);
        if (token === 'cs') fillCs = resolvedCs;
        else strokeCs = resolvedCs;
      }
    } else if (token === 'k' || token === 'K') {
      if (operands.length >= 4) {
        const o0 = operands[operands.length - 4];
        const o1 = operands[operands.length - 3];
        const o2 = operands[operands.length - 2];
        const o3 = operands[operands.length - 1];
        if (
          o0.type === 'number' &&
          o1.type === 'number' &&
          o2.type === 'number' &&
          o3.type === 'number'
        ) {
          markCmykValues(o0.value, o1.value, o2.value, o3.value, channels);
        }
      }
    } else if (token === 'g' || token === 'G') {
      const o0 = operands[operands.length - 1];
      if (o0 && o0.type === 'number') {
        markGrayValue(o0.value, channels);
      }
    } else if (token === 'rg' || token === 'RG') {
      if (operands.length >= 3) {
        const o0 = operands[operands.length - 3];
        const o1 = operands[operands.length - 2];
        const o2 = operands[operands.length - 1];
        if (o0.type === 'number' && o1.type === 'number' && o2.type === 'number') {
          markRgbValues(o0.value, o1.value, o2.value, channels);
        }
      }
    } else if (token === 'sc' || token === 'SC' || token === 'scn' || token === 'SCN') {
      const activeCs = token === 'sc' || token === 'scn' ? fillCs : strokeCs;
      const numericArgs = operands
        .filter((op): op is { type: 'number'; value: number } => op.type === 'number')
        .map((op) => op.value);

      if (activeCs) {
        if (activeCs.kind === 'cmyk' && numericArgs.length >= 4) {
          const n = numericArgs.length;
          markCmykValues(
            numericArgs[n - 4],
            numericArgs[n - 3],
            numericArgs[n - 2],
            numericArgs[n - 1],
            channels
          );
        } else if (activeCs.kind === 'gray' && numericArgs.length >= 1) {
          markGrayValue(numericArgs[numericArgs.length - 1], channels);
        } else if (activeCs.kind === 'rgb' && numericArgs.length >= 3) {
          const n = numericArgs.length;
          markRgbValues(
            numericArgs[n - 3],
            numericArgs[n - 2],
            numericArgs[n - 1],
            channels
          );
        } else if (activeCs.kind === 'separation' && numericArgs.length >= 1) {
          const tint = numericArgs[numericArgs.length - 1];
          if (tint > 0.01 && activeCs.channel) {
            channels.add(activeCs.channel);
          }
        } else if (activeCs.kind === 'devicen' && numericArgs.length > 0) {
          const count = Math.min(activeCs.channels.length, numericArgs.length);
          for (let idx = 0; idx < count; idx += 1) {
            const ch = activeCs.channels[idx];
            if (ch && numericArgs[idx] > 0.01) {
              channels.add(ch);
            }
          }
        }
      }
    }

    operands.length = 0;
  }
}

function inspectResourcesAndForms(
  pdfDoc: PDFDocument,
  resources: PDFDict | undefined,
  channels: Set<string>,
  spotSet: Set<string>,
  visitedStreams: Set<unknown>,
  state: { hasRasterImages: boolean; hasComplexColorObjects: boolean }
): Map<string, ColorSpaceInfo> {
  const csMap = buildResourceColorSpaces(pdfDoc, resources, spotSet);
  if (!resources) return csMap;

  // Inspect /Shading dictionaries (gradients can carry colors not present in main k/K stream)
  const shadingRaw = resources.get(PDFName.of('Shading'));
  const shadingDict = shadingRaw ? pdfDoc.context.lookup(shadingRaw) : undefined;
  if (shadingDict instanceof PDFDict) {
    for (const [, shRef] of shadingDict.entries()) {
      const shObj = pdfDoc.context.lookup(shRef);
      const shDict =
        shObj instanceof PDFDict
          ? shObj
          : shObj instanceof PDFStream
            ? shObj.dict
            : undefined;
      if (shDict) {
        state.hasComplexColorObjects = true;
        const shCs = shDict.get(PDFName.of('ColorSpace'));
        if (shCs) {
          resolveColorSpaceEntry(pdfDoc, shCs, spotSet);
        }
      }
    }
  }

  // Inspect /Pattern resources (tiling patterns have their own content streams; shading patterns have gradients)
  const patternRaw = resources.get(PDFName.of('Pattern'));
  const patternDict = patternRaw ? pdfDoc.context.lookup(patternRaw) : undefined;
  if (patternDict instanceof PDFDict) {
    for (const [, patRef] of patternDict.entries()) {
      const patObj = pdfDoc.context.lookup(patRef);
      if (patObj instanceof PDFStream) {
        if (visitedStreams.has(patObj)) continue;
        visitedStreams.add(patObj);
        const patResRaw = patObj.dict.get(PDFName.of('Resources'));
        const patResLookup = patResRaw ? pdfDoc.context.lookup(patResRaw) : undefined;
        const patEffRes = patResLookup instanceof PDFDict ? patResLookup : resources;
        const patCsMap = inspectResourcesAndForms(
          pdfDoc,
          patEffRes,
          channels,
          spotSet,
          visitedStreams,
          state
        );
        const mergedPatCs = new Map(csMap);
        for (const [k, v] of patCsMap.entries()) mergedPatCs.set(k, v);
        const patText = decodePdfStreamToLatin1(patObj);
        if (patText) {
          parseContentStreamChannels(patText, mergedPatCs, channels, state);
        }
      } else if (patObj instanceof PDFDict) {
        state.hasComplexColorObjects = true;
      }
    }
  }

  const xobjRaw = resources.get(PDFName.of('XObject'));
  const xobjDict = xobjRaw ? pdfDoc.context.lookup(xobjRaw) : undefined;
  if (!(xobjDict instanceof PDFDict)) return csMap;

  for (const [, rawRef] of xobjDict.entries()) {
    const resolved = pdfDoc.context.lookup(rawRef);
    if (!(resolved instanceof PDFStream)) continue;

    const subtype = pdfDoc.context.lookup(resolved.dict.get(PDFName.of('Subtype')));
    const subtypeName = subtype instanceof PDFName ? subtype.decodeText().replace(/^\/+/, '') : '';

    if (subtypeName === 'Image') {
      const imgMask = pdfDoc.context.lookup(resolved.dict.get(PDFName.of('ImageMask')));
      const isMask = imgMask && String(imgMask) === 'true';
      if (!isMask) {
        const imgCsRaw = resolved.dict.get(PDFName.of('ColorSpace'));
        const imgCsInfo = imgCsRaw ? resolveColorSpaceEntry(pdfDoc, imgCsRaw, spotSet) : null;
        if (imgCsInfo?.kind === 'gray') {
          channels.add('K');
        } else if (imgCsInfo?.kind === 'separation' && imgCsInfo.channel) {
          channels.add(imgCsInfo.channel);
        } else {
          state.hasRasterImages = true;
        }
      }
      continue;
    }

    if (subtypeName === 'Form') {
      if (visitedStreams.has(resolved)) continue;
      visitedStreams.add(resolved);

      const formResourcesRaw = resolved.dict.get(PDFName.of('Resources'));
      const formResourcesLookup = formResourcesRaw
        ? pdfDoc.context.lookup(formResourcesRaw)
        : undefined;
      const effectiveResources =
        formResourcesLookup instanceof PDFDict ? formResourcesLookup : resources;

      const formCsMap = inspectResourcesAndForms(
        pdfDoc,
        effectiveResources,
        channels,
        spotSet,
        visitedStreams,
        state
      );

      const mergedCsMap = new Map(csMap);
      for (const [k, v] of formCsMap.entries()) {
        mergedCsMap.set(k, v);
      }

      const formText = decodePdfStreamToLatin1(resolved);
      if (formText) {
        parseContentStreamChannels(formText, mergedCsMap, channels, state);
      }
    }
  }

  return csMap;
}

export async function analyzePdfColorChannels(pdfBytes: Uint8Array): Promise<{
  streamChannels: string[];
  spotChannels: string[];
  hasRasterImages: boolean;
  hasComplexColorObjects: boolean;
}> {
  const channels = new Set<string>();
  const spotSet = new Set<string>();
  const visitedStreams = new Set<unknown>();
  const state = { hasRasterImages: false, hasComplexColorObjects: false };

  try {
    const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    if (pdfDoc.getPageCount() < 1) {
      return {
        streamChannels: [],
        spotChannels: [],
        hasRasterImages: false,
        hasComplexColorObjects: false,
      };
    }

    const page = pdfDoc.getPage(0);
    const pageResources = page.node.Resources();
    const csMap = inspectResourcesAndForms(
      pdfDoc,
      pageResources,
      channels,
      spotSet,
      visitedStreams,
      state
    );

    const contentsRaw = page.node.get(PDFName.of('Contents'));
    const contents = contentsRaw ? pdfDoc.context.lookup(contentsRaw) : undefined;
    const contentChunks: string[] = [];

    if (contents instanceof PDFArray) {
      for (let idx = 0; idx < contents.size(); idx += 1) {
        const item = pdfDoc.context.lookup(contents.get(idx));
        if (item instanceof PDFStream && !visitedStreams.has(item)) {
          visitedStreams.add(item);
          const text = decodePdfStreamToLatin1(item);
          if (text) contentChunks.push(text);
        }
      }
    } else if (contents instanceof PDFStream && !visitedStreams.has(contents)) {
      visitedStreams.add(contents);
      const text = decodePdfStreamToLatin1(contents);
      if (text) contentChunks.push(text);
    }

    if (contentChunks.length > 0) {
      parseContentStreamChannels(contentChunks.join('\n'), csMap, channels, state);
    }
  } catch {
    return {
      streamChannels: [],
      spotChannels: [],
      hasRasterImages: false,
      hasComplexColorObjects: false,
    };
  }

  return {
    streamChannels: Array.from(channels),
    spotChannels: Array.from(spotSet),
    hasRasterImages: state.hasRasterImages,
    hasComplexColorObjects: state.hasComplexColorObjects,
  };
}

export async function detectPdfSpotChannels(
  pdfBytes: Uint8Array
): Promise<{ spotChannels: string[]; hasOnlyDeviceGray: boolean }> {
  const { streamChannels, spotChannels, hasRasterImages } =
    await analyzePdfColorChannels(pdfBytes);
  const onlyK =
    !hasRasterImages &&
    spotChannels.length === 0 &&
    streamChannels.length === 1 &&
    streamChannels[0] === 'K';
  return {
    spotChannels,
    hasOnlyDeviceGray: onlyK,
  };
}

async function analyzeImagePixels(previewDataUrl?: string): Promise<string[] | null> {
  if (!previewDataUrl || typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = previewDataUrl;
    });

    const maxSide = 160;
    const natW = Math.max(1, img.naturalWidth || 160);
    const natH = Math.max(1, img.naturalHeight || 160);
    const scale = Math.min(1, maxSide / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Keep transparent alpha intact so alpha < 128 pixels can be filtered before white compositing
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const { data } = ctx.getImageData(0, 0, w, h);

    let nonWhiteCount = 0;
    let cCount = 0;
    let mCount = 0;
    let yCount = 0;
    let kCount = 0;
    let cStrong = 0;
    let mStrong = 0;
    let yStrong = 0;
    let kStrong = 0;

    for (let i = 0; i < data.length; i += 4) {
      const alphaByte = data[i + 3];
      if (alphaByte < 128) continue;

      const a = alphaByte / 255;
      const r = (data[i] / 255) * a + (1 - a);
      const g = (data[i + 1] / 255) * a + (1 - a);
      const b = (data[i + 2] / 255) * a + (1 - a);

      if (r > 0.96 && g > 0.96 && b > 0.96) continue;

      nonWhiteCount += 1;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);

      // Neutral / achromatic pixels (including anti-aliased black text) stay strictly K
      if (maxC - minC < 0.08) {
        const kNeutral = 1 - maxC;
        if (kNeutral >= 0.12) kCount += 1;
        if (kNeutral >= 0.25) kStrong += 1;
        continue;
      }

      const { c, m, y, k } = rgbToPrintCmyk(r, g, b);

      if (c >= 0.16) cCount += 1;
      if (m >= 0.16) mCount += 1;
      if (y >= 0.16) yCount += 1;
      if (k >= 0.16) kCount += 1;

      if (c >= 0.28) cStrong += 1;
      if (m >= 0.28) mStrong += 1;
      if (y >= 0.28) yStrong += 1;
      if (k >= 0.28) kStrong += 1;
    }

    if (nonWhiteCount === 0) {
      return ['K'];
    }

    const ratioThreshold = nonWhiteCount * 0.004;
    const isActive = (count: number, strong: number): boolean =>
      (count > 0 && count >= ratioThreshold) || strong >= 6;

    const detected: string[] = [];
    if (isActive(cCount, cStrong)) detected.push('C');
    if (isActive(mCount, mStrong)) detected.push('M');
    if (isActive(yCount, yStrong)) detected.push('Y');
    if (isActive(kCount, kStrong)) detected.push('K');

    if (detected.length === 0) {
      return ['K'];
    }

    return normalizeColorChannels(detected);
  } catch {
    return null;
  }
}

export async function detectImageColorChannels(
  previewDataUrl?: string
): Promise<string[]> {
  const analyzed = await analyzeImagePixels(previewDataUrl);
  return analyzed ?? [...DEFAULT_CMYK_CHANNELS];
}

export async function analyzeFileColorChannels(
  fileType: PrintJobFileType,
  sourceBytes?: Uint8Array,
  previewDataUrl?: string
): Promise<string[]> {
  if (fileType === 'PDF' && sourceBytes) {
    const { streamChannels, spotChannels, hasRasterImages, hasComplexColorObjects } =
      await analyzePdfColorChannels(sourceBytes);

    const parsedChannels = Array.from(new Set([...streamChannels, ...spotChannels]));

    // For clean vector PDFs with 2+ detected ink channels (or non-K single ink), trust exact stream channels
    // so RGB preview ICC conversion never injects phantom 4th channels.
    const isOnlyMonochromeK =
      parsedChannels.length === 1 && parsedChannels[0] === 'K';

    if (
      !hasRasterImages &&
      !hasComplexColorObjects &&
      parsedChannels.length > 0 &&
      !isOnlyMonochromeK
    ) {
      return normalizeColorChannels(parsedChannels);
    }

    const pixelChannels = await analyzeImagePixels(previewDataUrl);
    if (pixelChannels && parsedChannels.length > 0) {
      return normalizeColorChannels([...parsedChannels, ...pixelChannels]);
    }
    if (pixelChannels) {
      return pixelChannels;
    }
    if (parsedChannels.length > 0) {
      return normalizeColorChannels(parsedChannels);
    }

    return [...DEFAULT_CMYK_CHANNELS];
  }

  const pixelChannels = await analyzeImagePixels(previewDataUrl);
  return pixelChannels ?? [...DEFAULT_CMYK_CHANNELS];
}
