// ============================================================
// 烫金压纹设计器
//  - mm 坐标画布：文字/图形摆位、拖动、旋转、四角缩放
//  - 箔材（金/银/镭射/仅压纹）、压纹深度、字体字号字距
//  - 实时生成高度/法线/箔通道贴图缩略图
//  - 撤销重做、自动保存 IndexedDB、1:1 SVG / 300dpi PNG 导出
// ============================================================
import { h, clear, toast } from '../ui/dom';
import type { PageCtx } from './common';
import { goRoute } from './common';
import { state as appState } from '../state';
import {
  renderDesignCanvas,
  rasterizeDesign,
  makeTextElement,
  makeShapeElement,
  measureTextWidth,
  textBox,
} from '../design/raster';
import { buildProofSvg, downloadTextFile, exportProofPng } from '../design/printSvg';
import { FONT_LIST, FOIL_META, type DesignElement, type FoilOption, type Order } from '../types';

const SHAPE_TOOLS: { shape: DesignElement['shape']; icon: string; label: string }[] = [
  { shape: 'rect', icon: '▭', label: '矩形' },
  { shape: 'roundRect', icon: '▢', label: '圆角矩形' },
  { shape: 'circle', icon: '●', label: '圆形' },
  { shape: 'star', icon: '★', label: '五角星' },
  { shape: 'diamond', icon: '◆', label: '菱形' },
  { shape: 'heart', icon: '♥', label: '爱心' },
  { shape: 'line', icon: '─', label: '装饰线' },
];

type DragMode = null | 'move' | 'rotate' | 'scale';

