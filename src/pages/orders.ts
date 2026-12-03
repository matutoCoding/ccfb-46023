import { store } from '../data/db';
import { h, btn, card, field, inputText, selectBox, badge, modal, confirmDialog, toast } from '../ui/dom';
import { session } from '../ui/session';
import { daysUntil, formatDateCN, uid } from '../core/units';
import { statusLabel } from '../craft/craft';
import type { Order, OrderStatus } from '../core/types';

const STATUS_OPTIONS: Array<{ value: OrderStatus; label: string }> = [
  { value: 'draft', label: '待设计' },
  { value: 'sampling', label: '打样中' },
  { value: 'confirmed', label: '已确认' },
  { value: 'producing', label: '生产中' },
  { value: 'done', label: '已完成' }
];

export const OrdersPage = {
  mount(root: HTMLElement): () => void {
    let keyword = '';
    let statusFilter = 'all';

    const go = (route: string, orderId: string) => {
      session.setOrderId(orderId);
      location.hash = `#/${route}?order=${encodeURIComponent(orderId)}`;
    };

    const openEditor = (existing?: Order) => {
      const o: Order = existing ?? {
        id: uid('O'),
        code: `ORD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(store.state.orders.length + 1).padStart(2, '0')}`,
        customer: '', contact: '',
        styleId: store.state.styles[0]?.id ?? 'S-BIFOLD',
        leatherId: store.state.leathers[0]?.id ?? 'L-VEG-01',
        qty: 1, dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
        status: 'draft', amount: undefined, note: '', createdAt: Date.now()
      };
      const customer = inputText(o.customer, (v) => (o.customer = v), { placeholder: '客户姓名 / 品牌名' });
      const contact = inputText(o.contact ?? '', (v) => (o.contact = v), { placeholder: '电话 / 微信 / 邮箱' });
      const styleSel = selectBox(o.styleId, store.state.styles.map((s) => ({ value: s.id, label: `${s.name}（${s.category === 'bag' ? '包' : '钱包'}）` })), (v) => (o.styleId = v));
      const leatherSel = selectBox(o.leatherId, store.state.leathers.map((l) => ({ value: l.id, label: `${l.name} · ${l.colorName}` })), (v) => (o.leatherId = v));
      const qty = h('input', { class: 'input', type: 'number', min: '1', value: String(o.qty), onInput: (e: Event) => (o.qty = Math.max(1, Number((e.target as HTMLInputElement).value) || 1)) }) as HTMLInputElement;
      const due = h('input', { class: 'input', type: 'date', value: o.dueDate, onInput: (e: Event) => (o.dueDate = (e.target as HTMLInputElement).value) }) as HTMLInputElement;
      const statusSel = selectBox(o.status, STATUS_OPTIONS, (v) => (o.status = v as OrderStatus));
      const amount = h('input', { class: 'input', type: 'number', min: '0', value: o.amount ?? '', placeholder: '选填', onInput: (e: Event) => (o.amount = Number((e.target as HTMLInputElement).value) || undefined) }) as HTMLInputElement;
      const note = h('textarea', { class: 'input', placeholder: '工艺要求、烫金内容、包装等备注…', onInput: (e: Event) => (o.note = (e.target as HTMLTextAreaElement).value) }, o.note ?? '') as HTMLTextAreaElement;

      modal({
        title: existing ? `编辑订单 ${o.code}` : '新建订单',
        width: 640,
        content: h('div', {},
          h('div', { class: 'field-row' },
            field('客户 / 品牌 *', customer),
            field('联系方式', contact)
          ),
          h('div', { class: 'field-row-3' },
            field('款式 *', styleSel),
            field('皮料 *', leatherSel),
            field('数量', qty)
          ),
          h('div', { class: 'field-row-3' },
            field('交期 *', due),
            field('状态', statusSel),
            field('金额(元)', amount)
          ),
          field('备注', note)
        ),
        actions: [
          { label: '取消', kind: 'ghost' },
          {
            label: '保存订单', kind: 'primary',
            onClick: async (m) => {
              if (!o.customer.trim()) { toast('请填写客户名称', 'err'); return; }
              if (!o.dueDate) { toast('请选择交期', 'err'); return; }
              await store.saveOrder(o);
              session.setOrderId(o.id);
              m.close();
              toast(existing ? '订单已更新' : '订单已创建，可去「烫金设计」开始排版', 'ok');
              render();
            }
          }
        ]
      });
    };

    const render = () => {
      root.replaceChildren();
      const orders = [...store.state.orders].sort((a, b) => b.createdAt - a.createdAt);
      const active = orders.filter((o) => o.status !== 'done');
      const soon = orders.filter((o) => o.status !== 'done' && daysUntil(o.dueDate) <= 10);
      const producing = orders.filter((o) => o.status === 'producing' || o.status === 'sampling');

      const stats = h('div', { class: 'stat-grid' },
        statCard('全部订单', String(orders.length), 'IndexedDB 本地保存'),
        statCard('打样 / 生产中', String(producing.length), '含打样与排产'),
        statCard('10 天内交期', String(soon.length), soon.length ? '需优先安排' : '交期从容', soon.length > 0),
        statCard('皮料库存', `${store.state.leathers.reduce((a, l) => a + l.stockSqFt, 0)} ft²`, `${store.state.leathers.length} 种皮料`)
      );

      const toolbar = h('div', { class: 'toolbar' },
        h('input', {
          class: 'input search-input', placeholder: '搜索客户 / 单号 / 备注…', value: keyword,
          onInput: (e: Event) => { keyword = (e.target as HTMLInputElement).value; renderList(); }
        }),
        selectBox(statusFilter, [
          { value: 'all', label: '全部状态' }, ...STATUS_OPTIONS
        ], (v) => { statusFilter = v; renderList(); }),
        h('div', { class: 'spacer' }),
        btn('↻ 重置演示数据', () => {
          confirmDialog('重置演示数据', '将清空当前所有订单、设计与皮料改动，并恢复 5 种皮料 / 3 款式 / 4 个示例订单。确定继续？', async () => {
            await store.resetDemo();
            toast('演示数据已重置', 'ok');
            render();
          }, '重置');
        }, { kind: 'ghost', size: 'sm' }),
        btn('＋ 新建订单', () => openEditor(), { kind: 'gold' })
      );

      const listHost = h('div', {});
      const renderList = () => {
        const kw = keyword.trim().toLowerCase();
        const list = orders.filter((o) => {
          if (statusFilter !== 'all' && o.status !== statusFilter) return false;
          if (kw && !(`${o.customer} ${o.code} ${o.note ?? ''}`.toLowerCase().includes(kw))) return false;
          return true;
        });
        listHost.replaceChildren();
        if (!list.length) {
          listHost.append(h('div', { class: 'card' }, h('div', { class: 'empty' },
            h('div', { class: 'empty-ico' }, '📭'), h('h3', {}, '没有符合条件的订单'), h('p', { class: 'small' }, '点击右上角「新建订单」开始'))));
          return;
        }
        listHost.append(h('div', { class: 'order-grid' }, ...list.map((o) => orderCard(o))));
      };

      const orderCard = (o: Order) => {
        const style = store.style(o.styleId);
        const leather = store.leather(o.leatherId);
        const dueD = daysUntil(o.dueDate);
        const dueCls = o.status === 'done' ? '' : dueD < 0 ? 'oc-due soon' : dueD <= 10 ? 'oc-due soon' : 'oc-due';
        const dueText = o.status === 'done' ? formatDateCN(o.dueDate) : dueD < 0 ? `已逾期 ${-dueD} 天 · ${formatDateCN(o.dueDate)}` : dueD === 0 ? `今天交期 · ${formatDateCN(o.dueDate)}` : `还剩 ${dueD} 天 · ${formatDateCN(o.dueDate)}`;
        return h('article', { class: 'order-card', onclick: () => go('design', o.id) },
          h('div', { class: 'oc-top' },
            h('div', {},
              h('div', { class: 'oc-customer' }, o.customer),
              h('div', { class: 'oc-code mono' }, o.code)
            ),
            badge(statusLabel(o.status), `badge-${o.status}`)
          ),
          h('dl', { class: 'oc-meta' },
            h('dt', {}, '款式'), h('dd', {}, style?.name ?? o.styleId),
            h('dt', {}, '皮料'), h('dd', {}, leather ? `${leather.colorName} · ${leather.thicknessMm}mm` : o.leatherId),
            h('dt', {}, '数量'), h('dd', {}, `${o.qty} 件${o.amount ? ` · ¥${o.amount}` : ''}`),
            h('dt', {}, '交期'), h('dd', { class: dueCls }, dueText)
          ),
          o.note ? h('p', { class: 'small muted', style: { borderTop: '1px dashed var(--line)', paddingTop: '8px' } }, o.note) : null,
          h('div', { class: 'oc-actions', onclick: (e: MouseEvent) => e.stopPropagation() },
            btn('✨ 设计', () => go('design', o.id), { kind: 'gold', size: 'sm' }),
            btn('🧊 预览', () => go('preview', o.id), { size: 'sm' }),
            btn('📜 工艺单', () => go('craft', o.id), { size: 'sm' }),
            btn('✎', () => openEditor(o), { size: 'sm', title: '编辑订单' }),
            btn('🗑', () => confirmDialog('删除订单', `确定删除订单 ${o.code}（${o.customer}）及其设计稿？此操作不可撤销。`, async () => {
              await store.removeOrder(o.id);
              toast('订单已删除', 'ok');
              render();
            }), { size: 'sm', kind: 'danger', title: '删除订单' })
          )
        );
      };

      root.append(
        h('div', { class: 'page-head' },
          h('div', {},
            h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '📋'), '订单管理'),
            h('p', { class: 'page-sub' }, '录入客户、款式与交期；每张订单关联一套烫金压纹设计、一种皮料与一张工艺单。数据保存在浏览器 IndexedDB，离线可用。')
          )
        ),
        stats, toolbar, listHost
      );
      renderList();
    };

    render();
    return () => {};
  }
};

function statCard(label: string, value: string, sub: string, warn = false): HTMLElement {
  return h('div', { class: 'stat-card' },
    h('span', { class: 'stat-label' }, label),
    h('span', { class: 'stat-value', style: warn ? { color: 'var(--danger)' } : {} }, value),
    h('span', { class: 'stat-sub' }, sub)
  );
}
