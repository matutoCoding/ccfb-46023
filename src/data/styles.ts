// ============================================================
// 三款款式 + 版型（展开图裁片 / 缝线 / 折痕），坐标单位 mm
// ============================================================
import type { PatternPiece, Polyline, Style } from '../types';

/** 生成圆角矩形轮廓点（顺时针，左上原点 y 向下） */
export function roundRectOutline(w: number, h: number, r: number, seg = 6): [number, number][] {
  const rr = Math.min(r, w / 2, h / 2);
  const pts: [number, number][] = [];
  const corners: [number, number, number, number][] = [
    [w - rr, rr, -Math.PI / 2, 0], // 右上
    [w - rr, h - rr, 0, Math.PI / 2], // 右下
    [rr, h - rr, Math.PI / 2, Math.PI], // 左下
    [rr, rr, Math.PI, Math.PI * 1.5], // 左上
  ];
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
  }
  return pts;
}

/** 沿圆角矩形内缩 d 的缝线折线 */
export function insetRoundRect(w: number, h: number, r: number, d: number, seg = 6): Polyline {
  return { points: roundRectOutline(w - d * 2, h - d * 2, Math.max(0.5, r - d), seg).map(([x, y]) => [x + d, y + d] as [number, number]), closed: true, kind: 'stitch' };
}

/** 直线折线 */
function line(x1: number, y1: number, x2: number, y2: number, kind: Polyline['kind'] = 'stitch'): Polyline {
  return { points: [[x1, y1], [x2, y2]], kind };
}

// ------------------------------------------------------------
// 款式一：经典两折短钱包 W-01
// ------------------------------------------------------------
const W01_FACE_W = 100;
const W01_FACE_H = 86;

const w01Outer: PatternPiece = {
  id: 'w01-outer',
  name: '外包皮 · 两折整片',
  kind: 'outer',
  qty: 1,
  outline: roundRectOutline(214, 92, 8),
  cornerRadius: 8,
  stitches: [
    insetRoundRect(214, 92, 8, 5),
    // 折脊两侧压线
    line(101, 10, 101, 82, 'stitch'),
    line(113, 10, 113, 82, 'stitch'),
  ],
  folds: [line(107, 6, 107, 86, 'fold')],
  spec: '整片下料 214×92，中线对折；边距 5mm，针距 3.0mm，线粗 0.45mm 蜡线',
};

const w01InnerL: PatternPiece = {
  id: 'w01-inner-l',
  name: '内贴皮 · 左',
  kind: 'inner',
  qty: 1,
  outline: roundRectOutline(102, 88, 6),
  cornerRadius: 6,
  stitches: [insetRoundRect(102, 88, 6, 4)],
  folds: [],
  spec: '102×88，边距 4mm，与外片折位对齐粘合',
};

const w01InnerR: PatternPiece = {
  id: 'w01-inner-r',
  name: '内贴皮 · 右（带卡位）',
  kind: 'card',
  qty: 1,
  outline: roundRectOutline(102, 88, 6),
  cornerRadius: 6,
  stitches: [
    insetRoundRect(102, 88, 6, 4),
    // 三条卡位插袋线
    line(10, 26, 92, 26, 'slot'),
    line(10, 44, 92, 44, 'slot'),
    line(10, 62, 92, 62, 'slot'),
  ],
  folds: [],
  spec: '102×88；3 个卡位，袋口压线距边 18mm，卡位层叠 10mm',
};

const w01Card: PatternPiece = {
  id: 'w01-card-slot',
  name: '卡位片',
  kind: 'card',
  qty: 2,
  outline: roundRectOutline(96, 78, 4),
  cornerRadius: 4,
  stitches: [
    insetRoundRect(96, 78, 4, 3),
    line(6, 20, 90, 20, 'slot'),
    line(6, 40, 90, 40, 'slot'),
  ],
  folds: [],
  spec: '96×78，每片 2 卡位，共 2 片；袋口返折 8mm 烫平',
};

