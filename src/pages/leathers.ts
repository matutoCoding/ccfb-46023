import { store } from '../data/db';
import { h, btn, field, inputText, selectBox, modal, confirmDialog, toast } from '../ui/dom';
import { getLeatherMaps } from '../material/cache';
import { uid } from '../core/units';
import type { Leather, LeatherTextureKind, TanningKind } from '../core/types';

const TANNING_LABEL: Record<TanningKind, string> = { veg: '植鞣', chrome: '铬鞣', combination: '植铬复合' };
const TEXTURE_LABEL: Record<LeatherTextureKind, string> = {
  smooth: '平纹 / 纳帕', pebble: '荔枝纹', grain: '自然摔纹', suede: '绒面', croc: '鳄纹压花'
};

export const LeatherPage = {
  mount(root: HTMLElement): () => void {
    const render = () => {
      root.replaceChildren();
      const leathers = [...store.state.leathers].sort((a, b) => a.id.localeCompare(b.id));

      const openEditor = (existing?: Leather) => {
        const l: Leather = existing ?? {
          id: uid('L'), name: '', supplier: '', tanning: 'veg', texture: 'grain',
          colorHex: '#8a5a33', colorName: '自定义棕', gloss: 0.35, thicknessMm: 1.4,
          grainScaleMm: 1.1, pricePerSqFt: 30, stockSqFt: 20, seed: Math.floor(Math.random() * 99999), note: ''
        };
        const name = inputText(l.name, (v) => (l.name = v), { placeholder: '如：意大利植鞣头层 · 原色' });
        const supplier = inputText(l.supplier, (v) => (l.supplier = v), { placeholder: '皮厂 / 供应商' });
        const tanning = selectBox(l.tanning, Object.entries(TANNING_LABEL).map(([value, label]) => ({ value: value as TanningKind, label })), (v) => (l.tanning = v as TanningKind));
        const texture = selectBox(l.texture, Object.entries(TEXTURE_LABEL).map(([value, label]) => ({ value: value as LeatherTextureKind, label })), (v) => (l.texture = v as LeatherTextureKind));
        const color = h('input', { class: 'input', type: 'color', value: l.colorHex, style: { height: '40px', padding: '3px' }, onInput: (e: Event) => (l.colorHex = (e.target as HTMLInputElement).value) }) as HTMLInputElement;
        const colorName = inputText(l.colorName, (v) => (l.colorName = v), { placeholder: '颜色名称' });
        const glossRow = sliderField(l.gloss, 0, 1, 0.01, (v) => (l.gloss = v), (v) => `${Math.round(v * 100)}%`);
        const thickness = numberInput(l.thicknessMm, 0.4, 4, 0.1, (v) => (l.thicknessMm = v), 'mm');
        const grain = numberInput(l.grainScaleMm, 0.2, 6, 0.1, (v) => (l.grainScaleMm = v), 'mm');
        const price = numberInput(l.pricePerSqFt, 0, 500, 1, (v) => (l.pricePerSqFt = v), '元/ft²');
        const stock = numberInput(l.stockSqFt, 0, 10000, 1, (v) => (l.stockSqFt = v), 'ft²');
        const note = h('textarea', { class: 'input', placeholder: '皮料特性、烫金/压纹适配建议…', onInput: (e: Event) => (l.note = (e.target as HTMLTextAreaElement).value) }, l.note ?? '') as HTMLTextAreaElement;

        modal({
          title: existing ? `编辑皮料 · ${l.name}` : '录入新皮料',
          width: 680,
          content: h('div', {},
            h('div', { class: 'field-row' }, field('皮料名称 *', name), field('供应商 / 皮厂', supplier)),
            h('div', { class: 'field-row-3' }, field('鞣制方式', tanning), field('纹理类型', texture), field('颜色', color)),
            h('div', { class: 'field-row' }, field('颜色名称', colorName), field('光泽度（0 哑光 ~ 1 亮面）', glossRow)),
            h('div', { class: 'field-row-3' },
              field('厚度', thickness.wrap),
              field('纹理尺度', grain.wrap),
              field('单价', price.wrap)
            ),
            h('div', { class: 'field-row-3' }, field('库存', stock.wrap), null, null),
            field('备注', note)
          ),
          actions: [
            { label: '取消', kind: 'ghost' },
            {
              label: '保存皮料', kind: 'primary',
              onClick: async (m) => {
                if (!l.name.trim()) { toast('请填写皮料名称', 'err'); return; }
                await store.saveLeather(l);
                m.close();
                toast(existing ? '皮料已更新，预览贴图将刷新' : '皮料已入库', 'ok');
                render();
              }
            }
          ]
        });
      };

      const cardEl = (l: Leather) => {
        const swatch = h('canvas', { width: '640', height: '240' }) as HTMLCanvasElement;
        // 异步生成贴图（同步生成也很快），绘制 albedo 覆盖
        requestAnimationFrame(() => {
          try {
            const maps = getLeatherMaps(l);
            const ctx = swatch.getContext('2d')!;
            const cw = swatch.width, ch = swatch.height;
            const scale = Math.max(cw / maps.albedo.width, ch / maps.albedo.height);
            const dw = maps.albedo.width * scale, dh = maps.albedo.height * scale;
            ctx.drawImage(maps.albedo, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
            // 光泽高光条
            const g = ctx.createLinearGradient(0, 0, cw, ch);
            g.addColorStop(0, 'rgba(255,255,255,0.10)');
            g.addColorStop(0.5, 'rgba(255,255,255,0)');
            g.addColorStop(1, 'rgba(0,0,0,0.18)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, cw, ch);
          } catch (e) { console.error(e); }
        });

        const usedBy = store.state.orders.filter((o) => o.leatherId === l.id).length;
        return h('article', { class: 'leather-card' },
          h('div', { class: 'leather-swatch' },
            swatch,
            h('span', { class: 'swatch-tag' }, `${TANNING_LABEL[l.tanning]} · ${TEXTURE_LABEL[l.texture]}`)
          ),
          h('div', { class: 'leather-info' },
            h('div', { class: 'leather-name' }, l.name),
            h('div', { class: 'leather-sub' }, l.supplier || '—'),
            h('div', { class: 'leather-specs' },
              specRow('颜色', h('span', {}, h('span', { class: 'color-dot', style: { background: l.colorHex } }), l.colorName)),
              specRow('光泽', `${Math.round(l.gloss * 100)}%`),
              specRow('厚度', `${l.thicknessMm} mm`),
              specRow('纹理尺度', `${l.grainScaleMm} mm`),
              specRow('单价', `¥${l.pricePerSqFt}/ft²`),
              specRow('库存', `${l.stockSqFt} ft²`)
            ),
            l.note ? h('p', { class: 'small muted' }, l.note) : null,
            h('div', { class: 'leather-actions' },
              btn('✎ 编辑', () => openEditor(l), { size: 'sm' }),
              btn(usedBy ? `删除（${usedBy} 单在用）` : '🗑 删除', () => {
                if (usedBy > 0) { toast(`该皮料被 ${usedBy} 个订单引用，仍可删除但订单将显示原 ID`, 'err'); }
                confirmDialog('删除皮料', `确定删除「${l.name}」？`, async () => {
                  await store.removeLeather(l.id);
                  toast('皮料已删除', 'ok');
                  render();
                });
              }, { size: 'sm', kind: 'danger' })
            )
          )
        );
      };

      root.append(
        h('div', { class: 'page-head' },
          h('div', {},
            h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '🧶'), '皮料库'),
            h('p', { class: 'page-sub' }, '录入每一种皮料的纹理、颜色、光泽、厚度与鞣制方式；这些参数直接驱动 3D 预览的程序化 PBR 皮革贴图与工艺单温度/压力建议。')
          ),
          h('div', { class: 'page-actions' },
            btn('＋ 录入皮料', () => openEditor(), { kind: 'gold' })
          )
        ),
        h('div', { class: 'leather-grid' }, ...leathers.map(cardEl))
      );
    };

    render();
    return () => {};
  }
};

