/**
 * 演示测试数据：5 种皮料、3 个款式（短款两折钱包 / 长款拉链钱包 / 通勤托特包）、
 * 4 个订单与 4 套完整烫金压纹设计。首次打开 IndexedDB 为空时写入；
 * 也可在订单页「重置演示数据」重新播种。
 */
import type {
  DBRecord, DesignDoc, DesignElement, Leather, Order, StitchPath, StyleDef,
  CraftKind, FontSpec
} from '../core/types';
import { FONT_LIBRARY, layoutText } from '../design/text';
import { getPattern } from '../design/patterns';

/* ---------------- 缝线路径工具（件局部 mm 坐标） ---------------- */

function roundRectPoints(x: number, y: number, w: number, h: number, r: number, seg = 5): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const arcs: Array<[number, number, number, number]> = [
    [x + w - r, y + r, -Math.PI / 2, 0], // 右上
    [x + w - r, y + h - r, 0, Math.PI / 2], // 右下
    [x + r, y + h - r, Math.PI / 2, Math.PI], // 左下
    [x + r, y + r, Math.PI, Math.PI * 1.5] // 左上
  ];
  for (const [cx, cy, a0, a1] of arcs) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return pts;
}

let stitchSeq = 0;
function stitch(
  points: Array<[number, number]>,
  closed: boolean,
  pitchMm = 4,
  stitchLenMm = 2.6,
  color = '#e8d9b8'
): StitchPath {
  stitchSeq += 1;
  return { id: `st_${stitchSeq}`, points, closed, pitchMm, stitchLenMm, color };
}

function rrStitch(inset: number, w: number, h: number, r: number, pitch = 4, len = 2.6): StitchPath {
  return stitch(roundRectPoints(inset, inset, w - inset * 2, h - inset * 2, Math.max(1, r - inset * 0.4)), true, pitch, len);
}

function lineStitch(x1: number, y1: number, x2: number, y2: number, pitch = 3.4, len = 2.2): StitchPath {
  return stitch([[x1, y1], [x2, y2]], false, pitch, len);
}

/* ---------------- 皮料（5 种，植鞣/铬鞣/复合都有） ---------------- */

export const SEED_LEATHERS: Leather[] = [
  {
    id: 'L-VEG-01',
    name: '意大利植鞣头层牛皮 · 原色蜜蜡',
    supplier: 'Toscana Conceria（托斯卡纳）',
    tanning: 'veg',
    texture: 'grain',
    colorHex: '#C08A4E',
    colorName: '原色蜜蜡棕',
    gloss: 0.28,
    thicknessMm: 1.5,
    grainScaleMm: 1.15,
    pricePerSqFt: 38,
    stockSqFt: 86,
    seed: 101,
    note: '温带牧牛皮，植物单宁鞣制 45 天，随使用逐渐包浆变色；适合烫金与深压纹。'
  },
  {
    id: 'L-VEG-02',
    name: '日本枥木植鞣革 · 深棕',
    supplier: '栃木レザー（Tochigi）',
    tanning: 'veg',
    texture: 'smooth',
    colorHex: '#6B4226',
    colorName: '枥木深咖',
    gloss: 0.34,
    thicknessMm: 1.8,
    grainScaleMm: 0.9,
    pricePerSqFt: 52,
    stockSqFt: 42,
    seed: 202,
    note: '紧密细腻、油脂丰富，压纹边缘清晰，烫金附着力好。'
  },
  {
    id: 'L-CHR-03',
    name: '意大利铬鞣纳帕皮 · 雅黑',
    supplier: 'La Perla Azzurra',
    tanning: 'chrome',
    texture: 'smooth',
    colorHex: '#191A1E',
    colorName: '雅黑',
    gloss: 0.62,
    thicknessMm: 1.1,
    grainScaleMm: 0.55,
    pricePerSqFt: 45,
    stockSqFt: 120,
    seed: 303,
    note: '纳帕柔滑、涂层薄，银箔与镭射箔反光表现最佳；压纹建议中等深度。'
  },
  {
    id: 'L-CHR-04',
    name: '国产头层荔枝纹牛皮 · 酒红',
    supplier: '广州狮岭 · 华峰皮业',
    tanning: 'chrome',
    texture: 'pebble',
    colorHex: '#7C2F3C',
    colorName: '波尔多酒红',
    gloss: 0.45,
    thicknessMm: 1.3,
    grainScaleMm: 2.4,
    pricePerSqFt: 26,
    stockSqFt: 200,
    seed: 404,
    note: '荔枝纹颗粒饱满，自带纹理层次；压纹深度需超过粒面峰高才明显。'
  },
  {
    id: 'L-CMB-05',
    name: '山羊皮 · 墨绿细纹',
    supplier: '海宁皮革 · 山羊皮分厂',
    tanning: 'combination',
    texture: 'grain',
    colorHex: '#26463A',
    colorName: '森林墨绿',
    gloss: 0.5,
    thicknessMm: 0.9,
    grainScaleMm: 0.45,
    pricePerSqFt: 33,
    stockSqFt: 64,
    seed: 505,
    note: '山羊皮纤维细密、强度高，适合精细小字与镭射箔；厚度薄，压纹深度控制在 0.5mm 内。'
  }
];

