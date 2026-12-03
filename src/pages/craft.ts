import { store } from '../data/db';
import { h, btn, selectBox, toast } from '../ui/dom';
import { session } from '../ui/session';
import { buildCraftSheet, statusLabel } from '../craft/craft';
import {
  buildPrintSVG, renderPrintSheetPNG, downloadSVG, downloadCanvasPNG, openSVGInTab, type PrintSheetInfo
} from '../design/printSheet';
import { formatDateCN } from '../core/units';
import type { CraftSheet, DesignDoc, Order } from '../core/types';

const CRAFT_NAME: Record<string, string> = { gold: '金箔烫印', silver: '银箔烫印', holographic: '镭射箔烫印', emboss: '热压纹' };

export const CraftPage = {
  mount(root: HTMLElement, params: URLSearchParams): () => void {
    let alive = true;
    let orderId = params.get('order') ?? session.getOrderId() ?? store.state.orders[0]?.id ?? '';
    const sheetHost = h('div', {});
    const sideHost = h('div', { class: 'craft-side' });

    const orderSel = selectBox(orderId, store.state.orders.map((o) => ({ value: o.id, label: `${o.code} · ${o.customer}` })), async (v) => {
      orderId = v;
      session.setOrderId(v);
      await renderSheet();
    });

    root.append(
      h('div', { class: 'page-head no-print' },
        h('div', {},
          h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '📜'), '工艺单'),
          h('p', { class: 'page-sub' }, '根据订单、皮料参数与设计稿自动生成烫金温度、压力、保压时间与字模尺寸；工艺单可直接打印（A4），并配套导出与实物同尺寸的 1:1 定位稿。')
        ),
        h('div', { class: 'page-actions' },
          orderSel,
          btn('🖨 打印 / 另存 PDF', () => window.print(), { kind: 'gold' })
        )
      ),
      h('div', { class: 'craft-layout' }, sheetHost, sideHost)
    );

    async function renderSheet(): Promise<void> {
      const order: Order | undefined = store.order(orderId) ?? store.state.orders.find((o) => o.id === orderId);
      if (!order) { sheetHost.append(h('div', { class: 'card' }, h('div', { class: 'empty' }, '请先选择订单'))); return; }
      const design: DesignDoc = await store.ensureDesignForOrder(order.id);
      if (!alive) return;
      const leather = store.leather(order.leatherId)!;
      const style = store.style(order.styleId)!;
      const sheet: CraftSheet = buildCraftSheet(order, leather, style, design);
      const info: PrintSheetInfo = { order, leather, style };

      /* ---------- A4 工艺单 ---------- */
      const doc = h('article', { class: 'craft-sheet' },
        h('div', { class: 'craft-doc-head' },
          h('div', {},
            h('h1', {}, '皮具烫金 · 压纹工艺单'),
            h('div', { class: 'doc-sub' }, 'LEATHER FOIL STAMPING & EMBOSSING WORK ORDER')
          ),
          h('div', { class: 'doc-brand' },
            h('div', { style: { fontSize: '16px', fontFamily: 'var(--font-serif)', letterSpacing: '2px' } }, '匠皮工作室'),
            h('div', { style: { fontWeight: '400', color: '#6b5d4b', marginTop: '4px' } }, `单号 ${order.code}`),
            h('div', { style: { fontWeight: '400', color: '#6b5d4b' } }, `制单日期 ${formatDateCN(new Date().toISOString().slice(0, 10))}`)
          )
        ),

        h('div', { class: 'craft-meta-grid' },
          meta('客户', order.customer),
          meta('款式', style.name),
          meta('数量', `${order.qty} 件`),
          meta('交期', formatDateCN(order.dueDate)),
          meta('皮料', `${leather.name}（${{ veg: '植鞣', chrome: '铬鞣', combination: '复合' }[leather.tanning]}）`),
          meta('皮厚 / 光泽', `${leather.thicknessMm} mm / ${Math.round(leather.gloss * 100)}%`),
          meta('订单状态', statusLabel(order.status)),
          meta('设计元素', `${design.elements.length} 个`)
        ),

        h('h2', { class: 'craft-section-title' }, '一、烫金 / 压纹工艺参数'),
        h('div', { class: 'craft-kpi' },
          kpi(`${sheet.tempRange[0]}~${sheet.tempRange[1]}℃`, '建议温度区间'),
          kpi(`${sheet.pressureMPa.toFixed(2)} MPa`, '单位压力（最高项）'),
          kpi(`${sheet.dwellS.toFixed(1)} s`, '保压时间（最长项）')
        ),
        h('div', { class: 'table-wrap' },
          h('table', { class: 'craft-table' },
            h('thead', {}, h('tr', {},
              h('th', {}, '工艺'), h('th', {}, '箔材 / 方式'),
              h('th', { class: 'num' }, '温度范围 ℃'), h('th', { class: 'num' }, '典型温度'),
              h('th', { class: 'num' }, '压力 MPa'), h('th', { class: 'num' }, '保压 s'), h('th', {}, '要点')
            )),
            h('tbody', {}, ...sheet.params.map((p) =>
              h('tr', {},
                h('td', {}, CRAFT_NAME[p.craft] ?? p.craft),
                h('td', {}, p.foilName),
                h('td', { class: 'num mono' }, `${p.tempMinC} ~ ${p.tempMaxC}`),
                h('td', { class: 'num mono', style: { fontWeight: '700', color: '#8a6420' } }, String(p.tempTypicalC)),
                h('td', { class: 'num mono' }, p.pressureMPa.toFixed(2)),
                h('td', { class: 'num mono' }, p.dwellS.toFixed(1)),
                h('td', { class: 'small' }, p.remark)
              )
            ))
          )
        ),
        h('p', { class: 'small muted', style: { marginTop: '8px' } },
          '参数已按皮料厚度（每 +0.6mm 约 +8℃）、鞣制方式与光泽修正；首件必须在同皮料边角试烫确认。'),

        h('h2', { class: 'craft-section-title' }, '二、字模 / 烫金版尺寸'),
        h('div', { class: 'craft-kpi' },
          kpi(`${sheet.plateWmm} × ${sheet.plateHmm} mm`, '烫金版 / 字模整版尺寸（含 6mm 装版边）'),
          kpi(`${sheet.dieEngraveDepthMm} mm`, '字模雕刻深度建议'),
          kpi(`≈ ${sheet.totalStampAreaCm2} cm² / ${sheet.totalForceKg} kgf`, '总烫印面积 / 建议总压力')
        ),
        h('div', { class: 'table-wrap' },
          h('table', { class: 'craft-table' },
            h('thead', {}, h('tr', {},
              h('th', {}, '#'), h('th', {}, '内容 / 图案'), h('th', {}, '类型'), h('th', {}, '工艺'),
              h('th', { class: 'num' }, '字模宽 mm'), h('th', { class: 'num' }, '字模高 mm'), h('th', { class: 'num' }, '压纹深度 mm')
            )),
            h('tbody', {}, ...(sheet.dieItems.length ? sheet.dieItems.map((d, i) =>
              h('tr', {},
                h('td', { class: 'num' }, String(i + 1)),
                h('td', { style: { maxWidth: '260px', wordBreak: 'break-all' } }, d.content),
                h('td', {}, d.kind === 'text' ? '文字字模' : '图案模'),
                h('td', {}, CRAFT_NAME[d.craft] ?? d.craft),
                h('td', { class: 'num mono' }, d.widthMm.toFixed(1)),
                h('td', { class: 'num mono' }, d.heightMm.toFixed(1)),
                h('td', { class: 'num mono' }, d.depthMm.toFixed(2))
              )
            ) : [h('tr', {}, h('td', { colspan: '7', style: { textAlign: 'center', color: '#8a7d68' } }, '设计稿暂无元素，请先在「烫金设计」页排版'))]))
          )
        ),
        h('p', { class: 'small muted', style: { marginTop: '8px' } },
          '字模尺寸为元素旋转后包围盒（已按 0.1mm 向上取整）；最细笔画建议 ≥0.3mm，铜模/黄铜模雕刻后需试模。'),

        h('h2', { class: 'craft-section-title' }, '三、操作与质检清单'),
        h('ol', { class: 'craft-checklist' }, ...sheet.checklist.map((c) => h('li', {}, c))),

        h('div', { class: 'craft-sign' },
          h('span', {}, '制单：__________'),
          h('span', {}, '烫印师傅：__________'),
          h('span', {}, '客户确认：__________')
        )
      );

      sheetHost.replaceChildren(doc);

      /* ---------- 侧栏：1:1 稿预览与导出 ---------- */
      const preview = renderPrintSheetPNG(design, info, 'color', 2.0);
      preview.style.width = '100%';
      preview.style.height = 'auto';
      sideHost.replaceChildren(
        h('section', { class: 'card no-print' },
          h('header', { class: 'card-head' }, h('h2', {}, '1:1 定位稿')),
          h('div', { class: 'card-body' },
            h('div', { class: 'print-preview-frame' }, preview),
            h('p', { class: 'small muted', style: { margin: '10px 0' } },
              '稿内含 100mm 校准尺；SVG 矢量 mm 单位，600dpi PNG 像素误差 ≤0.043mm。'),
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
              btn('🖨 打开 SVG 打印稿', () => openSVGInTab(buildPrintSVG(design, info)), { kind: 'dark', size: 'sm' }),
              btn('⬇ 下载 SVG（矢量 · 同尺寸）', () => { downloadSVG(buildPrintSVG(design, info), `1比1定位稿-${order.code}.svg`); toast('SVG 已下载', 'ok'); }, { kind: 'primary', size: 'sm' }),
              btn('⬇ 下载 600dpi 彩色 PNG', () => { downloadCanvasPNG(renderPrintSheetPNG(design, info, 'color'), `1比1彩色-${order.code}.png`); toast('PNG 已导出', 'ok'); }, { size: 'sm' }),
              btn('⬇ 下载 600dpi 字模黑白稿', () => { downloadCanvasPNG(renderPrintSheetPNG(design, info, 'die'), `字模稿-${order.code}.png`); toast('字模稿已导出', 'ok'); }, { size: 'sm' })
            )
          )
        ),
        h('section', { class: 'card no-print' },
          h('div', { class: 'card-body' },
            h('h2', { style: { fontSize: '14px', marginBottom: '8px' } }, '精度说明'),
            h('ul', { class: 'craft-checklist small', style: { paddingLeft: '18px' } },
              h('li', {}, '设计坐标全部以毫米存储，编辑器 / 3D UV / 打印稿同源。'),
              h('li', {}, 'SVG 以 mm 为用户单位，矢量链路理论误差为 0。'),
              h('li', {}, '600dpi 栅格量化误差 1px = 0.042mm。'),
              h('li', {}, '浏览器打印须选「实际大小 100%」；用校准尺验收，整体误差可控制在 0.5mm 内。')
            )
          )
        )
      );
    }

    void renderSheet();
    return () => { alive = false; };
  }
};

function meta(label: string, value: string): HTMLElement {
  return h('div', { class: 'craft-meta' }, h('div', { class: 'cm-label' }, label), h('div', { class: 'cm-value' }, value));
}

function kpi(value: string, label: string): HTMLElement {
  return h('div', { class: 'kpi' }, h('div', { class: 'kpi-v' }, value), h('div', { class: 'kpi-l' }, label));
}
