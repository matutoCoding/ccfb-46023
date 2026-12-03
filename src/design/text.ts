/**
 * 文字排版与测量 —— 所有尺寸 mm。
 * 用一个离屏 2D context 以「1 px = 1mm」的抽象字号测量，
 * 与光栅化时 ctx.scale(ppm) 后使用 `${fontSizeMm}px` 完全等价（字体度量线性缩放）。
 * 同一套 font-family 栈在 Windows 目标机上由 Canvas 与 SVG/打印共用系统字体。
 */
import type { FontSpec } from '../core/types';

export const FONT_LIBRARY: FontSpec[] = [
  { family: '"Noto Serif SC","Source Han Serif SC","Songti SC","SimSun","宋体",Georgia,"Times New Roman",serif', label: '宋体·衬线', weight: 600 },
  { family: '"Microsoft YaHei","微软雅黑","PingFang SC","Noto Sans SC","Heiti SC",Arial,sans-serif', label: '黑体·无衬线', weight: 700 },
  { family: '"KaiTi","STKaiti","Kaiti SC","楷体",serif', label: '楷体·手写', weight: 600 },
  { family: 'Georgia,"Times New Roman","Songti SC",serif', label: 'Georgia 英文衬线', weight: 700 },
  { family: '"Brush Script MT","Segoe Script","Snell Roundhand","KaiTi",cursive', label: '英文花体', weight: 400, italic: true },
  { family: 'Arial,Helvetica,"Microsoft YaHei",sans-serif', label: 'Arial 英文', weight: 700 }
];

export const DEFAULT_FONT: FontSpec = FONT_LIBRARY[0];

let measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    const c = document.createElement('canvas');
    c.width = 8;
    c.height = 8;
    measureCtx = c.getContext('2d')!;
  }
  return measureCtx;
}

export function fontCss(font: FontSpec, sizeMm: number): string {
  const style = font.italic ? 'italic ' : '';
  return `${style}${font.weight} ${sizeMm}px ${font.family}`;
}

export interface TextLayout {
  lines: string[];
  /** 每行宽度 mm */
  lineWidths: number[];
  /** 每行逐字符宽度 mm（在无变换测量上下文获得，与缩放绘制线性一致） */
  charWidths: number[][];
  widthMm: number;
  heightMm: number;
  fontSizeMm: number;
  lineHeightMm: number;
}

/** 逐字符测量以支持字距（mm），返回多行排版盒 */
export function layoutText(
  text: string,
  font: FontSpec,
  fontSizeMm: number,
  letterSpacingMm = 0,
  lineHeightMult = 1.25
): TextLayout {
  const ctx = getMeasureCtx();
  ctx.font = fontCss(font, fontSizeMm);
  const lines = (text ?? '').split('\n');
  const charWidths: number[][] = [];
  const lineWidths = lines.map((line) => {
    const chars = Array.from(line);
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    charWidths.push(widths);
    let w = 0;
    for (let i = 0; i < chars.length; i++) {
      w += widths[i];
      if (i < chars.length - 1) w += letterSpacingMm;
    }
    // 空行给一个最小宽度
    return chars.length === 0 ? fontSizeMm * 0.6 : w;
  });
  const lineHeightMm = fontSizeMm * lineHeightMult;
  return {
    lines,
    lineWidths,
    charWidths,
    widthMm: Math.max(1, ...lineWidths),
    heightMm: Math.max(fontSizeMm, lines.length * lineHeightMm),
    fontSizeMm,
    lineHeightMm
  };
}

/** 在已做 mm 变换（scale(ppm)）的 ctx 上绘制文字，原点为元素盒中心。
 *  填充与可选描边都按同一套逐字位置（含手工字距）绘制，避免整行原生描边与手工字距错位。 */
export function drawTextOnCtx(
  ctx: CanvasRenderingContext2D,
  layout: TextLayout,
  font: FontSpec,
  letterSpacingMm: number,
  lineHeightMult: number,
  paint: string | CanvasGradient,
  alpha = 1,
  stroke?: { style: string; widthMm: number; alpha?: number }
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = paint;
  ctx.font = fontCss(font, layout.fontSizeMm);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (stroke) {
    ctx.strokeStyle = stroke.style;
    ctx.lineWidth = stroke.widthMm;
    ctx.lineJoin = 'round';
  }
  const lh = layout.lineHeightMm;
  const totalH = layout.lines.length * lh;
  const startY = -totalH / 2 + lh / 2;
  for (let li = 0; li < layout.lines.length; li++) {
    const line = layout.lines[li];
    const y = startY + li * lh;
    const chars = Array.from(line);
    // 手工字距：整行居中后逐字符绘制；字宽用排版阶段预计算的 mm 宽度
    const widths = layout.charWidths[li] ?? chars.map((ch) => ctx.measureText(ch).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + letterSpacingMm * Math.max(0, chars.length - 1);
    let cx = -totalW / 2;
    for (let i = 0; i < chars.length; i++) {
      const wch = widths[i];
      const gx = cx + wch / 2;
      if (stroke) {
        ctx.globalAlpha = alpha * (stroke.alpha ?? 1);
        ctx.strokeText(chars[i], gx, y);
        ctx.globalAlpha = alpha;
      }
      ctx.fillText(chars[i], gx, y);
      cx += wch + letterSpacingMm;
    }
  }
  ctx.restore();
}

/** 计算旋转后包围盒（mm），用于字模整版尺寸 */
export function rotatedAABB(w: number, h: number, deg: number): { w: number; h: number } {
  const r = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  return { w: w * c + h * s, h: w * s + h * c };
}
