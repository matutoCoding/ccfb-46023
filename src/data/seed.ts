// ============================================================
// 种子数据：5 种皮料 + 5 张测试订单（含设计稿）
// ============================================================
import type { DesignDoc, DesignElement, Leather, Order } from '../types';

export const LEATHERS: Leather[] = [
  {
    id: 'L-001',
    name: '意大利植鞣头层牛皮 · 原色',
    tanning: 'vegetable',
    color: '#C99A63',
    grain: 0.5,
    grainScale: 0.9,
    gloss: 0.28,
    thickness: 1.4,
    origin: '意大利托斯卡纳 · 头层肩颈',
    note: '天然植物鞣制，随使用变色包浆；毛孔清晰，适合盲压与复古烫金。',
    builtin: true,
  },
  {
    id: 'L-002',
    name: '植鞣疯马皮 · 焦糖棕',
    tanning: 'vegetable',
    color: '#8A5A33',
    grain: 0.72,
    grainScale: 1.7,
    gloss: 0.46,
    thickness: 1.6,
    origin: '美国 / 重油浸植鞣',
    note: '油蜡浸润，刮擦产生变色纹理；纹路粗犷，压纹立体感强，烫金附着力好。',
    builtin: true,
  },
  {
    id: 'L-003',
    name: '铬鞣纳帕羊皮 · 墨黑',
    tanning: 'chrome',
    color: '#26262B',
    grain: 0.32,
    grainScale: 0.45,
    gloss: 0.58,
    thickness: 0.9,
    origin: '法国 · 羔羊纳帕',
    note: '细腻如绸，柔软轻薄；表面致密，金箔高光最锐利，适合精细字模。',
    builtin: true,
  },
  {
    id: 'L-004',
    name: '铬鞣头层牛皮 · 酒红',
    tanning: 'chrome',
    color: '#6E1F2B',
    grain: 0.52,
    grainScale: 0.95,
    gloss: 0.62,
    thickness: 1.2,
    origin: '意大利 · 树膏铬结合',
    note: '饱满酒红染透，半光涂层；与金箔/镭射箔对比强烈，女包常用。',
    builtin: true,
  },
  {
    id: 'L-005',
    name: '植鞣牛皮 · 墨绿',
    tanning: 'vegetable',
    color: '#2F4A3C',
    grain: 0.6,
    grainScale: 1.25,
    gloss: 0.36,
    thickness: 1.5,
    origin: '日本枥木 · 植鞣',
    note: '深绿染透，粒面饱满；压纹边缘阴影清晰，搭配银箔冷调高级。',
    builtin: true,
  },
];

let eid = 0;
export function eid_(prefix = 'el'): string {
  eid += 1;
  return `${prefix}-${Date.now().toString(36)}-${eid}`;
}

function el(e: Partial<DesignElement> & Pick<DesignElement, 'type' | 'x' | 'y' | 'w' | 'h'>): DesignElement {
  return {
    id: eid_(),
    rotation: 0,
    foil: 'gold',
    depth: 0.45,
    ...e,
  } as DesignElement;
}

function doc(styleId: string, faceWidth: number, faceHeight: number, embossDepth: number, elements: DesignElement[]): DesignDoc {
  return { styleId, faceWidth, faceHeight, embossDepth, elements, updatedAt: Date.now() };
}

function order(o: Omit<Order, 'createdAt'>): Order {
  return { ...o, createdAt: Date.now() - Math.floor(Math.random() * 86400000 * 20) };
}

