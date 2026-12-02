// ============================================================
// 极简 DOM 构建工具 + Toast / Modal
// ============================================================

export type Child = Node | string | number | false | null | undefined;

export interface Props {
  class?: string;
  className?: string;
  style?: string | Partial<CSSStyleDeclaration>;
  dataset?: Record<string, string | number>;
  attrs?: Record<string, string | number | boolean>;
  html?: string;
  [key: string]: unknown;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  applyProps(el, props ?? {});
  appendChildren(el, children);
  return el;
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, props: Props | null = {}, ...children: Child[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag) as SVGElementTagNameMap[K];
  applyProps(el as unknown as HTMLElement, props ?? {});
  appendChildren(el as unknown as HTMLElement, children);
  return el;
}

function applyProps(el: HTMLElement | SVGElement, props: Props): void {
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class' || key === 'className') {
      el.setAttribute('class', String(value));
    } else if (key === 'style') {
      if (typeof value === 'string') el.setAttribute('style', value);
      else Object.assign((el as HTMLElement).style, value);
    } else if (key === 'dataset') {
      for (const [dk, dv] of Object.entries(value as Record<string, string | number>)) {
        (el as HTMLElement).dataset[dk] = String(dv);
      }
    } else if (key === 'attrs') {
      for (const [ak, av] of Object.entries(value as Record<string, string | number | boolean>)) {
        el.setAttribute(ak, String(av));
      }
    } else if (key === 'html') {
      el.innerHTML = String(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'value') {
      (el as HTMLInputElement).value = String(value);
    } else if (key === 'checked') {
      (el as HTMLInputElement).checked = Boolean(value);
    } else if (key === 'disabled') {
      (el as HTMLButtonElement).disabled = Boolean(value);
    } else {
      try {
        (el as unknown as Record<string, unknown>)[key] = value;
      } catch {
        el.setAttribute(key, String(value));
      }
    }
  }
}

function appendChildren(el: HTMLElement | SVGElement, children: Child[]): void {
  for (const ch of children) {
    if (ch === false || ch == null) continue;
    if (ch instanceof Node) el.appendChild(ch);
    else el.appendChild(document.createTextNode(String(ch)));
  }
}

/** 清空容器 */
export function clear(el: HTMLElement): void {
  el.innerHTML = '';
}

// ---------------- Toast ----------------
let toastRoot: HTMLDivElement | null = null;
export function toast(message: string, kind: 'info' | 'success' | 'error' = 'info', ms = 2600): void {
  if (!toastRoot) {
    toastRoot = h('div', { class: 'toast-root' });
    document.body.appendChild(toastRoot);
  }
  const t = h('div', { class: `toast toast-${kind}` }, message);
  toastRoot.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------------- Modal ----------------
export interface ModalAction {
  label: string;
  primary?: boolean;
  onClick?: (m: ModalHandle) => void | boolean | Promise<void | boolean>;
}

export interface ModalHandle {
  close: () => void;
  body: HTMLElement;
}

export function openModal(title: string, content: Node | HTMLElement, actions: ModalAction[] = []): ModalHandle {
  const overlay = h('div', { class: 'modal-overlay' });
  const dialog = h('div', { class: 'modal-dialog', role: 'dialog', 'aria-label': title });
  const header = h('div', { class: 'modal-header' }, h('h3', null, title), h('button', { class: 'icon-btn', 'aria-label': '关闭', onClick: () => handle.close() }, '✕'));
  const body = h('div', { class: 'modal-body' }, content);
  const footer = h('div', { class: 'modal-footer' });
  const handle: ModalHandle = {
    body,
    close: () => {
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 180);
    },
  };
  for (const a of actions) {
    const btn = h('button', {
      class: `btn ${a.primary ? 'btn-primary' : 'btn-ghost'}`,
      onClick: () => {
        const ret = a.onClick?.(handle);
        Promise.resolve(ret).then((r) => {
          if (r !== false) handle.close();
        });
      },
    }, a.label);
    footer.appendChild(btn);
  }
  dialog.append(header, body, footer);
  overlay.appendChild(dialog);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) handle.close();
  });
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  return handle;
}

export function confirmDialog(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const content = h('p', { class: 'confirm-text' }, message);
    const m = openModal('请确认', content, [
      { label: '取消', onClick: () => resolve(false) },
      {
        label: '确认删除',
        primary: true,
        onClick: () => resolve(true),
      },
    ]);
    const origClose = m.close;
    m.close = () => {
      resolve(false);
      origClose();
    };
  });
}
