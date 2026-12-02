// ============================================================
// 1:1 打印稿：SVG 根尺寸直接用 mm，viewBox 数值与 mm 一一对应
// （width="100mm" viewBox="0 0 100 86" => 1 用户单位 = 1mm）
// 元素坐标全部来自设计稿 mm 坐标，保证打印稿与实物同尺寸、误差 < 0.5mm
// ============================================================
import type { DesignElement, DesignDoc } from '../types';
import { fontFamilyOf } from '../types';
import { measureTextWidth } from './raster';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 图形元素的 SVG path d（局部坐标，中心 0,0），与 canvas traceElementPath 同形 */
export function shapePathD(el: DesignElement): string {
  const w = el.w;
  const h = el.h;
  const hw = w / 2;
  const hh = h / 2;
  switch (el.shape) {
    case 'rect':
      return `M ${-hw} ${-hh} L ${hw} ${-hh} L ${hw} ${hh} L ${-hw} ${hh} Z`;
    case 'roundRect': {
      const r = Math.min(w, h) * 0.22;
      return `M ${-hw + r} ${-hh} L ${hw - r} ${-hh} A ${r} ${r} 0 0 1 ${hw} ${-hh + r} L ${hw} ${hh - r} A ${r} ${r} 0 0 1 ${hw - r} ${hh} L ${-hw + r} ${hh} A ${r} ${r} 0 0 1 ${-hw} ${hh - r} L ${-hw} ${-hh + r} A ${r} ${r} 0 0 1 ${-hw + r} ${-hh} Z`;
    }
    case 'circle':
      return `M ${-hw} 0 A ${hw} ${hh} 0 1 0 ${hw} 0 A ${hw} ${hh} 0 1 0 ${-hw} 0 Z`;
    case 'diamond':
      return `M 0 ${-hh} L ${hw} 0 L 0 ${hh} L ${-hw} 0 Z`;
    case 'star': {
      const spikes = 5;
      const outer = Math.min(hw, hh);
      const inner = outer * 0.42;
      let d = '';
      for (let i = 0; i < spikes * 2; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = -Math.PI / 2 + (i * Math.PI) / spikes;
        const px = Math.cos(a) * r * (hw / outer);
        const py = Math.sin(a) * r * (hh / outer);
        d += `${i === 0 ? 'M' : 'L'} ${px.toFixed(3)} ${py.toFixed(3)} `;
      }
      return d + 'Z';
    }
    case 'heart':
      return `M 0 ${hh * 0.9} C ${-hw * 1.15} ${hh * 0.15}, ${-hw * 0.9} ${-hh * 0.95}, 0 ${-hh * 0.35} C ${hw * 0.9} ${-hh * 0.95}, ${hw * 1.15} ${hh * 0.15}, 0 ${hh * 0.9} Z`;
    case 'line':
      return `M ${-hw} 0 L ${hw} 0`;
    default:
      return `M ${-hw} ${-hh} L ${hw} ${-hh} L ${hw} ${hh} L ${-hw} ${hh} Z`;
  }
}

const FOIL_FILL: Record<string, string> = {
  gold: 'url(#foil-gold)',
  silver: 'url(#foil-silver)',
  holo: 'url(#foil-holo)',
  none: '#4b3a28',
};

function elementSvg(el: DesignElement): string {
  const transform = `translate(${el.x.toFixed(3)} ${el.y.toFixed(3)}) rotate(${el.rotation.toFixed(2)})`;
  if (el.type === 'text') {
    const fs = el.fontSize ?? 8;
    const measuredW = measureTextWidth(el.text ?? '', el);
    const fill = FOIL_FILL[el.foil] ?? FOIL_FILL.gold;
    const weight = el.bold ? '700' : '400';
    const style = `${el.italic ? 'font-style:italic;' : ''}font-family:${fontFamilyOf(el.font)};`;
    // textLength 锁定成品字宽（mm），避免打印端字体替换导致尺寸偏差 >0.5mm
    return `<text transform="${transform}" x="0" y="0" text-anchor="middle" dominant-baseline="central"
      font-size="${fs.toFixed(3)}" font-weight="${weight}" style="${style}"
      textLength="${measuredW.toFixed(3)}" lengthAdjust="spacingAndGlyphs"
      fill="${fill}" data-element="${esc(el.id)}" data-foil="${el.foil}" data-depth="${el.depth.toFixed(2)}">${esc(el.text ?? '')}</text>`;
  }
  const d = shapePathD(el);
  const fill = FOIL_FILL[el.foil] ?? FOIL_FILL.gold;
  if (el.shape === 'line') {
    return `<path d="${d}" transform="${transform}" fill="none" stroke="${fill}" stroke-width="${(el.lineWidth ?? 0.8).toFixed(2)}" stroke-linecap="round" data-element="${esc(el.id)}" data-foil="${el.foil}" data-depth="${el.depth.toFixed(2)}"/>`;
  }
  const stroke = el.foil === 'none' ? 'rgba(255,240,220,0.5)' : 'rgba(255,255,255,0.55)';
  return `<path d="${d}" transform="${transform}" fill="${fill}" stroke="${stroke}" stroke-width="0.25" data-element="${esc(el.id)}" data-foil="${el.foil}" data-depth="${el.depth.toFixed(2)}"/>`;
}

