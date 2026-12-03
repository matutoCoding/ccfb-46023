import { store } from '../data/db';
import { h, btn, badge, toast } from '../ui/dom';
import { session } from '../ui/session';
import { downloadCanvasPNG } from '../design/printSheet';
import type { PatternPiece, StitchPath, StyleDef } from '../core/types';

const ROLE_LABEL: Record<string, string> = {
  outer: '外皮', lining: '内里', inner: '内贴', gusset: '围条/侧片',
  bottom: '底片', handle: '提手', pocket: '袋/卡位', zipper: '拉链配件'
};

const ROLE_FILL: Record<string, string> = {
  outer: 'rgba(184,137,47,0.12)',
  lining: 'rgba(74,110,140,0.10)',
  inner: 'rgba(74,110,140,0.08)',
  gusset: 'rgba(120,86,52,0.12)',
  bottom: 'rgba(120,86,52,0.12)',
  handle: 'rgba(120,86,52,0.14)',
  pocket: 'rgba(90,120,90,0.10)',
  zipper: 'rgba(80,80,95,0.10)'
};

export const PatternPage = {
  mount(root: HTMLElement, params: URLSearchParams): () => void {
    const initial = params.get('style') ?? session.getStyleId() ?? store.state.styles[0]?.id ?? 'S-BIFOLD';
    let selectedId = store.style(initial) ? initial : store.state.styles[0]!.id;

    const render = () => {
      root.replaceChildren();
      const style = store.style(selectedId)!;
      session.setStyleId(style.id);

      const styleTabs = h('div', { class: 'grid-3', style: { marginBottom: '16px' } },
        ...store.state.styles.map((s) =>
          h('button', {
            class: `card style-tab ${s.id === selectedId ? 'sel' : ''}`,
            style: { padding: '14px 16px', textAlign: 'left', cursor: 'pointer', borderColor: s.id === selectedId ? 'var(--brand)' : 'var(--line)', boxShadow: s.id === selectedId ? '0 0 0 2px #b8892f44, var(--shadow)' : 'var(--shadow)' },
            onclick: () => { selectedId = s.id; render(); }
          },
            h('div', { class: 'flex align-center gap-8' },
              h('span', { style: { fontSize: '22px' } }, s.category === 'bag' ? '👜' : '👛'),
              h('div', {},
                h('div', { style: { fontWeight: '800', fontFamily: 'var(--font-serif)', fontSize: '15.5px' } }, s.name),
                h('div', { class: 'small muted' }, s.tagline)
              )
            ),
            h('div', { class: 'small', style: { marginTop: '8px', color: 'var(--brand-deep)', fontWeight: '700' } },
              `展开图 ${s.sheetW}×${s.sheetH}mm · ${s.pieces.length} 种裁片`)
          )
        )
      );

      const stage = h('div', { class: 'pattern-stage' },
        (() => {
          const canvas = h('canvas', {}) as HTMLCanvasElement;
          drawPatternSheet(canvas, style, 1500);
          return canvas;
        })()
      );

      const legend = h('div', { class: 'pattern-legend' },
        h('span', { class: 'legend-item' }, h('span', { class: 'legend-swatch' }), '裁片轮廓（实线）'),
        h('span', { class: 'legend-item' }, h('span', { class: 'legend-swatch dash' }), '缝线 / 针距（按实际针距绘制）'),
        h('span', { class: 'legend-item' }, h('span', { class: 'legend-swatch deco' }), `烫金压纹装饰区 ${style.decoration.w}×${style.decoration.h}mm`),
        h('span', { class: 'legend-item' }, h('span', { style: { display: 'inline-block', width: '22px', borderTop: '2px dashed #c0392b' } }), '对折线')
      );

      const pieceRows = style.pieces.map((p) => {
        const stitchCount = p.stitches.reduce((acc, sp) => acc + Math.round(pathLength(sp) / sp.pitchMm), 0);
        return h('tr', {},
          h('td', { style: { fontWeight: '700' } }, p.name, h('div', { class: 'small muted' }, p.id)),
          h('td', {}, badge(ROLE_LABEL[p.role] ?? p.role, '')),
          h('td', { class: 'num' }, `×${p.qty}`),
          h('td', { class: 'num mono' }, `${p.w}×${p.h}`),
          h('td', { class: 'num' }, `${p.stitches.length} 条 / ≈${stitchCount} 针`),
          h('td', { class: 'small muted' }, p.note ?? p.leatherRole ?? '—')
        );
      });

      const tableCard = h('section', { class: 'card', style: { marginTop: '16px' } },
        h('header', { class: 'card-head' },
          h('h2', {}, `裁片与缝线清单 · ${style.name}`),
          h('div', { class: 'card-actions' },
            btn('⬇ 导出版型图 PNG', () => {
              const c = document.createElement('canvas');
              drawPatternSheet(c, style, 2600);
              downloadCanvasPNG(c, `版型展开图-${style.name}.png`);
              toast('版型图已导出（高清 PNG）', 'ok');
            }, { kind: 'primary', size: 'sm' }),
            btn('✨ 在此款式上设计', () => {
              const order = store.state.orders.find((o) => o.styleId === style.id);
              if (order) {
                session.setOrderId(order.id);
                location.hash = `#/design?order=${encodeURIComponent(order.id)}`;
              } else {
                toast('该款式暂无订单，请先在订单页新建', 'err');
                location.hash = '#/orders';
              }
            }, { kind: 'gold', size: 'sm' })
          )
        ),
        h('div', { class: 'card-body tight' },
          h('div', { class: 'table-wrap' },
            h('table', { class: 'data-table' },
              h('thead', {}, h('tr', {},
                h('th', {}, '裁片'), h('th', {}, '角色'), h('th', { class: 'num' }, '数量'),
                h('th', { class: 'num' }, '尺寸 mm'), h('th', { class: 'num' }, '缝线'), h('th', {}, '工艺说明')
              )),
              h('tbody', {}, ...pieceRows)
            )
          )
        )
      );

      const descCard = h('section', { class: 'card', style: { marginTop: '16px' } },
        h('div', { class: 'card-body' },
          h('h2', { style: { fontSize: '15px', marginBottom: '8px' } }, '款式说明'),
          h('p', { class: 'muted' }, style.description),
          style.craftHint ? h('p', { class: 'small', style: { marginTop: '10px', color: 'var(--brand-deep)', fontWeight: '700' } }, '工艺提示：' + style.craftHint) : null
        )
      );

      root.append(
        h('div', { class: 'page-head' },
          h('div', {},
            h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '📐'), '版型 · 展开图'),
            h('p', { class: 'page-sub' }, '按款式输出裁片展开排版，所有尺寸单位 mm；缝线按真实针距（3~5mm）逐针绘制，金色区域为烫金压纹装饰面板，与设计编辑器、3D 预览、1:1 打印稿共用同一套坐标。')
          )
        ),
        styleTabs,
        h('section', { class: 'card' },
          h('div', { class: 'card-body' },
            stage, legend
          )
        ),
        tableCard,
        descCard
      );
    };

    render();
    return () => {};
  }
};

