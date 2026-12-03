/**
 * 设计元素绘制的唯一入口（Canvas 2D）。
 * 坐标系：调用方提供设备像素 ctx 与 ppm(px/mm)；本模块负责
 *  mm 缩放 → 平移到元素中心 → 旋转 → 按元素盒 w×h(mm) 绘制。
 * 编辑器实时预览、高度场/法线/箔mask 栅格化、600dpi 打印稿都走这里。
 */
import type { DesignElement, Leather } from '../core/types';
import { drawPatternOnCtx, getPattern } from './patterns';
import { layoutText, drawTextOnCtx } from './text';

/** 以元素变换后的 mm 坐标系执行绘制 */
export function withElementTransform(
  ctx: CanvasRenderingContext2D,
  el: DesignElement,
  ppm: number,
  draw: () => void
): void {
  ctx.save();
  ctx.scale(ppm, ppm);
  ctx.translate(el.x, el.y);
  ctx.rotate((el.rotation * Math.PI) / 180);
  ctx.globalAlpha = el.opacity ?? 1;
  draw();
  ctx.restore();
}

/** 白色 mask 绘制（高度场 / 箔通道用） */
export function paintElementMask(ctx: CanvasRenderingContext2D, el: DesignElement): void {
  if (el.kind === 'text' && el.text && el.font) {
    const fontSize = el.fontSizeMm ?? el.h / Math.max(1, (el.lineHeight ?? 1.25) * (el.text.split('\n').length));
    const layout = layoutText(el.text, el.font, fontSize, el.letterSpacingMm ?? 0, el.lineHeight ?? 1.25);
    drawTextOnCtx(ctx, layout, el.font, el.letterSpacingMm ?? 0, el.lineHeight ?? 1.25, '#ffffff');
  } else if (el.kind === 'pattern' && el.patternId) {
    const def = getPattern(el.patternId);
    drawPatternOnCtx(ctx, def, el.w, el.h, { fill: '#ffffff', stroke: '#ffffff' });
  }
}

function foilGradient(ctx: CanvasRenderingContext2D, el: DesignElement, kind: string): CanvasGradient {
  const g = ctx.createLinearGradient(-el.w / 2, -el.h / 2, el.w / 2, el.h / 2);
  if (kind === 'gold') {
    g.addColorStop(0, '#7c5c14');
    g.addColorStop(0.18, '#b8862b');
    g.addColorStop(0.38, '#f6e29a');
    g.addColorStop(0.52, '#fff7d6');
    g.addColorStop(0.68, '#d9a83e');
    g.addColorStop(0.85, '#9a741c');
    g.addColorStop(1, '#f0d488');
  } else if (kind === 'silver') {
    g.addColorStop(0, '#6f7682');
    g.addColorStop(0.2, '#b9c0cc');
    g.addColorStop(0.4, '#f4f7fb');
    g.addColorStop(0.52, '#ffffff');
    g.addColorStop(0.68, '#a7aebc');
    g.addColorStop(0.85, '#7d8492');
    g.addColorStop(1, '#dfe4ec');
  } else {
    // 镭射箔：角度彩虹 + 高光
    g.addColorStop(0, '#ff5f9e');
    g.addColorStop(0.2, '#ffb347');
    g.addColorStop(0.4, '#f9f871');
    g.addColorStop(0.55, '#5ef2c8');
    g.addColorStop(0.72, '#56b6ff');
    g.addColorStop(0.88, '#b07cff');
    g.addColorStop(1, '#ff5f9e');
  }
  return g;
}

/** 彩色工艺效果绘制（编辑器 / 彩色打印稿），绘制于元素 mm 坐标系 */
export function paintElementColor(ctx: CanvasRenderingContext2D, el: DesignElement, leather?: Leather): void {
  const isFoil = el.craft === 'gold' || el.craft === 'silver' || el.craft === 'holographic';
  if (!isFoil) {
    // 纯压纹：在皮面上做凹陷/隆起的明暗模拟
    const g = ctx.createLinearGradient(0, -el.h / 2, 0, el.h / 2);
    const dark = leather ? shade(leather.colorHex, -46) : 'rgba(0,0,0,0.35)';
    const light = leather ? shade(leather.colorHex, 34) : 'rgba(255,255,255,0.3)';
    g.addColorStop(0, withAlpha(dark, 0.5));
    g.addColorStop(0.45, withAlpha(dark, 0.18));
    g.addColorStop(0.55, withAlpha(light, 0.22));
    g.addColorStop(1, withAlpha(light, 0.4));
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = Math.max(0.4, el.depthMm * 1.6);
    ctx.shadowOffsetY = el.depthMm * 0.5;
    paintShapeWithStyle(ctx, el, g, withAlpha(dark, 0.55), 0.35);
    ctx.restore();
    return;
  }
  const grad = foilGradient(ctx, el, el.craft);
  // 压痕底影 + 箔面金属渐变（图案的描边图元用深色 stroke 一并绘制）
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = Math.max(0.4, el.depthMm * 1.4);
  ctx.shadowOffsetY = el.depthMm * 0.5;
  paintShapeWithStyle(ctx, el, grad, 'rgba(110,78,22,0.7)', 0.22);
  ctx.restore();
  // 箔面边缘压痕感主要由渐变暗部 + 投影 + 逐字细描边提供
}

/** 字模稿：所有元素纯黑（用于菲林/字模） */
export function paintElementDie(ctx: CanvasRenderingContext2D, el: DesignElement): void {
  paintShapeWithStyle(ctx, el, '#141210', '#141210', 0);
}

function paintShapeWithStyle(
  ctx: CanvasRenderingContext2D,
  el: DesignElement,
  fill: string | CanvasGradient | undefined,
  stroke: string | undefined,
  strokeWidthMm: number
): void {
  if (el.kind === 'text' && el.text && el.font) {
    const fontSize = el.fontSizeMm ?? el.h / Math.max(1, (el.lineHeight ?? 1.25) * (el.text.split('\n').length));
    const layout = layoutText(el.text, el.font, fontSize, el.letterSpacingMm ?? 0, el.lineHeight ?? 1.25);
    // 描边与填充使用同一套逐字位置（含手工字距），避免整行原生描边错位
    const strokeOpt = stroke
      ? {
          style: stroke,
          widthMm: Math.max(0.03, Math.min(strokeWidthMm, fontSize * 0.02)),
          alpha: 0.55
        }
      : undefined;
    drawTextOnCtx(
      ctx, layout, el.font, el.letterSpacingMm ?? 0, el.lineHeight ?? 1.25,
      fill ?? '#141210', 1, strokeOpt
    );
  } else if (el.kind === 'pattern' && el.patternId) {
    const def = getPattern(el.patternId);
    // 一次绘制：填充图元用 fill，线条图元用 stroke（不再二次描边，避免线条加倍变粗）
    drawPatternOnCtx(ctx, def, el.w, el.h, {
      fill: fill ?? '#fff',
      stroke: stroke ?? fill ?? '#fff'
    });
  }
}

function shade(hex: string, delta: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + delta));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + delta));
  const b = Math.max(0, Math.min(255, (n & 255) + delta));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function withAlpha(hex: string, a: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
