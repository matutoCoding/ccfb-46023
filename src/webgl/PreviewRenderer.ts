/**
 * PreviewRenderer —— WebGL2 渲染器：
 * 装配产品网格 + 皮革/设计/箔/环境纹理，驱动 PBR 主程序与地面程序，
 * 提供轨道相机（拖拽/滚轮/双指）、可旋转灯光、自动旋转、截图与资源释放。
 */
import type { DesignDoc, Leather, StyleDef } from '../core/types';
import {
  createProgram, createTextureFromCanvas, uploadCanvas, createMesh, disposeMesh,
  mat4Perspective, mat4LookAt, mat4Multiply, type MeshBuffers
} from './gl-utils';
import { MAIN_VS, MAIN_FS, TEX_VS, TEX_FS } from './shaders';
import { buildProduct, buildGroundQuad, type ProductBuild, type ProductMeshData } from './geometry';
import { generateEnvironmentCanvas, generateShadowCanvas, type LeatherMaps } from '../material/maps';
import { getLeatherMaps } from '../material/cache';
import { rasterizeDesignMaps, type DesignMaps } from '../design/heightfield';

export interface LightState {
  azDeg: number;
  elDeg: number;
  auto: boolean;
}

interface RenderMesh {
  buf: MeshBuffers;
  pm: ProductMeshData;
}

function leatherMapsCached(l: Leather): LeatherMaps {
  return getLeatherMaps(l);
}

function dirFromAzEl(azDeg: number, elDeg: number): [number, number, number] {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
}

