// ============================================================
// 设计稿 → 光栅贴图 / 2D 预览 / SVG 打印稿 的共享矢量核心
// 所有几何坐标单位 mm；canvas 在调用方按 ppm 缩放后，本模块直接用 mm 作画
// ============================================================
import type { DesignElement, DesignDoc, FoilKind, Leather } from '../types';
import { fontFamilyOf } from '../types';
import { paintLeatherBackground } from './noise2d';

export const GL_LONG_SIDE = 2048; // WebGL 贴图长边上限
export const MAX_PPM = 14;

/** 文字测量用离屏 context（数值单位按 mm 解释：fontSize 数值即 mm） */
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

export function fontString(el: DesignElement, sizeMm?: number): string {
  const size = sizeMm ?? el.fontSize ?? 8;
  const style = el.italic ? 'italic ' : '';
  const weight = el.bold ? '700 ' : '400 ';
  return `${style}${weight}${size}px ${fontFamilyOf(el.font)}`;
}

/** 计算带字距的文字宽度 mm */
export function measureTextWidth(text: string, el: DesignElement): number {
  const ctx = getMeasureCtx();
  ctx.font = fontString(el);
  const spacing = el.letterSpacing ?? 0;
  let w = 0;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    w += ctx.measureText(chars[i]).width;
    if (i < chars.length - 1) w += spacing;
  }
  return w;
}

/** 文字元素的建议包围盒 mm */
export function textBox(el: DesignElement): { w: number; h: number } {
  const text = el.text ?? '';
  const fs = el.fontSize ?? 8;
  const w = Math.max(2, measureTextWidth(text || ' ', el));
  return { w, h: fs * 1.28 };
}

/** 新建文字元素时的默认尺寸 */
export function makeTextElement(x: number, y: number, text: string, font: DesignElement['font'] = 'serif'): DesignElement {
  const base: DesignElement = {
    id: `el-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`,
    type: 'text',
    x,
    y,
    w: 40,
    h: 12,
    rotation: 0,
    text,
    font,
    fontSize: 12,
    letterSpacing: 0.5,
    bold: false,
    italic: false,
    foil: 'gold',
    depth: 0.5,
  };
  const b = textBox(base);
  base.w = b.w;
  base.h = b.h;
  return base;
}

export function makeShapeElement(x: number, y: number, shape: DesignElement['shape'], foil: DesignElement['foil'] = 'gold'): DesignElement {
  const size = shape === 'line' ? { w: 60, h: 2 } : shape === 'heart' || shape === 'star' ? { w: 22, h: 22 } : { w: 24, h: 24 };
  return {
    id: `el-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`,
    type: 'shape',
    x,
    y,
    w: size.w,
    h: size.h,
    rotation: 0,
    shape,
    lineWidth: 1,
    foil,
    depth: 0.5,
  };
}

