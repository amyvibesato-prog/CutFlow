import { translate } from '../i18n/translations';
import type { Locale } from '../i18n/types';
import {
  getPrintableArea,
  type GuillotineCutLine,
  type ImpositionForm,
  type ImpositionResult,
  type ImpositionSettings,
  type PlacedFrame,
  type SheetPreset,
} from '../types/cutflow';
import { normalizeColorChannels } from './colorChannels';

interface UniqueCutEntry {
  positionMm: number;
  isPrimary: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function formatMm(val: number): string {
  const r = round1(val);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function collectUniqueCuts(
  cutLines: GuillotineCutLine[],
  orientation: 'horizontal' | 'vertical'
): UniqueCutEntry[] {
  const byPos = new Map<number, boolean>();

  for (const cut of cutLines) {
    if (cut.orientation !== orientation) continue;
    const pos = round1(cut.positionMm);
    const prevPrimary = byPos.get(pos) ?? false;
    byPos.set(pos, prevPrimary || cut.isPrimaryShelfCut);
  }

  return Array.from(byPos.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([positionMm, isPrimary]) => ({ positionMm, isPrimary }));
}

function getJobBreakdownMeta(
  form: ImpositionForm,
  jobId: string
): { trimW: number; trimH: number; orientation: string } {
  const frames: PlacedFrame[] = form.frames.filter((f) => f.jobId === jobId);
  const sample = frames[0];
  const trimW = sample ? round1(sample.trimWidthMm) : 0;
  const trimH = sample ? round1(sample.trimHeightMm) : 0;
  const has0 = frames.some((f) => !f.rotated);
  const has90 = frames.some((f) => f.rotated);
  const orientation = has0 && has90 ? '0° / 90°' : has90 ? '90°' : '0°';
  return { trimW, trimH, orientation };
}

function buildFormSvg(
  form: ImpositionForm,
  preset: SheetPreset,
  locale: Locale
): string {
  const mm = translate(locale, 'common.mm');
  const formLabel = translate(locale, 'common.formNumber', { n: form.formNumber });
  const sheetW = preset.widthMm;
  const sheetH = preset.heightMm;
  const printable = getPrintableArea(preset);
  const padLeft = Math.max(24, sheetW * 0.08);
  const padTop = Math.max(20, sheetH * 0.06);
  const padRight = Math.max(16, sheetW * 0.05);
  const padBottom = Math.max(18, sheetH * 0.05);

  const vbX = -padLeft;
  const vbY = -padTop;
  const vbW = sheetW + padLeft + padRight;
  const vbH = sheetH + padTop + padBottom;

  const scaleRef = Math.max(sheetW, sheetH, 100);
  const edgeFont = Number((scaleRef * 0.022).toFixed(2));
  const strokeMain = Number((scaleRef * 0.0024).toFixed(2));
  const strokeThin = Number((scaleRef * 0.0014).toFixed(2));
  const dashPrimary = `${(scaleRef * 0.012).toFixed(2)} ${(scaleRef * 0.007).toFixed(2)}`;
  const dashAux = `${(scaleRef * 0.007).toFixed(2)} ${(scaleRef * 0.006).toFixed(2)}`;

  const hCuts = collectUniqueCuts(form.cutLines, 'horizontal');
  const vCuts = collectUniqueCuts(form.cutLines, 'vertical');

  const frameElements = form.frames
    .map((frame) => {
      const minSide = Math.min(frame.widthMm, frame.heightMm);
      const numSize = Math.max(3.2, Math.min(8.5, minSide * 0.22));
      const infoSize = Math.max(2.4, Math.min(5.2, minSide * 0.13));
      const cx = frame.xMm + frame.widthMm / 2;
      const cy = frame.yMm + frame.heightMm / 2;
      const shortName =
        frame.fileName.length > 18
          ? `${frame.fileName.slice(0, 15)}…`
          : frame.fileName;
      const dimLabel = `${formatMm(frame.trimWidthMm)}×${formatMm(frame.trimHeightMm)}${
        frame.rotated ? ' 90°' : ''
      }`;

      return `
        <g>
          <rect
            x="${frame.xMm}"
            y="${frame.yMm}"
            width="${frame.widthMm}"
            height="${frame.heightMm}"
            fill="#F8FAFC"
            stroke="#0F172A"
            stroke-width="${strokeThin}"
          />
          <text
            x="${cx}"
            y="${cy - infoSize * 0.95}"
            text-anchor="middle"
            dominant-baseline="central"
            fill="#0F172A"
            font-size="${numSize.toFixed(2)}"
            font-weight="700"
          >#${frame.indexOnForm}</text>
          <text
            x="${cx}"
            y="${cy + infoSize * 0.35}"
            text-anchor="middle"
            dominant-baseline="central"
            fill="#334155"
            font-size="${infoSize.toFixed(2)}"
          >${escapeHtml(shortName)}</text>
          <text
            x="${cx}"
            y="${cy + infoSize * 1.6}"
            text-anchor="middle"
            dominant-baseline="central"
            fill="#475569"
            font-size="${(infoSize * 0.9).toFixed(2)}"
          >${escapeHtml(dimLabel)}</text>
        </g>`;
    })
    .join('');

  const cutLineElements = form.cutLines
    .map((cut) => {
      const x1 = cut.orientation === 'horizontal' ? cut.startMm : cut.positionMm;
      const y1 = cut.orientation === 'horizontal' ? cut.positionMm : cut.startMm;
      const x2 = cut.orientation === 'horizontal' ? cut.endMm : cut.positionMm;
      const y2 = cut.orientation === 'horizontal' ? cut.positionMm : cut.endMm;
      return `<line
        x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"
        stroke="${cut.isPrimaryShelfCut ? '#047857' : '#334155'}"
        stroke-width="${cut.isPrimaryShelfCut ? (strokeMain * 1.05).toFixed(2) : strokeThin}"
        stroke-dasharray="${cut.isPrimaryShelfCut ? dashPrimary : dashAux}"
      />`;
    })
    .join('');

  const hLabels = hCuts
    .map((entry) => {
      const y = entry.positionMm;
      return `
        <g>
          <line x1="-${(padLeft * 0.28).toFixed(2)}" y1="${y}" x2="0" y2="${y}" stroke="${
        entry.isPrimary ? '#047857' : '#64748B'
      }" stroke-width="${strokeThin}" />
          <text
            x="-${(padLeft * 0.34).toFixed(2)}"
            y="${y}"
            text-anchor="end"
            dominant-baseline="central"
            fill="${entry.isPrimary ? '#065F46' : '#334155'}"
            font-size="${edgeFont}"
            font-weight="${entry.isPrimary ? '700' : '500'}"
          >${formatMm(y)}</text>
        </g>`;
    })
    .join('');

  const vLabels = vCuts
    .map((entry) => {
      const x = entry.positionMm;
      return `
        <g>
          <line x1="${x}" y1="-${(padTop * 0.28).toFixed(2)}" x2="${x}" y2="0" stroke="${
        entry.isPrimary ? '#047857' : '#64748B'
      }" stroke-width="${strokeThin}" />
          <text
            x="${x}"
            y="-${(padTop * 0.4).toFixed(2)}"
            text-anchor="middle"
            dominant-baseline="central"
            fill="${entry.isPrimary ? '#065F46' : '#334155'}"
            font-size="${edgeFont}"
            font-weight="${entry.isPrimary ? '700' : '500'}"
          >${formatMm(x)}</text>
        </g>`;
    })
    .join('');

  const fieldCaption = translate(locale, 'cuttingSheet.svgFieldCaption', {
    w: formatMm(printable.widthMm),
    h: formatMm(printable.heightMm),
  });

  return `
    <svg
      viewBox="${vbX} ${vbY} ${vbW} ${vbH}"
      xmlns="http://www.w3.org/2000/svg"
      class="sheet-svg"
      role="img"
      aria-label="${escapeHtml(formLabel)}"
    >
      <rect
        x="0"
        y="0"
        width="${sheetW}"
        height="${sheetH}"
        fill="#FFFFFF"
        stroke="#0F172A"
        stroke-width="${strokeMain}"
      />
      <rect
        x="${preset.margins.left}"
        y="${preset.margins.top}"
        width="${printable.widthMm}"
        height="${printable.heightMm}"
        fill="none"
        stroke="#94A3B8"
        stroke-width="${strokeThin}"
        stroke-dasharray="${dashAux}"
      />
      ${frameElements}
      ${cutLineElements}
      ${hLabels}
      ${vLabels}
      <text
        x="${sheetW / 2}"
        y="${sheetH + padBottom * 0.55}"
        text-anchor="middle"
        dominant-baseline="central"
        fill="#475569"
        font-size="${edgeFont}"
      >${formatMm(sheetW)} × ${formatMm(sheetH)} ${escapeHtml(mm)} (${escapeHtml(
    fieldCaption
  )})</text>
    </svg>
  `;
}

export function buildCuttingSheetHtml(
  result: ImpositionResult,
  preset: SheetPreset,
  settings: ImpositionSettings,
  locale: Locale = 'uk'
): string {
  const printable = getPrintableArea(preset);
  const totalMakeReady = result.totalForms * settings.makereadySheets;
  const totalGrossSheets = result.totalNetSheets + totalMakeReady;
  const generatedAt = new Date().toLocaleString(locale === 'en' ? 'en-US' : 'uk-UA');
  const mm = translate(locale, 'common.mm');
  const pcs = translate(locale, 'common.pcs');
  const sh = translate(locale, 'common.sheets');
  const pl = translate(locale, 'common.platesShort');

  const docTitle = translate(locale, 'cuttingSheet.docTitle');
  const topbar = translate(locale, 'cuttingSheet.topbar');
  const printBtn = translate(locale, 'cuttingSheet.printBtn');
  const generatedLabel = translate(locale, 'cuttingSheet.generatedAt', {
    date: generatedAt,
  });

  const formSections = result.forms
    .map((form, idx) => {
      const formGross = form.copies + settings.makereadySheets;
      const hCuts = collectUniqueCuts(form.cutLines, 'horizontal');
      const vCuts = collectUniqueCuts(form.cutLines, 'vertical');
      const formTitle = translate(locale, 'common.formNumber', { n: form.formNumber });
      const gangBadge = form.isGangRemainder
        ? ` <span class="badge">${escapeHtml(translate(locale, 'panel.gangBadge'))}</span>`
        : '';
      const channelsText = settings.considerColorChannels
        ? `<span class="badge">${form.plateCount} ${escapeHtml(pl)} (${escapeHtml(
            normalizeColorChannels(form.colorChannels).join(' ')
          )})</span>`
        : '';

      const hRows =
        hCuts.length > 0
          ? hCuts
              .map(
                (c, i) => `
                  <tr>
                    <td>${i + 1}</td>
                    <td class="num"><strong>${formatMm(c.positionMm)} ${escapeHtml(mm)}</strong></td>
                    <td>${escapeHtml(
                      translate(
                        locale,
                        c.isPrimary ? 'cuttingSheet.primaryCut' : 'cuttingSheet.auxCut'
                      )
                    )}</td>
                  </tr>`
              )
              .join('')
          : `<tr><td colspan="3" class="muted">${escapeHtml(
              translate(locale, 'cuttingSheet.noHCuts')
            )}</td></tr>`;

      const vRows =
        vCuts.length > 0
          ? vCuts
              .map(
                (c, i) => `
                  <tr>
                    <td>${i + 1}</td>
                    <td class="num"><strong>${formatMm(c.positionMm)} ${escapeHtml(mm)}</strong></td>
                    <td>${escapeHtml(
                      translate(
                        locale,
                        c.isPrimary ? 'cuttingSheet.primaryCut' : 'cuttingSheet.auxCut'
                      )
                    )}</td>
                  </tr>`
              )
              .join('')
          : `<tr><td colspan="3" class="muted">${escapeHtml(
              translate(locale, 'cuttingSheet.noVCuts')
            )}</td></tr>`;

      const jobRows = form.breakdown
        .map((entry) => {
          const meta = getJobBreakdownMeta(form, entry.jobId);
          return `
            <tr>
              <td><strong>${escapeHtml(entry.fileName)}</strong></td>
              <td class="num">${formatMm(meta.trimW)}×${formatMm(meta.trimH)} ${escapeHtml(mm)}</td>
              <td class="num">${escapeHtml(meta.orientation)}</td>
              <td class="num">${entry.slotsOnForm} ${escapeHtml(pcs)}</td>
              <td class="num"><strong>${entry.totalProduced} ${escapeHtml(pcs)}</strong></td>
            </tr>`;
        })
        .join('');

      const formMetaHtml = translate(locale, 'cuttingSheet.formMeta', {
        copies: form.copies,
        mr: settings.makereadySheets,
        gross: formGross,
        frames: form.frames.length,
        util: form.utilizationPercent.toFixed(1),
      });

      return `
        <section class="form-section ${idx < result.forms.length - 1 ? 'page-break' : ''}">
          <div class="form-header">
            <div class="form-title-wrap">
              <h2>${escapeHtml(formTitle)}${gangBadge} ${channelsText}</h2>
              <div class="form-meta">${formMetaHtml}</div>
            </div>
          </div>

          <div class="form-grid">
            <div class="svg-box">
              ${buildFormSvg(form, preset, locale)}
            </div>

            <div class="tables-col">
              <div class="cuts-grid">
                <div class="card">
                  <h3>${escapeHtml(translate(locale, 'cuttingSheet.hCutsTitle'))}</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th class="num">${escapeHtml(
                          translate(locale, 'cuttingSheet.posYCol')
                        )}</th>
                        <th>${escapeHtml(translate(locale, 'cuttingSheet.typeCol'))}</th>
                      </tr>
                    </thead>
                    <tbody>${hRows}</tbody>
                  </table>
                </div>

                <div class="card">
                  <h3>${escapeHtml(translate(locale, 'cuttingSheet.vCutsTitle'))}</h3>
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th class="num">${escapeHtml(
                          translate(locale, 'cuttingSheet.posXCol')
                        )}</th>
                        <th>${escapeHtml(translate(locale, 'cuttingSheet.typeCol'))}</th>
                      </tr>
                    </thead>
                    <tbody>${vRows}</tbody>
                  </table>
                </div>
              </div>

              <div class="card">
                <h3>${escapeHtml(translate(locale, 'cuttingSheet.breakdownTitle'))}</h3>
                <table>
                  <thead>
                    <tr>
                      <th>${escapeHtml(translate(locale, 'cuttingSheet.colJob'))}</th>
                      <th class="num">${escapeHtml(
                        translate(locale, 'cuttingSheet.colFormat')
                      )}</th>
                      <th class="num">${escapeHtml(
                        translate(locale, 'cuttingSheet.colOrientation')
                      )}</th>
                      <th class="num">${escapeHtml(
                        translate(locale, 'cuttingSheet.colPerSheet')
                      )}</th>
                      <th class="num">${escapeHtml(
                        translate(locale, 'cuttingSheet.colTotal')
                      )}</th>
                    </tr>
                  </thead>
                  <tbody>${jobRows}</tbody>
                </table>
              </div>
            </div>
          </div>
        </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0F172A;
      background: #F1F5F9;
      font-size: 12px;
      line-height: 1.4;
    }
    .no-print {
      max-width: 1120px;
      margin: 0 auto 14px auto;
      padding: 10px 14px;
      background: #0F172A;
      color: #F8FAFC;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .no-print button {
      border: 0;
      border-radius: 6px;
      padding: 7px 14px;
      background: #3B82F6;
      color: #FFFFFF;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .no-print button:hover { background: #2563EB; }
    .doc-container {
      max-width: 1120px;
      margin: 0 auto;
    }
    .doc-header {
      background: #FFFFFF;
      border: 1px solid #CBD5E1;
      border-radius: 8px;
      padding: 14px 18px;
      margin-bottom: 16px;
    }
    .doc-header-top {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      border-bottom: 1px solid #E2E8F0;
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .doc-header h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
    }
    .timestamp {
      color: #475569;
      font-size: 11.5px;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 10px;
    }
    .kpi-item {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 6px;
      padding: 8px 10px;
    }
    .kpi-label {
      font-size: 10.5px;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .kpi-val {
      margin-top: 2px;
      font-size: 13px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .form-section {
      background: #FFFFFF;
      border: 1px solid #CBD5E1;
      border-radius: 8px;
      padding: 14px 16px;
      margin-bottom: 16px;
      page-break-inside: avoid;
    }
    .form-header {
      border-bottom: 1px solid #E2E8F0;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .form-title-wrap h2 {
      margin: 0 0 4px 0;
      font-size: 15px;
      font-weight: 700;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .badge {
      display: inline-block;
      padding: 1px 6px;
      border: 1px solid #94A3B8;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      background: #F1F5F9;
      color: #0F172A;
    }
    .form-meta {
      color: #334155;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .form-grid {
      display: grid;
      grid-template-columns: minmax(260px, 38%) 1fr;
      gap: 14px;
      align-items: start;
    }
    .svg-box {
      border: 1px solid #E2E8F0;
      border-radius: 6px;
      padding: 8px;
      background: #FFFFFF;
    }
    .sheet-svg {
      display: block;
      width: 100%;
      height: auto;
      max-height: 460px;
    }
    .tables-col {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cuts-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .card {
      border: 1px solid #CBD5E1;
      border-radius: 6px;
      overflow: hidden;
    }
    .card h3 {
      margin: 0;
      padding: 6px 10px;
      font-size: 11.5px;
      font-weight: 700;
      background: #F8FAFC;
      border-bottom: 1px solid #CBD5E1;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
    }
    th, td {
      padding: 5px 8px;
      border-bottom: 1px solid #E2E8F0;
      text-align: left;
    }
    tr:last-child td { border-bottom: 0; }
    th {
      font-size: 10.5px;
      color: #475569;
      font-weight: 600;
      background: #FFFFFF;
    }
    .num { text-align: right; white-space: nowrap; }
    .muted { color: #64748B; text-align: center; }

    @media (max-width: 820px) {
      .form-grid, .cuts-grid { grid-template-columns: 1fr; }
    }
    @media print {
      body {
        padding: 0;
        background: #FFFFFF;
      }
      .no-print { display: none !important; }
      .doc-header, .form-section {
        border-color: #94A3B8;
        box-shadow: none;
      }
      .page-break {
        page-break-after: always;
      }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <div><strong>${escapeHtml(topbar)}</strong></div>
    <button type="button" onclick="window.print()">${escapeHtml(printBtn)}</button>
  </div>

  <div class="doc-container">
    <header class="doc-header">
      <div class="doc-header-top">
        <h1>${escapeHtml(docTitle)}</h1>
        <span class="timestamp">${escapeHtml(generatedLabel)}</span>
      </div>
      <div class="kpi-grid">
        <div class="kpi-item">
          <div class="kpi-label">${escapeHtml(
            translate(locale, 'cuttingSheet.sheetFormat')
          )}</div>
          <div class="kpi-val">${escapeHtml(preset.name)} (${formatMm(
    preset.widthMm
  )} × ${formatMm(preset.heightMm)} ${escapeHtml(mm)})</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">${escapeHtml(
            translate(locale, 'cuttingSheet.printableArea')
          )}</div>
          <div class="kpi-val">${formatMm(printable.widthMm)} × ${formatMm(
    printable.heightMm
  )} ${escapeHtml(mm)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">${escapeHtml(
            translate(locale, 'cuttingSheet.gutterForms')
          )}</div>
          <div class="kpi-val">${formatMm(settings.gutterMm)} ${escapeHtml(mm)} · ${
    result.totalForms
  } ${escapeHtml(pcs)}${
    settings.considerColorChannels ? ` (${result.totalPlates} ${escapeHtml(pl)})` : ''
  }</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">${escapeHtml(
            translate(locale, 'cuttingSheet.totalPaper')
          )}</div>
          <div class="kpi-val">${totalGrossSheets} ${escapeHtml(sh)} (${
    result.totalNetSheets
  } + ${totalMakeReady})</div>
        </div>
      </div>
    </header>

    ${formSections}
  </div>
</body>
</html>`;
}

export function openOrDownloadCuttingSheet(
  result: ImpositionResult,
  preset: SheetPreset,
  settings: ImpositionSettings,
  locale: Locale = 'uk'
): { mode: 'tab' | 'download' } {
  const html = buildCuttingSheetHtml(result, preset, settings, locale);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const fileName = `CutFlow_TechCard_${dateStr}.html`;

  let openedWin: Window | null = null;
  try {
    openedWin = window.open(url, '_blank');
  } catch {
    openedWin = null;
  }

  if (openedWin) {
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { mode: 'tab' };
  }

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { mode: 'download' };
}
