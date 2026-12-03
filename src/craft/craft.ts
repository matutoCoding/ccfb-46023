/**
 * 工艺单生成：根据箔种、皮料鞣制/厚度/光泽、压纹深度与元素包围盒，
 * 计算烫金温度、单位压力、保压时间、字模尺寸与整版尺寸、总压力。
 * 参数为工坊经验区间，输出典型值 + 建议范围，并给出试烫清单。
 */
import type {
  CraftParams, CraftSheet, DesignDoc, DieSizeItem, Leather, Order, StyleDef, FoilKind
} from '../core/types';
import { rotatedAABB } from '../design/text';

interface FoilTableEntry {
  foilName: string;
  remark: string;
  base: { tMin: number; tMax: number; tTyp: number; p: number; dwell: number };
}

const FOIL_TABLE: Record<FoilKind, FoilTableEntry> = {
  gold: {
    foilName: '金色电化铝箔（Gold Foil）',
    remark: '金箔适应性最广；温度偏高易糊边、偏低附着不牢。',
    base: { tMin: 108, tMax: 128, tTyp: 118, p: 0.42, dwell: 1.6 }
  },
  silver: {
    foilName: '银色电化铝箔（Silver Foil）',
    remark: '银箔熔点略低，注意温度不要过高以免氧化发暗。',
    base: { tMin: 102, tMax: 120, tTyp: 112, p: 0.38, dwell: 1.4 }
  },
  holographic: {
    foilName: '镭射全息箔（Holographic Foil）',
    remark: '镭射层怕高温高压，温度取下限、压力偏轻，避免破坏光栅。',
    base: { tMin: 92, tMax: 112, tTyp: 102, p: 0.32, dwell: 1.1 }
  }
};

const EMBOSS_PARAMS = { tMin: 78, tMax: 108, tTyp: 92, p: 0.72, dwell: 2.6 };