/** 生成 1:1 打印定位稿 SVG 字符串 */
export function buildProofSvg(doc: DesignDoc, meta?: { orderId?: string; customer?: string; styleName?: string }): string {
  const W = doc.faceWidth;
  const H = doc.faceHeight;
  const crosses: string[] = [];
  const c = 4; // 对位十字距角 mm
  const cross = (x: number, y: number, sx: number, sy: number) =>
    `<g stroke="#c0392b" stroke-width="0.25" fill="none">
       <line x1="${x - 2.2 * sx}" y1="${y}" x2="${x + 2.2 * sx}" y2="${y}"/>
       <line x1="${x}" y1="${y - 2.2 * sy}" x2="${x}" y2="${y + 2.2 * sy}"/>
       <circle cx="${x}" cy="${y}" r="0.7"/>
     </g>`;
  // 四角对位标记（位于设计区内侧）
  crosses.push(cross(c, c, 1, 1));
  crosses.push(cross(W - c, c, -1, 1));
  crosses.push(cross(c, H - c, 1, -1));
  crosses.push(cross(W - c, H - c, -1, -1));

  const label = `${meta?.orderId ?? ''} ${meta?.customer ?? ''} ${meta?.styleName ?? ''} · 1:1 实际尺寸 · ${W}×${H}mm`.trim();

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" data-unit="mm" data-face="${W}x${H}">
  <defs>
    <linearGradient id="foil-gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8a5a17"/><stop offset="0.18" stop-color="#f6dd8a"/>
      <stop offset="0.38" stop-color="#c9922f"/><stop offset="0.55" stop-color="#fff3c4"/>
      <stop offset="0.72" stop-color="#d9a441"/><stop offset="1" stop-color="#7c4f12"/>
    </linearGradient>
    <linearGradient id="foil-silver" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6b7280"/><stop offset="0.2" stop-color="#f4f6fa"/>
      <stop offset="0.42" stop-color="#aab2c0"/><stop offset="0.58" stop-color="#ffffff"/>
      <stop offset="0.78" stop-color="#c3cad6"/><stop offset="1" stop-color="#5d6470"/>
    </linearGradient>
    <linearGradient id="foil-holo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ff8fb8"/><stop offset="0.2" stop-color="#ffe27a"/>
      <stop offset="0.4" stop-color="#8ff0c8"/><stop offset="0.6" stop-color="#8ec5ff"/>
      <stop offset="0.8" stop-color="#c79bff"/><stop offset="1" stop-color="#ff8fb8"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
  <rect x="0.4" y="0.4" width="${W - 0.8}" height="${H - 0.8}" fill="none" stroke="#c0392b" stroke-width="0.2" stroke-dasharray="2.5,1.2"/>
  ${crosses.join('\n  ')}
  <g id="design">
  ${doc.elements.map(elementSvg).join('\n  ')}
  </g>
  <text x="${W / 2}" y="${H - 2.2}" text-anchor="middle" font-size="2.6" fill="#c0392b" font-family="Arial, sans-serif">${esc(label)}</text>
</svg>`;
}

/** 100mm 校准尺 SVG（打印后用直尺核对，误差应 < 0.5mm） */
export function buildCalibrationRulerSvg(): string {
  const W = 120;
  const H = 26;
  const ticks: string[] = [];
  for (let mm = 0; mm <= 100; mm++) {
    const x = 10 + mm;
    const major = mm % 10 === 0;
    const mid = mm % 5 === 0;
    const len = major ? 8 : mid ? 5 : 3;
    ticks.push(`<line x1="${x}" y1="4" x2="${x}" y2="${4 + len}" stroke="#222" stroke-width="${major ? 0.4 : 0.2}"/>`);
    if (major && mm > 0 && mm < 100) ticks.push(`<text x="${x}" y="20" text-anchor="middle" font-size="3.4" font-family="Arial">${mm}</text>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">
  <rect x="0" y="0" width="${W}" height="${H}" fill="#fff" stroke="#999" stroke-width="0.2"/>
  ${ticks.join('\n  ')}
  <text x="110" y="12" font-size="3.2" font-family="Arial" fill="#444">单位 mm</text>
  <text x="110" y="17" font-size="2.6" font-family="Arial" fill="#888">打印选 100% 实际大小</text>
</svg>`;
}

export function downloadTextFile(filename: string, content: string, mime = 'image/svg+xml;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 把 SVG 字符串渲染到离屏 canvas 并导出 PNG（指定 DPI 换算 ppm） */
export async function exportProofPng(doc: DesignDoc, dpi = 300): Promise<void> {
  const svg = buildProofSvg(doc);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG 渲染失败'));
      img.src = url;
    });
    const ppm = dpi / 25.4;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(doc.faceWidth * ppm);
    canvas.height = Math.round(doc.faceHeight * ppm);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((b) => {
      if (!b) return;
      const purl = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = purl;
      a.download = `${doc.styleId}-print-${dpi}dpi.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(purl), 4000);
    }, 'image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
