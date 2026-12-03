import { store } from '../data/db';
import { h, btn, selectBox, toast } from '../ui/dom';
import { session } from '../ui/session';
import { PreviewRenderer } from '../webgl/PreviewRenderer';
import { downloadBlob } from '../design/printSheet';
import type { DesignDoc, Leather, StyleDef } from '../core/types';

export const PreviewPage = {
  mount(root: HTMLElement, params: URLSearchParams): () => void {
    let alive = true;
    let renderer: PreviewRenderer | null = null;
    let orderId = params.get('order') ?? session.getOrderId() ?? store.state.orders[0]?.id ?? '';

    const canvas = h('canvas', { class: 'webgl' }) as HTMLCanvasElement;
    const hud = h('div', { class: 'studio-hud' },
      h('span', { class: 'hud-chip' }, 'WebGL2 · 自定义 PBR'),
      h('span', { class: 'hud-chip', id: 'hud-style' }, '—'),
      h('span', { class: 'hud-chip', id: 'hud-foil' }, '—')
    );
    const hint = h('div', { class: 'studio-hint' }, '🖱 拖动旋转视角 · 滚轮缩放 · 金属高光随视角实时移动');
    const stage = h('div', { class: 'studio-stage' }, canvas, hud, hint);

    /* ---- 灯光控件 ---- */
    const azVal = h('span', { class: 'slider-val' }, '38°');
    const elVal = h('span', { class: 'slider-val' }, '44°');
    const azRange = h('input', { type: 'range', class: 'slider', min: '0', max: '360', step: '1', value: '38' }) as HTMLInputElement;
    const elRange = h('input', { type: 'range', class: 'slider', min: '5', max: '80', step: '1', value: '44' }) as HTMLInputElement;
    const lightAuto = h('input', { type: 'checkbox' }) as HTMLInputElement;
    const camAuto = h('input', { type: 'checkbox' }) as HTMLInputElement;
    const dialCanvas = h('canvas', { width: '600', height: '200' }) as HTMLCanvasElement;

    azRange.addEventListener('input', () => {
      const v = Number(azRange.value);
      azVal.textContent = `${v}°`;
      renderer?.setLight({ azDeg: v, auto: false });
      lightAuto.checked = false;
      drawDial();
    });
    elRange.addEventListener('input', () => {
      const v = Number(elRange.value);
      elVal.textContent = `${v}°`;
      renderer?.setLight({ elDeg: v });
      drawDial();
    });
    lightAuto.addEventListener('change', () => {
      renderer?.setLight({ auto: lightAuto.checked });
    });
    camAuto.addEventListener('change', () => {
      renderer?.setAutoRotateCamera(camAuto.checked);
    });

    function drawDial(): void {
      const ctx = dialCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, 600, 200);
      const cx = 110, cy = 104, R = 74;
      // 底盘
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, R + 14);
      g.addColorStop(0, 'rgba(217,175,82,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, R + 14, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(233,199,102,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      // 十字轴
      ctx.strokeStyle = 'rgba(233,199,102,0.18)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
      // 产品示意
      ctx.fillStyle = 'rgba(233,199,102,0.5)';
      roundRect2(ctx, cx - 26, cy - 18, 52, 36, 7); ctx.fill();
      ctx.fillStyle = '#cdbfA6'; ctx.font = '12px "Microsoft YaHei"'; ctx.textAlign = 'center';
      ctx.fillText('前', cx, cy + R + 16);
      ctx.fillText('后', cx, cy - R - 6);
      ctx.fillText('左', cx - R - 12, cy + 4);
      ctx.fillText('右', cx + R + 12, cy + 4);
      // 光源点
      const az = (renderer?.light.azDeg ?? 38) * Math.PI / 180;
      const el = renderer?.light.elDeg ?? 44;
      const lx = cx + Math.sin(az) * R;
      const ly = cy + Math.cos(az) * R * (0.55 + 0.45 * Math.cos((el * Math.PI) / 180));
      const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, 22);
      lg.addColorStop(0, 'rgba(255,240,200,1)');
      lg.addColorStop(0.3, 'rgba(255,214,120,0.8)');
      lg.addColorStop(1, 'rgba(255,200,80,0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.arc(lx, ly, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff3c0';
      ctx.beginPath(); ctx.arc(lx, ly, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,200,0.5)';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(lx, ly); ctx.stroke();
      // 右侧读数
      ctx.fillStyle = '#e9c766'; ctx.font = '700 20px "Microsoft YaHei"'; ctx.textAlign = 'left';
      ctx.fillText(`方位 ${Math.round(renderer?.light.azDeg ?? 38)}°`, 230, 80);
      ctx.fillText(`仰角 ${Math.round(el)}°`, 230, 112);
      ctx.fillStyle = '#b7a888'; ctx.font = '13px "Microsoft YaHei"';
      ctx.fillText('拖动滑块或勾选自动环绕', 230, 140);
      ctx.fillText('灯光转动时箔面高光同步移动', 230, 162);
    }

    /* ---- 信息面板 ---- */
    const orderSel = selectBox(orderId, store.state.orders.map((o) => ({ value: o.id, label: `${o.code} · ${o.customer}` })), async (v) => {
      orderId = v;
      session.setOrderId(v);
      await loadScene();
    });

    const infoHost = h('div', {});
    const angleHost = h('div', {});

    const controlPanel = h('aside', { class: 'control-panel' },
      h('div', { class: 'control-section' },
        h('h3', {}, '当前订单'),
        orderSel,
        infoHost
      ),
      h('div', { class: 'control-section' },
        h('h3', {}, '灯光（高光跟着光与视角走）'),
        h('div', { class: 'light-dial' }, dialCanvas),
        h('div', { class: 'slider-row' }, h('span', { class: 'field-label', style: { minWidth: '42px' } }, '方位'), azRange, azVal),
        h('div', { class: 'slider-row' }, h('span', { class: 'field-label', style: { minWidth: '42px' } }, '仰角'), elRange, elVal),
        h('label', { class: 'flex align-center gap-8 small', style: { cursor: 'pointer' } }, lightAuto, '灯光自动环绕'),
        h('label', { class: 'flex align-center gap-8 small', style: { cursor: 'pointer' } }, camAuto, '相机自动旋转')
      ),
      angleHost,
      h('div', { class: 'control-section' },
        h('h3', {}, '视角与输出'),
        h('div', { class: 'flex gap-8', style: { flexWrap: 'wrap' } },
          btn('⤢ 复位视角', () => renderer?.resetCamera(), { size: 'sm' }),
          btn('📷 截图保存', () => {
            if (!renderer) return;
            const url = renderer.capture();
            const a = document.createElement('a');
            a.href = url;
            a.download = `3D预览-${currentOrder()?.code ?? 'product'}.png`;
            a.click();
            toast('预览截图已保存', 'ok');
          }, { kind: 'gold', size: 'sm' })
        ),
        h('div', { class: 'flex gap-8', style: { flexWrap: 'wrap' } },
          btn('✨ 去设计', () => { if (orderId) location.hash = `#/design?order=${encodeURIComponent(orderId)}`; }, { size: 'sm' }),
          btn('📜 工艺单', () => { if (orderId) location.hash = `#/craft?order=${encodeURIComponent(orderId)}`; }, { size: 'sm' })
        )
      )
    );

    root.append(
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', { class: 'page-title' }, h('span', { class: 'title-ico' }, '🧊'), '实物 3D 预览'),
          h('p', { class: 'page-sub' }, '皮革与金/银/镭射箔均为自写 PBR 着色器：GGX 高光 + 摄影棚环境反射，金属箔高光随相机视角与灯光实时移动；压纹法线/高度/边缘阴影来自设计稿栅格化；折弯处 UV 不变，皮纹随曲面弯折。')
        )
      ),
      h('div', { class: 'preview-layout' }, stage, controlPanel)
    );

    /* ---- 场景装载 ---- */

    function currentOrder() { return store.order(orderId) ?? store.state.orders.find((o) => o.id === orderId); }

    async function loadScene(): Promise<void> {
      const order = currentOrder();
      if (!order) { toast('请先选择订单', 'err'); return; }
      const design: DesignDoc = await store.ensureDesignForOrder(order.id);
      if (!alive) return;
      const style: StyleDef = store.style(order.styleId)!;
      const leather: Leather = store.leather(order.leatherId)!;

      if (!renderer) {
        try {
          renderer = new PreviewRenderer(canvas);
          renderer.onLightChange = (az) => {
            azRange.value = String(Math.round(az));
            azVal.textContent = `${Math.round(az)}°`;
            drawDial();
          };
        } catch (e) {
          console.error(e);
          stage.append(h('div', { style: { position: 'absolute', inset: '0', display: 'grid', placeItems: 'center', color: '#e06a52', padding: '30px', textAlign: 'center' } },
            'WebGL2 初始化失败：' + String(e)));
          return;
        }
      }
      renderer.setLight({ azDeg: Number(azRange.value), elDeg: Number(elRange.value), auto: lightAuto.checked });
      renderer.setAutoRotateCamera(camAuto.checked);
      renderer.setProduct(style, design, leather);

      // HUD
      const hudStyle = hud.querySelector('#hud-style');
      if (hudStyle) hudStyle.textContent = `${style.name} · ${leather.colorName}`;
      const used = Array.from(new Set(design.elements.map((e) => e.craft)));
      const hudFoil = hud.querySelector('#hud-foil');
      if (hudFoil) hudFoil.textContent = used.map((c) => ({ gold: '金箔', silver: '银箔', holographic: '镭射箔', emboss: '压纹' }[c])).join(' / ') || '无设计元素';

      // 信息
      infoHost.replaceChildren();
      infoHost.append(
        infoRow('客户', order.customer),
        infoRow('单号', order.code),
        infoRow('款式', style.name),
        infoRow('皮料', `${leather.name}`),
        infoRow('鞣制', { veg: '植鞣', chrome: '铬鞣', combination: '复合鞣' }[leather.tanning]),
        infoRow('厚度 / 光泽', `${leather.thicknessMm} mm · ${Math.round(leather.gloss * 100)}%`),
        h('div', { class: 'foil-legend-row', style: { marginTop: '8px' } },
          ...used.map((c) => h('span', { class: 'foil-chip' },
            h('span', { class: 'dot', style: { background: c === 'gold' ? 'linear-gradient(135deg,#8a6420,#f6e29a,#b8862b)' : c === 'silver' ? 'linear-gradient(135deg,#6f7682,#fff,#a7aebc)' : c === 'holographic' ? 'var(--holo-foil)' : '#c9b998' } }),
            { gold: '金箔 PBR', silver: '银箔 PBR', holographic: '镭射虹彩', emboss: '热压纹' }[c]
          ))
        )
      );

      // 开合角控件（仅两折）
      angleHost.replaceChildren();
      if (style.model.kind === 'bifold') {
        const angleVal = h('span', { class: 'slider-val' }, `${style.model.defaultAngleDeg}°`);
        const angleRange = h('input', { type: 'range', class: 'slider', min: '60', max: '180', step: '1', value: String(style.model.defaultAngleDeg) }) as HTMLInputElement;
        angleRange.addEventListener('input', () => {
          const v = Number(angleRange.value);
          angleVal.textContent = `${v}°`;
          renderer?.setAngle(v);
        });
        angleHost.append(
          h('div', { class: 'control-section' },
            h('h3', {}, '钱包开合（折弯纹理跟随）'),
            h('div', { class: 'slider-row' }, h('span', { class: 'field-label', style: { minWidth: '56px' } }, '开合角'), angleRange, angleVal),
            h('p', { class: 'small muted' }, '180° 为闭合成品，60° 为半开；对折脊位的皮纹与烫金坐标保持展开状态，弯曲时纹理自然拉伸跟随。')
          )
        );
      }
      drawDial();
    }

    drawDial();
    void loadScene();

    const dialTimer = window.setInterval(() => { if (renderer?.light.auto) drawDial(); }, 200);

    return () => {
      alive = false;
      window.clearInterval(dialTimer);
      renderer?.dispose();
      renderer = null;
    };
  }
};

function infoRow(label: string, value: string): HTMLElement {
  return h('div', { class: 'info-row' }, h('span', {}, label), h('b', {}, value));
}

function roundRect2(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
