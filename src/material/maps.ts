/**
 * 程序化材质贴图生成（Canvas 2D → WebGL 纹理）：
 *  - 皮革 albedo(sRGB) / normal / roughness 三套图，支持平纹、摔纹、荔枝、绒面、鳄纹
 *  - 高度场 → 法线 + 边缘 AO（烫金压纹共用）
 *  - 摄影棚 equirect 环境图（金属箔反射高光的来源）
 * 全部确定性（带 seed），同一种皮料每次生成一致。
 */
import type { Leather } from '../core/types';
import { hexToRgb, mulberry32 } from '../core/units';

/* ---------------- 通用高度 → 法线/AO ---------------- */

/**
 * @param h 高度场（任意线性单位，行优先，y 向下）
 * @param w,hpx 尺寸
 * @param strength 法线强度（经验值：深度mm / 像素步长 相关，调用方缩放）
 * @param aoEdge 边缘压痕阴影强度 0..1
 * 返回 RGBA 画布：RGB=切线空间法线(0.5 为中性)，A=AO(255 无遮挡)
 */
export function heightToNormalAoCanvas(
  height: Float32Array,
  w: number,
  hpx: number,
  strength: number,
  aoEdge = 0.55
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = hpx;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, hpx);
  const d = img.data;
  const at = (x: number, y: number) => height[Math.max(0, Math.min(hpx - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];

  for (let y = 0; y < hpx; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // Sobel 梯度（y 向下）
      const gx =
        at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy =
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) -
        (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      // 归一化 Sobel 系数（/8）后乘强度
      let nx = (-gx / 8) * strength;
      let ny = (gy / 8) * strength; // 见模块说明：G 通道对齐 UV 的 +v（世界 Y 上）
      let nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      // 边缘压痕阴影：梯度越大（斜面/压痕边）AO 越低
      const gmag = Math.hypot(gx / 8, gy / 8) * strength;
      const edge = Math.max(0, Math.min(1, gmag * 0.9));
      const ao = 1 - aoEdge * edge * edge;

      const p = i * 4;
      d[p] = Math.round((nx * 0.5 + 0.5) * 255);
      d[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[p + 3] = Math.round(ao * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 可分离盒式模糊（用于高度场倒角），返回新数组 */
export function boxBlurHeight(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius <= 0) return src.slice();
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const r = Math.round(radius);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= w + r; x++) {
      const xi = Math.max(0, Math.min(w - 1, x));
      acc += src[y * w + xi];
      if (x - r - 1 >= 0) acc -= src[y * w + Math.max(0, Math.min(w - 1, x - r - 1))];
      if (x >= r) tmp[y * w + (x - r)] = acc / (2 * r + 1);
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= h + r; y++) {
      const yi = Math.max(0, Math.min(h - 1, y));
      acc += tmp[yi * w + x];
      if (y - r - 1 >= 0) acc -= tmp[Math.max(0, Math.min(h - 1, y - r - 1)) * w + x];
      if (y >= r) out[(y - r) * w + x] = acc / (2 * r + 1);
    }
  }
  return out;
}

/* ---------------- 皮革贴图 ---------------- */

export interface LeatherMaps {
  albedo: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
  /** 贴图瓦片代表的毫米尺寸（shader 中 uv = mm / tileMm） */
  tileMm: number;
}

function makeCanvas(n: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  return [c, c.getContext('2d')!];
}

/** 简单值噪声（双线性 + 平滑），用于像素级颗粒 */
function valueNoiseFactory(seed: number, grid = 64): (x: number, y: number) => number {
  const rnd = mulberry32(seed);
  const g = new Float32Array((grid + 1) * (grid + 1));
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const at = (ix: number, iy: number) => g[Math.min(grid, iy) * (grid + 1) + Math.min(grid, ix)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const gx = ((x % 1) + 1) % 1 * grid; // x 为 0..1 归一化坐标
    const gy = ((y % 1) + 1) % 1 * grid;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = smooth(gx - x0), fy = smooth(gy - y0);
    const v00 = at(x0, y0), v10 = at(x0 + 1, y0);
    const v01 = at(x0, y0 + 1), v11 = at(x0 + 1, y0 + 1);
    const a = v00 + (v10 - v00) * fx;
    const b = v01 + (v11 - v01) * fx;
    return a + (b - a) * fy;
  };
}

export function generateLeatherMaps(leather: Leather, size = 512): LeatherMaps {
  const N = size;
  const [albedo, actx] = makeCanvas(N);
  const [heightC, hctx] = makeCanvas(N);
  const [roughC, rctx] = makeCanvas(N);
  const [br, bg, bb] = hexToRgb(leather.colorHex);
  const rnd = mulberry32(leather.seed * 7919 + 13);

  // 瓦片物理尺寸：让 grainScaleMm 对应主要纹理单元
  const tileMm = Math.max(10, leather.grainScaleMm * 6);
  const cellPx = (leather.grainScaleMm / tileMm) * N;

  // 基础底色
  actx.fillStyle = leather.colorHex;
  actx.fillRect(0, 0, N, N);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, N, N);
  const roughBase = 0.92 - leather.gloss * 0.72;
  rctx.fillStyle = `rgb(${Math.round(roughBase * 255)},${Math.round(roughBase * 255)},${Math.round(roughBase * 255)})`;
  rctx.fillRect(0, 0, N, N);

  const paintBlob = (
    x: number, y: number, r: number,
    hCenter: number, hEdge: number,
    colorLight: number, colorDark: number, alpha = 1
  ) => {
    // 高度径向渐变
    const hg = hctx.createRadialGradient(x, y, 0, x, y, r);
    hg.addColorStop(0, `rgba(${hCenter},${hCenter},${hCenter},${alpha})`);
    hg.addColorStop(0.75, `rgba(${(hCenter + hEdge) / 2},${(hCenter + hEdge) / 2},${(hCenter + hEdge) / 2},${alpha * 0.9})`);
    hg.addColorStop(1, `rgba(${hEdge},${hEdge},${hEdge},0)`);
    hctx.fillStyle = hg;
    hctx.beginPath(); hctx.arc(x, y, r, 0, Math.PI * 2); hctx.fill();
    // 颜色明暗
    const cg = actx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0, x, y, r);
    const lr = Math.min(255, br + colorLight), lg = Math.min(255, bg + colorLight), lb = Math.min(255, bb + colorLight);
    const dr = Math.max(0, br + colorDark), dg = Math.max(0, bg + colorDark), db = Math.max(0, bb + colorDark);
    cg.addColorStop(0, `rgba(${lr},${lg},${lb},${0.5 * alpha})`);
    cg.addColorStop(0.7, `rgba(${(lr + dr) / 2 | 0},${(lg + dg) / 2 | 0},${(lb + db) / 2 | 0},${0.28 * alpha})`);
    cg.addColorStop(1, `rgba(${dr},${dg},${db},0)`);
    actx.fillStyle = cg;
    actx.beginPath(); actx.arc(x, y, r, 0, Math.PI * 2); actx.fill();
  };

  if (leather.texture === 'pebble') {
    // 荔枝纹：错落圆角颗粒 + 沟纹
    const step = Math.max(26, cellPx);
    for (let gy = -1; gy < N / step + 1; gy++) {
      for (let gx = -1; gx < N / step + 1; gx++) {
        const cx = gx * step + step / 2 + (rnd() - 0.5) * step * 0.5;
        const cy = gy * step + step / 2 + (rnd() - 0.5) * step * 0.5;
        const r = step * (0.42 + rnd() * 0.22);
        paintBlob(cx, cy, r, 205 + rnd() * 30, 96, 26, -34, 1);
      }
    }
  } else if (leather.texture === 'croc') {
    // 鳄纹：整齐排列的鳞甲（圆角多边形感的椭圆片）
    const rows = 7;
    const rh = N / rows;
    for (let ry = 0; ry < rows; ry++) {
      const cols = 6 + (ry % 2);
      const cw = N / cols;
      for (let cx = 0; cx < cols; cx++) {
        const x = cx * cw + cw / 2 + (ry % 2 ? cw / 2 : 0) + (rnd() - 0.5) * 6;
        const y = ry * rh + rh / 2 + (rnd() - 0.5) * 5;
        const rx = cw * (0.42 + rnd() * 0.08);
        const ry2 = rh * (0.38 + rnd() * 0.1);
        // 用椭圆径向渐变近似鳞片隆起
        hctx.save(); hctx.translate(x, y); hctx.scale(rx / Math.max(rx, ry2), ry2 / Math.max(rx, ry2));
        const hg = hctx.createRadialGradient(0, 0, 2, 0, 0, Math.max(rx, ry2));
        hg.addColorStop(0, 'rgba(214,214,214,1)'); hg.addColorStop(0.8, 'rgba(150,150,150,1)'); hg.addColorStop(1, 'rgba(80,80,80,0)');
        hctx.fillStyle = hg; hctx.beginPath(); hctx.arc(0, 0, Math.max(rx, ry2), 0, Math.PI * 2); hctx.fill(); hctx.restore();
        actx.save(); actx.translate(x, y); actx.scale(rx / Math.max(rx, ry2), ry2 / Math.max(rx, ry2));
        const cg = actx.createRadialGradient(-rx * 0.2, -ry2 * 0.2, 2, 0, 0, Math.max(rx, ry2));
        cg.addColorStop(0, `rgba(${Math.min(255, br + 22)},${Math.min(255, bg + 22)},${Math.min(255, bb + 22)},0.55)`);
        cg.addColorStop(1, `rgba(${Math.max(0, br - 30)},${Math.max(0, bg - 30)},${Math.max(0, bb - 30)},0)`);
        actx.fillStyle = cg; actx.beginPath(); actx.arc(0, 0, Math.max(rx, ry2), 0, Math.PI * 2); actx.fill(); actx.restore();
      }
    }
  } else if (leather.texture === 'suede') {
    // 绒面：密集短纤毛方向噪声
    for (let i = 0; i < 5200; i++) {
      const x = rnd() * N, y = rnd() * N;
      const len = 2 + rnd() * 5;
      const a = rnd() * Math.PI;
      hctx.strokeStyle = `rgba(${150 + rnd() * 80 | 0},${150 + rnd() * 80 | 0},${150 + rnd() * 80 | 0},0.25)`;
      hctx.lineWidth = 1;
      hctx.beginPath(); hctx.moveTo(x, y); hctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); hctx.stroke();
      actx.strokeStyle = rnd() > 0.5 ? `rgba(255,240,220,${0.05 + rnd() * 0.06})` : `rgba(0,0,0,${0.05 + rnd() * 0.08})`;
      actx.beginPath(); actx.moveTo(x, y); actx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); actx.stroke();
    }
  } else if (leather.texture === 'grain') {
    // 自然摔纹：不规则细皱 + 颗粒
    const n1 = valueNoiseFactory(leather.seed + 7, 28);
    for (let i = 0; i < 900; i++) {
      const x = rnd() * N, y = rnd() * N;
      const r = 2 + rnd() * 7;
      paintBlob(x, y, r, 150 + rnd() * 60, 104, 14, -22, 0.5);
    }
    // 褶皱暗线
    for (let i = 0; i < 130; i++) {
      const x = rnd() * N, y = rnd() * N;
      hctx.strokeStyle = 'rgba(70,70,70,0.35)'; hctx.lineWidth = 1 + rnd();
      hctx.beginPath(); hctx.moveTo(x, y);
      hctx.bezierCurveTo(x + (rnd() - 0.5) * 40, y + 12, x + (rnd() - 0.5) * 40, y + 26, x + (rnd() - 0.5) * 60, y + 40);
      hctx.stroke();
    }
    void n1;
  } else {
    // smooth / nappa：极细毛孔
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * N, y = rnd() * N;
      const r = 0.6 + rnd() * 1.6;
      hctx.fillStyle = `rgba(${100 + rnd() * 40 | 0},${100 + rnd() * 40 | 0},${100 + rnd() * 40 | 0},0.5)`;
      hctx.beginPath(); hctx.arc(x, y, r, 0, Math.PI * 2); hctx.fill();
    }
  }

  // 像素级 FBM 微噪声叠加到 albedo / height / roughness
  const imgA = actx.getImageData(0, 0, N, N);
  const imgH = hctx.getImageData(0, 0, N, N);
  const imgR = rctx.getImageData(0, 0, N, N);
  const noise = valueNoiseFactory(leather.seed + 99, 96);
  const fine = valueNoiseFactory(leather.seed + 1234, 256);
  const hf = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      const n = noise(u * 2.2, v * 2.2) * 0.55 + noise(u * 5.5 + 3.1, v * 5.5) * 0.3 + fine(u, v) * 0.15; // 0..1
      const p = (y * N + x) * 4;
      const grain = (n - 0.5) * 34;
      imgA.data[p] = Math.max(0, Math.min(255, imgA.data[p] + grain));
      imgA.data[p + 1] = Math.max(0, Math.min(255, imgA.data[p + 1] + grain * 0.9));
      imgA.data[p + 2] = Math.max(0, Math.min(255, imgA.data[p + 2] + grain * 0.8));
      const hv = imgH.data[p] / 255;
      hf[y * N + x] = hv * 0.75 + n * 0.25;
      // 凸起处略光滑
      const rv = roughBase + (0.5 - n) * 0.1 + (0.5 - hv) * 0.12;
      const rv8 = Math.max(0, Math.min(255, rv * 255));
      imgR.data[p] = rv8; imgR.data[p + 1] = rv8; imgR.data[p + 2] = rv8; imgR.data[p + 3] = 255;
    }
  }
  actx.putImageData(imgA, 0, 0);
  rctx.putImageData(imgR, 0, 0);

  // 法线（皮革微观强度适中）
  const normal = heightToNormalAoCanvas(hf, N, N, 2.2, 0);
  return { albedo: albedo, normal, roughness: roughC, tileMm };
}

