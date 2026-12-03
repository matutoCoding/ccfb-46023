/**
 * 1:1 打印稿导出 —— 精度核心。
 * 坐标链路全部为毫米：
 *  - SVG：viewBox 与 width/height 都用 mm，1 用户单位 = 1mm（矢量理论误差 0）
 *  - PNG：600 DPI（1px = 0.0423mm），栅格量化误差 ≤ 0.043mm
 *  - 稿面内置 100mm 校准尺，打印后可用直尺核对打印缩放（浏览器默认“适应页面”会缩放，必须选 100%）
 */
import type { DesignDoc, Order, Leather, StyleDef } from '../core/types';
import { PRINT_PX_PER_MM, formatDateCN } from '../core/units';
import { patternToSvgInner, getPattern } from '../design/patterns';
import { renderDesignComposite } from '../design/composer';

export interface PrintSheetInfo {
  order: Order;
  leather: Leather;
  style: StyleDef;
}

export interface SheetLayout {
  sheetW: number;
  sheetH: number;
  panelX: number;
  panelY: number;
  rulerX: number;
  rulerY: number;
  rulerW: number;
  rulerH: number;
}

const MARGIN = 16;
const HEADER_H = 27;
const RULER_H = 15;
const RULER_W = 100;

export function computeLayout(design: DesignDoc): SheetLayout {
  const panelW = design.panelW;
  const panelH = design.panelH;
  const sheetW = Math.max(panelW + MARGIN * 2, RULER_W + MARGIN * 2 + 40, 210);
  const sheetH = MARGIN + HEADER_H + 6 + panelH + 12 + RULER_H + MARGIN;
  const panelX = (sheetW - panelW) / 2;
  const panelY = MARGIN + HEADER_H + 6;
  const rulerX = panelX;
  const rulerY = panelY + panelH + 12;
  return { sheetW, sheetH, panelX, panelY, rulerX, rulerY, rulerW: RULER_W, rulerH: RULER_H };
}

const RULER_NOTE = '100mm 校准尺：打印选「实际大小/100%」，勿勾适应页面；打印后用直尺核对，误差应 < 0.5mm';