function pathLength(sp: StitchPath): number {
  let len = 0;
  const n = sp.closed ? sp.points.length : sp.points.length - 1;
  for (let i = 0; i < n; i++) {
    const a = sp.points[i], b = sp.points[(i + 1) % sp.points.length];
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return len;
}

/* ---------------- Canvas 版型图绘制（mm 坐标系） ---------------- */

export function drawPatternSheet(canvas: HTMLCanvasElement, style: StyleDef, targetWidthPx = 1500): void {
  const scale = Math.max(1.5, Math.min(4, targetWidthPx / style.sheetW));
  canvas.width = Math.round(style.sheetW * scale);
  canvas.height = Math.round(style.sheetH * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  // 图纸底
  ctx.fillStyle = '#f8f2e4';
  ctx.fillRect(0, 0, style.sheetW, style.sheetH);
  // 10mm 网格点
  ctx.fillStyle = 'rgba(120,100,70,0.18)';
  for (let x = 0; x <= style.sheetW; x += 10) {
    for (let y = 0; y <= style.sheetH; y += 10) {
      ctx.fillRect(x - 0.12, y - 0.12, 0.24, 0.24);
    }
  }
  // 图框
  ctx.strokeStyle = '#b9a884';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(2, 2, style.sheetW - 4, style.sheetH - 4);

  const decoPiece = style.pieces.find((p) => p.id === style.decoration.pieceId);

  for (const p of style.pieces) {
    ctx.save();
    ctx.translate(p.layoutX + p.w / 2, p.layoutY + p.h / 2);
    if (p.layoutRotate) ctx.rotate((p.layoutRotate * Math.PI) / 180);
    ctx.translate(-p.w / 2, -p.h / 2);

    // 裁片填充 + 轮廓
    const path = piecePath(p);
    ctx.fillStyle = ROLE_FILL[p.role] ?? 'rgba(184,137,47,0.08)';
    ctx.fill(path);
    ctx.strokeStyle = '#5e4a33';
    ctx.lineWidth = 0.55;
    ctx.stroke(path);

    // 缝线（逐针）
    for (const sp of p.stitches) drawStitches(ctx, sp);

    // 装饰区
    if (decoPiece === p) {
      const d = style.decoration;
      ctx.save();
      ctx.setLineDash([2.2, 1.6]);
      ctx.strokeStyle = '#b8892f';
      ctx.lineWidth = 0.5;
      roundRect(ctx, d.offsetX, d.offsetY, d.w, d.h, d.radiusMm);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(184,137,47,0.10)';
      roundRect(ctx, d.offsetX, d.offsetY, d.w, d.h, d.radiusMm);
      ctx.fill();
      ctx.fillStyle = '#8a6420';
      ctx.font = '700 3.1px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`烫金/压纹区 ${d.w}×${d.h}`, d.offsetX + d.w / 2, d.offsetY + 1.5);
      ctx.restore();

      // 对折线（两折外皮中线）
      if (style.model.kind === 'bifold') {
        ctx.save();
        ctx.strokeStyle = '#c0392b';
        ctx.lineWidth = 0.4;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(p.w / 2, 2);
        ctx.lineTo(p.w / 2, p.h - 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#c0392b';
        ctx.font = '700 3px "Microsoft YaHei",sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('对折线', p.w / 2, p.h - 1);
        ctx.restore();
      }
    }

    // 件名标签
    ctx.fillStyle = '#3a2c1a';
    ctx.font = '800 3.6px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${p.name} ×${p.qty}`, 3, 3);
    ctx.fillStyle = '#8a7a5c';
    ctx.font = '400 2.8px Arial,sans-serif';
    ctx.fillText(`${p.w} × ${p.h} mm`, 3, 8.5);

    ctx.restore();
  }

  // 图纸标题
  ctx.fillStyle = '#5e4a33';
  ctx.font = '700 4.2px "Microsoft YaHei",sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${style.name} · 展开排版图（单位 mm）`, 8, style.sheetH - 6);
  ctx.textAlign = 'right';
  ctx.font = '400 3px Arial,sans-serif';
  ctx.fillText('匠皮工作室 · 烫金压纹预览系统', style.sheetW - 8, style.sheetH - 6);
}

function piecePath(p: PatternPiece): Path2D {
  const path = new Path2D();
  if (p.shape.type === 'polygon') {
    p.shape.points.forEach(([x, y], i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
    path.closePath();
    return path;
  }
  const r = p.shape.radiusMm ?? 0;
  const rr = Math.min(r, p.w / 2, p.h / 2);
  if (rr <= 0.1) {
    path.rect(0, 0, p.w, p.h);
  } else {
    path.moveTo(rr, 0);
    path.arcTo(p.w, 0, p.w, p.h, rr);
    path.arcTo(p.w, p.h, 0, p.h, rr);
    path.arcTo(0, p.h, 0, 0, rr);
    path.arcTo(0, 0, p.w, 0, rr);
    path.closePath();
  }
  return path;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawStitches(ctx: CanvasRenderingContext2D, sp: StitchPath): void {
  const pts = sp.points;
  if (pts.length < 2) return;
  const segs: Array<{ ax: number; ay: number; bx: number; by: number; len: number; cum: number }> = [];
  let total = 0;
  const n = sp.closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], len, cum: total });
    total += len;
  }
  ctx.strokeStyle = '#a06a2c';
  ctx.lineWidth = 0.34;
  ctx.lineCap = 'round';
  const sample = (dist: number): { x: number; y: number; tx: number; ty: number } => {
    let dd = dist;
    for (const s of segs) {
      if (dd <= s.len || s === segs[segs.length - 1]) {
        const t = s.len === 0 ? 0 : Math.max(0, Math.min(1, dd / s.len));
        return {
          x: s.ax + (s.bx - s.ax) * t, y: s.ay + (s.by - s.ay) * t,
          tx: (s.bx - s.ax) / (s.len || 1), ty: (s.by - s.ay) / (s.len || 1)
        };
      }
      dd -= s.len;
    }
    const last = segs[segs.length - 1];
    return { x: last.bx, y: last.by, tx: 0, ty: 1 };
  };
  for (let d = 0; d < total; d += sp.pitchMm) {
    const dashLen = Math.min(sp.stitchLenMm, sp.pitchMm * 0.72);
    const a = sample(d + (sp.pitchMm - dashLen) / 2);
    const b = sample(d + (sp.pitchMm - dashLen) / 2 + dashLen);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}