/* ---------------- 款式 / 版型（3 种） ---------------- */

export const SEED_STYLES: StyleDef[] = [
  {
    id: 'S-BIFOLD',
    name: '短款两折钱包',
    category: 'wallet',
    tagline: '经典横款两折 · 外皮整片对折',
    description:
      '外皮为一整片 230×108mm 头层皮，中线对折成约 100×108mm 短夹；内贴左右两片带卡位与零钱袋。装饰面为外皮前盖 92×96mm 区域，右侧为对折脊位。',
    sheetW: 360,
    sheetH: 300,
    pieces: [
      {
        id: 'p_outer', name: '外皮整片', qty: 1, role: 'outer', w: 230, h: 108,
        shape: { type: 'rect', radiusMm: 6 }, layoutX: 16, layoutY: 16,
        leatherRole: '外皮 · 头层主皮',
        stitches: [rrStitch(6, 230, 108, 6, 4.2, 2.8)],
        note: '中线 x=115 为对折线，对折区 x=100~130 保留自然弯曲，不可裁断。'
      },
      {
        id: 'p_inner_l', name: '左内贴（带卡位）', qty: 1, role: 'inner', w: 98, h: 100,
        shape: { type: 'rect', radiusMm: 4 }, layoutX: 16, layoutY: 140,
        leatherRole: '内里 · 同皮或内衬',
        stitches: [
          rrStitch(4, 98, 100, 4, 3.6, 2.2),
          lineStitch(12, 30, 86, 30),
          lineStitch(12, 48, 86, 48),
          lineStitch(12, 66, 86, 66)
        ],
        note: '三条卡位插口线，卡位片下沿埋缝。'
      },
      {
        id: 'p_inner_r', name: '右内贴（钞位）', qty: 1, role: 'inner', w: 98, h: 100,
        shape: { type: 'rect', radiusMm: 4 }, layoutX: 126, layoutY: 140,
        stitches: [rrStitch(4, 98, 100, 4, 3.6, 2.2), lineStitch(12, 22, 86, 22)],
        note: '大钞位开口线。'
      },
      {
        id: 'p_card', name: '卡位片', qty: 3, role: 'pocket', w: 90, h: 50,
        shape: { type: 'rect', radiusMm: 3 }, layoutX: 240, layoutY: 140,
        stitches: [rrStitch(3, 90, 50, 3, 3.2, 2.0)]
      },
      {
        id: 'p_coin', name: '零钱袋', qty: 1, role: 'pocket', w: 96, h: 64,
        shape: { type: 'rect', radiusMm: 4 }, layoutX: 240, layoutY: 205,
        stitches: [rrStitch(4, 96, 64, 4, 3.6, 2.2), lineStitch(10, 12, 86, 12, 3.2, 2.0)],
        note: '上口预留拉链或按扣位。'
      }
    ],
    decoration: { pieceId: 'p_outer', w: 92, h: 96, offsetX: 4, offsetY: 6, radiusMm: 5, foldEdge: 'right' },
    model: {
      kind: 'bifold', totalW: 230, heightH: 108, coverW: 100, hingeW: 30,
      cornerR: 6, defaultAngleDeg: 150, thicknessMm: 1.2, bodyThicknessMm: 18
    },
    craftHint: '前盖烫金/压纹；对折脊位 30mm 内不安排大字。'
  },

  {
    id: 'S-ZIP',
    name: '长款拉链钱包',
    category: 'wallet',
    tagline: '190×100mm 长款 · 环绕拉链',
    description:
      '长款拉链钱夹，前后片 190×100mm 圆角 14mm，四周 28mm 围条装拉链；前片为装饰面 168×80mm。内含隔层与 4 片卡位。',
    sheetW: 580,
    sheetH: 340,
    pieces: [
      {
        id: 'p_front', name: '前片（装饰面）', qty: 1, role: 'outer', w: 190, h: 100,
        shape: { type: 'rect', radiusMm: 14 }, layoutX: 20, layoutY: 20,
        leatherRole: '外皮 · 主展示面',
        stitches: [rrStitch(8, 190, 100, 14, 4.2, 2.8)],
        note: '烫金压纹区域居中，距边线 ≥10mm。'
      },
      {
        id: 'p_back', name: '后片', qty: 1, role: 'outer', w: 190, h: 100,
        shape: { type: 'rect', radiusMm: 14 }, layoutX: 20, layoutY: 140,
        stitches: [rrStitch(8, 190, 100, 14, 4.2, 2.8)]
      },
      {
        id: 'p_inner', name: '内隔层', qty: 1, role: 'lining', w: 180, h: 92,
        shape: { type: 'rect', radiusMm: 8 }, layoutX: 230, layoutY: 20,
        stitches: [rrStitch(5, 180, 92, 8, 3.6, 2.2), lineStitch(10, 30, 170, 30), lineStitch(10, 52, 170, 52)]
      },
      {
        id: 'p_cardz', name: '卡位片', qty: 4, role: 'pocket', w: 86, h: 48,
        shape: { type: 'rect', radiusMm: 3 }, layoutX: 230, layoutY: 128,
        stitches: [rrStitch(3, 86, 48, 3, 3.2, 2.0)]
      },
      {
        id: 'p_gusset', name: '围条（侧墙）', qty: 1, role: 'gusset', w: 540, h: 28,
        shape: { type: 'strip', radiusMm: 6 }, layoutX: 20, layoutY: 262,
        leatherRole: '围条 · 同外皮',
        stitches: [lineStitch(8, 7, 532, 7, 4, 2.6), lineStitch(8, 21, 532, 21, 4, 2.6)],
        note: '两条线夹拉链布带；长度按周长放样，转角处打剪口。'
      },
      {
        id: 'p_zip', name: '拉链布带（配件）', qty: 1, role: 'zipper', w: 520, h: 22,
        shape: { type: 'strip', radiusMm: 2 }, layoutX: 20, layoutY: 300,
        stitches: [],
        note: '#5 尼龙/金属拉链，配金属拉头。'
      }
    ],
    decoration: { pieceId: 'p_front', w: 168, h: 80, offsetX: 11, offsetY: 10, radiusMm: 10, foldEdge: 'none' },
    model: { kind: 'zipwallet', w: 190, h: 100, depth: 28, cornerR: 14, domeMm: 2.2 },
    craftHint: '前片平面度好，适合大面积镭射箔；围条不做烫印。'
  },

  {
    id: 'S-TOTE',
    name: '通勤托特包',
    category: 'bag',
    tagline: '320×280×120mm · 侧底围合 · 双提手',
    description:
      '通勤托特包：前后片 320×280mm 圆角 18mm，两片 120×280 侧片与 320×120 底片围合，双提手长 420mm、宽 24mm。前片装饰面 260×220mm，适合品牌标识与图案烫印。',
    sheetW: 760,
    sheetH: 540,
    pieces: [
      {
        id: 'p_front', name: '前片（装饰面）', qty: 1, role: 'outer', w: 320, h: 280,
        shape: { type: 'rect', radiusMm: 18 }, layoutX: 20, layoutY: 20,
        leatherRole: '外皮 · 主展示面',
        stitches: [rrStitch(10, 320, 280, 18, 5, 3.2)],
        note: '品牌烫印区居中，距边 ≥30mm；提手固定位在上沿内侧。'
      },
      {
        id: 'p_back', name: '后片', qty: 1, role: 'outer', w: 320, h: 280,
        shape: { type: 'rect', radiusMm: 18 }, layoutX: 360, layoutY: 20,
        stitches: [rrStitch(10, 320, 280, 18, 5, 3.2)]
      },
      {
        id: 'p_side', name: '侧片', qty: 2, role: 'gusset', w: 120, h: 280,
        shape: { type: 'rect', radiusMm: 16 }, layoutX: 20, layoutY: 320,
        stitches: [rrStitch(8, 120, 280, 16, 4.6, 3)]
      },
      {
        id: 'p_bottom', name: '底片', qty: 1, role: 'bottom', w: 320, h: 120,
        shape: { type: 'rect', radiusMm: 16 }, layoutX: 160, layoutY: 320,
        stitches: [rrStitch(8, 320, 120, 16, 4.6, 3)]
      },
      {
        id: 'p_handle', name: '提手', qty: 2, role: 'handle', w: 420, h: 24,
        shape: { type: 'strip', radiusMm: 12 }, layoutX: 20, layoutY: 470,
        leatherRole: '提手 · 双层对贴',
        stitches: [lineStitch(10, 6, 410, 6, 4.5, 2.8), lineStitch(10, 18, 410, 18, 4.5, 2.8)],
        note: '两端 40mm 回折固定于前后片内侧，打枣加固。'
      },
      {
        id: 'p_pocket', name: '内贴袋', qty: 1, role: 'pocket', w: 220, h: 170,
        shape: { type: 'rect', radiusMm: 8 }, layoutX: 500, layoutY: 320,
        stitches: [rrStitch(6, 220, 170, 8, 4, 2.6), lineStitch(12, 14, 208, 14)]
      }
    ],
    decoration: { pieceId: 'p_front', w: 260, h: 220, offsetX: 30, offsetY: 30, radiusMm: 12, foldEdge: 'none' },
    model: {
      kind: 'tote', w: 320, h: 280, depth: 120, cornerR: 18, domeMm: 4,
      handleDropMm: 150, handleSpanMm: 180, handleWidthMm: 24
    },
    craftHint: '大面积图案建议分版烫印；深压纹需配合 1.3mm 以上皮料。'
  }
];