export const SEED_ORDERS: Order[] = [
  order({
    id: 'SO-20261128-001',
    customer: '林晚晴',
    phone: '138****6621',
    styleId: 'ST-W01',
    leatherId: 'L-002',
    dueDate: '2026-12-10',
    qty: 1,
    status: 'producing',
    note: '生日礼物，客户要求金箔姓名缩写 + 小星星，字体要古典。',
    design: doc('ST-W01', 100, 86, 0.45, [
      el({ type: 'text', x: 50, y: 36, w: 52, h: 20, text: 'W.Q.L', font: 'serif', fontSize: 17, letterSpacing: 1.5, bold: true, foil: 'gold', depth: 0.5 }),
      el({ type: 'shape', shape: 'star', x: 50, y: 62, w: 13, h: 13, foil: 'gold', depth: 0.5 }),
      el({ type: 'text', x: 50, y: 76, w: 40, h: 6, text: 'EST. 2026', font: 'sans', fontSize: 4.6, letterSpacing: 1.2, foil: 'silver', depth: 0.35 }),
    ]),
  }),
  order({
    id: 'SO-20261201-002',
    customer: '陈墨',
    phone: '139****0817',
    styleId: 'ST-W02',
    leatherId: 'L-003',
    dueDate: '2026-12-18',
    qty: 2,
    status: 'proofing',
    note: '工作室品牌单，两件同稿；黑皮金箔要亮，先打一只样确认温度。',
    design: doc('ST-W02', 180, 86, 0.5, [
      el({ type: 'text', x: 90, y: 34, w: 96, h: 22, text: 'CHEN MO', font: 'serif', fontSize: 15, letterSpacing: 3, bold: true, foil: 'gold', depth: 0.55 }),
      el({ type: 'shape', shape: 'diamond', x: 90, y: 58, w: 11, h: 11, foil: 'gold', depth: 0.55 }),
      el({ type: 'text', x: 90, y: 74, w: 60, h: 12, text: '墨', font: 'song', fontSize: 11, bold: true, foil: 'gold', depth: 0.6 }),
    ]),
  }),
  order({
    id: 'SO-20261202-003',
    customer: '苏槿',
    phone: '137****3390',
    styleId: 'ST-B01',
    leatherId: 'L-004',
    dueDate: '2026-12-25',
    qty: 1,
    status: 'designing',
    note: '圣诞季通勤包，想要镭射箔大 logo + 爱心压纹，关注镭射变色效果。',
    design: doc('ST-B01', 300, 240, 0.6, [
      el({ type: 'text', x: 150, y: 96, w: 150, h: 40, text: 'SU JIN', font: 'script', fontSize: 30, italic: true, foil: 'holo', depth: 0.6 }),
      el({ type: 'shape', shape: 'heart', x: 150, y: 168, w: 46, h: 42, foil: 'gold', depth: 0.7 }),
      el({ type: 'text', x: 150, y: 214, w: 120, h: 12, text: 'ATELIER · HANDMADE', font: 'sans', fontSize: 7, letterSpacing: 2.5, foil: 'holo', depth: 0.4 }),
    ]),
  }),
  order({
    id: 'SO-20261203-004',
    customer: '周野',
    phone: '186****7745',
    styleId: 'ST-W01',
    leatherId: 'L-001',
    dueDate: '2026-12-08',
    qty: 1,
    status: 'pending',
    note: '原色植鞣，不要箔，只做深压纹 monogram，靠阴影出效果；交期紧。',
    design: doc('ST-W01', 100, 86, 0.75, [
      el({ type: 'text', x: 50, y: 40, w: 58, h: 30, text: 'Z.Y', font: 'serif', fontSize: 26, bold: true, foil: 'none', depth: 0.85 }),
      el({ type: 'shape', shape: 'circle', x: 50, y: 40, w: 44, h: 44, foil: 'none', depth: 0.5 }),
      el({ type: 'text', x: 50, y: 72, w: 44, h: 7, text: 'ZHOU YE', font: 'mono', fontSize: 5, letterSpacing: 1, foil: 'none', depth: 0.6 }),
    ]),
  }),
  order({
    id: 'SO-20261203-005',
    customer: '何知远',
    phone: '135****9926',
    styleId: 'ST-W02',
    leatherId: 'L-005',
    dueDate: '2026-12-20',
    qty: 3,
    status: 'pending',
    note: '三款同稿批量；墨绿皮配银箔，加一颗星和横线装饰。',
    design: doc('ST-W02', 180, 86, 0.5, [
      el({ type: 'text', x: 90, y: 38, w: 60, h: 26, text: 'HE', font: 'serif', fontSize: 22, bold: true, foil: 'silver', depth: 0.5 }),
      el({ type: 'shape', shape: 'star', x: 90, y: 62, w: 12, h: 12, foil: 'silver', depth: 0.5 }),
      el({ type: 'shape', shape: 'line', x: 90, y: 76, w: 120, h: 2, lineWidth: 0.8, foil: 'silver', depth: 0.4 }),
    ]),
  }),
];
