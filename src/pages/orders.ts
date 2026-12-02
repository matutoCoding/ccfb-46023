// ============================================================
// 订单页：工单列表 + 新建/编辑/删除
// ============================================================
import { h, clear, openModal, confirmDialog, toast } from '../ui/dom';
import type { PageCtx } from './common';
import { goRoute } from './common';
import { getStyle } from '../data/styles';
import { makeTextElement, measureTextWidth } from '../design/raster';
import { ORDER_STATUS_META, type Order, type OrderStatus } from '../types';

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nextOrderId(existing: Order[]): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const prefix = `SO-${ymd}-`;
  const n = existing.filter((o) => o.id.startsWith(prefix)).length + 1;
  return `${prefix}${String(n).padStart(3, '0')}`;
}

/** 新建订单的初始设计稿：客户名文字 + 默认金箔 */
function starterDesign(styleId: string, customer: string, faceW: number, faceH: number) {
  const name = customer.trim().slice(0, 8) || 'CUSTOM';
  const t = makeTextElement(faceW / 2, faceH * 0.42, name, 'song');
  const fs = Math.max(7, Math.min(faceW / Math.max(4, name.length) * 1.5, faceH * 0.22, 26));
  t.fontSize = fs;
  t.w = measureTextWidth(t.text!, t);
  t.h = fs * 1.28;
  return {
    styleId,
    faceWidth: faceW,
    faceHeight: faceH,
    embossDepth: 0.5,
    elements: [t],
    updatedAt: Date.now(),
  };
}

function orderForm(ctx: PageCtx, existing?: Order): { root: HTMLElement; getValue: () => Omit<Order, 'createdAt' | 'design'> & { design?: Order['design'] } } {
  const o = existing;
  const customer = h('input', { class: 'input', placeholder: '客户姓名 / 品牌名', value: o?.customer ?? '' });
  const phone = h('input', { class: 'input', placeholder: '联系电话（可选）', value: o?.phone ?? '' });
  const styleSel = h(
    'select',
    { class: 'input', disabled: !!o },
    ...ctx.styles.map((s) => h('option', { value: s.id, selected: o?.styleId === s.id || (!o && s.id === 'ST-W01') }, `${s.code} · ${s.name}（设计区 ${s.faceWidth}×${s.faceHeight}mm）`)),
  ) as HTMLSelectElement;
  const leatherSel = h(
    'select',
    { class: 'input' },
    ...ctx.state.leathers.map((l) => h('option', { value: l.id, selected: o?.leatherId === l.id || (!o && l.id === 'L-002') }, `${l.name}（${l.tanning === 'vegetable' ? '植鞣' : '铬鞣'} · ${l.thickness}mm）`)),
  ) as HTMLSelectElement;
  const due = h('input', { class: 'input', type: 'date', value: o?.dueDate ?? todayStr() });
  const qty = h('input', { class: 'input', type: 'number', min: '1', max: '999', value: String(o?.qty ?? 1) });
  const statusSel = h(
    'select',
    { class: 'input' },
    ...(Object.keys(ORDER_STATUS_META) as OrderStatus[]).map((k) => h('option', { value: k, selected: (o?.status ?? 'pending') === k }, ORDER_STATUS_META[k].label)),
  ) as HTMLSelectElement;
  const note = h('textarea', { class: 'input', placeholder: '工艺要求、箔材偏好、注意事项…' }, o?.note ?? '');

  const root = h(
    'div',
    null,
    h('div', { class: 'field' }, h('label', null, '客户 *'), customer),
    h('div', { class: 'field' }, h('label', null, '电话'), phone),
    h('div', { class: 'field' }, h('label', null, '款式 *'), styleSel, o ? h('div', { class: 'small muted', style: 'margin-top:4px' }, '款式创建后不可更改（版型与设计面尺寸绑定）') : null),
    h('div', { class: 'field' }, h('label', null, '皮料 *'), leatherSel),
    h('div', { class: 'field' }, h('div', { class: 'row2' }, h('div', null, h('label', null, '交期 *'), due), h('div', null, h('label', null, '数量'), qty))),
    h('div', { class: 'field' }, h('label', null, '状态'), statusSel),
    h('div', { class: 'field', style: 'margin-bottom:0' }, h('label', null, '备注'), note),
  );

  return {
    root,
    getValue: () => ({
      id: o?.id ?? nextOrderId(ctx.state.orders),
      customer: customer.value.trim(),
      phone: phone.value.trim(),
      styleId: styleSel.value,
      leatherId: leatherSel.value,
      dueDate: due.value || todayStr(),
      qty: Math.max(1, parseInt(qty.value || '1', 10)),
      status: statusSel.value as OrderStatus,
      note: note.value.trim(),
      ...(o ? { design: o.design } : {}),
    }),
  };
}

