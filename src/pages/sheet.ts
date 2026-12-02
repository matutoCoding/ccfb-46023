// ============================================================
// 工艺单页：订单工艺文档 + 1:1 打印稿 + 校准尺 + 打印/导出
// ============================================================
import { h, clear, toast } from '../ui/dom';
import type { PageCtx } from './common';
import { getStyle } from '../data/styles';
import { computeProcess } from '../design/process';
import { summarizeDesign } from '../design/raster';
import { buildProofSvg, buildCalibrationRulerSvg, downloadTextFile } from '../design/printSvg';
import { ORDER_STATUS_META } from '../types';

export function mountSheet(root: HTMLElement, ctx: PageCtx): () => void {
  const render = () => {
    clear(root);
    const order = ctx.state.activeOrder() ?? ctx.state.orders[0];
    if (!order) {
      root.appendChild(h('div', { class: 'empty-state' }, h('div', { class: 'big' }, '📄'), h('p', null, '暂无订单，请先在订单页创建')));
      return;
    }
    const style = getStyle(order.styleId);
    const leather = ctx.state.leatherById(order.leatherId) ?? ctx.state.leathers[0];
    const proc = computeProcess(order, leather);
    const summary = summarizeDesign(order.design);
    const proofSvg = buildProofSvg(order.design, { orderId: order.id, customer: order.customer, styleName: style.name });
    const rulerSvg = buildCalibrationRulerSvg();

    // ---------- 工具栏 ----------
    const orderSel = h('select', {
      class: 'input', style: 'width:300px',
      onChange: (e: Event) => {
        ctx.state.setActiveOrder((e.target as HTMLSelectElement).value);
        render();
      },
    }, ...ctx.state.orders.map((o) => h('option', { value: o.id, selected: o.id === order.id }, `${o.id} · ${o.customer}`))) as HTMLSelectElement;

    const toolbar = h(
      'div',
      { class: 'sheet-toolbar' },
      h('span', { class: 'small muted' }, '选择工单'),
      orderSel,
      h('span', { class: 'spacer', style: 'flex:1' }),
      h('button', { class: 'btn', onClick: () => downloadTextFile(`${order.id}-校准尺.svg`, rulerSvg) }, '📏 下载校准尺'),
      h('button', { class: 'btn', onClick: () => downloadTextFile(`${order.id}-1to1打印稿.svg`, proofSvg) }, '⬇ 下载 1:1 打印稿 SVG'),
      h('button', { class: 'btn', onClick: () => printProofOnly(proofSvg, rulerSvg, order.id) }, '🖨 打印 1:1 定位稿'),
      h('button', { class: 'btn btn-primary', onClick: () => window.print() }, '📄 打印工艺单 / 另存 PDF'),
    );

    // ---------- 工艺单正文 ----------
    const ws = h('div', { class: 'worksheet' });

    ws.appendChild(h('div', { class: 'ws-header' },
      h('div', { class: 'ws-brand' }, h('h2', null, '金纹工坊'), h('p', null, 'LEATHER FOIL & EMBOSS ATELIER · 皮具烫金压纹定制')),
      h('div', { style: 'text-align:right;font-size:12px;color:#8a7a68;line-height:1.8' },
        h('div', null, `工艺单编号：${order.id}-WS`),
        h('div', null, `开具日期：${new Date().toISOString().slice(0, 10)}`),
        h('div', null, `状态：${ORDER_STATUS_META[order.status].label}`),
      ),
    ));
    ws.appendChild(h('h1', { class: 'ws-title' }, '烫 金 压 纹 工 艺 单'));

    // 订单信息
    ws.appendChild(h('div', { class: 'ws-meta-grid' },
      meta('客户', order.customer), meta('联系电话', order.phone || '—'),
      meta('订单号', order.id), meta('数量', `${order.qty} 件`),
      meta('款式', `${style.code} · ${style.name}`), meta('交期', order.dueDate),
      meta('皮料', leather?.name ?? order.leatherId), meta('鞣法 / 厚度', `${leather?.tanning === 'vegetable' ? '植鞣' : '铬鞣'} · ${leather?.thickness}mm`),
      meta('成品尺寸', `${style.width}×${style.height}×${style.depth}mm`), meta('设计面尺寸', `${style.faceWidth}×${style.faceHeight}mm（打印稿 1:1）`),
    ));
    if (order.note) ws.appendChild(h('div', { class: 'ws-section' }, h('h3', null, '客户备注'), h('p', { class: 'ws-notes', style: 'margin:0' }, order.note)));

    // 版型用料
    const pieceRows = style.pieces.map((p) =>
      h('tr', null,
        h('td', null, p.name),
        h('td', { class: 'mono' }, `${p.outline.length ? bboxW(p) : 0}×${bboxH(p)} mm`),
        h('td', { class: 'mono' }, `×${p.qty}`),
        h('td', { class: 'small' }, p.spec),
      ),
    );
    ws.appendChild(section('一、版型与用料（展开图见「版型」页 / 版型 SVG）',
      h('table', { class: 'ws-table' }, h('thead', null, h('tr', null, h('th', null, '裁片'), h('th', null, '下料尺寸'), h('th', null, '数量'), h('th', null, '工艺要求'))), h('tbody', null, ...pieceRows)),
    ));

    // 设计清单 / 字模
    const designRows = summary.map((s, i) =>
      h('tr', null,
        h('td', { class: 'mono' }, String(i + 1)),
        h('td', null, s.kind),
        h('td', null, s.content),
        h('td', { class: 'mono' }, s.size),
        h('td', null, s.foil),
        h('td', { class: 'mono' }, `${s.depth.toFixed(2)} mm`),
      ),
    );
    ws.appendChild(section('二、烫金压纹设计清单与字模尺寸',
      h('table', { class: 'ws-table' }, h('thead', null, h('tr', null, h('th', { style: 'width:36px' }, '#'), h('th', { style: 'width:64px' }, '类型'), h('th', null, '内容 / 图案'), h('th', null, '字模 / 图案尺寸'), h('th', { style: 'width:110px' }, '箔材'), h('th', { style: 'width:90px' }, '压纹深度'))), h('tbody', null, ...designRows)),
      h('p', { class: 'small muted', style: 'margin:8px 0 0' }, `字模材料建议：${proc.moldMaterial}；${proc.moldThickness}。文字类字模按上表「字高 × 字宽」制作，轮廓外留 0.3~0.5mm 倒角。`),
    ));

    // 工艺参数
    const params = h('div', { class: 'ws-params' },
      paramCard('烫金温度', `${proc.foilTempC.recommend}°C`, `窗口 ${proc.foilTempC.min}~${proc.foilTempC.max}°C`),
      paramCard('压纹温度', `${proc.embossTempC.recommend}°C`, `窗口 ${proc.embossTempC.min}~${proc.embossTempC.max}°C`),
      paramCard('烫金压力', `${proc.pressureMpa.recommend} MPa`, `约 ${proc.pressureKgCm2} kgf/cm² · ${proc.pressureMpa.min}~${proc.pressureMpa.max}`),
      paramCard('保压时间', `${proc.dwellS.recommend} s`, `窗口 ${proc.dwellS.min}~${proc.dwellS.max} s`),
      paramCard('默认压纹深度', `${order.design.embossDepth.toFixed(2)} mm`, '各元素深度见上表'),
      paramCard('打样核对', '1 件', '同批皮料首件确认'),
    );
    ws.appendChild(section('三、工艺参数（工程建议窗口，首件试压后微调）', params));

    // 1:1 稿
    const proofBox = h('div', { class: 'proof-svg-box', html: proofSvg });
    ws.appendChild(section('四、1:1 打印定位稿（本页为缩放示意；精确尺寸请用「下载 1:1 打印稿 SVG」或「打印 1:1 定位稿」）',
      h('div', { class: 'ws-proof' }, proofBox),
      h('div', { class: 'ws-ruler', html: rulerSvg }),
      h('p', { class: 'small muted', style: 'text-align:center;margin:0' }, '校准尺总长 100mm：打印后用直尺测量，读数偏差应小于 0.5mm；打印对话框务必选择「实际大小 / 100%」，关闭「适应页面」。'),
    ));

    // 注意事项
    ws.appendChild(section('五、操作注意事项', h('ul', { class: 'ws-notes' }, ...proc.notes.map((n) => h('li', null, n)))));

    // 签署
    ws.appendChild(h('div', { class: 'ws-sign' }, h('div', null, '制版 / 烫金师傅'), h('div', null, '质检'), h('div', null, '客户确认')));
    ws.appendChild(h('div', { class: 'ws-foot' }, '金纹工坊 · 皮具烫金压纹预览系统生成 · 本工艺单与 1:1 SVG 打印稿配套使用 · 数据存储于本机 IndexedDB'));

    root.append(toolbar, ws);
  };

  const unsub1 = ctx.state.on('data', () => render());
  const unsub2 = ctx.state.on('active', () => render());
  render();
  return () => {
    unsub1();
    unsub2();
  };
}

