// ============================================================
// 金纹工坊 · 应用入口 / Hash 路由 / 外壳
// ============================================================
import './styles.css';
import { h, clear } from './ui/dom';
import { state } from './state';
import { STYLES, getStyle } from './data/styles';
import { mountOrders } from './pages/orders';
import { mountLeathers } from './pages/leathers';
import { mountPatterns } from './pages/patterns';
import { mountDesign } from './pages/design';
import { mountPreview } from './pages/preview';
import { mountSheet } from './pages/sheet';
import type { PageCtx } from './pages/common';
import type { Order } from './types';

type RouteKey = 'orders' | 'leathers' | 'patterns' | 'design' | 'preview' | 'sheet';

const ROUTES: { key: RouteKey; hash: string; label: string; icon: string; title: string; desc: string }[] = [
  { key: 'orders', hash: '#/orders', label: '订单', icon: '📋', title: '订单管理', desc: '客户 · 款式 · 交期，工单全生命周期' },
  { key: 'leathers', hash: '#/leathers', label: '皮料库', icon: '🟫', title: '皮料库', desc: '纹理 · 颜色 · 光泽 · 厚度 · 植鞣 / 铬鞣' },
  { key: 'patterns', hash: '#/patterns', label: '版型', icon: '📐', title: '版型展开图', desc: '按款式出裁片展开图，缝线 / 折痕 / 尺寸标注' },
  { key: 'design', hash: '#/design', label: '烫金压纹设计', icon: '✨', title: '烫金压纹设计', desc: '字体图案摆位 · 箔材 · 压纹深度 · 法线高度生成' },
  { key: 'preview', hash: '#/preview', label: '实物预览', icon: '🧊', title: '三维实物预览', desc: 'WebGL2 自定义 PBR · 金属箔高光随视角 · 灯光可转' },
  { key: 'sheet', hash: '#/sheet', label: '工艺单', icon: '📄', title: '工艺单与 1:1 打印稿', desc: '温度 / 压力 / 时间 / 字模尺寸 · 同尺寸打印导出' },
];

let pageCleanup: (() => void) | null = null;
let currentRoute: RouteKey = 'orders';

function currentHashRoute(): RouteKey {
  const h2 = location.hash;
  const found = ROUTES.find((r) => h2.startsWith(r.hash));
  return found?.key ?? 'orders';
}

function renderShell(): { pageEl: HTMLElement; titleEl: HTMLElement; descEl: HTMLElement; select: HTMLSelectElement } {
  const app = document.getElementById('app')!;
  clear(app);

  const navItems = ROUTES.map((r) =>
    h(
      'a',
      {
        class: `nav-item ${r.key === currentRoute ? 'active' : ''}`,
        href: r.hash,
        dataset: { route: r.key },
      },
      h('span', { class: 'nav-ico' }, r.icon),
      h('span', null, r.label),
    ),
  );

  const select = h('select', {
    attrs: { 'aria-label': '当前工单' },
    onChange: (e: Event) => {
      state.setActiveOrder((e.target as HTMLSelectElement).value);
    },
  }) as HTMLSelectElement;

  const aoMeta = h('div', { class: 'ao-meta' });
  const activeCard = h(
    'div',
    { class: 'active-order-card' },
    h('label', null, '当前工单（设计 / 预览 / 工艺单）'),
    select,
    aoMeta,
  );

  const sidebar = h(
    'aside',
    { class: 'sidebar' },
    h(
      'div',
      { class: 'brand' },
      h('div', { class: 'brand-mark' }, '金'),
      h('div', { class: 'brand-text' }, h('b', null, '金纹工坊'), h('span', null, 'LEATHER FOIL STUDIO')),
    ),
    ...navItems,
    h('div', { class: 'nav-sep' }),
    h('div', { class: 'sidebar-bottom' }, activeCard, h('div', { class: 'db-note' }, '订单与皮料数据保存在本机 IndexedDB')),
  );

  const titleEl = h('h1', null, '');
  const descEl = h('div', { class: 'sub' }, '');
  const pageEl = h('main', { class: 'page', id: 'page-container' });
  const topbar = h('header', { class: 'topbar' }, h('div', null, titleEl, descEl), h('div', { class: 'spacer' }));
  const main = h('div', { class: 'main' }, topbar, pageEl);
  app.appendChild(h('div', { class: 'app-shell' }, sidebar, main));

  const refreshActiveCard = () => {
    clear(select);
    for (const o of state.orders) {
      select.appendChild(h('option', { value: o.id, selected: o.id === state.activeOrderId }, `${o.id} · ${o.customer}`));
    }
    const o = state.activeOrder();
    aoMeta.textContent = o ? `${getStyle(o.styleId).name} · ${state.leatherById(o.leatherId)?.name.split('·')[0]?.trim() ?? ''} · 交期 ${o.dueDate}` : '暂无工单';
  };
  refreshActiveCard();
  state.on('data', refreshActiveCard);
  state.on('active', refreshActiveCard);

  return { pageEl, titleEl, descEl, select };
}

let shellRefs: ReturnType<typeof renderShell> | null = null;

function mountRoute(): void {
  currentRoute = currentHashRoute();
  if (!location.hash) location.hash = ROUTES[0].hash;

  // 更新导航高亮与标题
  document.querySelectorAll('.nav-item').forEach((a) => {
    a.classList.toggle('active', (a as HTMLElement).dataset.route === currentRoute);
  });
  const route = ROUTES.find((r) => r.key === currentRoute)!;
  if (shellRefs) {
    shellRefs.titleEl.textContent = route.title;
    shellRefs.descEl.textContent = route.desc;
  }

  pageCleanup?.();
  const pageEl = document.getElementById('page-container') as HTMLElement;
  clear(pageEl);
  pageEl.scrollTop = 0;

  const ctx = { state, styles: STYLES };
  switch (currentRoute) {
    case 'orders':
      pageCleanup = mountOrders(pageEl, ctx);
      break;
    case 'leathers':
      pageCleanup = mountLeathers(pageEl, ctx);
      break;
    case 'patterns':
      pageCleanup = mountPatterns(pageEl, ctx);
      break;
    case 'design':
      pageCleanup = mountDesign(pageEl, ctx);
      break;
    case 'preview':
      pageCleanup = mountPreview(pageEl, ctx);
      break;
    case 'sheet':
      pageCleanup = mountSheet(pageEl, ctx);
      break;
  }
}

async function boot(): Promise<void> {
  await state.init();
  shellRefs = renderShell();
  window.addEventListener('hashchange', mountRoute);
  if (!location.hash) location.hash = ROUTES[0].hash;
  mountRoute();
}

boot().catch((err) => {
  const app = document.getElementById('app')!;
  app.innerHTML = `<div style="padding:60px;font-family:sans-serif;color:#7a2018">
    <h2>应用启动失败</h2><pre style="white-space:pre-wrap">${String(err?.stack ?? err)}</pre></div>`;
  console.error(err);
});
