/**
 * 设计合成位图：编辑器底图 / 打印 PNG / 字模稿共用。
 */
import type { DesignDoc, Leather } from '../core/types';
import { withElementTransform, paintElementColor, paintElementDie } from './paint';

export interface ComposeOptions {
  /** 背景：皮料纹理 / 纯白 / 透明 */
  bg?: 'leather' | 'white' | 'transparent';
  leather?: Leather | null;
  /** 皮料 albedo 瓦片画布与瓦片物理尺寸 */
  leatherAlbedo?: HTMLCanvasElement | null;
  leatherTileMm?: number;
  /** color=彩色工艺效果；die=纯黑字模稿 */
  mode?: 'color' | 'die';
}

export function renderDesignComposite(
  canvas: HTMLCanvasElement,
  design: DesignDoc,
  ppm: number,
  opts: ComposeOptions = {}
): void {
  const W = Math.max(8, Math.round(design.panelW * ppm));
  const H = Math.max(8, Math.round(design.panelH * ppm));
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  if (opts.bg === 'white') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
  } else if (opts.bg === 'leather' && opts.leatherAlbedo) {
    const tileMm = opts.leatherTileMm ?? 12;
    const tileSrc = opts.leatherAlbedo.width;
    const scale = (tileMm * ppm) / tileSrc; // 源像素 → 设备像素
    const pat = ctx.createPattern(opts.leatherAlbedo, 'repeat');
    if (pat) {
      ctx.save();
      ctx.scale(scale, scale);
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W / scale, H / scale);
      ctx.restore();
    } else {
      ctx.fillStyle = opts.leather?.colorHex ?? '#8a5a33';
      ctx.fillRect(0, 0, W, H);
    }
    // 暗角
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  } else if (opts.bg === 'leather' && opts.leather) {
    ctx.fillStyle = opts.leather.colorHex;
    ctx.fillRect(0, 0, W, H);
  }

  for (const el of design.elements) {
    withElementTransform(ctx, el, ppm, () => {
      if (opts.mode === 'die') paintElementDie(ctx, el);
      else paintElementColor(ctx, el, opts.leather ?? undefined);
    });
  }
}