/* ---------------- 订单（4 个） ---------------- */

const NOW = Date.now();
export const SEED_ORDERS: Order[] = [
  {
    id: 'O-20261201-01', code: 'ORD-20261201-01', customer: '林晚晴', contact: '138****6621',
    styleId: 'S-BIFOLD', leatherId: 'L-VEG-01', qty: 1, dueDate: '2026-12-20',
    status: 'sampling', amount: 680, note: '生日礼物，要求金字雅致；先出打样确认烫金位置。',
    createdAt: NOW - 86400000 * 3
  },
  {
    id: 'O-20261202-02', code: 'ORD-20261202-02', customer: '半山咖啡 BANSHAN COFFEE', contact: '王店长 139****0872',
    styleId: 'S-TOTE', leatherId: 'L-VEG-02', qty: 6, dueDate: '2026-12-28',
    status: 'confirmed', amount: 5400, note: '门店开业伴手礼，品牌标识烫金 + 山峦图案压纹，需同批无色差。',
    createdAt: NOW - 86400000 * 2
  },
  {
    id: 'O-20261203-03', code: 'ORD-20261203-03', customer: '陈默', contact: 'chenmo@example.com',
    styleId: 'S-ZIP', leatherId: 'L-CHR-03', qty: 1, dueDate: '2026-12-15',
    status: 'draft', amount: 890, note: '自用长款钱包，银箔英文名 + 菱形深压纹。',
    createdAt: NOW - 86400000
  },
  {
    id: 'O-20261204-04', code: 'ORD-20261204-04', customer: '沈星 & 陆野（婚礼定制）', contact: '137****3309',
    styleId: 'S-BIFOLD', leatherId: 'L-CMB-05', qty: 2, dueDate: '2026-12-30',
    status: 'producing', amount: 1560, note: '婚礼回礼对夹，镭射箔花卉 + 两人名字与婚期。',
    createdAt: NOW
  }
];

