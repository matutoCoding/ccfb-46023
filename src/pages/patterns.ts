// ============================================================
// 版型页：款式切换 + 展开图 SVG（缝线/折痕/尺寸）+ 裁片清单
// ============================================================
import { h, clear, toast } from '../ui/dom';
import type { PageCtx } from './common';
import { goRoute } from './common';
import { buildPatternSheetSvg } from '../data/patternSvg';
import { downloadTextFile } from '../design/printSvg';
import { pieceBBox } from '../data/styles';

export function mountPatterns(root: HTMLElement, ctx: PageCtx): () => void {
  let activeStyleId = ctx.styles[0].id;
  let activePieceId: string | undefined;

  const render = () => {
    clear(root);
    const style = ctx.styles.find((s) => s.id === activeStyleId) ?? ctx.styles[0];

    const tabs = h(
      'div',
      { class: 'style-tabs' },
      ...ctx.styles.map((s) =>
        h('button', {
          class: `style-tab ${s.id === activeStyleId ? 'active' : ''}`,
          onClick: () => {
            activeStyleId = s.id;
            activePieceId = undefined;
            render();
          },
        }, `${s.code} · ${s.name}`),
      ),
    );

    const desc = h('p', { class: 'small muted', style: 'margin:-6px 0 14px;max-width:820px' }, style.description);

    const svgWrap = h('div', { class: 'card pattern-svg-wrap', id: 'pattern-svg-wrap' });
    const renderSvg = () => {
      svgWrap.innerHTML = buildPatternSheetSvg(style, activePieceId);
    };
    renderSvg();

    const pieceList = h('div', { class: 'piece-list' });
    for (const p of style.pieces) {
      const { w: pw, h: ph } = pieceBBox(p);
      const item = h(
        'div',
        {
          class: `card piece-item ${p.id === activePieceId ? 'active' : ''}`,
          onClick: () => {
            activePieceId = p.id === activePieceId ? undefined : p.id;
            render();
            requestAnimationFrame(() => {
              document.querySelector(`[data-piece="${p.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
          },
        },
        h('h4', null, p.name, h('span', { class: 'piece-qty' }, `×${p.qty}`)),
        h('div', { class: 'small muted mono' }, `下料 ${pw.toFixed(0)} × ${ph.toFixed(0)} mm · ${p.stitches.length} 组缝线 · ${p.folds.length} 条折痕`),
        h('div', { class: 'pc-spec' }, p.spec),
      );
      pieceList.appendChild(item);
    }

    const side = h(
      'div',
      { style: 'display:flex;flex-direction:column;gap:14px' },
      h(
        'div',
        { class: 'card card-pad' },
        h('div', { class: 'card-title' }, '成品规格'),
        h(
          'dl',
          { class: 'leather-spec', style: 'font-size:13px' },
          h('dt', null, '外形尺寸'), h('dd', null, `${style.width} × ${style.height} × ${style.depth} mm`),
          h('dt', null, '设计区'), h('dd', null, `${style.faceWidth} × ${style.faceHeight} mm`),
          h('dt', null, '裁片总数'), h('dd', null, `${style.pieces.reduce((a, p) => a + p.qty, 0)} 片`),
        ),
        h('div', { style: 'display:flex;gap:8px;margin-top:14px;flex-wrap:wrap' },
          h('button', { class: 'btn btn-primary btn-sm', onClick: () => goRoute('#/design') }, '✦ 去设计烫金压纹'),
          h('button', {
            class: 'btn btn-sm',
            onClick: () => {
              downloadTextFile(`${style.code}-pattern.svg`, buildPatternSheetSvg(style), 'image/svg+xml;charset=utf-8');
              toast('版型 SVG 已下载，可用浏览器/Illustrator 打开', 'success');
            },
          }, '⬇ 下载版型 SVG'),
        ),
      ),
      h('div', { class: 'card card-pad' }, h('div', { class: 'card-title' }, '图例说明'), h('ul', { class: 'ws-notes', style: 'margin:0;padding-left:18px' }, h('li', null, '金色虚线：缝线位置，针距 3~4mm、边距按片注'), h('li', null, '红色长虚线：对折/折痕位置'), h('li', null, '蓝色虚线：卡位袋口 / 插袋线'), h('li', null, '所有尺寸单位 mm，SVG 为矢量可直接 1:1 打印下料')), ),
      pieceList,
    );

    const layout = h('div', { class: 'pattern-layout' }, svgWrap, side);
    root.append(tabs, desc, layout);
  };

  const unsub = ctx.state.on('data', () => render());
  render();
  return () => unsub();
}