const CRAFT_COLOR: Record<string, string> = {
  gold: '#A87F1E',
  silver: '#8B93A3',
  holographic: '#7A5CFF',
  emboss: '#5E4A33'
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function svgTextLines(el: DesignDoc['elements'][number]): string {
  if (el.kind !== 'text' || !el.text || !el.font) return '';
  const font = el.font;
  const fontSize = el.fontSizeMm ?? el.h;
  const lh = fontSize * (el.lineHeight ?? 1.25);
  const lines = el.text.split('\n');
  const startY = -((lines.length - 1) * lh) / 2;
  const ls = el.letterSpacingMm ?? 0;
  const color = CRAFT_COLOR[el.craft] ?? '#222';
  return lines
    .map((line, i) => {
      const y = startY + i * lh;
      return `<text x="0" y="${y.toFixed(2)}" text-anchor="middle" dominant-baseline="central" ` +
        `font-family="${esc(font.family)}" font-size="${fontSize.toFixed(2)}" font-weight="${font.weight}" ` +
        `font-style="${font.italic ? 'italic' : 'normal'}" letter-spacing="${ls.toFixed(2)}" fill="${color}" opacity="${el.opacity ?? 1}">${esc(line)}</text>`;
    })
    .join('');
}

/** 生成完整 1:1 打印稿 SVG 字符串（mm 单位） */
export function buildPrintSVG(design: DesignDoc, info: PrintSheetInfo): string {
  const L = computeLayout(design);
  const { order, leather, style } = info;
  const d = style.decoration;

  const rulerTicks: string[] = [];
  for (let mm = 0; mm <= RULER_W; mm++) {
    const x = L.rulerX + mm;
    const major = mm % 10 === 0;
    const mid = mm % 5 === 0;
    const len = major ? 6 : mid ? 4 : 2.4;
    rulerTicks.push(`<line x1="${x}" y1="${L.rulerY}" x2="${x}" y2="${L.rulerY + len}" stroke="#1a1a1a" stroke-width="${major ? 0.35 : 0.18}"/>`);
    if (major && mm % 20 === 0) {
      rulerTicks.push(`<text x="${x}" y="${L.rulerY + 12.5}" text-anchor="middle" font-size="3.4" font-family="Arial,sans-serif" fill="#1a1a1a">${mm}</text>`);
    }
  }

  const elementsSvg = design.elements
    .map((el) => {
      const t = `translate(${(L.panelX + el.x).toFixed(2)} ${(L.panelY + el.y).toFixed(2)}) rotate(${el.rotation})`;
      if (el.kind === 'text') {
        return `<g transform="${t}">${svgTextLines(el)}</g>`;
      }
      if (el.kind === 'pattern' && el.patternId) {
        const inner = patternToSvgInner(getPattern(el.patternId));
        const color = CRAFT_COLOR[el.craft] ?? '#222';
        return `<g transform="${t}" color="${color}" opacity="${el.opacity ?? 1}">` +
          `<g transform="translate(${(-el.w / 2).toFixed(2)} ${(-el.h / 2).toFixed(2)}) scale(${(el.w / 100).toFixed(5)} ${(el.h / 100).toFixed(5)})">${inner}</g></g>`;
      }
      return '';
    })
    .join('\n  ');

  const foldLine =
    d.foldEdge && d.foldEdge !== 'none'
      ? (() => {
          const r = d.radiusMm;
          const x1 = L.panelX + (d.foldEdge === 'right' ? design.panelW - 1.5 : d.foldEdge === 'left' ? 1.5 : 0);
          const y1 = L.panelY + (d.foldEdge === 'top' ? 1.5 : d.foldEdge === 'bottom' ? design.panelH - 1.5 : r + 2);
          const x2 = L.panelX + (d.foldEdge === 'right' ? design.panelW - 1.5 : d.foldEdge === 'left' ? 1.5 : design.panelW - r - 2);
          const y2 = L.panelY + (d.foldEdge === 'top' ? 1.5 : d.foldEdge === 'bottom' ? design.panelH - 1.5 : design.panelH - r - 2);
          return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#c0392b" stroke-width="0.4" stroke-dasharray="3 2"/>
<text x="${(x1 + x2) / 2 + (d.foldEdge === 'right' ? -2 : d.foldEdge === 'left' ? 2 : 0)}" y="${(y1 + y2) / 2}" font-size="3.2" fill="#c0392b" text-anchor="middle" transform="rotate(${d.foldEdge === 'right' || d.foldEdge === 'left' ? -90 : 0} ${(x1 + x2) / 2} ${(y1 + y2) / 2})">对折线</text>`;
        })()
      : '';

  const foilKinds = Array.from(new Set(design.elements.map((e) => e.craft)));
  const legend = foilKinds.map((k) => `${{ gold: '金箔', silver: '银箔', holographic: '镭射箔', emboss: '纯压纹' }[k]}`).join(' / ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${L.sheetW}mm" height="${L.sheetH}mm" viewBox="0 0 ${L.sheetW} ${L.sheetH}">
  <rect x="0" y="0" width="${L.sheetW}" height="${L.sheetH}" fill="#ffffff"/>
  <!-- 标题栏（三行，避免长文本重叠） -->
  <text x="${MARGIN}" y="${MARGIN + 7.5}" font-size="6.5" font-weight="700" font-family="'Microsoft YaHei',Arial,sans-serif" fill="#1c1712">皮具烫金压纹 · 1:1 定位打印稿</text>
  <text x="${L.sheetW - MARGIN}" y="${MARGIN + 7.5}" font-size="3.4" text-anchor="end" font-family="Arial,sans-serif" fill="#5a5048">面板 ${design.panelW}×${design.panelH}mm · 单位 mm · 600dpi</text>
  <text x="${MARGIN}" y="${MARGIN + 14.5}" font-size="3.6" font-family="'Microsoft YaHei',Arial,sans-serif" fill="#3a3026">
    ${esc(order.code)} · ${esc(order.customer)} · ${esc(style.name)}
  </text>
  <text x="${MARGIN}" y="${MARGIN + 21}" font-size="3.3" font-family="'Microsoft YaHei',Arial,sans-serif" fill="#8a6d3b">
    ${esc(leather.name)} · 交期 ${esc(formatDateCN(order.dueDate))} · 工艺：${esc(legend)}
  </text>

  <!-- 装饰面板外框（裁片/定位边界） -->
  <rect x="${L.panelX}" y="${L.panelY}" width="${design.panelW}" height="${design.panelH}" rx="${d.radiusMm}" ry="${d.radiusMm}"
        fill="none" stroke="#2b2620" stroke-width="0.5"/>
  <!-- 四角定位十字 -->
  ${[
    [L.panelX, L.panelY], [L.panelX + design.panelW, L.panelY],
    [L.panelX, L.panelY + design.panelH], [L.panelX + design.panelW, L.panelY + design.panelH]
  ]
    .map(([cx, cy]) => `<g stroke="#2b2620" stroke-width="0.35"><line x1="${cx - 4}" y1="${cy}" x2="${cx - 1.6}" y2="${cy}"/><line x1="${cx + 1.6}" y1="${cy}" x2="${cx + 4}" y2="${cy}"/><line x1="${cx}" y1="${cy - 4}" x2="${cx}" y2="${cy - 1.6}"/><line x1="${cx}" y1="${cy + 1.6}" x2="${cx}" y2="${cy + 4}"/></g>`)
    .join('\n  ')}
  ${foldLine}

  <!-- 设计元素（mm 精确坐标） -->
  ${elementsSvg}

  <!-- 100mm 校准尺 -->
  <text x="${MARGIN}" y="${L.rulerY - 2.4}" font-size="3.2" font-family="'Microsoft YaHei',Arial,sans-serif" fill="#1a1a1a">${esc(RULER_NOTE)}</text>
  <line x1="${L.rulerX}" y1="${L.rulerY}" x2="${L.rulerX + RULER_W}" y2="${L.rulerY}" stroke="#1a1a1a" stroke-width="0.4"/>
  ${rulerTicks.join('\n  ')}
</svg>`;
}

/** 渲染打印稿 PNG（默认 600 DPI；可传低 ppm 用于屏幕预览） */
export function renderPrintSheetPNG(
  design: DesignDoc,
  info: PrintSheetInfo,
  mode: 'color' | 'die' = 'color',
  ppm: number = PRINT_PX_PER_MM
): HTMLCanvasElement {
  const L = computeLayout(design);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(L.sheetW * ppm);
  canvas.height = Math.round(L.sheetH * ppm);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ppm, ppm); // 此后全部用 mm 绘制

  // 白纸
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, L.sheetW, L.sheetH);

  const { order, leather, style } = info;
  const d = style.decoration;

  // 标题（三行布局）
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#1c1712';
  ctx.font = `700 6.5px "Microsoft YaHei",Arial,sans-serif`;
  ctx.fillText('皮具烫金压纹 · 1:1 定位打印稿', MARGIN, MARGIN + 7.5);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5a5048';
  ctx.font = `400 3.4px Arial,sans-serif`;
  ctx.fillText(`面板 ${design.panelW}×${design.panelH}mm · 单位 mm · 600dpi`, L.sheetW - MARGIN, MARGIN + 7.5);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#3a3026';
  ctx.font = `400 3.6px "Microsoft YaHei",Arial,sans-serif`;
  ctx.fillText(`${order.code} · ${order.customer} · ${style.name}`, MARGIN, MARGIN + 14.5);
  const legend = Array.from(new Set(design.elements.map((e) => ({ gold: '金箔', silver: '银箔', holographic: '镭射箔', emboss: '纯压纹' }[e.craft])))).join(' / ');
  ctx.fillStyle = '#8a6d3b';
  ctx.font = `400 3.3px "Microsoft YaHei",Arial,sans-serif`;
  ctx.fillText(`${leather.name} · 交期 ${formatDateCN(order.dueDate)} · 工艺：${legend}${mode === 'die' ? ' · 字模黑白稿' : ''}`, MARGIN, MARGIN + 21);

  // 面板框
  ctx.strokeStyle = '#2b2620';
  ctx.lineWidth = 0.5;
  roundRectPath(ctx, L.panelX, L.panelY, design.panelW, design.panelH, d.radiusMm);
  ctx.stroke();

  // 四角十字
  ctx.lineWidth = 0.35;
  for (const [cx, cy] of [[L.panelX, L.panelY], [L.panelX + design.panelW, L.panelY], [L.panelX, L.panelY + design.panelH], [L.panelX + design.panelW, L.panelY + design.panelH]]) {
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy); ctx.lineTo(cx - 1.6, cy);
    ctx.moveTo(cx + 1.6, cy); ctx.lineTo(cx + 4, cy);
    ctx.moveTo(cx, cy - 4); ctx.lineTo(cx, cy - 1.6);
    ctx.moveTo(cx, cy + 1.6); ctx.lineTo(cx, cy + 4);
    ctx.stroke();
  }

  // 对折线
  if (d.foldEdge && d.foldEdge !== 'none') {
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = 0.4;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    if (d.foldEdge === 'right') { ctx.moveTo(L.panelX + design.panelW - 1.5, L.panelY + d.radiusMm + 2); ctx.lineTo(L.panelX + design.panelW - 1.5, L.panelY + design.panelH - d.radiusMm - 2); }
    if (d.foldEdge === 'left') { ctx.moveTo(L.panelX + 1.5, L.panelY + d.radiusMm + 2); ctx.lineTo(L.panelX + 1.5, L.panelY + design.panelH - d.radiusMm - 2); }
    if (d.foldEdge === 'top') { ctx.moveTo(L.panelX + d.radiusMm + 2, L.panelY + 1.5); ctx.lineTo(L.panelX + design.panelW - d.radiusMm - 2, L.panelY + 1.5); }
    if (d.foldEdge === 'bottom') { ctx.moveTo(L.panelX + d.radiusMm + 2, L.panelY + design.panelH - 1.5); ctx.lineTo(L.panelX + design.panelW - d.radiusMm - 2, L.panelY + design.panelH - 1.5); }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 设计 artwork：离屏按 600dpi 渲染面板，再 1:1 贴入
  const art = document.createElement('canvas');
  renderDesignComposite(art, design, ppm, { bg: mode === 'die' ? 'white' : 'transparent', mode });
  ctx.drawImage(art, L.panelX, L.panelY, design.panelW, design.panelH);

  // 校准尺
  ctx.fillStyle = '#1a1a1a';
  ctx.font = `400 3.2px "Microsoft YaHei",Arial,sans-serif`;
  ctx.fillText(RULER_NOTE + (mode === 'die' ? '（字模稿）' : ''), MARGIN, L.rulerY - 2.4);
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 0.4;
  ctx.beginPath(); ctx.moveTo(L.rulerX, L.rulerY); ctx.lineTo(L.rulerX + RULER_W, L.rulerY); ctx.stroke();
  for (let mm = 0; mm <= RULER_W; mm++) {
    const x = L.rulerX + mm;
    const major = mm % 10 === 0, mid = mm % 5 === 0;
    const len = major ? 6 : mid ? 4 : 2.4;
    ctx.lineWidth = major ? 0.35 : 0.18;
    ctx.beginPath(); ctx.moveTo(x, L.rulerY); ctx.lineTo(x, L.rulerY + len); ctx.stroke();
    if (major && mm % 20 === 0) {
      ctx.font = `400 3.4px Arial,sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(String(mm), x, L.rulerY + 12.5);
      ctx.textAlign = 'left';
    }
  }

  return canvas;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/* ---------------- 下载工具 ---------------- */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadSVG(svg: string, filename: string): void {
  downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
}

export function downloadCanvasPNG(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, filename);
  }, 'image/png');
}

export function openSVGInTab(svg: string): void {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
