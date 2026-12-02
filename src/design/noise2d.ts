// ============================================================
// 确定性二维噪声 + 皮革粒面缩略图渲染（2D Canvas 用）
// WebGL 中的皮革粒面在 shader 内用同样思路的 GLSL fbm 程序化生成，
// 因此折弯处纹理坐标连续、会随皮面弯曲。
// ============================================================
import type { Leather } from '../types';

/** 可复现的伪随机数（mulberry32） */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 周期可平铺的值噪声；x,y 为归一化坐标 [0,1)，freq 为每瓦片周期数 */
function tileValueNoise(x: number, y: number, freq: number, seed: number): number {
  const fx = x * freq;
  const fy = y * freq;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const wrap = (n: number) => ((n % freq) + freq) % freq;
  const v00 = hash2(wrap(x0), wrap(y0), seed);
  const v10 = hash2(wrap(x0 + 1), wrap(y0), seed);
  const v01 = hash2(wrap(x0), wrap(y0 + 1), seed);
  const v11 = hash2(wrap(x0 + 1), wrap(y0 + 1), seed);
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * ty;
}

/** 平铺 fbm，返回 0..1 */
export function tileFbm(x: number, y: number, baseFreq: number, seed: number, octaves = 4): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileValueNoise(x, y, Math.round(freq), seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * 把皮料参数渲染成粒面 swatch 到 canvas。
 * @param size 像素边长（正方形）
 */
export function renderLeatherSwatch(canvas: HTMLCanvasElement, leather: Leather, size = 256): void {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const [br, bg, bb] = hexToRgb(leather.color);
  const img = ctx.createImageData(size, size);
  const seed = leather.id.split('').reduce((a, c) => a + c.charCodeAt(0), 7);
  // 特征尺度 -> 基础频率（瓦片代表约 40mm）
  const baseFreq = Math.max(3, Math.round(40 / (leather.grainScale * 1.6)));
  const rnd = rng(seed * 999 + 1);
  const poreSeed = Math.floor(rnd() * 1e9);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const v = py / size;
      const grain = tileFbm(u, v, baseFreq, seed, 4); // 0..1 大块粒面
      const fine = tileFbm(u, v, baseFreq * 4, seed + 77, 2); // 细毛孔
      const pore = hash2(px, py, poreSeed) > 0.985 ? -0.18 : 0; // 深色毛孔点
      const shade = (grain - 0.5) * (0.25 + leather.grain * 0.55) + (fine - 0.5) * 0.12 + pore;
      // 光泽：高光方向的轻微提亮
      const sheen = Math.max(0, 1 - Math.hypot(u - 0.32, v - 0.28) * 1.6) * leather.gloss * 0.16;
      const k = 1 + shade + sheen;
      const i = (py * size + px) * 4;
      img.data[i] = Math.max(0, Math.min(255, br * k));
      img.data[i + 1] = Math.max(0, Math.min(255, bg * k));
      img.data[i + 2] = Math.max(0, Math.min(255, bb * k));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // 少量粒面沟纹（粗纹皮料）
  if (leather.grain > 0.55) {
    const r2 = rng(seed + 5);
    ctx.strokeStyle = 'rgba(0,0,0,0.10)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 26; i++) {
      ctx.beginPath();
      let x = r2() * size;
      let y = r2() * size;
      ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) {
        x += (r2() - 0.5) * size * 0.18;
        y += (r2() - 0.5) * size * 0.18;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
}

/** 供设计编辑器背景使用：按设计面 mm 尺寸铺一层皮革底纹（ppm 像素/mm） */
export function paintLeatherBackground(
  ctx: CanvasRenderingContext2D,
  leather: Leather,
  widthMm: number,
  heightMm: number,
  ppm: number,
): void {
  const w = Math.max(2, Math.round(widthMm * ppm));
  const h = Math.max(2, Math.round(heightMm * ppm));
  const tmp = document.createElement('canvas');
  renderLeatherSwatch(tmp, leather, 256);
  // swatch 代表约 40mm 纹理瓦片，按物理尺度重复平铺
  const tilePx = Math.round(40 * ppm);
  const pat = ctx.createPattern(tmp, 'repeat');
  if (pat) {
    ctx.save();
    ctx.fillStyle = leather.color;
    ctx.fillRect(0, 0, w, h);
    // 用 pattern 并缩放：createPattern 不支持缩放，改为多次 drawImage 平铺
    ctx.restore();
  }
  ctx.fillStyle = leather.color;
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += tilePx) {
    for (let x = 0; x < w; x += tilePx) {
      ctx.drawImage(tmp, x, y, tilePx, tilePx);
    }
  }
  // 整体压暗一点让设计元素突出
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fillRect(0, 0, w, h);
}
