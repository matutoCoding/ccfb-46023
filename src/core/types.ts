/**
 * 全局领域类型 —— 所有尺寸一律使用毫米(mm)。
 * 坐标约定：设计面板坐标系原点在面板左上角，x 向右、y 向下；
 * 元素的 x/y 为包围盒中心；rotation 为绕中心的角度（度，顺时针）。
 */

export type FoilKind = 'gold' | 'silver' | 'holographic';
/** 元素工艺：三种箔，或纯压纹(noFoil) */
export type CraftKind = FoilKind | 'emboss';

export type TanningKind = 'veg' | 'chrome' | 'combination';
export type LeatherTextureKind =
  | 'smooth' // 平纹/纳帕
  | 'pebble' // 荔枝纹
  | 'grain' // 自然摔纹/细粒面
  | 'suede' // 绒面
  | 'croc'; // 鳄鱼/压花鳞纹

export interface Leather {
  id: string;
  name: string;
  supplier: string;
  tanning: TanningKind;
  texture: LeatherTextureKind;
  colorHex: string;
  colorName: string;
  /** 光泽 0(哑光) ~ 1(亮面)，映射到 PBR roughness */
  gloss: number;
  /** 厚度 mm */
  thicknessMm: number;
  /** 纹理单元特征尺寸 mm（程序化皮纹平铺尺度） */
  grainScaleMm: number;
  /** 单价 元/平方英尺 */
  pricePerSqFt: number;
  /** 库存 平方英尺 */
  stockSqFt: number;
  /** 程序化纹理随机种子 */
  seed: number;
  note?: string;
}

export type ElementKind = 'text' | 'pattern';

export interface FontSpec {
  /** CSS font-family 栈 */
  family: string;
  label: string;
  weight: number;
  italic?: boolean;
}

export interface DesignElement {
  id: string;
  kind: ElementKind;
  /** 中心位置 mm（面板坐标） */
  x: number;
  y: number;
  /** 未旋转包围盒尺寸 mm */
  w: number;
  h: number;
  /** 旋转角度（度） */
  rotation: number;
  /** 压纹深度 mm（0~1.2） */
  depthMm: number;
  /** 工艺：金/银/镭射箔 或 纯压纹 */
  craft: CraftKind;
  /** 文字内容（可含 \n 多行） */
  text?: string;
  font?: FontSpec;
  /** 文字字号 mm（em）；w/h 为排版后的实际包围盒 */
  fontSizeMm?: number;
  /** 字距 mm */
  letterSpacingMm?: number;
  /** 行高倍数 */
  lineHeight?: number;
  /** 图案库 id */
  patternId?: string;
  /** 不透明度 0.2~1 */
  opacity?: number;
}

export interface DesignDoc {
  id: string;
  name: string;
  orderId: string | null;
  styleId: string;
  /** 装饰面所在版型件 id */
  panelPieceId: string;
  /** 装饰面板尺寸 mm（与版型装饰区、3D UV、打印稿严格一致） */
  panelW: number;
  panelH: number;
  defaultDepthMm: number;
  elements: DesignElement[];
  createdAt: number;
  updatedAt: number;
}

export type OrderStatus = 'draft' | 'sampling' | 'confirmed' | 'producing' | 'done';

export interface Order {
  id: string;
  code: string;
  customer: string;
  contact?: string;
  styleId: string;
  leatherId: string;
  qty: number;
  /** 交期 ISO yyyy-mm-dd */
  dueDate: string;
  status: OrderStatus;
  amount?: number;
  note?: string;
  createdAt: number;
}

/** 版型缝线：件局部坐标(mm)中的路径 */
export interface StitchPath {
  id: string;
  points: Array<[number, number]>;
  closed: boolean;
  /** 针距 mm */
  pitchMm: number;
  /** 线长 mm */
  stitchLenMm: number;
  color?: string;
}