export function mountOrders(root: HTMLElement, ctx: PageCtx): () => void {
  let filter = 'all';
  let keyword = '';

  const render = () => {
    clear(root);
    const orders = ctx.state.orders;
    const dueSoon = orders.filter((o) => o.status !== 'done' && o.dueDate <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)).length;
    const activeCount = orders.filter((o) => ['designing', 'proofing', 'producing'].includes(o.status)).length;
    const totalQty = orders.reduce((a, o) => a + o.qty, 0);

    const stats = h(
      'div',
      { class: 'stat-row' },
      statCard('📦', String(orders.length), '工单总数'),
      statCard('🔨', String(activeCount), '进行中 / 打样生产'),
      statCard('⏰', String(dueSoon), '7 天内到期'),
      statCard('🧵', String(totalQty), '制品数量'),
    );

    const search = h('input', { class: 'input', placeholder: '搜索客户 / 单号…', style: 'max-width:240px', value: keyword, onInput: (e: Event) => { keyword = (e.target as HTMLInputElement).value; renderTable(); } }) as HTMLInputElement;
    const filterSel = h(
      'select',
      { class: 'input', style: 'width:130px', onChange: (e: Event) => { filter = (e.target as HTMLSelectElement).value; renderTable(); } },
      ...(['all', 'pending', 'designing', 'proofing', 'producing', 'done'] as const).map((k) =>
        h('option', { value: k, selected: filter === k }, k === 'all' ? '全部状态' : ORDER_STATUS_META[k].label),
      ),
    );
    const newBtn = h('button', { class: 'btn btn-primary', onClick: () => onCreate() }, '＋ 新建订单');

    const tableWrap = h('div', { class: 'card', style: 'overflow:hidden' });
    const renderTable = () => {
      clear(tableWrap);
      const kw = keyword.trim().toLowerCase();
      const list = orders.filter((o) => {
        if (filter !== 'all' && o.status !== filter) return false;
        if (kw && !(o.customer.toLowerCase().includes(kw) || o.id.toLowerCase().includes(kw))) return false;
        return true;
      });
      if (list.length === 0) {
        tableWrap.appendChild(h('div', { class: 'empty-state' }, h('div', { class: 'big' }, '📭'), h('p', null, '没有符合条件的订单，点击右上角「新建订单」开始')));
        return;
      }
      const table = h('table', { class: 'data-table' });
      table.appendChild(h('thead', null, h('tr', null, th('订单 / 客户'), th('款式'), th('皮料'), th('交期'), th('数量'), th('状态'), th('', { style: 'text-align:right' }))));
      const tbody = h('tbody');
      for (const o of list) {
        const style = getStyle(o.styleId);
        const leather = ctx.state.leatherById(o.leatherId);
        const meta = ORDER_STATUS_META[o.status];
        const overdue = o.status !== 'done' && o.dueDate < todayStr();
        const actions = h(
          'div',
          { class: 'order-actions' },
          h('button', { class: 'btn btn-sm', title: '进入设计器', onClick: () => goRoute('#/design', o.id, ctx.state) }, '设计'),
          h('button', { class: 'btn btn-sm', title: '3D 预览', onClick: () => goRoute('#/preview', o.id, ctx.state) }, '预览'),
          h('button', { class: 'btn btn-sm', title: '工艺单', onClick: () => goRoute('#/sheet', o.id, ctx.state) }, '工艺单'),
          h('button', { class: 'btn-icon', title: '编辑', onClick: () => onEdit(o) }, '✎'),
          h('button', { class: 'btn-icon danger', title: '删除', onClick: () => onDelete(o) }, '🗑'),
        );
        tbody.appendChild(
          h(
            'tr',
            null,
            h('td', null, h('div', { class: 'order-customer' }, o.customer), h('div', { class: 'order-id' }, o.id, o.phone ? ` · ${o.phone}` : '')),
            h('td', null, h('div', { style: 'font-weight:600' }, `${style.code} ${style.name}`), h('div', { class: 'small muted' }, `设计区 ${style.faceWidth}×${style.faceHeight}mm`)),
            h('td', null, h('div', null, h('span', { class: 'color-dot', style: `background:${leather?.color ?? '#999'}` }), leather?.name.split('·')[0] ?? o.leatherId), h('div', { class: 'small muted' }, leather ? `${leather.tanning === 'vegetable' ? '植鞣' : '铬鞣'} · ${leather.thickness}mm` : '')),
            h('td', { class: 'num', style: overdue ? 'color:var(--danger);font-weight:700' : '' }, o.dueDate, overdue ? ' 已逾期' : ''),
            h('td', { class: 'num' }, String(o.qty)),
            h('td', null, h('span', { class: `badge ${meta.cls}` }, meta.label)),
            h('td', null, actions),
          ),
        );
      }
      table.appendChild(tbody);
      tableWrap.appendChild(table);
    };
    renderTable();

    root.append(stats, h('div', { class: 'toolbar' }, search, filterSel, h('span', { class: 'spacer' }), newBtn), tableWrap);
  };

  function onCreate() {
    const form = orderForm(ctx);
    const m = openModal('新建订单', form.root, [
      { label: '取消' },
      {
        label: '创建并进入设计',
        primary: true,
        onClick: async (handle) => {
          const v = form.getValue();
          if (!v.customer) {
            toast('请填写客户姓名', 'error');
            return false;
          }
          const style = getStyle(v.styleId);
          const design = starterDesign(style.id, v.customer, style.faceWidth, style.faceHeight);
          const order: Order = { ...v, design, createdAt: Date.now() };
          await ctx.state.addOrder(order);
          toast(`订单 ${order.id} 已创建`, 'success');
          handle.close();
          goRoute('#/design', order.id, ctx.state);
        },
      },
    ]);
    void m;
  }

  function onEdit(o: Order) {
    const form = orderForm(ctx, o);
    openModal(`编辑订单 ${o.id}`, form.root, [
      { label: '取消' },
      {
        label: '保存',
        primary: true,
        onClick: async () => {
          const v = form.getValue();
          if (!v.customer) {
            toast('请填写客户姓名', 'error');
            return false;
          }
          const updated: Order = { ...o, ...v, design: o.design };
          await ctx.state.saveOrder(updated);
          toast('订单已保存', 'success');
          render();
        },
      },
    ]);
  }

  async function onDelete(o: Order) {
    const ok = await confirmDialog(`确定删除订单 ${o.id}（${o.customer}）及其设计稿吗？此操作不可恢复。`);
    if (!ok) return;
    await ctx.state.removeOrder(o.id);
    toast('订单已删除', 'success');
    render();
  }

  const unsub = ctx.state.on('data', () => render());
  render();
  return () => unsub();
}

function th(text: string, props: Record<string, unknown> = {}) {
  return h('th', props, text);
}

function statCard(icon: string, value: string, label: string) {
  return h('div', { class: 'card stat-card' }, h('div', { class: 'stat-ico' }, icon), h('div', null, h('b', null, value), h('span', null, label)));
}
