// ============================================================
// 皮料库页：5 种种子皮料 + 自定义皮料，粒面 swatch 程序化渲染
// ============================================================
import { h, clear, openModal, confirmDialog, toast } from '../ui/dom';
import type { PageCtx } from './common';
import { renderLeatherSwatch } from '../design/noise2d';
import type { Leather, Tanning } from '../types';

function leatherForm(initial?: Leather): { root: HTMLElement; get: () => Leather } {
  const l = initial;
  const name = h('input', { class: 'input', value: l?.name ?? '', placeholder: '如：法国山羊皮 · 雾蓝' });
  const tanning = h(
    'select',
    { class: 'input' },
    h('option', { value: 'vegetable', selected: (l?.tanning ?? 'vegetable') === 'vegetable' }, '植鞣（植物单宁）'),
    h('option', { value: 'chrome', selected: l?.tanning === 'chrome' }, '铬鞣'),
  ) as HTMLSelectElement;
  const color = h('input', { class: 'input', type: 'color', value: l?.color ?? '#8a5a33', style: 'height:42px;padding:4px' }) as HTMLInputElement;
  const origin = h('input', { class: 'input', value: l?.origin ?? '', placeholder: '产地 / 皮种' });
  const grain = slider(l?.grain ?? 0.5, 0, 1, 0.01, (v) => `强度 ${v.toFixed(2)}`);
  const grainScale = slider(l?.grainScale ?? 1.0, 0.3, 3, 0.05, (v) => `纹路尺度 ${v.toFixed(2)}mm`);
  const gloss = slider(l?.gloss ?? 0.4, 0, 1, 0.01, (v) => `光泽 ${v.toFixed(2)}`);
  const thickness = slider(l?.thickness ?? 1.2, 0.5, 3, 0.1, (v) => `厚度 ${v.toFixed(1)}mm`);
  const note = h('textarea', { class: 'input', placeholder: '皮料特性 / 烫金压纹注意事项' }, l?.note ?? '');

  const root = h(
    'div',
    null,
    field('皮料名称 *', name),
    h('div', { class: 'field', style: 'display:grid;grid-template-columns:1fr 110px;gap:10px' }, field('鞣法', tanning), field('颜色', color)),
    field('产地 / 皮种', origin),
    h('div', { class: 'field' }, grain.row),
    h('div', { class: 'field' }, grain.row),
    h('div', { class: 'field' }, gloss.row),
    h('div', { class: 'field' }, thickness.row),
    h('div', { class: 'field', style: 'margin-bottom:0' }, field('备注', note)),
  );

  return {
    root,
    get: () => ({
      id: l?.id ?? `L-${Date.now().toString(36).toUpperCase()}`,
      name: name.value.trim() || '未命名皮料',
      tanning: tanning.value as Tanning,
      color: color.value,
      grain: grain.value(),
      grainScale: grainScale.value(),
      gloss: gloss.value(),
      thickness: thickness.value(),
      origin: origin.value.trim(),
      note: note.value.trim(),
      builtin: l?.builtin,
    }),
  };
}

function field(label: string, input: HTMLElement): HTMLElement {
  return h('div', null, h('label', null, label), input);
}

function slider(initial: number, min: number, max: number, step: number, fmt: (v: number) => string) {
  const val = h('span', { class: 'range-val' }, fmt(initial));
  const input = h('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    value: String(initial),
    onInput: (e: Event) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      val.textContent = fmt(v);
    },
  }) as HTMLInputElement;
  const row = h('div', { class: 'field' }, h('div', { class: 'range-row' }, input, val));
  return { row, value: () => parseFloat(input.value) };
}

export function mountLeathers(root: HTMLElement, ctx: PageCtx): () => void {
  const render = () => {
    clear(root);
    const toolbar = h(
      'div',
      { class: 'toolbar' },
      h('div', { class: 'small muted' }, `共 ${ctx.state.leathers.length} 种皮料 · 粒面纹理为程序化生成，可在三维预览中查看 PBR 效果`),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', onClick: () => onCreate() }, '＋ 录入皮料'),
    );
    const grid = h('div', { class: 'leather-grid' });
    for (const l of ctx.state.leathers) {
      const swatch = h('canvas', { class: 'leather-swatch' });
      const tanningBadge = h('span', { class: `badge ${l.tanning === 'vegetable' ? 'tan-badge' : 'chrome-badge'}` }, l.tanning === 'vegetable' ? '植鞣' : '铬鞣');
      const card = h(
        'div',
        { class: 'card leather-card' },
        swatch,
        h(
          'div',
          { class: 'leather-body' },
          h('div', { class: 'leather-name' }, l.name),
          h('div', { class: 'leather-meta' }, tanningBadge, l.builtin ? h('span', { class: 'badge st-done' }, '内置样本') : h('span', { class: 'badge st-designing' }, '自定义')),
          h(
            'dl',
            { class: 'leather-spec' },
            h('dt', null, '颜色'),
            h('dd', null, h('span', { class: 'color-dot', style: `background:${l.color}` }), l.color.toUpperCase()),
            h('dt', null, '纹理强度'),
            h('dd', null, l.grain.toFixed(2)),
            h('dt', null, '纹路尺度'),
            h('dd', null, `${l.grainScale.toFixed(2)} mm`),
            h('dt', null, '光泽'),
            h('dd', null, l.gloss.toFixed(2)),
            h('dt', null, '厚度'),
            h('dd', null, `${l.thickness.toFixed(1)} mm`),
            h('dt', null, '产地'),
            h('dd', null, l.origin || '—'),
          ),
          l.note ? h('p', { class: 'small muted', style: 'margin:2px 0 0' }, l.note) : null,
          h(
            'div',
            { class: 'card-foot' },
            h('button', { class: 'btn btn-sm', style: 'flex:1', onClick: () => onEdit(l) }, '编辑参数'),
            h('button', { class: 'btn btn-sm btn-danger', disabled: !!l.builtin, title: l.builtin ? '内置样本不可删除' : '删除', onClick: () => onDelete(l) }, '删除'),
          ),
        ),
      );
      grid.appendChild(card);
      // 渲染粒面（等卡片插入后）
      requestAnimationFrame(() => renderLeatherSwatch(swatch, l, 320));
    }
    root.append(toolbar, grid);
  };

  function onCreate() {
    const form = leatherForm();
    openModal('录入新皮料', form.root, [
      { label: '取消' },
      {
        label: '保存皮料',
        primary: true,
        onClick: async () => {
          const l = form.get();
          await ctx.state.saveLeather(l);
          toast(`皮料「${l.name}」已入库`, 'success');
          render();
        },
      },
    ]);
  }

  function onEdit(l: Leather) {
    const form = leatherForm(l);
    openModal(`编辑皮料 · ${l.name}`, form.root, [
      { label: '取消' },
      {
        label: '保存修改',
        primary: true,
        onClick: async () => {
          const updated = form.get();
          await ctx.state.saveLeather(updated);
          toast('皮料参数已更新，三维预览将使用新参数', 'success');
          render();
        },
      },
    ]);
  }

  async function onDelete(l: Leather) {
    const used = ctx.state.orders.some((o) => o.leatherId === l.id);
    const ok = await confirmDialog(`确定删除皮料「${l.name}」吗？${used ? '注意：已有订单引用该皮料，删除后订单将回退到第一种皮料显示。' : ''}`);
    if (!ok) return;
    await ctx.state.removeLeather(l.id);
    toast('皮料已删除', 'success');
    render();
  }

  const unsub = ctx.state.on('data', () => render());
  render();
  return () => unsub();
}