export type PieceShape =
  | { type: 'rect'; radiusMm: number }
  | { type: 'polygon'; points: Array<[number, number]> }
  | { type: 'strip'; radiusMm: number };

export interface PatternPiece {
  id: string;
  name: string;
  qty: number;
  /** 皮料角色 */
  role: 'outer' | 'lining' | 'inner' | 'gusset' | 'bottom' | 'handle' | 'pocket' | 'zipper';
  shape: PieceShape;
  /** 包围盒 mm */
  w: number;
  h: number;
  /** 在展开排版图（sheet）上的位置与旋转，mm */
  layoutX: number;
  layoutY: number;
  layoutRotate?: number;
  /** 该件使用的皮料角色说明（外皮/内里…） */
  leatherRole?: string;
  stitches: StitchPath[];
  note?: string;
}

export interface DecorationPanel {
  pieceId: string;
  /** 设计面板尺寸 mm */
  w: number;
  h: number;
  /** 相对件局部原点的偏移（默认 0,0 即件包围盒原点） */
  offsetX: number;
  offsetY: number;
  /** 面板轮廓圆角 mm（打印/3D 裁片轮廓） */
  radiusMm: number;
  /** 折边方向提示：'none' | 'right' | 'left' | 'top' | 'bottom'，用于打印稿标折线 */
  foldEdge?: 'none' | 'right' | 'left' | 'top' | 'bottom';
}

/** 3D 产品几何配置 */
export type ModelConfig =
  | {
      kind: 'bifold';
      /** 外皮展开总宽 mm（= 2*coverW + hingeW） */
      totalW: number;
      heightH: number;
      coverW: number;
      hingeW: number;
      cornerR: number;
      /** 默认开合角 0(完全展开) ~ 180(闭合) */
      defaultAngleDeg: number;
      /** 皮厚（视觉层间距参考） */
      thicknessMm: number;
      /** 内膛厚度 */
      bodyThicknessMm: number;
    }
  | {
      kind: 'zipwallet';
      w: number;
      h: number;
      depth: number;
      cornerR: number;
      domeMm: number;
    }
  | {
      kind: 'tote';
      w: number;
      h: number;
      depth: number;
      cornerR: number;
      domeMm: number;
      handleDropMm: number;
      handleSpanMm: number;
      handleWidthMm: number;
    };

export interface StyleDef {
  id: string;
  name: string;
  category: 'wallet' | 'bag';
  tagline: string;
  description: string;
  /** 展开排版图纸张尺寸 mm */
  sheetW: number;
  sheetH: number;
  pieces: PatternPiece[];
  decoration: DecorationPanel;
  model: ModelConfig;
  /** 工艺建议默认温度区间 */
  craftHint?: string;
}

export interface CraftParams {
  craft: CraftKind;
  tempMinC: number;
  tempMaxC: number;
  tempTypicalC: number;
  /** 单位压力 MPa */
  pressureMPa: number;
  /** 保压时间 s */
  dwellS: number;
  foilName: string;
  remark: string;
}

export interface DieSizeItem {
  label: string;
  kind: ElementKind;
  content: string;
  widthMm: number;
  heightMm: number;
  craft: CraftKind;
  depthMm: number;
}

export interface CraftSheet {
  order: Order;
  leather: Leather;
  style: StyleDef;
  design: DesignDoc;
  params: CraftParams[];
  /** 汇总（混合箔时取最严/并列） */
  tempRange: [number, number];
  pressureMPa: number;
  dwellS: number;
  dieItems: DieSizeItem[];
  /** 字模/烫金版整体尺寸 */
  plateWmm: number;
  plateHmm: number;
  /** 字模雕刻深度建议 mm */
  dieEngraveDepthMm: number;
  totalStampAreaCm2: number;
  totalForceKg: number;
  generatedAt: number;
  checklist: string[];
}

export interface DBRecord {
  leathers: Leather[];
  styles: StyleDef[];
  orders: Order[];
  designs: DesignDoc[];
}
