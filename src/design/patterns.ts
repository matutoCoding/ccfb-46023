/**
 * 烫金/压纹图案库。
 * 每个图案用归一化 100×100 坐标系的图元描述，Canvas 2D 与 SVG 导出共用同一份数据，
 * 保证「编辑器所见 = 高度场/法线 = 600dpi 打印稿 = SVG 矢量稿」。
 */

export type PatternPrimitive =
  | { kind: 'path'; d: string; fill: boolean; sw?: number }
  | { kind: 'circle'; cx: number; cy: number; r: number; fill: boolean; sw?: number }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; rot?: number; fill: boolean; sw?: number };

export interface PatternDef {
  id: string;
  name: string;
  category: '徽章' | '植物' | '几何' | '品牌';
  /** 默认宽高比（w/h），创建元素时用 */
  aspect: number;
  primitives: PatternPrimitive[];
}

const stroke = (d: string, sw = 3): PatternPrimitive => ({ kind: 'path', d, fill: false, sw });
const fillPath = (d: string): PatternPrimitive => ({ kind: 'path', d, fill: true });
const circ = (cx: number, cy: number, r: number, fill = true, sw = 3): PatternPrimitive => ({
  kind: 'circle', cx, cy, r, fill, sw
});
const ell = (cx: number, cy: number, rx: number, ry: number, rot = 0, fill = true, sw = 3): PatternPrimitive => ({
  kind: 'ellipse', cx, cy, rx, ry, rot, fill, sw
});

export const PATTERNS: PatternDef[] = [
  {
    id: 'star',
    name: '五角星',
    category: '徽章',
    aspect: 1,
    primitives: [
      fillPath('M50 4 L61.2 34.6 L93.8 35.8 L68.1 55.9 L77 87.2 L50 69 L23 87.2 L31.9 55.9 L6.2 35.8 L38.8 34.6 Z')
    ]
  },
  {
    id: 'crown',
    name: '皇冠',
    category: '徽章',
    aspect: 1.15,
    primitives: [
      fillPath('M12 80 L9 28 L31 52 L50 16 L69 52 L91 28 L88 80 Z'),
      fillPath('M13 78 L87 78 L87 90 L13 90 Z'),
      circ(9, 26, 5), circ(50, 14, 5.5), circ(91, 26, 5),
      circ(50, 84, 3.2, false, 2.4)
    ]
  },
  {
    id: 'laurel',
    name: '月桂枝',
    category: '植物',
    aspect: 1.25,
    primitives: [
      stroke('M50 92 C30 80 16 58 12 26', 2.1),
      stroke('M50 92 C70 80 84 58 88 26', 2.1),
      // 左枝叶片
      ell(20, 70, 6, 13, -38), ell(16, 52, 5.5, 12, -24), ell(15, 34, 5, 11, -12),
      ell(28, 80, 5.5, 12, -52), ell(26, 62, 5, 11, -40),
      // 右枝叶片
      ell(80, 70, 6, 13, 38), ell(84, 52, 5.5, 12, 24), ell(85, 34, 5, 11, 12),
      ell(72, 80, 5.5, 12, 52), ell(74, 62, 5, 11, 40),
      circ(50, 90, 3.5)
    ]
  },
  {
    id: 'floral',
    name: '花卉卷草',
    category: '植物',
    aspect: 1,
    primitives: [
      // 中心花
      circ(50, 50, 9),
      ell(50, 26, 9, 16), ell(50, 74, 9, 16), ell(26, 50, 16, 9), ell(74, 50, 16, 9),
      ell(33, 33, 8, 15, -45), ell(67, 67, 8, 15, -45), ell(67, 33, 8, 15, 45), ell(33, 67, 8, 15, 45),
      // 卷草藤蔓
      stroke('M50 96 C40 88 30 90 22 82 C14 74 20 64 30 66 C38 68 38 76 32 78', 2.6),
      stroke('M50 4 C60 12 70 10 78 18 C86 26 80 36 70 34 C62 32 62 24 68 22', 2.6)
    ]
  },
  {
    id: 'mountain',
    name: '山峦',
    category: '品牌',
    aspect: 1.6,
    primitives: [
      fillPath('M4 82 L34 30 L52 58 L64 40 L96 82 Z'),
      fillPath('M34 30 L40 40 L30 40 Z'),
      fillPath('M64 40 L70 50 L58 50 Z'),
      circ(78, 22, 9, false, 3.4),
      stroke('M8 90 L92 90', 3)
    ]
  },
  {
    id: 'diamond',
    name: '菱形格',
    category: '几何',
    aspect: 1,
    primitives: [
      stroke('M50 6 L94 50 L50 94 L6 50 Z', 4),
      stroke('M50 24 L76 50 L50 76 L24 50 Z', 2.6),
      fillPath('M50 40 L60 50 L50 60 L40 50 Z')
    ]
  },
  {
    id: 'rings',
    name: '双环圆章',
    category: '徽章',
    aspect: 1,
    primitives: [
      circ(50, 50, 46, false, 4),
      circ(50, 50, 37, false, 2),
      // 上下小星点
      fillPath('M50 10 L52 16 L58 16 L53 20 L55 26 L50 22 L45 26 L47 20 L42 16 L48 16 Z'),
      fillPath('M50 74 L52 80 L58 80 L53 84 L55 90 L50 86 L45 90 L47 84 L42 80 L48 80 Z')
    ]
  },
  {
    id: 'frame',
    name: '双线边框',
    category: '几何',
    aspect: 1.35,
    primitives: [
      stroke('M8 8 H92 V92 H8 Z', 2.4),
      stroke('M15 15 H85 V85 H15 Z', 1.3),
      // 四角装饰
      stroke('M8 26 V8 H26', 3.2),
      stroke('M74 8 H92 V26', 3.2),
      stroke('M92 74 V92 H74', 3.2),
      stroke('M26 92 H8 V74', 3.2)
    ]
  },
  {
    id: 'compass',
    name: '罗盘星',
    category: '徽章',
    aspect: 1,
    primitives: [
      circ(50, 50, 45, false, 3),
      fillPath('M50 8 L57 43 L92 50 L57 57 L50 92 L43 57 L8 50 L43 43 Z'),
      circ(50, 50, 6, true)
    ]
  },
  {
    id: 'leaf',
    name: '单片叶',
    category: '植物',
    aspect: 0.8,
    primitives: [
      fillPath('M50 6 C82 26 86 66 50 94 C14 66 18 26 50 6 Z'),
      stroke('M50 12 C50 40 50 66 50 90', 2.6),
      stroke('M50 34 C38 30 30 26 24 20', 2),
      stroke('M50 50 C38 48 30 44 24 38', 2),
      stroke('M50 66 C40 64 32 60 27 54', 2),
      stroke('M50 34 C62 30 70 26 76 20', 2),
      stroke('M50 50 C62 48 70 44 76 38', 2),
      stroke('M50 66 C60 64 68 60 73 54', 2)
    ]
  }
];

