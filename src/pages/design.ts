import { store } from '../data/db';
import { h, btn, field, slider, selectBox, modal, toast } from '../ui/dom';
import { session } from '../ui/session';
import { clamp, uid } from '../core/units';
import { FONT_LIBRARY, DEFAULT_FONT, layoutText } from '../design/text';
import { PATTERNS, getPattern, patternToSvgInner } from '../design/patterns';
import { renderDesignComposite } from '../design/composer';
import { getLeatherMaps } from '../material/cache';
import {
  buildPrintSVG, renderPrintSheetPNG, downloadSVG, downloadCanvasPNG, openSVGInTab, type PrintSheetInfo
} from '../design/printSheet';
import type { CraftKind, DesignDoc, DesignElement, FontSpec } from '../core/types';

const BASE_PPM = 8; // 编辑器底图内部分辨率 px/mm
const CRAFT_META: Array<{ id: CraftKind; label: string; dot: string }> = [
  { id: 'gold', label: '金箔', dot: 'linear-gradient(135deg,#8a6420,#f6e29a,#b8862b)' },
  { id: 'silver', label: '银箔', dot: 'linear-gradient(135deg,#6f7682,#f4f7fb,#a7aebc)' },
  { id: 'holographic', label: '镭射', dot: 'linear-gradient(135deg,#ff5f9e,#ffd166,#5ef2c8,#56b6ff,#b07cff)' },
  { id: 'emboss', label: '压纹', dot: 'linear-gradient(135deg,#8a7a5c,#d8c9a8)' }
];

