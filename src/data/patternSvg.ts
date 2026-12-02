// ============================================================
// 版型展开图 SVG 生成（mm 坐标系，屏幕按容器缩放）
// 裁片轮廓 / 缝线 / 折痕 / 卡位线 / 尺寸标注 / 图例 / 顺纹箭头
// ============================================================
import type { PatternPiece, Polyline, Style } from '../types';
import { pieceBBox } from './styles';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function outlinePath(p: PatternPiece, ox: number, oy: number): string {
  return p.outline.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${(x + ox).toFixed(2)} ${(y + oy).toFixed(2)}`).join(' ') + ' Z';
}

function polyPath(pl: Polyline, ox: number, oy: number): string {
  return pl.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${(x + ox).toFixed(2)} ${(y + oy).toFixed(2)}`).join(' ') + (pl.closed ? ' Z' : '');
}

const KIND_STYLE: Record<string, { stroke: string; dash: string; w: number; label: string }> = {
  stitch: { stroke: '#9a7b3f', dash: '2.4,1.7', w: 0.55, label: '缝线' },
  fold: { stroke: '#b3402f', dash: '7,2.6', w: 0.7, label: '折痕' },
  slot: { stroke: '#3f6d8e', dash: '1.8,1.3', w: 0.55, label: '卡位袋口' },
  edge: { stroke: '#5c4d3c', dash: '', w: 0.5, label: '边' },
};

function dimH(x1: number, x2: number, y: number, label: string): string {
  const arrow = (x: number, dir: number) => `<path d="M ${x} ${y} l ${dir * 3.2} -1.6 M ${x} ${y} l ${dir * 3.2} 1.6" stroke="#6b5b45" stroke-width="0.4" fill="none"/>`;
  return `
  <line x1="${x1}" y1="${y - 5}" x2="${x1}" y2="${y + 2}" stroke="#b3a488" stroke-width="0.3"/>
  <line x1="${x2}" y1="${y - 5}" x2="${x2}" y2="${y + 2}" stroke="#b3a488" stroke-width="0.3"/>
  <line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#6b5b45" stroke-width="0.4"/>
  ${arrow(x1, 1)}${arrow(x2, -1)}
  <text x="${(x1 + x2) / 2}" y="${y - 2.2}" text-anchor="middle" font-size="4.6" fill="#6b5b45" font-family="Arial, sans-serif">${esc(label)}</text>`;
}

function dimV(y1: number, y2: number, x: number, label: string): string {
  const arrow = (y: number, dir: number) => `<path d="M ${x} ${y} l -1.6 ${dir * 3.2} M ${x} ${y} l 1.6 ${dir * 3.2}" stroke="#6b5b45" stroke-width="0.4" fill="none"/>`;
  return `
  <line x1="${x - 5}" y1="${y1}" x2="${x + 2}" y2="${y1}" stroke="#b3a488" stroke-width="0.3"/>
  <line x1="${x - 5}" y1="${y2}" x2="${x + 2}" y2="${y2}" stroke="#b3a488" stroke-width="0.3"/>
  <line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#6b5b45" stroke-width="0.4"/>
  ${arrow(y1, 1)}${arrow(y2, -1)}
  <text x="${x - 3}" y="${(y1 + y2) / 2}" text-anchor="middle" font-size="4.6" fill="#6b5b45" font-family="Arial, sans-serif" transform="rotate(-90 ${x - 3} ${(y1 + y2) / 2})">${esc(label)}</text>`;
}