function specRow(label: string, value: Child): HTMLElement {
  return h('div', {}, h('span', {}, label), h('span', { style: { fontWeight: '700' } }, value));
}

function sliderField(value: number, min: number, max: number, step: number, onInput: (v: number) => void, format: (v: number) => string): HTMLElement {
  const val = h('span', { class: 'slider-val' }, format(value));
  const range = h('input', {
    type: 'range', class: 'slider', min, max, step, value,
    onInput: (e: Event) => {
      const v = Number((e.target as HTMLInputElement).value);
      val.textContent = format(v);
      onInput(v);
    }
  }) as HTMLInputElement;
  return h('div', { class: 'slider-row' }, range, val);
}

function numberInput(value: number, min: number, max: number, step: number, onInput: (v: number) => void, unit: string): { wrap: HTMLElement } {
  const inp = h('input', {
    class: 'input', type: 'number', min, max, step, value,
    onInput: (e: Event) => onInput(Number((e.target as HTMLInputElement).value))
  }) as HTMLInputElement;
  return { wrap: h('div', { style: { position: 'relative' } }, inp, h('span', { class: 'field-hint', style: { position: 'absolute', right: '10px', top: '9px', pointerEvents: 'none' } }, unit)) };
}

type Child = import('../ui/dom').Child;