const W01: Style = {
  id: 'ST-W01',
  code: 'W-01',
  name: '经典两折短钱包',
  category: '短夹',
  model: 'bifold',
  description: '横款两折短夹，外皮整片对折，6 卡位 + 2 钞票位，适合烫印姓名缩写与小图案。',
  width: 105,
  height: 92,
  depth: 20,
  faceWidth: W01_FACE_W,
  faceHeight: W01_FACE_H,
  pieces: [w01Outer, w01InnerL, w01InnerR, w01Card],
};

// ------------------------------------------------------------
// 款式二：长款拉链钱包 W-02
// ------------------------------------------------------------
const W02_FACE_W = 180;
const W02_FACE_H = 86;

const w02Front: PatternPiece = {
  id: 'w02-front',
  name: '外皮前片（烫金面）',
  kind: 'front',
  qty: 1,
  outline: roundRectOutline(190, 95, 10),
  cornerRadius: 10,
  stitches: [insetRoundRect(190, 95, 10, 5)],
  folds: [],
  spec: '190×95，圆角 R10；烫金设计区 180×86 居中，边距 5mm',
};

const w02Back: PatternPiece = {
  id: 'w02-back',
  name: '外皮后片',
  kind: 'back',
  qty: 1,
  outline: roundRectOutline(190, 95, 10),
  cornerRadius: 10,
  stitches: [insetRoundRect(190, 95, 10, 5)],
  folds: [],
  spec: '190×95，与前片对称下料',
};

const w02Gusset: PatternPiece = {
  id: 'w02-gusset',
  name: '拉链围条（U 形）',
  kind: 'gusset',
  qty: 1,
  outline: roundRectOutline(560, 26, 12),
  cornerRadius: 12,
  stitches: [
    { points: [[8, 13], [552, 13]], kind: 'stitch' },
    { points: [[8, 13], [8, 22]], kind: 'stitch' },
    { points: [[552, 13], [552, 22]], kind: 'stitch' },
  ],
  folds: [
    line(190, 4, 190, 22, 'fold'),
    line(370, 4, 370, 22, 'fold'),
  ],
  spec: '560×26 长条，沿 U 形三面围合；中央装 3# 尼龙拉链，折位 190/370 与片角对齐',
};

const w02Inner: PatternPiece = {
  id: 'w02-inner',
  name: '内隔层 · 卡位片',
  kind: 'card',
  qty: 2,
  outline: roundRectOutline(182, 88, 6),
  cornerRadius: 6,
  stitches: [
    insetRoundRect(182, 88, 6, 4),
    line(10, 18, 172, 18, 'slot'),
    line(10, 34, 172, 34, 'slot'),
    line(10, 50, 172, 50, 'slot'),
    line(10, 66, 172, 66, 'slot'),
  ],
  folds: [],
  spec: '182×88，每片 4 卡位共 8 卡位；袋口压线间距 16mm',
};

const w02Pocket: PatternPiece = {
  id: 'w02-zip-pocket',
  name: '拉链内袋',
  kind: 'pocket',
  qty: 1,
  outline: roundRectOutline(180, 80, 5),
  cornerRadius: 5,
  stitches: [insetRoundRect(180, 80, 5, 4), line(8, 10, 172, 10, 'slot')],
  folds: [],
  spec: '180×80，内置 3# 拉链袋，零钱/票据分区',
};

const W02: Style = {
  id: 'ST-W02',
  code: 'W-02',
  name: '长款拉链钱包',
  category: '长夹',
  model: 'longwallet',
  description: '横版长款拉链钱包，U 形围条大开口，8 卡位 + 拉链内袋，正面适合大幅烫金与压纹组合。',
  width: 190,
  height: 95,
  depth: 22,
  faceWidth: W02_FACE_W,
  faceHeight: W02_FACE_H,
  pieces: [w02Front, w02Back, w02Gusset, w02Inner, w02Pocket],
};