// ------------------------------------------------------------
// 矢量路径：在「以元素中心为原点、已旋转」的坐标系中描出形状
// ------------------------------------------------------------
export function traceElementPath(ctx: CanvasRenderingContext2D | Path2D, el: DesignElement): void {
  const p = ctx as CanvasRenderingContext2D;
  if (el.type === 'text') {
    // 文字不使用 path 追踪（canvas 直接填字）；SVG 侧单独处理
    return;
  }
  const w = el.w;
  const h = el.h;
  const hw = w / 2;
  const hh = h / 2;
  const shape = el.shape ?? 'rect';
  if (shape === 'rect') {
    p.rect(-hw, -hh, w, h);
  } else if (shape === 'roundRect') {
    const r = Math.min(w, h) * 0.22;
    if (typeof (p as CanvasRenderingContext2D).roundRect === 'function') {
      p.roundRect(-hw, -hh, w, h, r);
    } else {
      p.moveTo(-hw + r, -hh);
      p.arcTo(hw, -hh, hw, hh, r);
      p.arcTo(hw, hh, -hw, hh, r);
      p.arcTo(-hw, hh, -hw, -hh, r);
      p.arcTo(-hw, -hh, hw, -hh, r);
      p.closePath();
    }
  } else if (shape === 'circle') {
    p.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
  } else if (shape === 'diamond') {
    p.moveTo(0, -hh);
    p.lineTo(hw, 0);
    p.lineTo(0, hh);
    p.lineTo(-hw, 0);
    p.closePath();
  } else if (shape === 'star') {
    const spikes = 5;
    const outer = Math.min(hw, hh);
    const inner = outer * 0.42;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = -Math.PI / 2 + (i * Math.PI) / spikes;
      const px = Math.cos(a) * r * (hw / outer);
      const py = Math.sin(a) * r * (hh / outer);
      if (i === 0) p.moveTo(px, py);
      else p.lineTo(px, py);
    }
    p.closePath();
  } else if (shape === 'heart') {
    const s = Math.min(w, h) / 2;
    p.moveTo(0, hh * 0.9);
    p.bezierCurveTo(-hw * 1.15, hh * 0.15, -hw * 0.9, -hh * 0.95, 0, -hh * 0.35);
    p.bezierCurveTo(hw * 0.9, -hh * 0.95, hw * 1.15, hh * 0.15, 0, hh * 0.9);
    p.closePath();
  } else if (shape === 'line') {
    p.lineWidth = el.lineWidth ?? 0.8;
    p.lineCap = 'round';
    p.beginPath();
    p.moveTo(-hw, 0);
    p.lineTo(hw, 0);
    p.stroke();
  }
}

/** 在 mm 坐标系中绘制带字距文字（以元素中心为锚） */
export function paintSpacedText(ctx: CanvasRenderingContext2D, el: DesignElement, fill: string | CanvasGradient): void {
  const text = el.text ?? '';
  if (!text) return;
  ctx.font = fontString(el);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fill;
  const spacing = el.letterSpacing ?? 0;
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let x = -total / 2;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], x, 0);
    x += widths[i] + spacing;
  }
}

// ------------------------------------------------------------
// 箔材渐变（2D 预览用，模拟金属反射条带）
// ------------------------------------------------------------
export function foilGradient(ctx: CanvasRenderingContext2D, el: DesignElement, kind: FoilKind): CanvasGradient {
  const g = ctx.createLinearGradient(-el.w / 2, -el.h / 2, el.w / 2, el.h / 2);
  if (kind === 'gold') {
    g.addColorStop(0, '#8a5a17');
    g.addColorStop(0.18, '#f6dd8a');
    g.addColorStop(0.38, '#c9922f');
    g.addColorStop(0.55, '#fff3c4');
    g.addColorStop(0.72, '#d9a441');
    g.addColorStop(1, '#7c4f12');
  } else if (kind === 'silver') {
    g.addColorStop(0, '#6b7280');
    g.addColorStop(0.2, '#f4f6fa');
    g.addColorStop(0.42, '#aab2c0');
    g.addColorStop(0.58, '#ffffff');
    g.addColorStop(0.78, '#c3cad6');
    g.addColorStop(1, '#5d6470');
  } else {
    g.addColorStop(0, '#ff8fb8');
    g.addColorStop(0.2, '#ffe27a');
    g.addColorStop(0.4, '#8ff0c8');
    g.addColorStop(0.6, '#8ec5ff');
    g.addColorStop(0.8, '#c79bff');
    g.addColorStop(1, '#ff8fb8');
  }
  return g;
}

