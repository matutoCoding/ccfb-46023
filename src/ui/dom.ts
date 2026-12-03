/** 轻量 DOM 构建辅助与通用 UI（toast / modal / 表单） */

export type Child = Node | string | number | null | undefined | false;

export interface HProps {
  class?: string;
  className?: string;
  style?: string | Partial<CSSStyleDeclaration>;
  dataset?: Record<string, string>;
  attrs?: Record<string, string | number | boolean | undefined>;
  html?: string;
  [key: string]: unknown;
}

const EVENT_RE = /^on([A-Z][a-z]*)$/;

export function h<T extends HTMLElement = HTMLElement>(tag: string, props?: HProps | null, ...children: Child[]): T {
  const el = document.createElement(tag) as T;
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val == null || key === 'children') continue;
      if (key === 'class' || key === 'className') el.className = String(val);
      else if (key === 'style') {
        if (typeof val === 'string') el.setAttribute('style', val);
        else Object.assign(el.style, val as Partial<CSSStyleDeclaration>);
      } else if (key === 'dataset') {
        Object.assign(el.dataset, val as Record<string, string>);
      } else if (key === 'attrs') {
        for (const [ak, av] of Object.entries(val as Record<string, unknown>)) {
          if (av !== undefined && av !== null && av !== false) el.setAttribute(ak, String(av));
        }
      } else if (key === 'html') {
        el.innerHTML = String(val);
      } else if (EVENT_RE.test(key) && typeof val === 'function') {
        const ev = key.slice(2).toLowerCase();
        el.addEventListener(ev, val as EventListener);
      } else if (key === 'value') {
        (el as unknown as HTMLInputElement).value = String(val);
      } else if (key === 'checked') {
        (el as unknown as HTMLInputElement).checked = Boolean(val);
      } else if (key === 'disabled') {
        (el as unknown as HTMLButtonElement).disabled = Boolean(val);
      } else if (key.startsWith('aria-') || key.startsWith('data-')) {
        el.setAttribute(key, String(val));
      } else {
        try {
          (el as unknown as Record<string, unknown>)[key] = val;
        } catch {
          el.setAttribute(key, String(val));
        }
      }
    }
  }
  for (const child of children.flat(Infinity) as Child[]) {
    if (child == null || child === false) continue;
    el.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  return el;
}

export function clear(node: HTMLElement): void {
  node.replaceChildren();
}

export function btn(label: Child, onClick: (e: MouseEvent) => void, opts: { kind?: 'primary' | 'ghost' | 'danger' | 'gold' | 'dark'; size?: 'sm' | 'md'; disabled?: boolean; title?: string; type?: 'button' | 'submit' } = {}): HTMLButtonElement {
  return h('button', {
    class: `btn btn-${opts.kind ?? 'ghost'} btn-${opts.size ?? 'md'}`,
    onClick,
    disabled: opts.disabled,
    title: opts.title,
    type: opts.type ?? 'button'
  }, label);
}

export function card(title: Child, body: Child[], actions?: Child[], cls = ''): HTMLElement {
  return h('section', { class: `card ${cls}` },
    h('header', { class: 'card-head' },
      h('h2', {}, title),
      actions ? h('div', { class: 'card-actions' }, ...actions) : null
    ),
    h('div', { class: 'card-body' }, ...body)
  );
}

export function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    input,
    hint ? h('span', { class: 'field-hint' }, hint) : null
  );
}

export function inputText(value: string, onInput: (v: string) => void, opts: { placeholder?: string; type?: string } = {}): HTMLInputElement {
  const inp = h('input', {
    class: 'input',
    type: opts.type ?? 'text',
    value,
    placeholder: opts.placeholder,
    onInput: (e: Event) => onInput((e.target as HTMLInputElement).value)
  }) as HTMLInputElement;
  return inp;
}

export function selectBox<T extends string>(value: T, options: Array<{ value: T; label: string }>, onChange: (v: T) => void): HTMLSelectElement {
  const sel = h('select', {
    class: 'input',
    onChange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T)
  }, ...options.map((o) => h('option', { value: o.value, ...(o.value === value ? { selected: true } : {}) }, o.label))) as HTMLSelectElement;
  return sel;
}

export function slider(value: number, min: number, max: number, step: number, onInput: (v: number) => void, opts: { unit?: string; format?: (v: number) => string } = {}): HTMLElement {
  const valLabel = h('span', { class: 'slider-val' }, opts.format ? opts.format(value) : `${value}${opts.unit ?? ''}`);
  const range = h('input', {
    type: 'range', class: 'slider', min, max, step, value,
    onInput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      valLabel.textContent = opts.format ? opts.format(v) : `${v}${opts.unit ?? ''}`;
      onInput(v);
    }
  }) as HTMLInputElement;
  return h('div', { class: 'slider-row' }, range, valLabel);
}

/* ---------------- Toast ---------------- */

let toastRoot: HTMLElement | null = null;
export function toast(msg: string, kind: 'info' | 'ok' | 'err' = 'info'): void {
  if (!toastRoot) {
    toastRoot = h('div', { class: 'toast-root' });
    document.body.appendChild(toastRoot);
  }
  const t = h('div', { class: `toast toast-${kind}` }, msg);
  toastRoot.appendChild(t);
  setTimeout(() => {
    t.classList.add('toast-out');
    setTimeout(() => t.remove(), 300);
  }, 2600);
}

/* ---------------- Modal ---------------- */

export interface ModalHandle { close: () => void; root: HTMLElement }

export function modal(opts: { title: string; content: Child; actions?: Array<{ label: string; kind?: 'primary' | 'ghost' | 'danger'; onClick?: (m: ModalHandle) => void }>; width?: number }): ModalHandle {
  const overlay = h('div', { class: 'modal-overlay' });
  const close = () => overlay.remove();
  const handle: ModalHandle = { close, root: overlay };
  const actions = (opts.actions ?? [{ label: '关闭', kind: 'ghost', onClick: (m) => m.close() }]).map((a) =>
    btn(a.label, () => a.onClick?.(handle) ?? close(), { kind: a.kind ?? 'ghost' })
  );
  const dialog = h('div', { class: 'modal-dialog', style: opts.width ? { width: `${opts.width}px`, maxWidth: '94vw' } : {} },
    h('header', { class: 'modal-head' }, h('h3', {}, opts.title), h('button', { class: 'modal-x', onClick: close, title: '关闭' }, '✕')),
    h('div', { class: 'modal-body' }, opts.content),
    h('footer', { class: 'modal-foot' }, ...actions)
  );
  overlay.appendChild(dialog);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.body.appendChild(overlay);
  return handle;
}

export function confirmDialog(title: string, message: string, onOk: () => void, okLabel = '确认删除'): void {
  modal({
    title,
    content: h('p', { class: 'confirm-msg' }, message),
    actions: [
      { label: '取消', kind: 'ghost', onClick: (m) => m.close() },
      { label: okLabel, kind: 'danger', onClick: (m) => { m.close(); onOk(); } }
    ]
  });
}

export function badge(text: string, cls = ''): HTMLElement {
  return h('span', { class: `badge ${cls}` }, text);
}