/* ---------------- 设计元素构造助手 ---------------- */

function textEl(
  id: string, text: string, font: FontSpec, fontSizeMm: number,
  x: number, y: number, craft: CraftKind, depthMm: number,
  letterSpacingMm = 0, rotation = 0
): DesignElement {
  const layout = layoutText(text, font, fontSizeMm, letterSpacingMm, 1.25);
  return {
    id, kind: 'text', x, y, w: Math.round(layout.widthMm * 100) / 100, h: Math.round(layout.heightMm * 100) / 100,
    rotation, depthMm, craft, text, font, fontSizeMm, letterSpacingMm, lineHeight: 1.25, opacity: 1
  };
}

function patternEl(
  id: string, patternId: string, x: number, y: number, heightMm: number,
  craft: CraftKind, depthMm: number, rotation = 0
): DesignElement {
  const def = getPattern(patternId);
  const w = heightMm * def.aspect;
  return {
    id, kind: 'pattern', patternId, x, y,
    w: Math.round(w * 100) / 100, h: heightMm, rotation, depthMm, craft, opacity: 1
  };
}

function designFor(order: Order, index: number, elements: DesignElement[], name: string): DesignDoc {
  const style = SEED_STYLES.find((s) => s.id === order.styleId)!;
  const d = style.decoration;
  return {
    id: `D-${order.id.slice(2)}`,
    name,
    orderId: order.id,
    styleId: style.id,
    panelPieceId: d.pieceId,
    panelW: d.w,
    panelH: d.h,
    defaultDepthMm: 0.55,
    elements,
    createdAt: SEED_ORDERS[index].createdAt + 60000,
    updatedAt: NOW
  };
}