export const DesignPage = {
  mount(root: HTMLElement, params: URLSearchParams): () => void {
    let alive = true;
    let orderId = params.get('order') ?? session.getOrderId() ?? store.state.orders[0]?.id ?? '';
    let design: DesignDoc | null = null;
    let selectedId: string | null = null;
    let zoom = 1;
    let viewScale = 4;
    let rafId = 0;
    let saveTimer: number | undefined;
    let saveLabel = '未保存';
    let newCraft: CraftKind = 'gold';
    let drag: null | {
      mode: 'move' | 'rotate' | 'scale';
      grabDx: number; grabDy: number;
      startDist: number; startW: number; startH: number; startFont: number;
    } = null;

    /* ---------- 静态骨架 ---------- */
    const orderSel = selectBox(orderId, store.state.orders.map((o) => ({ value: o.id, label: `${o.code} · ${o.customer}` })), (v) => { void loadOrder(v); });
    orderSel.classList.add('input');

    const baseCanvas = h('canvas', { id: 'design-base' }) as HTMLCanvasElement;
    const overlay = h('canvas', { id: 'design-overlay' }) as HTMLCanvasElement;
    const stack = h('div', { class: 'editor-canvas-stack' }, baseCanvas, overlay);
    const scrollHost = h('div', { class: 'editor-canvas-scroll' }, stack);

    const coordLabel = h('span', {}, '—');
    const zoomLabel = h('span', { class: 'et-label' }, '100%');
    const saveState = h('span', {}, saveLabel);

    const propHost = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });
    const layerHost = h('div', { class: 'layer-list' });

    const craftPicker = (onPick: (c: CraftKind) => void, current?: CraftKind): HTMLElement =>
      h('div', { class: 'craft-pick' }, ...CRAFT_META.map((c) =>
        h('button', {
          class: `craft-btn ${current === c.id ? 'sel' : ''}`,
          dataset: { craft: c.id },
          onclick: () => onPick(c.id)
        }, h('span', { class: 'foil-dot', style: { background: c.dot } }), c.label)
      ));

    const leftPanel = h('aside', { class: 'tool-panel' },
      h('div', {},
        h('div', { class: 'tool-group-title' }, '当前订单'),
        orderSel
      ),
      h('div', {},
        h('div', { class: 'tool-group-title' }, '添加文字'),
        h('div', { class: 'tool-grid' },
          h('button', { class: 'tool-btn', onclick: () => addText('song') }, h('span', { class: 'tb-ico' }, '文'), '宋体字'),
          h('button', { class: 'tool-btn', onclick: () => addText('hei') }, h('span', { class: 'tb-ico' }, '黑体'), '黑体字'),
          h('button', { class: 'tool-btn', onclick: () => addText('kai') }, h('span', { class: 'tb-ico' }, '楷'), '楷体'),
          h('button', { class: 'tool-btn', onclick: () => addText('en') }, h('span', { class: 'tb-ico' }, 'Aa'), '英文')
        )
      ),
      h('div', {},
        h('div', { class: 'tool-group-title' }, '图案库'),
        h('div', { class: 'pattern-pick' }, ...PATTERNS.map((p) =>
        h('button', {
          title: p.name,
          onclick: () => addPattern(p.id),
          html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" style="width:100%;height:100%;color:#8a6420">${patternToSvgInner(p)}</svg>`
        })
      )),
      ),
      h('div', {},
        h('div', { class: 'tool-group-title' }, '新工艺默认箔种'),
        craftPicker((c) => {
          newCraft = c;
          refreshCraftSel();
          const selEl = selected();
          if (selEl) { selEl.craft = c; afterChange(true); }
        }, newCraft)
      ),
      h('div', {},
        h('div', { class: 'tool-group-title' }, '默认压纹深度'),
        slider(0.55, 0.1, 1.2, 0.05, (v) => { if (design) design.defaultDepthMm = v; scheduleSave(); }, { unit: 'mm', format: (v) => v.toFixed(2) })
      ),
      h('div', { class: 'small muted', style: { lineHeight: '1.7' } },
        '提示：拖动元素移动；选中后拖顶部圆点旋转、右下角方块缩放；Delete 删除；方向键微移。')
    );

    const rightPanel = h('aside', { class: 'prop-panel' },
      h('div', { class: 'prop-title' }, '属性 / 图层'),
      propHost,
      h('div', { class: 'prop-section' },
        h('div', { class: 'prop-title' }, '图层（上→下）'),
        layerHost
      )
    );

    const stageToolbar = h('div', { class: 'editor-toolbar' },
      h('span', { class: 'et-label' }, '设计画布'),
      h('button', { class: 'zoom-btn', title: '缩小', onclick: () => setZoom(zoom / 1.2) }, '−'),
      h('button', { class: 'zoom-btn', title: '放大', onclick: () => setZoom(zoom * 1.2) }, '＋'),
      h('button', { class: 'zoom-btn', title: '适应窗口', onclick: () => { zoom = 1; fitView(); } }, '⤢'),
      h('span', { style: { flex: '1' } }),
      saveState,
      btn('💾 保存', () => void manualSave(), { size: 'sm' }),
      btn('📜 工艺单', () => { if (design?.orderId) location.hash = `#/craft?order=${design.orderId}`; }, { size: 'sm' }),
      btn('🧊 3D 预览', () => { if (design?.orderId) location.hash = `#/preview?order=${design.orderId}`; }, { kind: 'dark', size: 'sm' }),
      btn('⬇ 导出 1:1 打印稿', openExportModal, { kind: 'gold', size: 'sm' })
    );

    const statusBar = h('div', { class: 'editor-status' },
      h('span', {}, '坐标 ', coordLabel),
      h('span', {}, '缩放 ', zoomLabel),
      h('span', { style: { marginLeft: 'auto' } }, '毫米坐标 · 与 3D / 打印同尺寸')
    );

    const stage = h('section', { class: 'editor-stage-wrap' }, stageToolbar, scrollHost, statusBar);

    const layout = h('div', { class: 'design-layout' }, leftPanel, stage, rightPanel);
    root.append(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '✨'), '烫金 · 压纹设计'),
          h('p', { class: 'page-sub' }, '文字与图案自由摆放，金/银/镭射箔与压纹深度可调；设计数据实时生成高度场、法线与箔 mask，驱动 3D PBR 预览，并导出与实物同尺寸（误差 <0.5mm）的打印稿。')
        )
      ),
      layout
    );

    /* ---------- 数据加载 ---------- */

    async function loadOrder(id: string): Promise<void> {
      if (!id) return;
      orderId = id;
      session.setOrderId(id);
      try {
        const d = await store.ensureDesignForOrder(id);
        if (!alive) return;
        design = d;
        selectedId = null;
        orderSel.value = id;
        zoom = 1;
        setupCanvasSize();
        renderBase();
        refreshProps();
        refreshLayers();
        updateStatus();
      } catch (e) {
        console.error(e);
        toast('设计加载失败', 'err');
      }
    }

    function currentOrder() {
      return store.order(design?.orderId ?? orderId) ?? store.state.orders.find((o) => o.id === orderId);
    }
    function currentLeather() {
      const o = currentOrder();
      return o ? store.leather(o.leatherId) : store.state.leathers[0];
    }
    function selected(): DesignElement | null {
      return design?.elements.find((e) => e.id === selectedId) ?? null;
    }

    /* ---------- 画布尺寸 / 渲染 ---------- */

    function fitScale(): number {
      const cw = scrollHost.clientWidth - 60;
      const ch = scrollHost.clientHeight - 60;
      if (!design) return 4;
      return Math.max(0.8, Math.min(cw / design.panelW, ch / design.panelH, 9));
    }

    function setupCanvasSize(): void {
      if (!design) return;
      viewScale = fitScale() * zoom;
      stack.style.width = `${design.panelW * viewScale}px`;
      stack.style.height = `${design.panelH * viewScale}px`;
      baseCanvas.width = Math.round(design.panelW * BASE_PPM);
      baseCanvas.height = Math.round(design.panelH * BASE_PPM);
      zoomLabel.textContent = `${Math.round(viewScale / fitScale() * 100)}%`;
      drawOverlay();
    }

    function fitView(): void { setupCanvasSize(); }
    function setZoom(z: number): void {
      zoom = clamp(z, 0.35, 5);
      setupCanvasSize();
    }

    function renderBase(): void {
      if (!design) return;
      const leather = currentLeather();
      const maps = leather ? getLeatherMaps(leather) : null;
      renderDesignComposite(baseCanvas, design, BASE_PPM, {
        bg: 'leather', leather: leather ?? null,
        leatherAlbedo: maps?.albedo ?? null,
        leatherTileMm: maps?.tileMm ?? 12,
        mode: 'color'
      });
    }

    function scheduleBase(): void {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        renderBase();
        drawOverlay();
      });
    }

    /* ---------- 覆盖层（选择框/手柄） ---------- */

    function overlayCtx(): { ctx: CanvasRenderingContext2D; rect: DOMRect; dpr: number } {
      const rect = overlay.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const bw = Math.max(2, Math.round(rect.width * dpr));
      const bh = Math.max(2, Math.round(rect.height * dpr));
      if (overlay.width !== bw || overlay.height !== bh) { overlay.width = bw; overlay.height = bh; }
      const ctx = overlay.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, rect, dpr };
    }

    function elHandlePos(el: DesignElement, lx: number, ly: number): { x: number; y: number } {
      const r = (el.rotation * Math.PI) / 180;
      const wx = el.x + lx * Math.cos(r) - ly * Math.sin(r);
      const wy = el.y + lx * Math.sin(r) + ly * Math.cos(r);
      return { x: wx * viewScale, y: wy * viewScale };
    }

    function drawOverlay(): void {
      if (!design) return;
      const { ctx, rect } = overlayCtx();
      ctx.clearRect(0, 0, rect.width, rect.height);
      const sel = selected();

      // 吸附参考线
      if (drag?.mode === 'move' && sel) {
        if (Math.abs(sel.x - design.panelW / 2) < 3.5) {
          ctx.strokeStyle = 'rgba(217,175,82,0.8)'; ctx.lineWidth = 1; ctx.setLineDash([5, 4]);
          ctx.beginPath(); ctx.moveTo((design.panelW / 2) * viewScale, 0); ctx.lineTo((design.panelW / 2) * viewScale, rect.height); ctx.stroke();
          ctx.setLineDash([]);
        }
        if (Math.abs(sel.y - design.panelH / 2) < 3.5) {
          ctx.strokeStyle = 'rgba(217,175,82,0.8)'; ctx.lineWidth = 1; ctx.setLineDash([5, 4]);
          ctx.beginPath(); ctx.moveTo(0, (design.panelH / 2) * viewScale); ctx.lineTo(rect.width, (design.panelH / 2) * viewScale); ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      if (!sel) return;
      const s = viewScale;
      ctx.save();
      ctx.translate(sel.x * s, sel.y * s);
      ctx.rotate((sel.rotation * Math.PI) / 180);
      const w = sel.w * s, h = sel.h * s;
      ctx.fillStyle = 'rgba(217,175,82,0.08)';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = '#e9c766';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 3]);
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.setLineDash([]);
      // 中心
      ctx.fillStyle = '#e9c766';
      ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // 旋转手柄（顶部）
      const rot = elHandlePos(sel, 0, -sel.h / 2);
      ctx.strokeStyle = '#e9c766'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(sel.x * s, sel.y * s - sel.h * s / 2); ctx.lineTo(rot.x, rot.y + 8); ctx.stroke();
      ctx.fillStyle = '#b8892f';
      ctx.strokeStyle = '#fff3c0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(rot.x, rot.y - 6, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('↻', rot.x, rot.y - 6);

      // 缩放手柄（右下）
      const sc = elHandlePos(sel, sel.w / 2, sel.h / 2);
      ctx.fillStyle = '#b8892f';
      ctx.strokeStyle = '#fff3c0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(sc.x - 6, sc.y - 6, 12, 12); ctx.fill(); ctx.stroke();
    }

    /* ---------- 指针交互 ---------- */

    function mmPoint(e: PointerEvent): { x: number; y: number } {
      const rect = overlay.getBoundingClientRect();
      return { x: (e.clientX - rect.left) / viewScale, y: (e.clientY - rect.top) / viewScale };
    }

    function hitTest(mx: number, my: number): DesignElement | null {
      if (!design) return null;
      for (let i = design.elements.length - 1; i >= 0; i--) {
        const el = design.elements[i];
        const dx = mx - el.x, dy = my - el.y;
        const r = (-el.rotation * Math.PI) / 180;
        const lx = dx * Math.cos(r) + dy * Math.sin(r);
        const ly = -dx * Math.sin(r) + dy * Math.cos(r);
        if (Math.abs(lx) <= el.w / 2 + 1.2 && Math.abs(ly) <= el.h / 2 + 1.2) return el;
      }
      return null;
    }

    function handleAt(p: { x: number; y: number }, el: DesignElement): 'rotate' | 'scale' | null {
      const tol = 9 / viewScale;
      const rot = elHandlePos(el, 0, -el.h / 2);
      const sc = elHandlePos(el, el.w / 2, el.h / 2);
      const rect = overlay.getBoundingClientRect();
      const px = p.x * viewScale, py = p.y * viewScale;
      if (Math.hypot(px - rot.x, py - (rot.y - 6)) < 13) return 'rotate';
      if (Math.abs(px - sc.x) < 12 && Math.abs(py - sc.y) < 12) return 'scale';
      void rect;
      return null;
    }

    const onPointerDown = (e: PointerEvent) => {
      if (!design || e.button !== 0) return;
      const p = mmPoint(e);
      const sel = selected();
      overlay.setPointerCapture?.(e.pointerId);
      if (sel) {
        const hh = handleAt(p, sel);
        if (hh === 'rotate') {
          drag = { mode: 'rotate', grabDx: 0, grabDy: 0, startDist: 0, startW: sel.w, startH: sel.h, startFont: sel.fontSizeMm ?? sel.h };
          return;
        }
        if (hh === 'scale') {
          drag = {
            mode: 'scale', grabDx: 0, grabDy: 0,
            startDist: Math.max(1, Math.hypot(p.x - sel.x, p.y - sel.y)),
            startW: sel.w, startH: sel.h, startFont: sel.fontSizeMm ?? sel.h
          };
          return;
        }
      }
      const hit = hitTest(p.x, p.y);
      if (hit) {
        selectedId = hit.id;
        drag = { mode: 'move', grabDx: p.x - hit.x, grabDy: p.y - hit.y, startDist: 0, startW: hit.w, startH: hit.h, startFont: hit.fontSizeMm ?? hit.h };
        refreshProps(); refreshLayers(); drawOverlay();
      } else {
        selectedId = null;
        refreshProps(); refreshLayers(); drawOverlay();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!design) return;
      const p = mmPoint(e);
      if (!drag) {
        // 悬停光标
        const sel = selected();
        if (sel && handleAt(p, sel)) overlay.style.cursor = 'pointer';
        else if (hitTest(p.x, p.y)) overlay.style.cursor = 'move';
        else overlay.style.cursor = 'default';
        return;
      }
      const el = selected();
      if (!el) return;
      if (drag.mode === 'move') {
        el.x = clamp(p.x - drag.grabDx, -el.w * 0.2, design.panelW + el.w * 0.2);
        el.y = clamp(p.y - drag.grabDy, -el.h * 0.2, design.panelH + el.h * 0.2);
        // 中心吸附
        if (Math.abs(el.x - design.panelW / 2) < 3.5) el.x = design.panelW / 2;
        if (Math.abs(el.y - design.panelH / 2) < 3.5) el.y = design.panelH / 2;
        coordLabel.textContent = `${el.x.toFixed(1)}, ${el.y.toFixed(1)} mm`;
      } else if (drag.mode === 'rotate') {
        const ang = (Math.atan2(p.y - el.y, p.x - el.x) * 180) / Math.PI + 90;
        el.rotation = Math.round(normalizeAngle(ang) * 10) / 10;
      } else {
        const d = Math.max(1, Math.hypot(p.x - el.x, p.y - el.y));
        const f = clamp(d / drag.startDist, 0.25, 4);
        if (el.kind === 'text') {
          setTextSize(el, drag.startFont * f);
        } else if (el.patternId) {
          const def = getPattern(el.patternId);
          el.h = clamp(drag.startH * f, 4, design.panelH * 0.95);
          el.w = Math.round(el.h * def.aspect * 100) / 100;
        }
      }
      scheduleBase();
      drawOverlay();
    };

    const onPointerUp = () => {
      if (drag) {
        drag = null;
        refreshProps();
        scheduleSave();
      }
    };

    overlay.addEventListener('pointerdown', onPointerDown);
    overlay.addEventListener('pointermove', onPointerMove);
    overlay.addEventListener('pointerup', onPointerUp);
    overlay.addEventListener('pointercancel', onPointerUp);

    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const el = selected();
      if (!el || !design) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSelected(); }
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        if (e.key === 'ArrowLeft') el.x -= step;
        if (e.key === 'ArrowRight') el.x += step;
        if (e.key === 'ArrowUp') el.y -= step;
        if (e.key === 'ArrowDown') el.y += step;
        afterChange(true);
      }
    };
    window.addEventListener('keydown', onKey);

    const onWinResize = () => drawOverlay();
    window.addEventListener('resize', onWinResize);

    /* ---------- 元素增删改 ---------- */

    function fontForKey(key: string): FontSpec {
      if (key === 'hei') return FONT_LIBRARY[1];
      if (key === 'kai') return FONT_LIBRARY[2];
      if (key === 'en') return FONT_LIBRARY[3];
      return FONT_LIBRARY[0];
    }

    function setTextSize(el: DesignElement, sizeMm: number): void {
      el.fontSizeMm = clamp(sizeMm, 3, 60);
      const lay = layoutText(el.text ?? '', el.font ?? DEFAULT_FONT, el.fontSizeMm, el.letterSpacingMm ?? 0, el.lineHeight ?? 1.25);
      el.w = Math.round(lay.widthMm * 100) / 100;
      el.h = Math.round(lay.heightMm * 100) / 100;
    }

    function addText(fontKey: string): void {
      if (!design) return;
      const font = fontForKey(fontKey);
      const size = clamp(design.panelH * 0.16, 8, 22);
      const el: DesignElement = {
        id: uid('el'), kind: 'text', x: design.panelW / 2, y: design.panelH / 2,
        w: 10, h: size * 1.25, rotation: 0, depthMm: design.defaultDepthMm,
        craft: newCraft, text: fontKey === 'en' ? 'YOUR NAME' : '烫金文字',
        font, fontSizeMm: size, letterSpacingMm: 0.8, lineHeight: 1.25, opacity: 1
      };
      setTextSize(el, size);
      design.elements.push(el);
      selectedId = el.id;
      afterChange(true);
      toast('已添加文字，可在右侧改字体/字号', 'ok');
    }

    function addPattern(patternId: string): void {
      if (!design) return;
      const def = getPattern(patternId);
      const h0 = Math.min(design.panelW, design.panelH) * 0.36;
      const el: DesignElement = {
        id: uid('el'), kind: 'pattern', patternId,
        x: design.panelW / 2, y: design.panelH / 2,
        w: Math.round(h0 * def.aspect * 100) / 100, h: h0,
        rotation: 0, depthMm: design.defaultDepthMm, craft: newCraft, opacity: 1
      };
      design.elements.push(el);
      selectedId = el.id;
      afterChange(true);
    }

    function removeSelected(): void {
      if (!design || !selectedId) return;
      design.elements = design.elements.filter((e) => e.id !== selectedId);
      selectedId = null;
      afterChange(true);
    }

    function duplicateSelected(): void {
      const el = selected();
      if (!design || !el) return;
      const copy: DesignElement = { ...el, id: uid('el'), x: el.x + 6, y: el.y + 6 };
      design.elements.push(copy);
      selectedId = copy.id;
      afterChange(true);
    }

    function reorder(dir: 'up' | 'down' | 'top' | 'bottom'): void {
      if (!design || !selectedId) return;
      const arr = design.elements;
      const i = arr.findIndex((e) => e.id === selectedId);
      if (i < 0) return;
      const [el] = arr.splice(i, 1);
      if (dir === 'top') arr.push(el);
      else if (dir === 'bottom') arr.unshift(el);
      else if (dir === 'up') arr.splice(Math.min(arr.length, i + 1), 0, el); // 视觉上一层=数组后
      else arr.splice(Math.max(0, i - 1), 0, el);
      afterChange(true);
    }

    function afterChange(refreshPropsFlag: boolean): void {
      scheduleBase();
      refreshLayers();
      if (refreshPropsFlag) refreshProps();
      updateStatus();
      scheduleSave();
    }

    function scheduleSave(): void {
      saveLabel = '编辑中…';
      saveState.textContent = saveLabel;
      if (saveTimer) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => void manualSave(true), 600);
    }

    async function manualSave(silent = false): Promise<void> {
      if (!design) return;
      try {
        await store.saveDesign(design);
        const t = new Date();
        saveLabel = `已自动保存 ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
        saveState.textContent = saveLabel;
        if (!silent) toast('设计已保存到 IndexedDB', 'ok');
      } catch (e) {
        console.error(e);
        saveLabel = '保存失败';
        saveState.textContent = saveLabel;
        toast('保存失败，请检查浏览器存储', 'err');
      }
    }

    function updateStatus(): void {
      if (!design) return;
      const el = selected();
      coordLabel.textContent = el ? `${el.x.toFixed(1)}, ${el.y.toFixed(1)} mm` : `${design.panelW}×${design.panelH} mm`;
    }

    /* ---------- 右侧属性面板 ---------- */

    function refreshCraftSel(): void {
      // 左侧新工艺按钮高亮重建（简单处理：重新渲染左侧工艺组不便，用 data 属性切换 class）
      leftPanel.querySelectorAll<HTMLElement>('.craft-btn').forEach((b) => {
        b.classList.toggle('sel', b.dataset.craft === newCraft);
      });
    }

    function refreshProps(): void {
      propHost.replaceChildren();
      const el = selected();
      if (!el || !design) {
        propHost.append(h('div', { class: 'prop-empty' }, '未选中元素\n\n点击画布中的文字或图案进行编辑；也可以从左侧添加。'));
        return;
      }

      // 工艺
      propHost.append(
        h('div', { class: 'prop-section' },
          h('div', { class: 'prop-title' }, '工艺 / 箔种'),
          craftPicker((c) => { el.craft = c; afterChange(true); }, el.craft)
        ),
        h('div', { class: 'prop-section' },
          h('div', { class: 'prop-title' }, '压纹深度'),
          slider(el.depthMm, 0, 1.2, 0.05, (v) => { el.depthMm = v; scheduleBase(); drawOverlay(); scheduleSave(); }, { unit: 'mm', format: (v) => v.toFixed(2) }),
          h('div', { class: 'prop-title', style: { marginTop: '6px' } }, '旋转角度'),
          slider(el.rotation, -180, 180, 1, (v) => { el.rotation = v; scheduleBase(); drawOverlay(); scheduleSave(); }, { unit: '°', format: (v) => v.toFixed(0) }),
          h('div', { class: 'prop-title', style: { marginTop: '6px' } }, '不透明度'),
          slider(el.opacity ?? 1, 0.2, 1, 0.05, (v) => { el.opacity = v; scheduleBase(); scheduleSave(); }, { format: (v) => `${Math.round(v * 100)}%` })
        ),
        h('div', { class: 'prop-section' },
          h('div', { class: 'prop-title' }, '位置 / 尺寸（mm）'),
          h('div', { class: 'prop-row-2' },
            numField('X', el.x, (v) => { el.x = v; afterChange(false); }),
            numField('Y', el.y, (v) => { el.y = v; afterChange(false); }),
            numField('宽', el.w, (v) => { el.w = Math.max(2, v); afterChange(false); }),
            numField('高', el.h, (v) => { el.h = Math.max(2, v); afterChange(false); })
          )
        )
      );

      if (el.kind === 'text' && el.text && el.font) {
        const fontSel = selectBox(el.font.label, FONT_LIBRARY.map((f) => ({ value: f.label, label: f.label })), (label) => {
          const f = FONT_LIBRARY.find((x) => x.label === label)!;
          el.font = f;
          setTextSize(el, el.fontSizeMm ?? el.h);
          afterChange(true);
        });
        const textArea = h('textarea', {
          class: 'input', rows: '2',
          onInput: (e: Event) => {
            el.text = (e.target as HTMLTextAreaElement).value;
            setTextSize(el, el.fontSizeMm ?? el.h);
            scheduleBase(); scheduleSave();
          }
        }, el.text) as HTMLTextAreaElement;
        propHost.append(
          h('div', { class: 'prop-section' },
            h('div', { class: 'prop-title' }, '文字内容（可多行）'),
            textArea,
            field('字体', fontSel),
            h('div', { class: 'prop-title' }, '字号'),
            slider(el.fontSizeMm ?? el.h, 4, 44, 0.5, (v) => { setTextSize(el, v); scheduleBase(); drawOverlay(); scheduleSave(); }, { unit: 'mm', format: (v) => v.toFixed(1) }),
            h('div', { class: 'prop-title', style: { marginTop: '6px' } }, '字距'),
            slider(el.letterSpacingMm ?? 0, 0, 6, 0.1, (v) => { el.letterSpacingMm = v; setTextSize(el, el.fontSizeMm ?? el.h); scheduleBase(); scheduleSave(); }, { unit: 'mm', format: (v) => v.toFixed(1) })
          )
        );
      } else if (el.kind === 'pattern' && el.patternId) {
        const patSel = selectBox(el.patternId, PATTERNS.map((p) => ({ value: p.id, label: `${p.category} · ${p.name}` })), (id) => {
          el.patternId = id;
          const def = getPattern(id);
          el.w = Math.round(el.h * def.aspect * 100) / 100;
          afterChange(true);
        });
        propHost.append(
          h('div', { class: 'prop-section' },
            h('div', { class: 'prop-title' }, '图案'),
            field('替换图案', patSel),
            h('div', { class: 'prop-title' }, '图案高度'),
            slider(el.h, 6, design.panelH * 0.95, 0.5, (v) => {
              el.h = v;
              el.w = Math.round(v * getPattern(el.patternId!).aspect * 100) / 100;
              scheduleBase(); drawOverlay(); scheduleSave();
            }, { unit: 'mm', format: (v) => v.toFixed(1) })
          )
        );
      }

      propHost.append(
        h('div', { class: 'prop-section' },
          h('div', { class: 'tool-grid' },
            btn('⧉ 复制', duplicateSelected, { size: 'sm' }),
            btn('🗑 删除', removeSelected, { size: 'sm', kind: 'danger' }),
            btn('↑ 上移一层', () => reorder('up'), { size: 'sm' }),
            btn('↓ 下移一层', () => reorder('down'), { size: 'sm' }),
            btn('⏫ 置顶', () => reorder('top'), { size: 'sm' }),
            btn('⏬ 置底', () => reorder('bottom'), { size: 'sm' })
          )
        )
      );
    }

    function numField(label: string, value: number, onCommit: (v: number) => void): HTMLElement {
      const inp = h('input', {
        class: 'input', type: 'number', step: '0.5', value: value.toFixed(1),
        onchange: (e: Event) => { onCommit(Number((e.target as HTMLInputElement).value) || 0); refreshProps(); }
      }) as HTMLInputElement;
      return h('label', { class: 'field', style: { marginBottom: '0' } }, h('span', { class: 'field-label' }, label), inp);
    }

    function refreshLayers(): void {
      if (!design) return;
      layerHost.replaceChildren();
      const names = [...design.elements].reverse();
      if (!names.length) {
        layerHost.append(h('div', { class: 'small muted', style: { padding: '6px 2px' } }, '暂无元素'));
        return;
      }
      for (const el of names) {
        const name = el.kind === 'text' ? `文：${(el.text ?? '').replace(/\n/g, ' / ').slice(0, 12)}` : `图：${getPattern(el.patternId!).name}`;
        layerHost.append(h('div', {
          class: `layer-item ${el.id === selectedId ? 'sel' : ''}`,
          onclick: () => { selectedId = el.id; refreshProps(); refreshLayers(); drawOverlay(); }
        },
          h('span', {}, el.craft === 'emboss' ? '〰' : el.craft === 'gold' ? '🟡' : el.craft === 'silver' ? '⚪' : '🌈'),
          h('span', { class: 'li-name' }, name),
          h('button', { title: '删除', onclick: (e: MouseEvent) => { e.stopPropagation(); selectedId = el.id; removeSelected(); } }, '✕')
        ));
      }
    }

    /* ---------- 导出弹窗 ---------- */

    function resolveInfo(): PrintSheetInfo | null {
      const o = currentOrder();
      const l = o ? store.leather(o.leatherId) : null;
      const s = design ? store.style(design.styleId) ?? store.style(o?.styleId ?? '') : null;
      if (!o || !l || !s || !design) { toast('缺少订单/皮料/款式信息，无法导出', 'err'); return null; }
      return { order: o, leather: l, style: s };
    }

    function openExportModal(): void {
      if (!design) return;
      const info = resolveInfo();
      if (!info) return;
      const preview = renderPrintSheetPNG(design, info, 'color', 2.4);
      preview.style.width = '100%';
      preview.style.height = 'auto';
      preview.style.border = '1px solid var(--line)';
      preview.style.borderRadius = '8px';
      modal({
        title: '导出 1:1 打印稿（与实物同尺寸）',
        width: 720,
        content: h('div', {},
          h('p', { class: 'small muted', style: { marginBottom: '10px' } },
            'SVG 以毫米为单位（矢量理论误差 0）；PNG 为 600 DPI（1px=0.042mm）。稿面内置 100mm 校准尺，打印时务必选择「实际大小 / 100%」并关闭「适应页面」，打印后用直尺核对校准尺，误差应 < 0.5mm。'),
          h('div', { class: 'print-preview-frame', style: { maxHeight: '46vh', overflow: 'auto', marginBottom: '12px' } }, preview),
          h('div', { class: 'field-row' },
            btn('🖨 在新标签打开 SVG 并打印', () => openSVGInTab(buildPrintSVG(design!, info)), { kind: 'dark' }),
            btn('⬇ 下载 SVG 矢量稿', () => { downloadSVG(buildPrintSVG(design!, info), `1比1定位稿-${info.order.code}.svg`); toast('SVG 已下载', 'ok'); }, { kind: 'primary' })
          ),
          h('div', { class: 'field-row', style: { marginTop: '10px' } },
            btn('⬇ 下载 600dpi 彩色 PNG', () => {
              const c = renderPrintSheetPNG(design!, info, 'color');
              downloadCanvasPNG(c, `1比1彩色定位稿-${info.order.code}-600dpi.png`);
              toast('600dpi PNG 已导出', 'ok');
            }),
            btn('⬇ 下载 600dpi 字模黑白稿', () => {
              const c = renderPrintSheetPNG(design!, info, 'die');
              downloadCanvasPNG(c, `字模黑白稿-${info.order.code}-600dpi.png`);
              toast('字模稿已导出', 'ok');
            }, { kind: 'ghost' })
          )
        ),
        actions: [{ label: '关闭', kind: 'ghost' }]
      });
    }

    /* ---------- 启动 ---------- */
    void loadOrder(orderId);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      if (saveTimer) window.clearTimeout(saveTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onWinResize);
      overlay.removeEventListener('pointerdown', onPointerDown);
      overlay.removeEventListener('pointermove', onPointerMove);
      overlay.removeEventListener('pointerup', onPointerUp);
      overlay.removeEventListener('pointercancel', onPointerUp);
    };
  }
};

function normalizeAngle(a: number): number {
  let x = a;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}
