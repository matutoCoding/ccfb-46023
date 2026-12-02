// ============================================================
// 金纹工坊 · 领域模型类型
// 所有尺寸单位均为毫米(mm)，坐标系统一：设计面左上角为原点，x 向右、y 向下
// ============================================================

export type Tanning = 'vegetable' | 'chrome'; // 植鞣 / 铬鞣

export type FoilKind = 'gold' | 'silver' | 'holo'; // 金箔 / 银箔 / 镭射箔
export type FoilOption = FoilKind | 'none'; // none = 仅压纹（盲压）

export interface Leather {
  id: string;
  name: string;
  tanning: Tanning;
  color: string; // 基础色 hex
  grain: number; // 纹理强度 0..1
  grainScale: number; // 纹理特征尺度 mm（越大纹路越粗）
  gloss: number; // 光泽 0..1（越高越亮，roughness 越低）
  thickness: number; // 厚度 mm
  origin: string; // 产地 / 皮种描述
  note: string;
  builtin?: boolean;
}

/** 版型上的缝线/标记折线（mm 坐标，相对所属裁片左上角） */
export interface Polyline {
  points: [number, number][];
  closed?: boolean;
  kind?: 'stitch' | 'fold' | 'slot' | 'edge';
}

export type PieceKind =
  | 'outer' // 外包皮（展开整片）
  | 'front'
  | 'back'
  | 'inner'
  | 'card' // 卡位片
  | 'gusset' // 围条 / 侧围
  | 'bottom'
  | 'strap' // 提手 / 肩带
  | 'lining'
  | 'pocket';

export interface PatternPiece {
  id: string;
  name: string;
  kind: PieceKind;
  qty: number;
  /** 裁片外轮廓多边形（mm，相对该片左上角） */
  outline: [number, number][];
  /** 圆角半径提示（用于 SVG/几何重建），0 表示直角 */
  cornerRadius?: number;
  /** 缝线位置 */
  stitches: Polyline[];
  /** 折痕线 */
  folds: Polyline[];
  /** 工艺备注（针距、边距等） */
  spec: string;
}

export type ModelKind = 'bifold' | 'longwallet' | 'tote';

export interface Style {
  id: string;
  code: string; // 款号
  name: string;
  category: '短夹' | '长夹' | '包袋';
  model: ModelKind;
  description: string;
  /** 成品外形尺寸 mm */
  width: number;
  height: number;
  depth: number;
  /** 可设计正面区域尺寸 mm（与打印稿、3D 设计面 UV 严格一致） */
  faceWidth: number;
  faceHeight: number;
  pieces: PatternPiece[];
}

export type FontKey = 'serif' | 'sans' | 'script' | 'song' | 'mono';

export interface FontDef {
  key: FontKey;
  label: string;
  family: string; // CSS font-family
}

export type ShapeKind =
  | 'rect'
  | 'roundRect'
  | 'circle'
  | 'star'
  | 'diamond'
  | 'heart'
  | 'line';

export interface DesignElement {
  id: string;
  type: 'text' | 'shape';
  /** 中心坐标 mm（设计面坐标系） */
  x: number;
  y: number;
  /** 包围盒尺寸 mm */
  w: number;
  h: number;
  rotation: number; // 角度
  // —— 文字 ——
  text?: string;
  font?: FontKey;
  fontSize?: number; // 字高 mm（em 尺寸）
  letterSpacing?: number; // mm
  bold?: boolean;
  italic?: boolean;
  // —— 图形 ——
  shape?: ShapeKind;
  lineWidth?: number; // line 形状的粗细 mm
  // —— 工艺 ——
  foil: FoilOption; // 箔材；none 表示仅压纹
  depth: number; // 该元素压纹深度 mm 0..1.2
}

export interface DesignDoc {
  styleId: string;
  faceWidth: number;
  faceHeight: number;
  /** 默认压纹深度 mm */
  embossDepth: number;
  elements: DesignElement[];
  updatedAt: number;
}

export type OrderStatus = 'pending' | 'designing' | 'proofing' | 'producing' | 'done';

export interface Order {
  id: string;
  customer: string;
  phone: string;
  styleId: string;
  leatherId: string;
  dueDate: string; // YYYY-MM-DD
  qty: number;
  status: OrderStatus;
  note: string;
  design: DesignDoc;
  createdAt: number;
}

export const FONT_LIST: FontDef[] = [
  { key: 'serif', label: '衬线 · 烫金经典', family: '"Times New Roman", "Noto Serif SC", "SimSun", serif' },
  { key: 'song', label: '宋体 · 中文正楷', family: '"SimSun", "Songti SC", "Noto Serif SC", serif' },
  { key: 'sans', label: '黑体 · 现代无衬线', family: '"Arial", "Microsoft YaHei", "PingFang SC", sans-serif' },
  { key: 'script', label: '花体 · 手写签名', family: '"Brush Script MT", "Segoe Script", "Snell Roundhand", cursive' },
  { key: 'mono', label: '等宽 · 编号铭牌', family: '"Courier New", "Consolas", monospace' },
];

export function fontFamilyOf(key: FontKey | undefined): string {
  return (FONT_LIST.find((f) => f.key === key) ?? FONT_LIST[0]).family;
}

export const FOIL_META: Record<FoilKind, { label: string; color: string; rough: number; desc: string }> = {
  gold: { label: '金箔', color: '#d9a441', rough: 0.16, desc: '黄铜色金属箔，经典烫金' },
  silver: { label: '银箔', color: '#d7dbe2', rough: 0.12, desc: '亮银金属箔，冷调高光' },
  holo: { label: '镭射箔', color: '#b98cff', rough: 0.22, desc: '彩虹衍射箔，视角变色' },
};

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; cls: string }> = {
  pending: { label: '待处理', cls: 'st-pending' },
  designing: { label: '设计中', cls: 'st-designing' },
  proofing: { label: '打样中', cls: 'st-proofing' },
  producing: { label: '生产中', cls: 'st-producing' },
  done: { label: '已完成', cls: 'st-done' },
};
