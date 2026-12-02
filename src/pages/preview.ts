// ============================================================
// 实物预览页：WebGL2 自定义 PBR 三维成品
// ============================================================
import { h, clear, toast } from '../ui/dom';
import type { PageCtx } from './common';
import { PreviewRenderer } from '../webgl/renderer';
import { getStyle } from '../data/styles';
import { FOIL_META } from '../types';

export function mountPreview(root: HTMLElement, ctx: PageCtx): () => void {
  const order = ctx.state.activeOrder()!;
  const style = getStyle(order.styleId);
  const leather = ctx.state.leatherById(order.leatherId) ?? ctx.state.leathers[0];

  const canvas = h('canvas', { id: 'gl-canvas' });
  const foilUsed = [...new Set(order.design.elements.map((e) => e.foil).filter((f) => f !== 'none'))] as (keyof typeof FOIL_META)[];

  const chipOrder = h('span', { class: 'preview-chip' }, `${order.id} · ${order.customer}`);
  const chipMat = h('span', { class: 'preview-chip' }, `${style.name} · ${leather?.name.split('·')[0] ?? ''}`);
  const overlayTop = h('div', { class: 'preview-overlay-top' }, chipOrder, chipMat);
  const hint = h('div', { class: 'preview-hint' }, '🖱 拖动旋转视角 · 滚轮缩放 · 金属箔高光随视角实时变化');

  const stage = h('div', { class: 'preview-stage' }, canvas, overlayTop, hint);

  // ---------- 控制项 ----------
  const camSwitch = switchRow('相机自动环绕', false, (on) => {
    if (renderer) renderer.autoRotateCam = on;
  });
  const lightSwitch = switchRow('灯光自动旋转', false, (on) => {
    renderer?.setLight({ autoRotate: on });
  });
  const azVal = h('span', { class: 'range-val' }, '38°');
  const azSlider = h('input', {
    type: 'range', min: '0', max: '360', step: '1', value: '38',
    onInput: (e: Event) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      azVal.textContent = `${v.toFixed(0)}°`;
      renderer?.setLight({ azimuth: v });
    },
  }) as HTMLInputElement;
  const elVal = h('span', { class: 'range-val' }, '42°');
  const elSlider = h('input', {
    type: 'range', min: '8', max: '85', step: '1', value: '42',
    onInput: (e: Event) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      elVal.textContent = `${v.toFixed(0)}°`;
      renderer?.setLight({ elevation: v });
    },
  }) as HTMLInputElement;

  const resetBtn = h('button', { class: 'btn btn-sm', style: 'width:100%', onClick: () => renderer?.resetCamera() }, '🎯 重置视角');
  const shotBtn = h('button', { class: 'btn btn-primary btn-sm', style: 'width:100%', onClick: () => screenshot() }, '📷 导出预览截图 PNG');

  const infoBlock = h(
    'div',
    { class: 'ctrl-block' },
    h('h4', null, '📦 当前成品'),
    infoRow('款式', `${style.code} ${style.name}`),
    infoRow('成品尺寸', `${style.width}×${style.height}×${style.depth}mm`),
    infoRow('设计面', `${style.faceWidth}×${style.faceHeight}mm（与打印稿 1:1）`),
    infoRow('皮料', leather?.name ?? order.leatherId),
    infoRow('鞣法 / 厚度', `${leather?.tanning === 'vegetable' ? '植鞣' : '铬鞣'} · ${leather?.thickness}mm`),
    infoRow('光泽 / 粒面', `${leather?.gloss.toFixed(2)} / ${leather?.grain.toFixed(2)}`),
    h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:10px' },
      ...(foilUsed.length ? foilUsed.map((f) => h('span', { class: `badge tan-badge`, style: 'background:#f6ead0' }, h('span', { class: `foil-dot ${f}`, style: 'width:12px;height:12px;display:inline-block;margin:0' }), FOIL_META[f].label)) : [h('span', { class: 'badge st-pending' }, '纯压纹（无箔）')]),
    ),
  );

  const lightBlock = h(
    'div',
    { class: 'ctrl-block' },
    h('h4', null, '💡 灯光 rig'),
    lightSwitch.row,
    h('div', { class: 'field', style: 'margin:10px 0 4px' }, h('label', { class: 'small' }, '方位角（绕产品）'), h('div', { class: 'range-row' }, azSlider, azVal)),
    h('div', { class: 'field', style: 'margin:4px 0 0' }, h('label', { class: 'small' }, '仰角'), h('div', { class: 'range-row' }, elSlider, elVal)),
  );

  const camBlock = h('div', { class: 'ctrl-block' }, h('h4', null, '🎥 相机'), camSwitch.row, h('div', { style: 'display:flex;flex-direction:column;gap:8px;margin-top:10px' }, resetBtn, shotBtn));

  const principleBlock = h(
    'div',
    { class: 'ctrl-block' },
    h('h4', null, '✨ 金属高光原理'),
    h('p', { class: 'small muted', style: 'margin:0;line-height:1.7' }, '箔材采用金属 Cook-Torrance GGX BRDF + 摄影棚环境反射。拖动视角时反射向量 R=reflect(-V,N) 变化，柔光箱高光带会沿金/银/镭射箔面扫过；镭射箔另按视角菲涅耳做薄膜干涉变色。压纹法线与高度边缘阴影同步作用于箔面。'),
  );

  const controls = h('div', { class: 'preview-controls' }, infoBlock, lightBlock, camBlock, principleBlock);
  const layout = h('div', { class: 'preview-layout' }, stage, controls);
  root.appendChild(layout);

  // ---------- 渲染器 ----------
  let renderer: PreviewRenderer | null = null;
  try {
    renderer = new PreviewRenderer(canvas);
    renderer.setProduct(style, order, leather);
    renderer.start();
  } catch (err) {
    console.error(err);
    const fb = h('div', { class: 'webgl-fallback' }, h('div', null, h('div', { style: 'font-size:42px;margin-bottom:12px' }, '⚠️'), h('h3', null, 'WebGL2 不可用'), h('p', { style: 'color:#b8a98c;max-width:420px' }, String((err as Error)?.message ?? err), '请使用最新版 Chrome / Edge / Firefox 并启用硬件加速。')));
    stage.appendChild(fb);
  }

  function screenshot(): void {
    if (!renderer) return toast('渲染器未就绪', 'error');
    try {
      const url = renderer.screenshot();
      const a = document.createElement('a');
      a.href = url;
      a.download = `${order.id}-${style.code}-preview.png`;
      a.click();
      toast('预览截图已导出', 'success');
    } catch (e) {
      toast(`截图失败：${(e as Error).message}`, 'error');
    }
  }

  // 设计保存后（从设计页返回会重新挂载；此处订阅同页状态变化兜底）
  const unsub = ctx.state.on('data', (payload) => {
    const p = payload as { orderId?: string } | undefined;
    if (p?.orderId && p.orderId !== order.id) return;
    const fresh = ctx.state.orders.find((o) => o.id === order.id);
    if (fresh && renderer) {
      const freshLeather = ctx.state.leatherById(fresh.leatherId) ?? ctx.state.leathers[0];
      renderer.setProduct(getStyle(fresh.styleId), fresh, freshLeather);
      toast('设计/皮料已更新，预览已重建', 'info', 1600);
    }
  });

  return () => {
    unsub();
    renderer?.dispose();
  };
}

function switchRow(label: string, initial: boolean, onChange: (on: boolean) => void): { row: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'checkbox', checked: initial }) as HTMLInputElement;
  const track = h('span', { class: 'track' });
  const sw = h('label', { class: 'switch' }, input, track);
  input.addEventListener('change', () => onChange(input.checked));
  const row = h('div', { class: 'switch-row' }, h('span', null, label), sw);
  return { row, input };
}

function infoRow(label: string, value: string): HTMLElement {
  return h('div', { style: 'display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:3px 0' }, h('span', { class: 'muted' }, label), h('b', { style: 'text-align:right;font-weight:600' }, value));
}
