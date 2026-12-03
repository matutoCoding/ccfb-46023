/**
 * 设计文档 → WebGL 贴图组：
 *  - heightCanvas  高度场（R 通道 = 压纹深度归一化，供顶点微位移/着色）
 *  - normalAoCanvas 法线(RGB) + 边缘压痕 AO(A)
 *  - foilCanvas    R=金箔覆盖 G=银箔覆盖 B=镭射箔覆盖
 * 所有栅格以 mm 为单位、按 ppm 渲染，坐标与设计面板/3D UV/打印稿严格一致。
 */
import type { DesignDoc } from '../core/types';
import { boxBlurHeight, heightToNormalAoCanvas } from '../material/maps';
import { paintElementMask, withElementTransform } from './paint';

export const MAX_DEPTH_MM = 1.2;
/** WebGL 贴图生成分辨率（px/mm） */
export const GL_MAP_PPM = 9;

export interface DesignMaps {
  widthPx: number;
  heightPx: number;
  ppm: number;
  heightCanvas: HTMLCanvasElement;
  normalAoCanvas: HTMLCanvasElement;
  foilCanvas: HTMLCanvasElement;
  /** 实际最大深度 mm（调试/工艺用） */
  maxDepthMm: number;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

export function rasterizeDesignMaps(design: DesignDoc, ppm = GL_MAP_PPM): DesignMaps {
  const W = Math.max(8, Math.round(design.panelW * ppm));
  const H = Math.max(8, Math.round(design.panelH * ppm));

  const height = new Float32Array(W * H);
  const foilR = new Float32Array(W * H);
  const foilG = new Float32Array(W * H);
  const foilB = new Float32Array(W * H);

  // 复用单块 mask 画布，逐元素栅格化并累积
  const [maskC, mctx] = makeCanvas(W, H);

  for (const el of design.elements) {
    mctx.clearRect(0, 0, W, H);
    withElementTransform(mctx, el, ppm, () => paintElementMask(mctx, el));
    const img = mctx.getImageData(0, 0, W, H).data;
    for (let i = 0; i < W * H; i++) {
      const cov = img[i * 4 + 3] / 255; // AA 覆盖率
      if (cov <= 0.003) continue;
      const d = el.depthMm * cov;
      if (d > height[i]) height[i] = d;
      if (el.craft === 'gold') foilR[i] = Math.max(foilR[i], cov);
      else if (el.craft === 'silver') foilG[i] = Math.max(foilG[i], cov);
      else if (el.craft === 'holographic') foilB[i] = Math.max(foilB[i], cov);
    }
  }

  // 高度倒角模糊（约 0.45mm 圆角坡），让压纹边缘形成自然斜面
  const blurR = Math.max(1, Math.round(0.45 * ppm));
  const blurred = boxBlurHeight(height, W, H, blurR);

  let maxDepth = 0;
  for (let i = 0; i < blurred.length; i++) if (blurred[i] > maxDepth) maxDepth = blurred[i];

  // 高度贴图
  const [heightC, hctx] = makeCanvas(W, H);
  const hImg = hctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const v = Math.max(0, Math.min(255, (blurred[i] / MAX_DEPTH_MM) * 255));
    hImg.data[i * 4] = v; hImg.data[i * 4 + 1] = v; hImg.data[i * 4 + 2] = v; hImg.data[i * 4 + 3] = 255;
  }
  hctx.putImageData(hImg, 0, 0);

  // 法线 + 边缘 AO（强度把 mm 斜率换算到切线空间）
  const normalAo = heightToNormalAoCanvas(blurred, W, H, ppm * 0.75, 0.62);

  // 箔通道贴图
  const [foilC, fctx] = makeCanvas(W, H);
  const fImg = fctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    fImg.data[i * 4] = Math.round(Math.min(1, foilR[i]) * 255);
    fImg.data[i * 4 + 1] = Math.round(Math.min(1, foilG[i]) * 255);
    fImg.data[i * 4 + 2] = Math.round(Math.min(1, foilB[i]) * 255);
    fImg.data[i * 4 + 3] = 255;
  }
  fctx.putImageData(fImg, 0, 0);

  return { widthPx: W, heightPx: H, ppm, heightCanvas: heightC, normalAoCanvas: normalAo, foilCanvas: foilC, maxDepthMm: maxDepth };
}