export function getPattern(id: string): PatternDef {
  const p = PATTERNS.find((x) => x.id === id);
  if (!p) throw new Error(`未知图案: ${id}`);
  return p;
}

/**
 * 在已按 mm 缩放、并已平移/旋转到元素中心的 ctx 上绘制图案。
 * 调用前 ctx 应处于「元素盒坐标系」：原点在盒中心、x/y 单位为 mm（由调用方 scale(w/100,h/100) 之外的 mm 变换保证）。
 * 这里我们直接接收「归一化→mm」的缩放：由调用方传入 scaleX/scaleY（mm per 100-unit）。
 */
export function drawPatternOnCtx(
  ctx: CanvasRenderingContext2D,
  def: PatternDef,
  boxWmm: number,
  boxHmm: number,
  paint: { fill: string | CanvasGradient; stroke: string | CanvasGradient; alpha?: number }
): void {
  const sx = boxWmm / 100;
  const sy = boxHmm / 100;
  ctx.save();
  ctx.globalAlpha = paint.alpha ?? 1;
  ctx.scale(sx, sy);
  // 归一化盒 0..100 的中心对齐元素原点（与文字、命中测试、3D UV、SVG 导出一致）
  ctx.translate(-50, -50);
  ctx.fillStyle = paint.fill;
  ctx.strokeStyle = paint.stroke;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of def.primitives) {
    if (p.kind === 'path') {
      const path = new Path2D(p.d);
      ctx.lineWidth = p.sw ?? 3;
      if (p.fill) ctx.fill(path);
      if (!p.fill || p.sw !== undefined) {
        // 纯填充路径若也带 sw 不描边；描边路径 fill=false 必描
        if (!p.fill) ctx.stroke(path);
      }
    } else if (p.kind === 'circle') {
      ctx.beginPath();
      ctx.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
      ctx.lineWidth = p.sw ?? 3;
      if (p.fill) ctx.fill();
      if (!p.fill) ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(p.cx, p.cy, p.rx, p.ry, ((p.rot ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
      ctx.lineWidth = p.sw ?? 3;
      if (p.fill) ctx.fill();
      if (!p.fill) ctx.stroke();
    }
  }
  ctx.restore();
}

/** 生成图案的 SVG 内部图元字符串（坐标系 0..100，调用方负责 transform 到 mm 盒） */
export function patternToSvgInner(def: PatternDef): string {
  return def.primitives
    .map((p) => {
      if (p.kind === 'path') {
        const sw = p.sw ?? 3;
        if (p.fill) {
          return `<path d="${p.d}" fill="currentColor"${p.sw !== undefined ? ` stroke="currentColor" stroke-width="${sw}"` : ''}/>`;
        }
        return `<path d="${p.d}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      if (p.kind === 'circle') {
        return p.fill
          ? `<circle cx="${p.cx}" cy="${p.cy}" r="${p.r}" fill="currentColor"/>`
          : `<circle cx="${p.cx}" cy="${p.cy}" r="${p.r}" fill="none" stroke="currentColor" stroke-width="${p.sw ?? 3}"/>`;
      }
      const rot = p.rot ?? 0;
      const tf = rot ? ` transform="rotate(${rot} ${p.cx} ${p.cy})"` : '';
      return p.fill
        ? `<ellipse cx="${p.cx}" cy="${p.cy}" rx="${p.rx}" ry="${p.ry}"${tf} fill="currentColor"/>`
        : `<ellipse cx="${p.cx}" cy="${p.cy}" rx="${p.rx}" ry="${p.ry}"${tf} fill="none" stroke="currentColor" stroke-width="${p.sw ?? 3}"/>`;
    })
    .join('');
}