export function buildPatternSheetSvg(style: Style, activeId?: string): string {
  const OX = 70;
  let cursorY = 46;
  const piecesSvg: string[] = [];
  let maxW = 0;

  // 图例
  const legend = `
  <g font-size="4.4" font-family="Arial, 'Microsoft YaHei', sans-serif" fill="#5c4d3c">
    <line x1="70" y1="14" x2="104" y2="14" stroke="#9a7b3f" stroke-width="0.7" stroke-dasharray="2.4,1.7"/>
    <text x="108" y="15.6">缝线（针距 3~4mm）</text>
    <line x1="232" y1="14" x2="266" y2="14" stroke="#b3402f" stroke-width="0.8" stroke-dasharray="7,2.6"/>
    <text x="270" y="15.6">折痕线</text>
    <line x1="330" y1="14" x2="364" y2="14" stroke="#3f6d8e" stroke-width="0.7" stroke-dasharray="1.8,1.3"/>
    <text x="368" y="15.6">卡位 / 袋口</text>
    <text x="${OX}" y="27" font-size="5.2" font-weight="700" fill="#6e4c14">${esc(style.code)} · ${esc(style.name)} — 版型展开图（单位 mm，按 1:1 下料）</text>
  </g>`;

  for (const p of style.pieces) {
    const { w, h } = pieceBBox(p);
    maxW = Math.max(maxW, w);
    const oy = cursorY + 14;
    const ox = OX;
    const active = p.id === activeId;
    const parts: string[] = [];

    // 标题
    parts.push(`<text x="${ox}" y="${oy - 7}" font-size="5.6" font-weight="700" fill="${active ? '#b8862f' : '#2c2117'}" font-family="Arial, 'Microsoft YaHei', sans-serif">${esc(p.name)} <tspan font-weight="400" fill="#94836d">× ${p.qty} 片 · ${w.toFixed(0)}×${h.toFixed(0)}mm</tspan></text>`);

    // 裁片底色 + 轮廓
    parts.push(`<path d="${outlinePath(p, ox, oy)}" fill="${active ? '#f6ead0' : '#f3ead8'}" stroke="${active ? '#b8862f' : '#4a3a28'}" stroke-width="${active ? 1.1 : 0.7}" stroke-linejoin="round"/>`);

    // 缝线 / 折痕 / 槽线
    for (const pl of p.stitches) {
      const k = KIND_STYLE[pl.kind ?? 'stitch'];
      parts.push(`<path d="${polyPath(pl, ox, oy)}" fill="none" stroke="${k.stroke}" stroke-width="${k.w}" stroke-dasharray="${k.dash}" stroke-linecap="round"/>`);
    }
    for (const pl of p.folds) {
      const k = KIND_STYLE.fold;
      parts.push(`<path d="${polyPath(pl, ox, oy)}" fill="none" stroke="${k.stroke}" stroke-width="${k.w}" stroke-dasharray="${k.dash}" stroke-linecap="round"/>`);
    }

    // 顺纹箭头（主要皮片）
    if (['outer', 'front', 'back', 'strap'].includes(p.kind)) {
      const ax = ox + w - 12;
      const ay = oy + 16;
      parts.push(`<g stroke="#7a6a52" stroke-width="0.5" fill="#7a6a52">
        <line x1="${ax}" y1="${ay + 14}" x2="${ax}" y2="${ay}" />
        <path d="M ${ax} ${ay} l -2.2 3.4 M ${ax} ${ay} l 2.2 3.4" fill="none"/>
        <text x="${ax - 4}" y="${ay + 8}" text-anchor="end" font-size="4" font-family="Arial, sans-serif">顺纹</text>
      </g>`);
    }

    // 尺寸标注
    parts.push(dimH(ox, ox + w, oy + h + 12, `${w.toFixed(0)} mm`));
    parts.push(dimV(oy, oy + h, ox + w + 16, `${h.toFixed(0)} mm`));

    // 工艺备注（片下方）
    parts.push(`<text x="${ox}" y="${oy + h + 26}" font-size="4.2" fill="#8a7a68" font-family="Arial, 'Microsoft YaHei', sans-serif">${esc(p.spec)}</text>`);

    piecesSvg.push(`<g data-piece="${p.id}">${parts.join('\n')}</g>`);
    cursorY = oy + h + 34;
  }

  const sheetW = OX + maxW + 70;
  const sheetH = cursorY + 10;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheetW.toFixed(0)} ${sheetH.toFixed(0)}" width="100%" style="max-width:100%;height:auto" font-family="Arial, 'Microsoft YaHei', sans-serif">
  <rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="#fbf7ee"/>
  ${legend}
  ${piecesSvg.join('\n')}
</svg>`;
}
