import './styles.css';
import { store } from './data/db';
import { h } from './ui/dom';
import { OrdersPage } from './pages/orders';
import { LeatherPage } from './pages/leathers';
import { PatternPage } from './pages/patterns';
import { DesignPage } from './pages/design';
import { PreviewPage } from './pages/preview';
import { CraftPage } from './pages/craft';
import { toast } from './ui/dom';

// 调试/自动化检查钩子
(window as unknown as { __store?: typeof store }).__store = store;

interface PageModule {
  mount(root: HTMLElement, params: URLSearchParams): (() => void) | void;
}

const ROUTES: Record<string, { label: string; ico: string; mod: PageModule }> = {
  orders: { label: '订单', ico: '📋', mod: OrdersPage },
  leathers: { label: '皮料库', ico: '🧶', mod: LeatherPage },
  patterns: { label: '版型', ico: '📐', mod: PatternPage },
  design: { label: '烫金设计', ico: '✨', mod: DesignPage },
  preview: { label: '实物预览', ico: '🧊', mod: PreviewPage },
  craft: { label: '工艺单', ico: '📜', mod: CraftPage }
};

function parseHash(): { page: string; params: URLSearchParams } {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const page = path && ROUTES[path] ? path : 'orders';
  return { page, params: new URLSearchParams(query ?? '') };
}

function buildShell(): { root: HTMLElement; nav: HTMLElement } {
  const nav = h('nav', { class: 'nav-tabs', 'aria-label': '主导航' },
    ...Object.entries(ROUTES).map(([key, r]) =>
      h('a', {
        class: 'nav-tab',
        href: `#/${key}`,
        dataset: { route: key },
        onclick: (e: MouseEvent) => {
          // 允许默认 hash 跳转；仅做当前页清理由 hashchange 处理
          void e;
        }
      }, h('span', { class: 'nav-ico' }, r.ico), r.label)
    )
  );

  const header = h('header', { class: 'app-header' },
    h('div', { class: 'app-header-inner' },
      h('a', { class: 'brand', href: '#/orders' },
        h('span', { class: 'brand-mark' }, '匠'),
        h('span', { class: 'brand-text' },
          h('strong', {}, '匠皮工作室'),
          h('span', {}, 'LEATHER · FOIL · EMBOSS STUDIO')
        )
      ),
      nav,
      h('div', { class: 'header-right' },
        h('span', { class: 'header-pill' }, 'WebGL2 · PBR 实时预览'),
        h('span', { class: 'header-pill', id: 'db-pill' }, 'IndexedDB 本地存储')
      )
    )
  );

  const root = h('main', { class: 'app-main', id: 'page-root' });
  document.getElementById('app')!.append(header, root);
  return { root, nav };
}

async function boot(): Promise<void> {
  const boot = h('div', { class: 'boot-screen' },
    h('div', { class: 'boot-spinner' }),
    h('div', { style: { letterSpacing: '3px', fontSize: '13px' } }, '正在载入皮料库与版型数据…')
  );
  document.getElementById('app')!.append(boot);

  try {
    await store.init();
  } catch (err) {
    console.error(err);
    boot.innerHTML = '';
    boot.append(h('div', { style: { color: '#e06a52', textAlign: 'center', maxWidth: '420px' } },
      '本地数据库初始化失败：', h('pre', { style: { fontSize: '12px' } }, String(err))));
    return;
  }

  boot.remove();
  const { root, nav } = buildShell();
  let cleanup: (() => void) | null = null;

  const render = () => {
    const { page, params } = parseHash();
    for (const a of nav.querySelectorAll<HTMLElement>('.nav-tab')) {
      a.classList.toggle('active', a.dataset.route === page);
    }
    if (cleanup) {
      try { cleanup(); } catch (e) { console.error('page cleanup error', e); }
      cleanup = null;
    }
    root.replaceChildren();
    try {
      const maybe = ROUTES[page].mod.mount(root, params);
      cleanup = typeof maybe === 'function' ? maybe : null;
    } catch (err) {
      console.error('页面挂载失败', err);
      root.append(h('div', { class: 'card' }, h('div', { class: 'card-body' },
        h('h2', { style: { color: 'var(--danger)' } }, '页面渲染出错'),
        h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '12px' } }, String(err))
      )));
      toast('页面渲染出错，详见控制台', 'err');
    }
    window.scrollTo({ top: 0 });
  };

  window.addEventListener('hashchange', render);
  render();
}

void boot();
