/**
 * 毫米 / 像素 / 打印 单位换算。
 * 关键精度约定：领域内全部存毫米；画布栅格化使用 pxPerMm = dpi / 25.4。
 * 600 DPI 下 1px = 0.0423mm，远小于 0.5mm 误差要求；
 * SVG 以 mm 为用户单位且 width/height 带 mm，矢量链路理论误差为 0。
 */

export const MM_PER_INCH = 25.4;

/** 屏幕编辑常用缩放（px per mm） */
export const EDIT_PX_PER_MM = 6;
/** 高度场/法线生成分辨率 */
export const HEIGHT_PX_PER_MM = 10;
/** 箔mask分辨率 */
export const FOIL_PX_PER_MM = 12;
/** 打印/导出分辨率 */
export const PRINT_DPI = 600;
export const PRINT_PX_PER_MM = PRINT_DPI / MM_PER_INCH; // ≈ 23.622

export function mmToPx(mm: number, pxPerMm: number): number {
  return mm * pxPerMm;
}

export function pxToMm(px: number, pxPerMm: number): number {
  return px / pxPerMm;
}

/** 毫米转 CSS 像素（96dpi 参考），用于屏幕上按真实比例显示 */
export function mmToCssPx(mm: number): number {
  return (mm / MM_PER_INCH) * 96;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** 生成短 id（不依赖 Math.random 的可种子化场景外，运行时可用） */
export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** 确定性伪随机（用于程序化纹理/种子数据，保证同一种皮料每次生成一致） */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** sRGB 通道 -> 线性（ shader 内也有同款近似） */
export function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function formatDateCN(iso: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${y}年${Number(m)}月${Number(d)}日`;
}

export function daysUntil(iso: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(iso + 'T00:00:00');
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}