/** 2D 编辑器中绘制单个元素（WYSIWYG 材质观感） */
export function paintElementPreview(ctx: CanvasRenderingContext2D, el: DesignElement): void {
  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate((el.rotation * Math.PI) / 180);
  if (el.type === 'text') {
    if (el.foil === 'none') {
      // 盲压：深色凹痕 + 下缘高光
      paintSpacedText(ctx, el, 'rgba(20,10,4,0.35)');
      ctx.save();
      ctx.translate(0, 0.35);
      paintSpacedText(ctx, el, 'rgba(255,240,220,0.28)');
      ctx.restore();
    } else {
      paintSpacedText(ctx, el, foilGradient(ctx, el, el.foil));
    }
  } else {
    if (el.shape === 'line') {
      if (el.foil === 'none') {
        ctx.strokeStyle = 'rgba(20,10,4,0.4)';
        traceElementPath(ctx, el);
      } else {
        ctx.strokeStyle = foilGradient(ctx, el, el.foil as FoilKind);
        traceElementPath(ctx, el);
      }
    } else {
      ctx.beginPath();
      traceElementPath(ctx, el);
      if (el.foil === 'none') {
        ctx.fillStyle = 'rgba(20,10,4,0.32)';
        ctx.fill();
        ctx.lineWidth = 0.35;
        ctx.strokeStyle = 'rgba(255,240,220,0.22)';
        ctx.stroke();
      } else {
        ctx.fillStyle = foilGradient(ctx, el, el.foil as FoilKind);
        ctx.fill();
        // 金属边缘亮线
        ctx.lineWidth = 0.25;
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** 完整编辑器底图（皮料 + 设计元素），ppm 为像素/mm */
export function renderDesignCanvas(
  canvas: HTMLCanvasElement,
  doc: DesignDoc,
  leather: Leather | null,
  ppm: number,
  opts: { background?: boolean } = {},
): void {
  const w = Math.round(doc.faceWidth * ppm);
  const h = Math.round(doc.faceHeight * ppm);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (opts.background !== false && leather) {
    paintLeatherBackground(ctx, leather, doc.faceWidth, doc.faceHeight, ppm);
  } else {
    ctx.fillStyle = '#e8e2d6';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.setTransform(ppm, 0, 0, ppm, 0, 0);
  for (const el of doc.elements) paintElementPreview(ctx, el);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// ------------------------------------------------------------
// 贴图生成：高度图 / 法线图 / 箔材通道图
// ------------------------------------------------------------
export interface DesignMaps {
  ppm: number;
  widthPx: number;
  heightPx: number;
  height: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  foil: HTMLCanvasElement; // R=金 G=银 B=镭射 覆盖率
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

/** 把元素绘制到高度图 context（mm 坐标系）；灰度值=压入深度 */
function paintHeightElement(ctx: CanvasRenderingContext2D, el: DesignElement, baseGray: number): void {
  const depth = Math.min(1.2, Math.max(0, el.depth || 0));
  // 深度映射到灰度差：depth 0..1.2 -> 下压 40..190 灰阶
  const gray = Math.round(baseGray - 30 - depth * 130);
  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate((el.rotation * Math.PI) / 180);
  ctx.fillStyle = `rgb(${gray},${gray},${gray})`;
  ctx.strokeStyle = `rgb(${gray},${gray},${gray})`;
  if (el.type === 'text') {
    paintSpacedText(ctx, el, `rgb(${gray},${gray},${gray})`);
  } else {
    ctx.beginPath();
    traceElementPath(ctx, el);
    if (el.shape === 'line') ctx.stroke();
    else ctx.fill();
  }
  ctx.restore();
}

function paintFoilElement(ctx: CanvasRenderingContext2D, el: DesignElement): void {
  if (el.foil === 'none') return;
  const ch = el.foil === 'gold' ? '255,0,0' : el.foil === 'silver' ? '0,255,0' : '0,0,255';
  ctx.save();
  ctx.translate(el.x, el.y);
  ctx.rotate((el.rotation * Math.PI) / 180);
  ctx.fillStyle = `rgb(${ch})`;
  ctx.strokeStyle = `rgb(${ch})`;
  if (el.type === 'text') {
    paintSpacedText(ctx, el, `rgb(${ch})`);
  } else {
    ctx.beginPath();
    traceElementPath(ctx, el);
    if (el.shape === 'line') ctx.stroke();
    else ctx.fill();
  }
  ctx.restore();
}

/** 由高度图 Sobel 生成切线空间法线图（已按 flipY 上传约定修正 y 符号） */
function buildNormalMap(heightCanvas: HTMLCanvasElement, ppm: number, depthStrength: number): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const [nc, nctx] = makeCanvas(w, h);
  const out = nctx.createImageData(w, h);
  const at = (x: number, y: number) => {
    const xx = Math.max(0, Math.min(w - 1, x));
    const yy = Math.max(0, Math.min(h - 1, y));
    return src[(yy * w + xx) * 4] / 255;
  };
  // 每 mm 的梯度缩放：Sobel 差分跨度 2px = 2/ppm mm
  const k = depthStrength * ppm * 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = at(x + 1, y) - at(x - 1, y); // 沿 +x（右）
      const gyD = at(x, y + 1) - at(x, y - 1); // 沿 canvas 下方
      // 上传时 flipY=true，纹理 +V 对应 canvas 向上 => n.y 取 +gyD
      let nx = -gx * k;
      let ny = gyD * k;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * w + x) * 4;
      out.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out.data[i + 3] = 255;
    }
  }
  nctx.putImageData(out, 0, 0);
  return nc;
}

export function rasterizeDesign(doc: DesignDoc): DesignMaps {
  const maxDim = Math.max(doc.faceWidth, doc.faceHeight);
  const ppm = Math.max(6, Math.min(MAX_PPM, GL_LONG_SIDE / maxDim));
  const wPx = Math.round(doc.faceWidth * ppm);
  const hPx = Math.round(doc.faceHeight * ppm);

  // 1) 高度图：底色 210（原始皮面）
  const [heightRaw, hctx] = makeCanvas(wPx, hPx);
  hctx.setTransform(ppm, 0, 0, ppm, 0, 0);
  hctx.fillStyle = 'rgb(210,210,210)';
  hctx.fillRect(0, 0, doc.faceWidth, doc.faceHeight);
  // 文档级默认深度作为元素深度兜底
  for (const el of doc.elements) {
    const e: DesignElement = { ...el, depth: el.depth || doc.embossDepth };
    paintHeightElement(hctx, e, 210);
  }
  // 边缘倒角（压痕斜面）：小半径高斯模糊
  const [height, hctx2] = makeCanvas(wPx, hPx);
  const bevelPx = Math.max(1.2, 0.32 * ppm);
  hctx2.filter = `blur(${bevelPx.toFixed(2)}px)`;
  hctx2.drawImage(heightRaw, 0, 0);
  hctx2.filter = 'none';

  // 2) 法线图（强度随深度量级）
  const maxDepth = Math.max(doc.embossDepth, ...doc.elements.map((e) => e.depth));
  const normal = buildNormalMap(height, ppm, 2.2 + maxDepth * 5.5);

  // 3) 箔材通道图（黑底，RGB 分别为金/银/镭射覆盖率）
  const [foil, fctx] = makeCanvas(wPx, hPx);
  fctx.setTransform(ppm, 0, 0, ppm, 0, 0);
  fctx.fillStyle = 'rgb(0,0,0)';
  fctx.fillRect(0, 0, doc.faceWidth, doc.faceHeight);
  for (const el of doc.elements) paintFoilElement(fctx, el);

  return { ppm, widthPx: wPx, heightPx: hPx, height, normal, foil };
}

/** 设计稿内容摘要（工艺单用） */
export function summarizeDesign(doc: DesignDoc): { kind: string; content: string; size: string; foil: string; depth: number }[] {
  return doc.elements.map((el) => {
    if (el.type === 'text') {
      const b = textBox(el);
      return {
        kind: '文字',
        content: el.text ?? '',
        size: `字高 ${(el.fontSize ?? 0).toFixed(1)}mm · 宽 ${b.w.toFixed(1)}mm`,
        foil: el.foil === 'none' ? '无箔（盲压）' : ({ gold: '金箔', silver: '银箔', holo: '镭射箔' } as const)[el.foil],
        depth: el.depth,
      };
    }
    const shapeLabel: Record<string, string> = { rect: '矩形', roundRect: '圆角矩形', circle: '圆形', star: '五角星', diamond: '菱形', heart: '爱心', line: '装饰线' };
    return {
      kind: '图案',
      content: shapeLabel[el.shape ?? 'rect'] ?? '图形',
      size: `${el.w.toFixed(1)} × ${el.h.toFixed(1)}mm`,
      foil: el.foil === 'none' ? '无箔（盲压）' : ({ gold: '金箔', silver: '银箔', holo: '镭射箔' } as const)[el.foil],
      depth: el.depth,
    };
  });
}