export class PreviewRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private mainProg: WebGLProgram;
  private texProg: WebGLProgram;
  private meshes: RenderMesh[] = [];
  private groundBuf: MeshBuffers | null = null;
  private shadowBuf: MeshBuffers | null = null;

  private texLeatherAlbedo: WebGLTexture;
  private texLeatherNormal: WebGLTexture;
  private texLeatherRough: WebGLTexture;
  private texHeight: WebGLTexture;
  private texNormalAo: WebGLTexture;
  private texFoil: WebGLTexture;
  private texEnv: WebGLTexture;
  private texShadow: WebGLTexture;
  private texFloor: WebGLTexture;

  private build: ProductBuild | null = null;
  private designMaps: DesignMaps | null = null;
  private leather: Leather | null = null;
  private style: StyleDef | null = null;
  private design: DesignDoc | null = null;

  camera = { az: 0.42, el: 0.2, dist: 420, autoRotate: false };
  light: LightState = { azDeg: 38, elDeg: 44, auto: false };
  onLightChange: ((azDeg: number) => void) | null = null;

  private raf = 0;
  private lastT = 0;
  private ro: ResizeObserver | null = null;
  private disposed = false;

  // 指针控制
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private boundDown: (e: PointerEvent) => void;
  private boundMove: (e: PointerEvent) => void;
  private boundUp: (e: PointerEvent) => void;
  private boundWheel: (e: WheelEvent) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.075, 0.063, 0.052, 1);

    this.mainProg = createProgram(gl, MAIN_VS, MAIN_FS);
    this.texProg = createProgram(gl, TEX_VS, TEX_FS);

    // 静态/半静态纹理
    this.texEnv = createTextureFromCanvas(gl, generateEnvironmentCanvas(), { srgb: false, repeat: true, mipmap: true });
    this.texShadow = createTextureFromCanvas(gl, generateShadowCanvas(), { mipmap: false });
    this.texFloor = createTextureFromCanvas(gl, this.makeFloorCanvas(), { mipmap: false });

    // 材质纹理占位（1x1，随后替换）
    const white = this.tinyCanvas('#ffffff');
    const flatN = this.tinyCanvas('#8080ff');
    const black = this.tinyCanvas('#000000');
    this.texLeatherAlbedo = createTextureFromCanvas(gl, white, { srgb: true, repeat: true });
    this.texLeatherNormal = createTextureFromCanvas(gl, flatN, { repeat: true, mipmap: false });
    this.texLeatherRough = createTextureFromCanvas(gl, this.tinyCanvas('#888888'), { repeat: true, mipmap: false });
    this.texHeight = createTextureFromCanvas(gl, black, { mipmap: false });
    this.texNormalAo = createTextureFromCanvas(gl, flatN, { mipmap: false });
    this.texFoil = createTextureFromCanvas(gl, black, { mipmap: false });

    // 绑定指针事件
    this.boundDown = (e) => this.onPointerDown(e);
    this.boundMove = (e) => this.onPointerMove(e);
    this.boundUp = (e) => this.onPointerUp(e);
    this.boundWheel = (e) => this.onWheel(e);
    canvas.addEventListener('pointerdown', this.boundDown);
    window.addEventListener('pointermove', this.boundMove);
    window.addEventListener('pointerup', this.boundUp);
    canvas.addEventListener('wheel', this.boundWheel, { passive: false });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.lastT = performance.now();
    const loop = (t: number) => {
      if (this.disposed) return;
      const dt = Math.min(0.05, (t - this.lastT) / 1000);
      this.lastT = t;
      this.tick(dt);
      this.render();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private tinyCanvas(color: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 2, 2);
    return c;
  }

  private makeFloorCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(256, 256, 10, 256, 256, 256);
    g.addColorStop(0, 'rgba(96,78,60,0.85)');
    g.addColorStop(0.5, 'rgba(58,47,38,0.5)');
    g.addColorStop(1, 'rgba(20,17,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    return c;
  }

  /* ---------------- 场景装配 ---------------- */

  setProduct(style: StyleDef, design: DesignDoc, leather: Leather, angleDeg?: number): void {
    this.style = style;
    this.design = design;
    this.leather = leather;

    this.rebuildMeshes(angleDeg);

    // 相机取景
    const b = this.build!;
    const c = b.bounds.center;
    this.target = [c[0], c[1] + b.bounds.radius * 0.05, c[2]];
    this.camera.dist = Math.max(260, b.bounds.radius / Math.sin((36 * Math.PI) / 180 / 2) * 1.05);
    this.camera.az = 0.4;
    this.camera.el = 0.18;

    this.updateLeather(leather);
    this.updateDesign(design);
  }

  /** 仅重建产品几何（两折钱包开合角），保留相机与纹理 */
  setAngle(angleDeg: number): void {
    if (!this.style || !this.design || !this.leather) return;
    this.rebuildMeshes(angleDeg);
  }

  private rebuildMeshes(angleDeg?: number): void {
    const style = this.style!;
    // 释放旧网格
    for (const rm of this.meshes) disposeMesh(this.gl, rm.buf);
    this.meshes = [];
    if (this.groundBuf) { disposeMesh(this.gl, this.groundBuf); this.groundBuf = null; }
    if (this.shadowBuf) { disposeMesh(this.gl, this.shadowBuf); this.shadowBuf = null; }

    const build = buildProduct(style, angleDeg);
    this.build = build;
    const gl = this.gl;
    gl.useProgram(this.mainProg);
    for (const pm of build.meshes) {
      const buf = createMesh(gl, this.mainProg, pm.data);
      this.meshes.push({ buf, pm });
    }

    // 地面光斑 + 接触阴影
    const groundSize = Math.max(420, build.bounds.radius * 5.2);
    this.groundBuf = createMesh(gl, this.texProg, buildGroundQuad(groundSize, build.groundY - 0.2));
    this.shadowBuf = createMesh(gl, this.texProg, buildGroundQuad(build.bounds.radius * 2.6, build.groundY + 0.15));
  }

  updateDesign(design: DesignDoc): void {
    this.design = design;
    const maps = rasterizeDesignMaps(design);
    this.designMaps = maps;
    const gl = this.gl;
    uploadCanvas(gl, this.texHeight, maps.heightCanvas, { mipmap: false, flipY: true });
    uploadCanvas(gl, this.texNormalAo, maps.normalAoCanvas, { mipmap: false, flipY: true });
    uploadCanvas(gl, this.texFoil, maps.foilCanvas, { mipmap: false, flipY: true });
  }

  updateLeather(leather: Leather): void {
    this.leather = leather;
    const maps = leatherMapsCached(leather);
    const gl = this.gl;
    uploadCanvas(gl, this.texLeatherAlbedo, maps.albedo, { srgb: true, repeat: true, mipmap: true, flipY: true });
    uploadCanvas(gl, this.texLeatherNormal, maps.normal, { repeat: true, mipmap: true, flipY: true });
    uploadCanvas(gl, this.texLeatherRough, maps.roughness, { repeat: true, mipmap: true, flipY: true });
    this.leatherTileMm = maps.tileMm;
  }

  private leatherTileMm = 12;
  private target: [number, number, number] = [0, 0, 0];

  setLight(patch: Partial<LightState>): void {
    Object.assign(this.light, patch);
  }
  setAutoRotateCamera(v: boolean): void {
    this.camera.autoRotate = v;
  }
  resetCamera(): void {
    if (!this.build) return;
    const c = this.build.bounds.center;
    this.target = [c[0], c[1] + this.build.bounds.radius * 0.05, c[2]];
    this.camera.dist = Math.max(260, this.build.bounds.radius / Math.sin((36 * Math.PI) / 180 / 2) * 1.05);
    this.camera.az = 0.4;
    this.camera.el = 0.18;
  }

  /* ---------------- 指针控制 ---------------- */

  private onPointerDown(e: PointerEvent): void {
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  }
  private onPointerMove(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    const prev = this.pointers.get(e.pointerId)!;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size === 1) {
      this.camera.az -= dx * 0.0075;
      this.camera.el = Math.max(-0.12, Math.min(1.42, this.camera.el - dy * 0.006));
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDist > 0) this.camera.dist = Math.max(70, Math.min(3200, this.camera.dist * (this.pinchDist / d)));
      this.pinchDist = d;
    }
  }
  private onPointerUp(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchDist = 0;
  }
  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.camera.dist = Math.max(70, Math.min(3200, this.camera.dist * Math.exp(e.deltaY * 0.0011)));
  }

  /* ---------------- 尺寸 ---------------- */

  resize(): void {
    const parent = this.canvas.parentElement;
    const w = parent?.clientWidth ?? this.canvas.clientWidth;
    const h = parent?.clientHeight ?? this.canvas.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(2, Math.round(w * dpr));
    const ch = Math.max(2, Math.round(h * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
  }

  /* ---------------- 帧循环 ---------------- */

  private tick(dt: number): void {
    if (this.camera.autoRotate) this.camera.az += dt * 0.22;
    if (this.light.auto) {
      this.light.azDeg = (this.light.azDeg + dt * 14) % 360;
      this.onLightChange?.(this.light.azDeg);
    }
  }

  private cameraEye(): [number, number, number] {
    const { az, el, dist } = this.camera;
    const ce = Math.cos(el);
    return [
      this.target[0] + dist * ce * Math.sin(az),
      this.target[1] + dist * Math.sin(el),
      this.target[2] + dist * ce * Math.cos(az)
    ];
  }

  private render(): void {
    const gl = this.gl;
    const w = this.canvas.width, h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = w / h;
    const proj = mat4Perspective((36 * Math.PI) / 180, aspect, 1, 6000);
    const eye = this.cameraEye();
    const view = mat4LookAt(eye, this.target, [0, 1, 0]);
    const vp = mat4Multiply(proj, view);

    // ---- 地面（无光照纹理程序） ----
    gl.useProgram(this.texProg);
    gl.depthMask(false);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.texProg, 'uViewProj'), false, vp);
    gl.activeTexture(gl.TEXTURE0);
    if (this.groundBuf) {
      gl.bindTexture(gl.TEXTURE_2D, this.texFloor);
      gl.uniform1i(gl.getUniformLocation(this.texProg, 'uTex'), 0);
      gl.uniform4f(gl.getUniformLocation(this.texProg, 'uTint'), 1, 1, 1, 1);
      gl.bindVertexArray(this.groundBuf.vao);
      gl.drawElements(gl.TRIANGLES, this.groundBuf.indexCount, gl.UNSIGNED_INT, 0);
    }
    if (this.shadowBuf) {
      gl.bindTexture(gl.TEXTURE_2D, this.texShadow);
      gl.uniform4f(gl.getUniformLocation(this.texProg, 'uTint'), 0, 0, 0, 0.9);
      gl.bindVertexArray(this.shadowBuf.vao);
      gl.drawElements(gl.TRIANGLES, this.shadowBuf.indexCount, gl.UNSIGNED_INT, 0);
    }
    gl.depthMask(true);

    // ---- 产品 PBR ----
    gl.useProgram(this.mainProg);
    const U = (name: string) => gl.getUniformLocation(this.mainProg, name);
    gl.uniformMatrix4fv(U('uViewProj'), false, vp);
    gl.uniform3fv(U('uCamPos'), eye);
    gl.uniform1f(U('uLeatherTileMm'), this.leatherTileMm);
    gl.uniform1f(U('uTime'), performance.now() / 1000);
    gl.uniform1f(U('uEnvIntensity'), 1.05);
    gl.uniform1f(U('uHeightDisplaceMm'), 0.32);

    const key = dirFromAzEl(this.light.azDeg, this.light.elDeg);
    const fill = dirFromAzEl(this.light.azDeg - 95, 26);
    const rim = dirFromAzEl(this.light.azDeg + 160, 32);
    gl.uniform3fv(U('uKeyDir'), key);
    gl.uniform3f(U('uKeyColor'), 1.0, 0.93, 0.82);
    gl.uniform1f(U('uKeyIntensity'), 2.0);
    gl.uniform3fv(U('uFillDir'), fill);
    gl.uniform3f(U('uFillColor'), 0.72, 0.82, 1.0);
    gl.uniform1f(U('uFillIntensity'), 0.7);
    gl.uniform3fv(U('uRimDir'), rim);
    gl.uniform3f(U('uRimColor'), 1.0, 0.8, 0.55);
    gl.uniform1f(U('uRimIntensity'), 1.2);

    // 绑定纹理单元
    const bindTex = (unit: number, tex: WebGLTexture, name: string) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(U(name), unit);
    };
    bindTex(0, this.texLeatherAlbedo, 'uLeatherAlbedo');
    bindTex(1, this.texLeatherNormal, 'uLeatherNormal');
    bindTex(2, this.texLeatherRough, 'uLeatherRough');
    bindTex(3, this.texHeight, 'uHeightMap');
    bindTex(4, this.texNormalAo, 'uNormalAo');
    bindTex(5, this.texFoil, 'uFoilMap');
    bindTex(6, this.texEnv, 'uEnv');

    for (const rm of this.meshes) {
      const pm = rm.pm;
      gl.uniform1f(U('uUseDesign'), pm.useDesign ? 1 : 0);
      gl.uniform1f(U('uUseLeatherMaps'), pm.matKind === 0 ? 1 : 0);
      gl.uniform1f(U('uMatKind'), pm.matKind);
      gl.uniform3fv(U('uTint'), pm.tint);
      gl.uniform1f(U('uRoughnessOverride'), pm.roughnessOverride);
      if (pm.clip) gl.uniform4f(U('uClipRect'), pm.clip.w, pm.clip.h, pm.clip.r, 1);
      else gl.uniform4f(U('uClipRect'), 0, 0, 0, 0);
      gl.bindVertexArray(rm.buf.vao);
      gl.drawElements(gl.TRIANGLES, rm.buf.indexCount, gl.UNSIGNED_INT, 0);
    }
    gl.bindVertexArray(null);
  }

  capture(): string {
    this.render();
    return this.canvas.toDataURL('image/png');
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.boundDown);
    window.removeEventListener('pointermove', this.boundMove);
    window.removeEventListener('pointerup', this.boundUp);
    this.canvas.removeEventListener('wheel', this.boundWheel);
    for (const rm of this.meshes) disposeMesh(this.gl, rm.buf);
    if (this.groundBuf) disposeMesh(this.gl, this.groundBuf);
    if (this.shadowBuf) disposeMesh(this.gl, this.shadowBuf);
    const gl = this.gl;
    for (const t of [this.texLeatherAlbedo, this.texLeatherNormal, this.texLeatherRough, this.texHeight, this.texNormalAo, this.texFoil, this.texEnv, this.texShadow, this.texFloor]) {
      gl.deleteTexture(t);
    }
    gl.deleteProgram(this.mainProg);
    gl.deleteProgram(this.texProg);
  }
}