// ------------------------------------------------------------
// 款式三：通勤托特包 B-01
// ------------------------------------------------------------
const B01_FACE_W = 300;
const B01_FACE_H = 240;

const b01Front: PatternPiece = {
  id: 'b01-front',
  name: '包身前片（烫金面）',
  kind: 'front',
  qty: 1,
  outline: roundRectOutline(340, 280, 22),
  cornerRadius: 22,
  stitches: [insetRoundRect(340, 280, 22, 8)],
  folds: [],
  spec: '340×280，底角 R22；设计区 300×240 居中；边距 8mm，针距 4.0mm 双线',
};

const b01Back: PatternPiece = {
  id: 'b01-back',
  name: '包身后片',
  kind: 'back',
  qty: 1,
  outline: roundRectOutline(340, 280, 22),
  cornerRadius: 22,
  stitches: [insetRoundRect(340, 280, 22, 8)],
  folds: [],
  spec: '340×280，与前片对称；可加内贴袋',
};

const b01Side: PatternPiece = {
  id: 'b01-side',
  name: '侧围片',
  kind: 'gusset',
  qty: 2,
  outline: roundRectOutline(104, 268, 16),
  cornerRadius: 16,
  stitches: [insetRoundRect(104, 268, 16, 6)],
  folds: [line(52, 10, 52, 258, 'fold')],
  spec: '104×268，共 2 片；中央对折形成 100mm 包底厚度',
};

const b01Bottom: PatternPiece = {
  id: 'b01-bottom',
  name: '包底片',
  kind: 'bottom',
  qty: 1,
  outline: roundRectOutline(320, 104, 14),
  cornerRadius: 14,
  stitches: [insetRoundRect(320, 104, 14, 6)],
  folds: [],
  spec: '320×104，与侧围、前后片底边缝合；建议加 1.2mm 垫板',
};

const b01Strap: PatternPiece = {
  id: 'b01-strap',
  name: '提手带',
  kind: 'strap',
  qty: 2,
  outline: roundRectOutline(26, 520, 13),
  cornerRadius: 13,
  stitches: [
    { points: [[7, 14], [7, 506]], kind: 'stitch' },
    { points: [[19, 14], [19, 506]], kind: 'stitch' },
  ],
  folds: [],
  spec: '26×520 圆头带，共 2 条；双线缝合，端头反折 40mm 固定于前后片',
};

const b01Pocket: PatternPiece = {
  id: 'b01-pocket',
  name: '内贴袋',
  kind: 'lining',
  qty: 1,
  outline: roundRectOutline(200, 180, 8),
  cornerRadius: 8,
  stitches: [insetRoundRect(200, 180, 8, 5), line(10, 16, 190, 16, 'slot')],
  folds: [],
  spec: '200×180 内袋，袋口压线，缝于后片内侧',
};

const B01: Style = {
  id: 'ST-B01',
  code: 'B-01',
  name: '通勤托特包',
  category: '包袋',
  model: 'tote',
  description: '大容量通勤托特，100mm 侧围 + 硬底，双提手；正面 300×240 设计区适合品牌名、图案与大面积镭射箔。',
  width: 340,
  height: 280,
  depth: 110,
  faceWidth: B01_FACE_W,
  faceHeight: B01_FACE_H,
  pieces: [b01Front, b01Back, b01Side, b01Bottom, b01Strap, b01Pocket],
};

export const STYLES: Style[] = [W01, W02, B01];

export function getStyle(id: string): Style {
  return STYLES.find((s) => s.id === id) ?? STYLES[0];
}

/** 裁片外轮廓包围盒 */
export function pieceBBox(p: PatternPiece): { w: number; h: number } {
  let maxX = 0;
  let maxY = 0;
  for (const [x, y] of p.outline) {
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { w: maxX, h: maxY };
}