function meta(label: string, value: string): HTMLElement {
  return h('div', { class: 'wm' }, h('label', null, label), h('b', null, value));
}
function section(title: string, ...children: ChildNode[]): HTMLElement {
  return h('div', { class: 'ws-section' }, h('h3', null, title), ...children);
}
function paramCard(label: string, value: string, sub: string): HTMLElement {
  return h('div', { class: 'ws-param' }, h('label', null, label), h('b', null, value), h('div', { class: 'small muted', style: 'margin-top:3px' }, sub));
}
function bboxW(p: { outline: [number, number][] }): string {
  return Math.max(...p.outline.map(([x]) => x)).toFixed(0);
}
function bboxH(p: { outline: [number, number][] }): string {
  return Math.max(...p.outline.map(([, y]) => y)).toFixed(0);
}

/** 打开仅含 1:1 稿 + 校准尺的打印窗口（自定义页尺寸由 SVG mm 决定） */
function printProofOnly(proofSvg: string, rulerSvg: string, orderId: string): void {
  const win = window.open('', '_blank', 'width=1000,height=800');
  if (!win) {
    toast('浏览器拦截了打印窗口，请改用「下载 1:1 打印稿 SVG」', 'error', 4000);
    downloadTextFile(`${orderId}-1to1打印稿.svg`, proofSvg);
    return;
  }
  win.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${orderId} 1:1 打印稿</title>
  <style>
    @page { margin: 6mm; }
    body { margin: 0; font-family: "Microsoft YaHei", sans-serif; color:#333; }
    .bar { padding: 10px 16px; background:#221a12; color:#f0e6d2; display:flex; gap:14px; align-items:center; flex-wrap:wrap; }
    .bar button { padding:8px 18px; border:none; border-radius:8px; background:#d9a441; color:#241a0c; font-weight:700; font-size:14px; cursor:pointer; }
    .tip { font-size:12px; color:#cdbda2; }
    .sheet { padding: 14px; display:flex; flex-direction:column; align-items:center; gap:14px; }
    .proof svg { display:block; }
    @media print { .bar { display:none; } .sheet { padding:0; } }
  </style></head><body>
  <div class="bar"><button onclick="window.print()">🖨 打印（选 100% 实际大小）</button>
  <span class="tip">SVG 根尺寸单位为 mm，1 用户单位 = 1mm；大尺寸包款请用 A3 / 绘图仪或直接输出 SVG 给打印店。打印后用下方校准尺核对，误差需 &lt; 0.5mm。</span></div>
  <div class="sheet"><div class="proof">${proofSvg}</div><div>${rulerSvg}</div></div>
  <script>window.addEventListener('load',function(){setTimeout(function(){window.print();},350);});<\/script>
  </body></html>`);
  win.document.close();
}