export function mountDesign(root: HTMLElement, ctx: PageCtx): () => void {
  let order: Order = ctx.state.activeOrder()!;
  let doc = order.design;
  let leather = ctx.state.leatherById(order.leatherId) ?? ctx.state.leathers[0];
  let selectedId: string | null = null;
  let zoom = 1;
  let cssScale = 2;
  let ppm = 2;
  let saveTimer = 0;

  const undoStack: string[] = [];
  const redoStack: string[] = [];
  let gestureSnapshot: string | null = null;
  const drag = { mode: null as DragMode, pointerMm: [0, 0] as [number, number], startState: '' , corner: 0 };

  // ---------- 布局节点 ----------
  const orderSelect = h('select', { class: 'input', onChange: (e: Event) => switchOrder((e.target as HTMLSelectElement).value) }) as HTMLSelectElement;
  const saveStatus = h('span', { class: 'small muted', style: 'font-size:11px' }, '已自动保存');

  const layerList = h('div', { class: 'layer-list' });
  const mapHeight = h('canvas');
  const mapNormal = h('canvas');
  const mapFoil = h('canvas');

  const canvas = h('canvas', { id: 'design-canvas' }) as HTMLCanvasElement;
  const canvasWrap = h('div', { class: 'stage-canvas-wrap' }, canvas);
  const viewport = h('div', { class: 'stage-viewport' }, canvasWrap, h('div', { class: 'design-hint' }, '拖动元素移动 · 顶部圆点旋转 · 四角手柄缩放 · Delete 删除'));

  const zoomLabel = h('span', { class: 'range-val', style: 'min-width:44px' }, '100%');
  const undoBtn = h('button', { class: 'tool-btn', title: '撤销 (Ctrl+Z)', onClick: () => undo() }, '↶');
  const redoBtn = h('button', { class: 'tool-btn', title: '重做 (Ctrl+Y)', onClick: () => redo() }, '↷');

  const stageToolbar = h(
    'div',
    { class: 'stage-toolbar' },
    h('div', { class: 'tool-group' }, undoBtn, redoBtn),
    h('div', { class: 'tool-group' },
      h('button', { class: 'tool-btn', title: '缩小', onClick: () => { zoom = Math.max(0.4, zoom * 0.85); fitCanvas(); } }, '−'),
      zoomLabel,
      h('button', { class: 'tool-btn', title: '放大', onClick: () => { zoom = Math.min(3, zoom * 1.18); fitCanvas(); } }, '＋'),
      h('button', { class: 'btn btn-sm', onClick: () => { zoom = 1; fitCanvas(); } }, '适应'),
    ),
    h('span', { class: 'spacer', style: 'flex:1' }),
    saveStatus,
    h('button', { class: 'btn btn-sm', onClick: () => doExportSvg() }, '⬇ 1:1 SVG'),
    h('button', { class: 'btn btn-sm', onClick: () => doExportPng() }, 'PNG 300dpi'),
    h('button', { class: 'btn btn-sm btn-primary', onClick: () => goRoute('#/preview', order.id, ctx.state) }, '看 3D 预览 →'),
  );

  const stage = h('div', { class: 'design-stage' }, stageToolbar, viewport);

  // 左栏
  const addTextBtn = h('button', { class: 'btn btn-primary btn-sm', style: 'width:100%', onClick: () => addText() }, '＋ 添加烫金文字');
  const shapeButtons = SHAPE_TOOLS.map((t) =>
    h('button', {
      class: 'tool-btn',
      title: `添加${t.label}`,
      style: 'width:auto;flex:1;font-size:17px',
      onClick: () => addShape(t.shape),
    }, t.icon),
  );
  const dupBtn = h('button', { class: 'btn btn-sm', style: 'flex:1', onClick: () => duplicateSelected() }, '复制');
  const delBtn = h('button', { class: 'btn btn-sm btn-danger', style: 'flex:1', onClick: () => deleteSelected() }, '删除');

  const leftPanel = h(
    'div',
    { class: 'card design-panel' },
    h('div', null, h('label', { class: 'small', style: 'font-weight:700;color:var(--ink-soft);display:block;margin-bottom:6px' }, '当前工单'), orderSelect),
    h('div', { class: 'prop-section', style: 'border-top:none;padding-top:0' }, h('h4', null, '添加元素'), addTextBtn, h('div', { class: 'tool-group', style: 'margin-top:8px;flex-wrap:wrap' }, ...shapeButtons)),
    h('div', { class: 'prop-section' }, h('h4', null, '图层（点击选中）'), layerList, h('div', { style: 'display:flex;gap:6px;margin-top:8px' }, dupBtn, delBtn)),
    h('div', { class: 'prop-section' }, h('h4', null, '导出'), h('div', { style: 'display:flex;flex-direction:column;gap:6px' },
      h('button', { class: 'btn btn-sm', onClick: () => doExportSvg() }, '下载 1:1 打印稿 SVG'),
      h('button', { class: 'btn btn-sm', onClick: () => doExportPng() }, '导出 300dpi PNG'),
      h('button', { class: 'btn btn-sm btn-dark', onClick: () => goRoute('#/sheet', order.id, ctx.state) }, '生成工艺单'),
    )),
  );

  // 右栏属性（动态重建）
  const propsBody = h('div', { style: 'display:flex;flex-direction:column;gap:14px' });
  const depthSlider = buildDepthSlider();
  const mapBlock = h(
    'div',
    { class: 'prop-section' },
    h('h4', null, '压纹贴图（实时生成）'),
    h('div', { class: 'map-preview-row' },
      h('figure', { style: 'margin:0' }, mapHeight, h('figcaption', null, '高度图')),
      h('figure', { style: 'margin:0' }, mapNormal, h('figcaption', null, '法线图')),
      h('figure', { style: 'margin:0' }, mapFoil, h('figcaption', null, '箔通道')),
    ),
    h('div', { class: 'small muted', style: 'margin-top:6px;line-height:1.5' }, '高度图经 Sobel 生成法线；R/G/B 通道分别对应金/银/镭射箔覆盖率，供 WebGL PBR 采样。'),
  );
  const rightPanel = h('div', { class: 'card design-panel props' }, depthSlider.wrap, propsBody, mapBlock);

  const layout = h('div', { class: 'design-layout' }, leftPanel, stage, rightPanel);
  root.appendChild(layout);

  // ---------- 数据/历史 ----------
  function snapshot(): string {
    return JSON.stringify({ e: doc.elements, d: doc.embossDepth });
  }
  function pushUndo(): void {
    undoStack.push(snapshot());
    if (undoStack.length > 60) undoStack.shift();
    redoStack.length = 0;
    updateHistoryBtns();
  }
  function restore(json: string): void {
    const d = JSON.parse(json) as { e: DesignElement[]; d: number };
    doc.elements = d.e;
    doc.embossDepth = d.d;
    if (selectedId && !doc.elements.some((e) => e.id === selectedId)) selectedId = null;
    refreshAll();
    scheduleSave();
  }
  function undo(): void {
    const s = undoStack.pop();
    if (!s) return;
    redoStack.push(snapshot());
    restore(s);
    updateHistoryBtns();
  }
  function redo(): void {
    const s = redoStack.pop();
    if (!s) return;
    undoStack.push(snapshot());
    restore(s);
    updateHistoryBtns();
  }
  function updateHistoryBtns(): void {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  }

  function switchOrder(id: string): void {
    const o = ctx.state.orders.find((x) => x.id === id);
    if (!o) return;
    order = o;
    doc = o.design;
    leather = ctx.state.leatherById(o.leatherId) ?? ctx.state.leathers[0];
    selectedId = null;
    undoStack.length = 0;
    redoStack.length = 0;
    zoom = 1;
    refreshOrderSelect();
    refreshAll();
  }
  function refreshOrderSelect(): void {
    clear(orderSelect);
    for (const o of ctx.state.orders) orderSelect.appendChild(h('option', { value: o.id, selected: o.id === order.id }, `${o.id} · ${o.customer}`));
  }

  // ---------- 渲染 ----------
  function fitCanvas(): void {
    const vpRect = viewport.getBoundingClientRect();
    const pad = 56;
    const fit = Math.min((vpRect.width - pad) / doc.faceWidth, (vpRect.height - pad) / doc.faceHeight);
    cssScale = Math.max(0.2, fit * zoom);
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ppm = cssScale * dpr;
    canvas.style.width = `${doc.faceWidth * cssScale}px`;
    canvas.style.height = `${doc.faceHeight * cssScale}px`;
    drawStage();
  }

  function drawStage(): void {
    renderDesignCanvas(canvas, doc, leather ?? null, ppm);
    const ctx2 = canvas.getContext('2d')!;
    ctx2.setTransform(ppm, 0, 0, ppm, 0, 0);
    drawSelectionOverlay(ctx2);
    ctx2.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawSelectionOverlay(c: CanvasRenderingContext2D): void {
    const el = doc.elements.find((e) => e.id === selectedId);
    if (!el) return;
    const mmPerCss = doc.faceWidth / canvas.getBoundingClientRect().width;
    const handleR = 7.5 * mmPerCss;
    const lw = 1.1 * mmPerCss;
    c.save();
    c.translate(el.x, el.y);
    c.rotate((el.rotation * Math.PI) / 180);
    c.strokeStyle = '#1f6feb';
    c.lineWidth = lw;
    c.setLineDash([3 * mmPerCss, 2 * mmPerCss]);
    c.strokeRect(-el.w / 2 - 1, -el.h / 2 - 1, el.w + 2, el.h + 2);
    c.setLineDash([]);
    // 四角手柄
    const corners: [number, number][] = [
      [-el.w / 2 - 1, -el.h / 2 - 1],
      [el.w / 2 + 1, -el.h / 2 - 1],
      [el.w / 2 + 1, el.h / 2 + 1],
      [-el.w / 2 - 1, el.h / 2 + 1],
    ];
    for (const [cx, cy] of corners) {
      c.beginPath();
      c.fillStyle = '#fff';
      c.strokeStyle = '#1f6feb';
      c.lineWidth = lw;
      c.rect(cx - handleR, cy - handleR, handleR * 2, handleR * 2);
      c.fill();
      c.stroke();
    }
    c.restore();
    // 旋转手柄（世界坐标，顶部）
    const rot = (el.rotation * Math.PI) / 180;
    const topLocal: [number, number] = [0, -el.h / 2 - 1];
    const topX = el.x + topLocal[0] * Math.cos(rot) - topLocal[1] * Math.sin(rot);
    const topY = el.y + topLocal[0] * Math.sin(rot) + topLocal[1] * Math.cos(rot);
    const rhY = topY - 10 * mmPerCss;
    c.strokeStyle = '#1f6feb';
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(topX, topY);
    c.lineTo(topX, rhY);
    c.stroke();
    c.beginPath();
    c.fillStyle = '#fff';
    c.arc(topX, rhY, handleR * 0.9, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  function renderLayers(): void {
    clear(layerList);
    [...doc.elements].reverse().forEach((el) => {
      const name = el.type === 'text' ? `文字「${(el.text ?? '').slice(0, 10) || '空'}」` : `${SHAPE_TOOLS.find((t) => t.shape === el.shape)?.label ?? '图形'}`;
      const foilLabel = el.foil === 'none' ? '盲压' : FOIL_META[el.foil].label;
      const item = h(
        'div',
        { class: `layer-item ${el.id === selectedId ? 'active' : ''}`, onClick: () => { selectedId = el.id; refreshProps(); drawStage(); renderLayers(); } },
        h('span', { style: 'font-size:13px' }, el.type === 'text' ? '🔤' : '◆'),
        h('span', { class: 'l-name' }, name),
        h('span', { class: `l-foil ${el.foil}` }, foilLabel),
      );
      layerList.appendChild(item);
    });
    if (doc.elements.length === 0) layerList.appendChild(h('div', { class: 'small muted', style: 'padding:8px' }, '暂无元素，从左侧添加'));
  }

  function updateMaps(): void {
    const maps = rasterizeDesign(doc);
    for (const [cv, src] of [[mapHeight, maps.height], [mapNormal, maps.normal], [mapFoil, maps.foil]] as [HTMLCanvasElement, HTMLCanvasElement][]) {
      const w = 240;
      cv.width = w;
      cv.height = Math.max(1, Math.round((w * doc.faceHeight) / doc.faceWidth));
      const c = cv.getContext('2d')!;
      c.drawImage(src, 0, 0, cv.width, cv.height);
    }
  }

  function refreshAll(): void {
    refreshOrderSelect();
    renderLayers();
    refreshProps();
    fitCanvas();
    updateMaps();
    updateHistoryBtns();
  }

  // ---------- 属性面板 ----------
  function buildDepthSlider() {
    const val = h('span', { class: 'range-val' }, '0.50mm');
    const input = h('input', {
      type: 'range', min: '0', max: '1.2', step: '0.01', value: String(doc.embossDepth),
      onPointerDown: () => pushUndo(),
      onInput: (e: Event) => {
        const v = parseFloat((e.target as HTMLInputElement).value);
        val.textContent = `${v.toFixed(2)}mm`;
        const el = doc.elements.find((x) => x.id === selectedId);
        if (el) el.depth = v;
        else doc.embossDepth = v;
        drawStage();
        scheduleSave();
      },
      onChange: () => { updateMaps(); renderLayers(); },
    }) as HTMLInputElement;
    const wrap = h('div', { class: 'prop-section', style: 'border-top:none;padding-top:0;margin-top:0' }, h('h4', null, '压纹深度'), h('div', { class: 'range-row' }, input, val), h('div', { class: 'small muted', style: 'margin-top:4px' }, '选中元素时调节该元素；未选中时设为文档默认深度'));
    return { wrap, input, val };
  }

  function refreshProps(): void {
    clear(propsBody);
    const el = doc.elements.find((e) => e.id === selectedId);
    // 深度滑块同步
    const depthTarget = el?.depth ?? doc.embossDepth;
    depthSlider.input.value = String(depthTarget);
    depthSlider.val.textContent = `${depthTarget.toFixed(2)}mm`;

    if (!el) {
      propsBody.appendChild(h('div', { class: 'empty-state', style: 'padding:24px 10px' }, h('div', { class: 'big', style: 'font-size:30px' }, '🎯'), h('p', { class: 'small' }, '选中画布中的元素以编辑文字、字体、箔材与尺寸')));
      return;
    }

    // 箔材选择
    const foilOpts: { key: FoilOption; cls: string; label: string }[] = [
      { key: 'gold', cls: 'gold', label: '金箔' },
      { key: 'silver', cls: 'silver', label: '银箔' },
      { key: 'holo', cls: 'holo', label: '镭射' },
      { key: 'none', cls: 'none', label: '盲压' },
    ];
    const foilPicker = h(
      'div',
      { class: 'foil-picker' },
      ...foilOpts.map((f) =>
        h('button', {
          class: `foil-opt ${el.foil === f.key ? 'active' : ''}`,
          onClick: () => {
            pushUndo();
            el.foil = f.key;
            refreshProps();
            renderLayers();
            drawStage();
            updateMaps();
            scheduleSave();
          },
        }, h('span', { class: `foil-dot ${f.cls}` }), f.label),
      ),
    );
    propsBody.appendChild(section('工艺材料', foilPicker));

    // 位置 / 旋转
    const xInput = numInput(el.x, (v) => { el.x = v; drawStage(); }, () => pushUndo());
    const yInput = numInput(el.y, (v) => { el.y = v; drawStage(); }, () => pushUndo());
    const rotInput = h('input', {
      type: 'range', min: '-180', max: '180', step: '1', value: String(el.rotation),
      onPointerDown: () => pushUndo(),
      onInput: (e: Event) => { el.rotation = parseFloat((e.target as HTMLInputElement).value); rotVal.textContent = `${el.rotation.toFixed(0)}°`; drawStage(); scheduleSave(); },
      onChange: () => updateMaps(),
    }) as HTMLInputElement;
    const rotVal = h('span', { class: 'range-val' }, `${el.rotation.toFixed(0)}°`);
    propsBody.appendChild(section('位置与旋转', h('div', { class: 'field' }, h('div', { class: 'row2' }, labeled('X mm', xInput), labeled('Y mm', yInput))), h('div', { class: 'range-row' }, rotInput, rotVal)));

    if (el.type === 'text') {
      const textInput = h('textarea', { class: 'input', rows: '2', onFocus: () => pushUndo(), onInput: (e: Event) => { el.text = (e.target as HTMLTextAreaElement).value; reflowText(el); drawStage(); renderLayers(); scheduleSave(); } }, el.text ?? '') as HTMLTextAreaElement;
      const fontSel = h('select', {
        class: 'input',
        onFocus: () => pushUndo(),
        onChange: (e: Event) => { el.font = (e.target as HTMLSelectElement).value as DesignElement['font']; reflowText(el); drawStage(); updateMaps(); scheduleSave(); },
      }, ...FONT_LIST.map((f) => h('option', { value: f.key, selected: el.font === f.key }, f.label))) as HTMLSelectElement;
      const sizeInput = h('input', {
        type: 'range', min: '4', max: '42', step: '0.5', value: String(el.fontSize ?? 12),
        onPointerDown: () => pushUndo(),
        onInput: (e: Event) => { el.fontSize = parseFloat((e.target as HTMLInputElement).value); sizeVal.textContent = `${el.fontSize.toFixed(1)}mm`; reflowText(el); drawStage(); scheduleSave(); },
        onChange: () => updateMaps(),
      }) as HTMLInputElement;
      const sizeVal = h('span', { class: 'range-val' }, `${(el.fontSize ?? 12).toFixed(1)}mm`);
      const lsInput = h('input', {
        type: 'range', min: '0', max: '5', step: '0.1', value: String(el.letterSpacing ?? 0),
        onPointerDown: () => pushUndo(),
        onInput: (e: Event) => { el.letterSpacing = parseFloat((e.target as HTMLInputElement).value); lsVal.textContent = `${el.letterSpacing.toFixed(1)}mm`; reflowText(el); drawStage(); scheduleSave(); },
        onChange: () => updateMaps(),
      }) as HTMLInputElement;
      const lsVal = h('span', { class: 'range-val' }, `${(el.letterSpacing ?? 0).toFixed(1)}mm`);
      const boldBtn = toggleBtn('B 加粗', !!el.bold, () => { pushUndo(); el.bold = !el.bold; reflowText(el); refreshProps(); drawStage(); updateMaps(); scheduleSave(); });
      const italicBtn = toggleBtn('I 斜体', !!el.italic, () => { pushUndo(); el.italic = !el.italic; reflowText(el); refreshProps(); drawStage(); updateMaps(); scheduleSave(); });
      propsBody.appendChild(section('文字',
        h('div', { class: 'field' }, h('label', null, '内容'), textInput),
        h('div', { class: 'field' }, h('label', null, '字体'), fontSel),
        h('div', { class: 'field' }, h('label', null, '字高'), h('div', { class: 'range-row' }, sizeInput, sizeVal)),
        h('div', { class: 'field' }, h('label', null, '字距'), h('div', { class: 'range-row' }, lsInput, lsVal)),
        h('div', { style: 'display:flex;gap:8px' }, boldBtn, italicBtn),
      ));
    } else {
      const wInput = numInput(el.w, (v) => { el.w = Math.max(2, v); drawStage(); }, () => pushUndo());
      const hInput = numInput(el.h, (v) => { el.h = Math.max(2, v); drawStage(); }, () => pushUndo());
      const extra: HTMLElement[] = [];
      if (el.shape === 'line') {
        const lwInput = h('input', {
          type: 'range', min: '0.3', max: '4', step: '0.1', value: String(el.lineWidth ?? 1),
          onPointerDown: () => pushUndo(),
          onInput: (e: Event) => { el.lineWidth = parseFloat((e.target as HTMLInputElement).value); lwVal.textContent = `${el.lineWidth.toFixed(1)}mm`; drawStage(); scheduleSave(); },
          onChange: () => updateMaps(),
        }) as HTMLInputElement;
        const lwVal = h('span', { class: 'range-val' }, `${(el.lineWidth ?? 1).toFixed(1)}mm`);
        extra.push(h('div', { class: 'field' }, h('label', null, '线粗'), h('div', { class: 'range-row' }, lwInput, lwVal)));
      }
      propsBody.appendChild(section('图形尺寸', h('div', { class: 'field' }, h('div', { class: 'row2' }, labeled('宽 mm', wInput), labeled('高 mm', hInput))), ...extra));
    }

    // 元素压纹深度
    const edInput = h('input', {
      type: 'range', min: '0', max: '1.2', step: '0.01', value: String(el.depth),
      onPointerDown: () => pushUndo(),
      onInput: (e: Event) => { el.depth = parseFloat((e.target as HTMLInputElement).value); edVal.textContent = `${el.depth.toFixed(2)}mm`; depthSlider.input.value = String(el.depth); depthSlider.val.textContent = `${el.depth.toFixed(2)}mm`; drawStage(); scheduleSave(); },
      onChange: () => updateMaps(),
    }) as HTMLInputElement;
    const edVal = h('span', { class: 'range-val' }, `${el.depth.toFixed(2)}mm`);
    propsBody.appendChild(section('压纹深度（元素）', h('div', { class: 'range-row' }, edInput, edVal), h('div', { class: 'small muted', style: 'margin-top:4px' }, '深度越大，法线斜率与边缘压痕阴影越强；建议 0.3~0.7mm。')));

    // 操作
    propsBody.appendChild(h('div', { style: 'display:flex;gap:8px' },
      h('button', { class: 'btn btn-sm', style: 'flex:1', onClick: () => duplicateSelected() }, '复制元素'),
      h('button', { class: 'btn btn-sm btn-danger', style: 'flex:1', onClick: () => deleteSelected() }, '删除元素'),
    ));
  }

  function section(title: string, ...children: ChildNode[]): HTMLElement {
    return h('div', { class: 'prop-section' }, h('h4', null, title), ...children);
  }
  function labeled(label: string, input: HTMLElement): HTMLElement {
    return h('div', null, h('label', { class: 'small' }, label), input);
  }
  function numInput(value: number, onCommit: (v: number) => void, onFocus?: () => void): HTMLInputElement {
    return h('input', {
      class: 'input mono', type: 'number', step: '0.5', value: value.toFixed(1),
      onFocus: () => onFocus?.(),
      onChange: (e: Event) => onCommit(parseFloat((e.target as HTMLInputElement).value) || 0),
    }) as HTMLInputElement;
  }
  function toggleBtn(label: string, active: boolean, onClick: () => void): HTMLElement {
    return h('button', { class: `btn btn-sm ${active ? 'btn-primary' : ''}`, style: 'flex:1', onClick }, label);
  }

  function reflowText(el: DesignElement): void {
    const b = textBox(el);
    el.w = b.w;
    el.h = b.h;
  }

  // ---------- 元素操作 ----------
  function addText(): void {
    pushUndo();
    const el = makeTextElement(doc.faceWidth / 2 + (Math.random() * 20 - 10), doc.faceHeight / 2, '自定义文字', 'serif');
    el.fontSize = Math.min(16, doc.faceHeight * 0.18);
    reflowText(el);
    doc.elements.push(el);
    selectedId = el.id;
    refreshAll();
    scheduleSave();
  }
  function addShape(shape: DesignElement['shape']): void {
    pushUndo();
    const el = makeShapeElement(doc.faceWidth / 2 + (Math.random() * 24 - 12), doc.faceHeight / 2 + (Math.random() * 24 - 12), shape, 'gold');
    doc.elements.push(el);
    selectedId = el.id;
    refreshAll();
    scheduleSave();
  }
  function deleteSelected(): void {
    if (!selectedId) return;
    pushUndo();
    doc.elements = doc.elements.filter((e) => e.id !== selectedId);
    selectedId = null;
    refreshAll();
    scheduleSave();
    toast('元素已删除', 'info', 1400);
  }
  function duplicateSelected(): void {
    const el = doc.elements.find((e) => e.id === selectedId);
    if (!el) return;
    pushUndo();
    const copy: DesignElement = JSON.parse(JSON.stringify(el));
    copy.id = `el-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`;
    copy.x = Math.min(doc.faceWidth - 10, el.x + 8);
    copy.y = Math.min(doc.faceHeight - 10, el.y + 8);
    doc.elements.push(copy);
    selectedId = copy.id;
    refreshAll();
    scheduleSave();
  }

  // ---------- 画布指针交互 ----------
  function eventMm(e: PointerEvent | WheelEvent): [number, number] {
    const rect = canvas.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * doc.faceWidth, ((e.clientY - rect.top) / rect.height) * doc.faceHeight];
  }
  function hitElement(mx: number, my: number): DesignElement | null {
    for (let i = doc.elements.length - 1; i >= 0; i--) {
      const el = doc.elements[i];
      const rot = (-el.rotation * Math.PI) / 180;
      const dx = mx - el.x;
      const dy = my - el.y;
      const lx = dx * Math.cos(rot) - dy * Math.sin(rot);
      const ly = dx * Math.sin(rot) + dy * Math.cos(rot);
      const pad = 2;
      if (Math.abs(lx) <= el.w / 2 + pad && Math.abs(ly) <= el.h / 2 + pad) return el;
    }
    return null;
  }
  function hitHandle(mx: number, my: number): DragMode | number {
    const el = doc.elements.find((e) => e.id === selectedId);
    if (!el) return null;
    const rect = canvas.getBoundingClientRect();
    const mmPerCss = doc.faceWidth / rect.width;
    const tol = 11 * mmPerCss;
    const rot = (el.rotation * Math.PI) / 180;
    // 旋转手柄
    const topLocal: [number, number] = [0, -el.h / 2 - 1];
    const topX = el.x + topLocal[0] * Math.cos(rot) - topLocal[1] * Math.sin(rot);
    const topY = el.y + topLocal[0] * Math.sin(rot) + topLocal[1] * Math.cos(rot);
    const rhY = topY - 10 * mmPerCss;
    if (Math.hypot(mx - topX, my - rhY) < tol) return 'rotate';
    // 四角
    const corners: [number, number][] = [
      [-el.w / 2 - 1, -el.h / 2 - 1], [el.w / 2 + 1, -el.h / 2 - 1],
      [el.w / 2 + 1, el.h / 2 + 1], [-el.w / 2 - 1, el.h / 2 + 1],
    ];
    for (let i = 0; i < 4; i++) {
      const [lx, ly] = corners[i];
      const wx = el.x + lx * Math.cos(rot) - ly * Math.sin(rot);
      const wy = el.y + lx * Math.sin(rot) + ly * Math.cos(rot);
      if (Math.hypot(mx - wx, my - wy) < tol) return 'scale';
    }
    return null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const [mx, my] = eventMm(e);
    gestureSnapshot = snapshot();
    const handle = hitHandle(mx, my);
    if (handle === 'rotate') {
      drag.mode = 'rotate';
    } else if (handle === 'scale') {
      drag.mode = 'scale';
      const el = doc.elements.find((x) => x.id === selectedId)!;
      drag.startState = JSON.stringify({ w: el.w, h: el.h, fs: el.fontSize ?? 12, mx, my, x: el.x, y: el.y, rot: el.rotation });
    } else {
      const hit = hitElement(mx, my);
      if (hit) {
        selectedId = hit.id;
        drag.mode = 'move';
        drag.pointerMm = [mx - hit.x, my - hit.y];
        refreshProps();
        renderLayers();
      } else {
        selectedId = null;
        drag.mode = null;
        refreshProps();
        renderLayers();
      }
    }
    drawStage();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag.mode) return;
    const [mx, my] = eventMm(e);
    const el = doc.elements.find((x) => x.id === selectedId);
    if (!el) return;
    if (drag.mode === 'move') {
      el.x = Math.max(el.w / 2, Math.min(doc.faceWidth - el.w / 2, mx - drag.pointerMm[0]));
      el.y = Math.max(el.h / 2, Math.min(doc.faceHeight - el.h / 2, my - drag.pointerMm[1]));
    } else if (drag.mode === 'rotate') {
      let deg = (Math.atan2(my - el.y, mx - el.x) * 180) / Math.PI + 90;
      deg = Math.round(deg);
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      el.rotation = ((deg + 540) % 360) - 180;
      refreshProps();
    } else if (drag.mode === 'scale') {
      const st = JSON.parse(drag.startState) as { w: number; h: number; fs: number; mx: number; my: number };
      const rot = (el.rotation * Math.PI) / 180;
      const toLocal = (px: number, py: number): [number, number] => {
        const dx = px - el.x;
        const dy = py - el.y;
        return [dx * Math.cos(-rot) - dy * Math.sin(-rot), dx * Math.sin(-rot) + dy * Math.cos(-rot)];
      };
      const [lx0, ly0] = toLocal(st.mx, st.my);
      const [lx1, ly1] = toLocal(mx, my);
      const d0 = Math.hypot(lx0, ly0) || 1;
      const d1 = Math.hypot(lx1, ly1);
      const k = Math.max(0.25, Math.min(5, d1 / d0));
      if (el.type === 'text') {
        el.fontSize = Math.max(4, Math.min(42, st.fs * k));
        reflowText(el);
      } else {
        el.w = Math.max(2, st.w * k);
        el.h = Math.max(2, st.h * k);
      }
      refreshProps();
    }
    drawStage();
    scheduleSave();
  });

  const endDrag = () => {
    if (drag.mode && gestureSnapshot && gestureSnapshot !== snapshot()) {
      undoStack.push(gestureSnapshot);
      redoStack.length = 0;
      updateHistoryBtns();
      updateMaps();
      renderLayers();
    }
    drag.mode = null;
    gestureSnapshot = null;
    scheduleSave();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // 键盘快捷键
  const onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
      e.preventDefault();
      redo();
    } else if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) {
      deleteSelected();
    } else if (!typing && (e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.metaKey) {
      duplicateSelected();
    }
  };
  window.addEventListener('keydown', onKey);

  // 视图尺寸变化
  const ro = new ResizeObserver(() => fitCanvas());
  ro.observe(viewport);

  // 外部（侧边栏工单切换）
  const unsubActive = appState.on('active', () => {
    const o = ctx.state.activeOrder();
    if (o && o.id !== order.id) switchOrder(o.id);
  });

  // ---------- 保存 / 导出 ----------
  function scheduleSave(): void {
    saveStatus.textContent = '编辑中…';
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      await ctx.state.saveOrder(order);
      saveStatus.textContent = `已保存 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
    }, 500);
  }
  function doExportSvg(): void {
    const svg = buildProofSvg(doc, { orderId: order.id, customer: order.customer, styleName: ctx.styles.find((s) => s.id === order.styleId)?.name });
    downloadTextFile(`${order.id}-proof-${doc.faceWidth}x${doc.faceHeight}mm.svg`, svg);
    toast('1:1 打印稿 SVG 已下载（尺寸单位 mm，打印选 100%）', 'success', 3600);
  }
  async function doExportPng(): Promise<void> {
    toast('正在渲染 300dpi PNG…', 'info');
    try {
      await exportProofPng(doc, 300);
      toast('PNG 已导出（300dpi，物理尺寸一致）', 'success');
    } catch {
      toast('PNG 导出失败，请改用 SVG', 'error');
    }
  }

  // ---------- 初始化 ----------
  refreshAll();
  updateHistoryBtns();
  // 首帧后校正尺寸
  requestAnimationFrame(() => fitCanvas());

  return () => {
    window.removeEventListener('keydown', onKey);
    ro.disconnect();
    unsubActive();
    window.clearTimeout(saveTimer);
  };
}