export function buildCraftSheet(order: Order, leather: Leather, style: StyleDef, design: DesignDoc): CraftSheet {
  const crafts = new Set(design.elements.map((e) => e.craft));
  const params: CraftParams[] = [];

  // 空设计兜底：给出通用压纹参数，避免工艺单空白
  if (crafts.size === 0) crafts.add('emboss');

  // 皮料修正量
  const thickAdj = Math.round((leather.thicknessMm - 1.2) * 8); // 厚皮 +温度
  const tanAdj = leather.tanning === 'veg' ? 4 : leather.tanning === 'combination' ? 2 : 0;
  const glossAdj = leather.gloss > 0.55 ? -3 : 0; // 高光涂层耐温略低

  for (const craft of crafts) {
    if (craft === 'emboss') {
      const tTyp = EMBOSS_PARAMS.tTyp + thickAdj + tanAdj;
      params.push({
        craft: 'emboss',
        tempMinC: EMBOSS_PARAMS.tMin + thickAdj,
        tempMaxC: EMBOSS_PARAMS.tMax + thickAdj,
        tempTypicalC: tTyp,
        pressureMPa: EMBOSS_PARAMS.p + Math.min(0.15, Math.max(0, (design.defaultDepthMm - 0.5) * 0.2)),
        dwellS: EMBOSS_PARAMS.dwell,
        foilName: '无箔 · 热压纹（钢模/铜模）',
        remark: '纯压纹靠温度+压力使皮面塑性变形；深度分 2~3 次渐进加压。'
      });
    } else {
      const t = FOIL_TABLE[craft];
      const tTyp = t.base.tTyp + thickAdj + tanAdj + glossAdj;
      params.push({
        craft,
        tempMinC: t.base.tMin + thickAdj + glossAdj,
        tempMaxC: t.base.tMax + thickAdj + glossAdj,
        tempTypicalC: tTyp,
        pressureMPa: t.base.p,
        dwellS: t.base.dwell + (leather.thicknessMm > 1.6 ? 0.3 : 0),
        foilName: t.foilName,
        remark: t.remark
      });
    }
  }

  // 汇总温度区间（取所有工艺的并集，典型值取加权最高）
  const tempMin = Math.min(...params.map((p) => p.tempMinC));
  const tempMax = Math.max(...params.map((p) => p.tempMaxC));
  const pressure = Math.max(...params.map((p) => p.pressureMPa));
  const dwell = Math.max(...params.map((p) => p.dwellS));

  // 字模尺寸：逐元素旋转后包围盒
  const dieItems: DieSizeItem[] = design.elements.map((el) => {
    const aabb = rotatedAABB(el.w, el.h, el.rotation);
    const content = el.kind === 'text' ? (el.text ?? '').replace(/\n/g, ' / ') : `图案 · ${el.patternId}`;
    return {
      label: el.kind === 'text' ? '文字字模' : '图案模',
      kind: el.kind,
      content: content.length > 24 ? content.slice(0, 24) + '…' : content,
      widthMm: Math.ceil(aabb.w * 10) / 10,
      heightMm: Math.ceil(aabb.h * 10) / 10,
      craft: el.craft,
      depthMm: el.depthMm
    };
  });

  // 整版 union AABB（元素中心 + 旋转盒），加 6mm 装版边
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of design.elements) {
    const a = rotatedAABB(el.w, el.h, el.rotation);
    minX = Math.min(minX, el.x - a.w / 2);
    maxX = Math.max(maxX, el.x + a.w / 2);
    minY = Math.min(minY, el.y - a.h / 2);
    maxY = Math.max(maxY, el.y + a.h / 2);
  }
  const margin = 6;
  const plateW = design.elements.length ? Math.ceil((maxX - minX + margin * 2) * 10) / 10 : design.panelW;
  const plateH = design.elements.length ? Math.ceil((maxY - minY + margin * 2) * 10) / 10 : design.panelH;

  // 烫印面积（按元素盒面积近似，扣旋转？用 AABB 面积偏保守）
  const stampAreaMm2 = dieItems.reduce((acc, it) => acc + it.widthMm * it.heightMm, 0);
  const totalStampAreaCm2 = Math.round((stampAreaMm2 / 100) * 10) / 10;
  // 总压力 kgf = 单位压力(MPa=N/mm²) × 面积(mm²) / 9.81
  const totalForceKg = Math.round((pressure * stampAreaMm2) / 9.81);

  const maxDepth = Math.max(0, ...design.elements.map((e) => e.depthMm));
  const dieEngraveDepthMm = Math.round(Math.min(1.5, Math.max(0.6, maxDepth * 0.9 + 0.3)) * 100) / 100;

  const checklist = [
    `开烫前在 ${leather.name} 同批边角料上试烫 1~2 次，确认温度 ${tempMin}~${tempMax}℃ 与压力后再上正式件。`,
    '烫金机升温至典型温度后恒温 5 分钟，确保铜模整体温差 ≤ ±3℃。',
    '箔卷安装注意光泽面朝模具方向；镭射箔避免反复弯折与高温长时间停留。',
    '压纹深度按 0.2~0.3mm 递进试压，达到设计深度后保压，勿一次过压导致皮面死褶。',
    '烫印完成后保持压力冷却 3~5 秒再揭箔，揭箔角度 45° 匀速。',
    '字模（黄铜/钢模）雕刻深度建议 ' + dieEngraveDepthMm + 'mm，文字最细笔画 ≥ 0.3mm 以防糊版。',
    `成品按订单 ${order.code} 核对：客户 ${order.customer}，交期 ${order.dueDate}，数量 ${order.qty} 件。`,
    '1:1 定位稿打印后先用校准尺核对缩放（误差 < 0.5mm），再用于字模定位。'
  ];

  return {
    order, leather, style, design,
    params,
    tempRange: [tempMin, tempMax],
    pressureMPa: Math.round(pressure * 100) / 100,
    dwellS: Math.round(dwell * 10) / 10,
    dieItems,
    plateWmm: plateW,
    plateHmm: plateH,
    dieEngraveDepthMm,
    totalStampAreaCm2,
    totalForceKg,
    generatedAt: Date.now(),
    checklist
  };
}

export function statusLabel(s: Order['status']): string {
  return { draft: '待设计', sampling: '打样中', confirmed: '已确认', producing: '生产中', done: '已完成' }[s];
}
