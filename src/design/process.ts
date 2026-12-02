// ============================================================
// 工艺参数推算：根据箔材、皮料鞣法/厚度、压纹深度给出
// 烫金温度 / 压力 / 保压时间 / 压纹参数 / 字模规格
// 数值为工坊常用工艺窗口的工程建议值，打样时以实测微调
// ============================================================
import type { DesignDoc, Leather, Order } from '../types';
import { summarizeDesign } from './raster';

export interface ProcessParams {
  foilTempC: { min: number; max: number; recommend: number };
  embossTempC: { min: number; max: number; recommend: number };
  pressureMpa: { min: number; max: number; recommend: number };
  pressureKgCm2: number;
  dwellS: { min: number; max: number; recommend: number };
  moldMaterial: string;
  moldThickness: string;
  dieList: { name: string; spec: string; foil: string; depth: number }[];
  notes: string[];
}

export function computeProcess(order: Order, leather: Leather): ProcessParams {
  const doc = order.design;
  const summary = summarizeDesign(doc);
  const foils = new Set(doc.elements.map((e) => e.foil).filter((f) => f !== 'none'));
  const maxDepth = Math.max(doc.embossDepth, ...doc.elements.map((e) => e.depth));
  const isVeg = leather.tanning === 'vegetable';

  // 温度窗口：植鞣厚皮蓄热好，温度略高；铬鞣纳帕薄皮/涂层皮温度低些防收缩
  let foilBase = isVeg ? 118 : 108;
  if (leather.thickness >= 1.5) foilBase += 4;
  if (leather.thickness <= 0.9) foilBase -= 6;
  // 镭射箔镀层敏感，整体降 6°C
  if (foils.has('holo') && !foils.has('gold') && !foils.has('silver')) foilBase -= 6;
  const foilTemp = { min: foilBase - 8, max: foilBase + 10, recommend: Math.round(foilBase) };

  // 压纹（盲压/与烫金同模）温度
  const embossBase = isVeg ? 96 : 88;
  const embossTemp = { min: embossBase - 8, max: embossBase + 12, recommend: Math.round(embossBase + maxDepth * 10) };

  // 压力：深度越大、皮越厚需要越高比压
  const pRec = Math.min(0.9, Math.max(0.42, 0.42 + maxDepth * 0.28 + (leather.thickness - 1.2) * 0.05));
  const pressureMpa = { min: +(pRec - 0.08).toFixed(2), max: +(pRec + 0.12).toFixed(2), recommend: +pRec.toFixed(2) };
  const pressureKgCm2 = Math.round(pRec * 10.2); // 1 MPa ≈ 10.2 kgf/cm²

  // 保压时间随深度增加
  const tRec = Math.min(2.2, Math.max(0.7, 0.7 + maxDepth * 0.9));
  const dwellS = { min: +(tRec - 0.25).toFixed(1), max: +(tRec + 0.5).toFixed(1), recommend: +tRec.toFixed(1) };

  const dieList = summary.map((s, i) => ({
    name: `${s.kind} ${i + 1}`,
    spec: s.size,
    foil: s.foil,
    depth: s.depth,
  }));

  const notes: string[] = [
    `皮料：${leather.name}，厚度 ${leather.thickness}mm，${isVeg ? '植鞣' : '铬鞣'}；下料前核对纹理方向，烫金面避开疤结与松面。`,
    `压纹深度建议 ${maxDepth.toFixed(2)}mm（滑块设定值），先在同皮料边角试压，确认压痕边缘无开裂、无明显变形。`,
    `烫金温度 ${foilTemp.recommend}°C 起步，每档 ±5°C 试烫；金/银箔以箔膜完全转移、边缘不毛为宜，镭射箔避免过热导致彩虹层发灰。`,
    `压力 ${pressureMpa.recommend}MPa（约 ${pressureKgCm2} kgf/cm²），保压 ${dwellS.recommend}s；深压纹元素建议字模做 0.2~0.4mm 倒角，防止切破皮面。`,
    '首件必做：用本订单同批皮料打样 1 件，核对 1:1 打印稿对位（校准尺误差需 < 0.5mm）、箔色与压纹深浅，客户/师傅确认后再批量。',
    '烫后自然冷却 30s 再揭箔纸/脱模；成品避免叠压，金箔面贴保护膜周转。',
  ];

  return {
    foilTempC: foilTemp,
    embossTempC: embossTemp,
    pressureMpa,
    pressureKgCm2,
    dwellS,
    moldMaterial: maxDepth >= 0.6 ? '黄铜模（H62，模面抛光）+ 钢模底座' : '黄铜模（H62）',
    moldThickness: '字模厚 6~8mm，安装于烫金机加热板；图案模四周留 3mm 安装边',
    dieList,
    notes,
  };
}