/* ---------------- 摄影棚环境贴图（equirect） ---------------- */

export function generateEnvironmentCanvas(w = 1024, h = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;

  // 基底：暖色摄影棚渐变（ equirect：y=0 天顶，y=h 地底）
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#3a352e');
  bg.addColorStop(0.42, '#57503f');
  bg.addColorStop(0.5, '#2c2823');
  bg.addColorStop(1, '#100e0c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const softbox = (cx: number, cy: number, rw: number, rh: number, rgb: [number, number, number], intensity: number, rot = 0) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    // 多层径向/线性叠加模拟柔光箱衰减
    for (let i = 6; i >= 1; i--) {
      const k = i / 6;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(rw, rh) * 0.75 * (1.2 - k * 0.2));
      g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${intensity * (0.16 + 0.1 * k)})`);
      g.addColorStop(0.6, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${intensity * 0.05 * k})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-rw * 1.4, -rh * 1.4, rw * 2.8, rh * 2.8);
    }
    // 亮芯（长方形柔光箱）
    const lg = ctx.createLinearGradient(-rw / 2, 0, rw / 2, 0);
    lg.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.05)`);
    lg.addColorStop(0.5, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${intensity})`);
    lg.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.05)`);
    ctx.fillStyle = lg;
    const rr = Math.min(rw, rh) * 0.18;
    ctx.beginPath();
    ctx.roundRect(-rw / 2, -rh / 2, rw, rh, rr);
    ctx.fill();
    ctx.restore();
  };

  // 主柔光箱（暖白，左前）—— 箔面主高光
  softbox(w * 0.24, h * 0.34, 210, 300, [255, 244, 224], 0.95, -0.12);
  // 右侧冷色补光条
  softbox(w * 0.72, h * 0.4, 120, 260, [214, 228, 255], 0.7, 0.1);
  // 顶部长条顶灯（横贯，形成带状高光）
  softbox(w * 0.5, h * 0.12, 520, 70, [255, 250, 240], 0.85, 0);
  // 后方轮廓光（金暖色，勾边）
  softbox(w * 0.92, h * 0.3, 90, 200, [255, 206, 140], 0.6, 0.2);
  // 底部微弱反弹
  softbox(w * 0.5, h * 0.92, 420, 90, [120, 100, 80], 0.35, 0);

  // 环境里加几条细长亮带，让金属转动时高光有明显扫动
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillRect(w * 0.42, h * 0.2, 14, h * 0.5);
  ctx.fillStyle = 'rgba(255,230,180,0.4)';
  ctx.fillRect(w * 0.08, h * 0.3, 10, h * 0.42);

  return c;
}

/** 地面接触阴影径向贴图 */
export function generateShadowCanvas(size = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}