export function buildSeedDesigns(): DesignDoc[] {
  const song = FONT_LIBRARY[0];
  const hei = FONT_LIBRARY[1];
  const kai = FONT_LIBRARY[2];
  const georgia = FONT_LIBRARY[3];
  const script = FONT_LIBRARY[4];
  const arial = FONT_LIBRARY[5];

  const d1 = designFor(SEED_ORDERS[0], 0, [
    // 92×96 面板：顶部星 + 月桂枝环 + 姓名 + 英文小字
    patternEl('el_d1_laurel', 'laurel', 46, 55, 70, 'gold', 0.45, 0),
    patternEl('el_d1_star', 'star', 46, 12, 7.5, 'gold', 0.3, 0),
    textEl('el_d1_name', '林晚晴', song, 13.5, 46, 40, 'gold', 0.5, 1.0),
    textEl('el_d1_en', 'LIN WANQING', georgia, 4.2, 46, 57, 'gold', 0.35, 1.4)
  ], '林晚晴 · 金色姓名 + 月桂枝');

  const d2 = designFor(SEED_ORDERS[1], 1, [
    // 260×220 托特前片：双线边框 + 山峦 + 品牌名 + 英文
    patternEl('el_d2_frame', 'frame', 130, 110, 188, 'gold', 0.4),
    patternEl('el_d2_mountain', 'mountain', 130, 72, 58, 'gold', 0.8),
    textEl('el_d2_brand', '半山咖啡', hei, 27, 130, 132, 'gold', 0.6, 2.5),
    textEl('el_d2_en', 'BANSHAN COFFEE', arial, 8, 130, 162, 'gold', 0.4, 3.5),
    textEl('el_d2_since', 'SINCE 2026 · 手作烘焙', song, 6, 130, 184, 'gold', 0.35, 1.2)
  ], '半山咖啡 · 品牌山峦烫金稿');

  const d3 = designFor(SEED_ORDERS[2], 2, [
    // 168×80 拉链钱包前片：菱形深压纹 + 银箔英文名
    patternEl('el_d3_diamond', 'diamond', 34, 40, 46, 'emboss', 0.85),
    textEl('el_d3_name', 'CHEN MO', georgia, 15, 108, 36, 'silver', 0.45, 2.2),
    textEl('el_d3_sub', 'HANDCRAFTED · 2026', arial, 4.2, 108, 56, 'silver', 0.3, 1.4)
  ], '陈默 · 银箔字 + 菱形压纹');

  const d4 = designFor(SEED_ORDERS[3], 3, [
    // 92×96 短夹：镭射花卉 + 楷体名字 + 花体婚期
    patternEl('el_d4_floral', 'floral', 46, 44, 62, 'holographic', 0.5),
    textEl('el_d4_names', '沈星 · 陆野', kai, 12.5, 46, 52, 'holographic', 0.5, 0.8),
    textEl('el_d4_date', '2026.12.31', script, 7.5, 46, 70, 'holographic', 0.35, 1.0),
    patternEl('el_d4_star1', 'star', 16, 18, 8, 'holographic', 0.3),
    patternEl('el_d4_star2', 'star', 76, 18, 8, 'holographic', 0.3)
  ], '星野婚礼 · 镭射花卉对夹');

  return [d1, d2, d3, d4];
}

export function createSeedDatabase(): DBRecord {
  return {
    leathers: SEED_LEATHERS.map((l) => ({ ...l })),
    styles: SEED_STYLES.map((s) => ({ ...s, pieces: s.pieces.map((p) => ({ ...p, stitches: p.stitches.map((st) => ({ ...st, points: st.points.map((q) => [q[0], q[1]] as [number, number]) })) })) })),
    orders: SEED_ORDERS.map((o) => ({ ...o })),
    designs: buildSeedDesigns()
  };
}
