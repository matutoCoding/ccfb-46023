// ============================================================
// WebGL2 渲染器：装配几何 + 设计贴图 + 环境，驱动自定义 PBR
// ============================================================
import type { Leather, Order, Style } from '../types';
import { rasterizeDesign } from '../design/raster';
import { MAIN_VERT, MAIN_FRAG, UNLIT_VERT, UNLIT_FRAG } from './shaders';
import { buildProduct, type MeshData, type ProductBuild } from './geometry';
import { createEnvCanvas, createShadowCanvas } from './env';
import { hexToLinear, lookAt, perspective, type Vec3 } from './glmath';

interface GpuMesh {
  data: MeshData;
  pos: WebGLBuffer;
  norm: WebGLBuffer;
  duv: WebGLBuffer;
  luv: WebGLBuffer;
  idx: WebGLBuffer;
  count: number;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('Shader 编译失败: ' + log);
  }
  return sh;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('Program 链接失败: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

function makeTexture(gl: WebGL2RenderingContext, source: HTMLCanvasElement, flip = true): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip ? 1 : 0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  return t;
}

export interface LightRig {
  azimuth: number; // 度
  elevation: number; // 度
  autoRotate: boolean;
}

export class PreviewRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private mainProg: WebGLProgram;
  private unlitProg: WebGLProgram;
  private U: Record<string, WebGLUniformLocation | null> = {};
  private U2: Record<string, WebGLUniformLocation | null> = {};
  private meshes: GpuMesh[] = [];
  private designTex: WebGLTexture[] = [];
  private envTex: WebGLTexture;
  private shadowTex: WebGLTexture;
  private shadowBufs: { pos: WebGLBuffer; uv: WebGLBuffer; idx: WebGLBuffer; count: number };
  private build: ProductBuild | null = null;
  private leather: Leather | null = null;

  cam = { theta: 0.62, phi: 1.12, radius: 560, target: [0, 0, 0] as Vec3 };
  autoRotateCam = false;
  light: LightRig = { azimuth: 38, elevation: 42, autoRotate: false };

  private raf = 0;
  private lastT = 0;
  private running = false;
  private disposed = false;
  private pointer = { down: false, x: 0, y: 0 };
  private resizeObs: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('当前浏览器不支持 WebGL2');
    this.gl = gl;
    this.mainProg = program(gl, MAIN_VERT, MAIN_FRAG);
    this.unlitProg = program(gl, UNLIT_VERT, UNLIT_FRAG);
    this.cacheUniforms();

    this.envTex = makeTexture(gl, createEnvCanvas());
    this.shadowTex = makeTexture(gl, createShadowCanvas());

    // 阴影平面缓冲（单位平面，尺寸在 uniform? 直接按 build.shadow 上传）
    const sh = { positions: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 2, 0, 2, 3] };
    this.shadowBufs = {
      pos: this.uploadBuffer(new Float32Array(sh.positions), gl.ARRAY_BUFFER),
      uv: this.uploadBuffer(new Float32Array(sh.uvs), gl.ARRAY_BUFFER),
      idx: this.uploadBuffer(new Uint32Array(sh.indices), gl.ELEMENT_ARRAY_BUFFER),
      count: 6,
    };

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE); // 双面渲染（钱包折页），shader 内按 gl_FrontFacing 翻转法线
    gl.clearColor(0.09, 0.078, 0.066, 1);

    this.attachControls();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  private cacheUniforms(): void {
    const gl = this.gl;
    const names = [
      'uProj', 'uView', 'uCamPos', 'uLeatherColor', 'uGrain', 'uGrainScale', 'uGloss',
      'uMatType', 'uSolidColor', 'uSolidRough', 'uSolidMetal',
      'uHeight', 'uNormalMap', 'uFoilMask', 'uEnv', 'uDesignEnabled',
      'uGoldColor', 'uSilverColor', 'uLightDir[0]', 'uLightColor[0]', 'uLightIntensity[0]', 'uTime',
    ];
    for (const n of names) this.U[n] = gl.getUniformLocation(this.mainProg, n);
    this.U2.uProj = gl.getUniformLocation(this.unlitProg, 'uProj');
    this.U2.uView = gl.getUniformLocation(this.unlitProg, 'uView');
    this.U2.uTex = gl.getUniformLocation(this.unlitProg, 'uTex');
    this.U2.uTint = gl.getUniformLocation(this.unlitProg, 'uTint');
  }

  private uploadBuffer(data: Float32Array | Uint32Array, target: number): WebGLBuffer {
    const gl = this.gl;
    const b = gl.createBuffer()!;
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return b;
  }

  /** 载入订单产品（款式几何 + 皮料 + 设计贴图） */
  setProduct(style: Style, order: Order, leather: Leather): void {
    const gl = this.gl;
    // 清理旧 mesh / 设计贴图
    for (const g of this.meshes) {
      gl.deleteBuffer(g.pos);
      gl.deleteBuffer(g.norm);
      gl.deleteBuffer(g.duv);
      gl.deleteBuffer(g.luv);
      gl.deleteBuffer(g.idx);
    }
    this.meshes = [];
    for (const t of this.designTex) gl.deleteTexture(t);
    this.designTex = [];

    this.build = buildProduct(style);
    this.leather = leather;
    this.cam.radius = this.build.cameraRadius;
    this.cam.target = [0, 0, 0];

    for (const data of this.build.meshes) {
      const gpu: GpuMesh = {
        data,
        pos: this.uploadBuffer(new Float32Array(data.positions), gl.ARRAY_BUFFER),
        norm: this.uploadBuffer(new Float32Array(data.normals), gl.ARRAY_BUFFER),
        duv: this.uploadBuffer(new Float32Array(data.designUv), gl.ARRAY_BUFFER),
        luv: this.uploadBuffer(new Float32Array(data.leatherUv), gl.ARRAY_BUFFER),
        idx: this.uploadBuffer(new Uint32Array(data.indices), gl.ELEMENT_ARRAY_BUFFER),
        count: data.indices.length,
      };
      this.meshes.push(gpu);
    }

    // 设计贴图（高度 / 法线 / 箔通道）
    const maps = rasterizeDesign(order.design);
    this.designTex = [makeTexture(gl, maps.height), makeTexture(gl, maps.normal), makeTexture(gl, maps.foil)];

    // 阴影平面尺寸/位置写入（重建缓冲）
    const sh = this.build.shadow;
    const s = sh.size / 2;
    const pos = new Float32Array([-s, sh.y, -s, s, sh.y, -s, s, sh.y, s, -s, sh.y, s]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowBufs.pos);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  }

  resetCamera(): void {
    this.cam.theta = 0.62;
    this.cam.phi = 1.12;
    if (this.build) this.cam.radius = this.build.cameraRadius;
  }

  setLight(patch: Partial<LightRig>): void {
    Object.assign(this.light, patch);
  }

  private attachControls(): void {
    const c = this.canvas;
    c.style.touchAction = 'none';
    const down = (e: PointerEvent) => {
      this.pointer.down = true;
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      c.setPointerCapture(e.pointerId);
      c.style.cursor = 'grabbing';
    };
    const move = (e: PointerEvent) => {
      if (!this.pointer.down) return;
      const dx = e.clientX - this.pointer.x;
      const dy = e.clientY - this.pointer.y;
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.cam.theta -= dx * 0.0085;
      this.cam.phi = Math.max(0.18, Math.min(Math.PI - 0.18, this.cam.phi - dy * 0.0085));
    };
    const up = (e: PointerEvent) => {
      this.pointer.down = false;
      c.style.cursor = 'grab';
      try {
        c.releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.cam.radius = Math.max(90, Math.min(1800, this.cam.radius * Math.exp(e.deltaY * 0.0011)));
    };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', wheel, { passive: false });
    c.style.cursor = 'grab';
  }

  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    const loop = (t: number) => {
      if (this.disposed) return;
      const dt = Math.min(0.05, (t - this.lastT) / 1000);
      this.lastT = t;
      this.frame(dt, t / 1000);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private cameraMatrices(): { proj: Float32Array; view: Float32Array; eye: Vec3 } {
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const proj = perspective((38 * Math.PI) / 180, aspect, 1, 8000);
    const { theta, phi, radius, target } = this.cam;
    const eye: Vec3 = [
      target[0] + radius * Math.sin(phi) * Math.sin(theta),
      target[1] + radius * Math.cos(phi),
      target[2] + radius * Math.sin(phi) * Math.cos(theta),
    ];
    const view = lookAt(eye, target, [0, 1, 0]);
    return { proj, view, eye };
  }

  private frame(dt: number, time: number): void {
    const gl = this.gl;
    this.resize();
    if (this.autoRotateCam) this.cam.theta += dt * 0.28;
    if (this.light.autoRotate) this.light.azimuth = (this.light.azimuth + dt * 14) % 360;

    const { proj, view, eye } = this.cameraMatrices();

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // ---- 接触阴影（unlit + 透明） ----
    if (this.build) {
      gl.useProgram(this.unlitProg);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniformMatrix4fv(this.U2.uProj, false, proj);
      gl.uniformMatrix4fv(this.U2.uView, false, view);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
      gl.uniform1i(this.U2.uTex, 0);
      gl.uniform4f(this.U2.uTint, 0, 0, 0, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowBufs.pos);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowBufs.uv);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.shadowBufs.idx);
      gl.drawElements(gl.TRIANGLES, this.shadowBufs.count, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // ---- 主 PBR 产品 ----
    gl.useProgram(this.mainProg);
    gl.uniformMatrix4fv(this.U.uProj, false, proj);
    gl.uniformMatrix4fv(this.U.uView, false, view);
    gl.uniform3f(this.U.uCamPos, eye[0], eye[1], eye[2]);
    gl.uniform1f(this.U.uTime, time);

    if (this.leather) {
      const c = hexToLinear(this.leather.color);
      gl.uniform3f(this.U.uLeatherColor, c[0], c[1], c[2]);
      gl.uniform1f(this.U.uGrain, this.leather.grain);
      gl.uniform1f(this.U.uGrainScale, this.leather.grainScale);
      gl.uniform1f(this.U.uGloss, this.leather.gloss);
    }
    gl.uniform3f(this.U.uGoldColor, ...hexToLinear('#d9a441'));
    gl.uniform3f(this.U.uSilverColor, ...hexToLinear('#d7dbe2'));

    // 灯光 rig
    const az = (this.light.azimuth * Math.PI) / 180;
    const el = (this.light.elevation * Math.PI) / 180;
    const keyDir: Vec3 = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
    const dirs = new Float32Array(9);
    const cols = new Float32Array([1.0, 0.93, 0.82, 0.72, 0.83, 1.0, 1.0, 0.95, 0.88]);
    const ints = new Float32Array([3.0, 0.9, 1.5]);
    const place = (i: number, a: number, e: number) => {
      const aa = (a * Math.PI) / 180;
      const ee = (e * Math.PI) / 180;
      dirs[i * 3] = Math.cos(ee) * Math.sin(aa);
      dirs[i * 3 + 1] = Math.sin(ee);
      dirs[i * 3 + 2] = Math.cos(ee) * Math.cos(aa);
    };
    place(0, this.light.azimuth, this.light.elevation);
    place(1, this.light.azimuth + 135, 26);
    place(2, this.light.azimuth + 215, 52);
    void keyDir;
    gl.uniform3fv(this.U['uLightDir[0]'], dirs);
    gl.uniform3fv(this.U['uLightColor[0]'], cols);
    gl.uniform1fv(this.U['uLightIntensity[0]'], ints);

    // 环境贴图
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.envTex);
    gl.uniform1i(this.U.uEnv, 3);

    // 设计贴图单元
    gl.uniform1i(this.U.uHeight, 0);
    gl.uniform1i(this.U.uNormalMap, 1);
    gl.uniform1i(this.U.uFoilMask, 2);

    for (const g of this.meshes) {
      const d = g.data;
      gl.uniform1i(this.U.uMatType, d.matType);
      gl.uniform1i(this.U.uDesignEnabled, d.matType === 0 && this.designTex.length === 3 ? 1 : 0);
      if (d.matType === 2 && d.colorHex) {
        const cc = hexToLinear(d.colorHex);
        gl.uniform3f(this.U.uSolidColor, cc[0], cc[1], cc[2]);
        gl.uniform1f(this.U.uSolidRough, d.rough ?? 0.7);
        gl.uniform1f(this.U.uSolidMetal, d.metal ?? 0);
      } else {
        gl.uniform3f(this.U.uSolidColor, 0.5, 0.5, 0.5);
        gl.uniform1f(this.U.uSolidRough, 0.7);
        gl.uniform1f(this.U.uSolidMetal, 0);
      }
      if (this.designTex.length === 3) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.designTex[0]);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.designTex[1]);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.designTex[2]);
      }
      // 绑定属性
      gl.bindBuffer(gl.ARRAY_BUFFER, g.pos);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.norm);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.duv);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.luv);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.idx);
      gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
    }
  }

  screenshot(): string {
    // preserveDrawingBuffer:true，直接取
    return this.canvas.toDataURL('image/png');
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs?.disconnect();
    const gl = this.gl;
    for (const g of this.meshes) {
      gl.deleteBuffer(g.pos);
      gl.deleteBuffer(g.norm);
      gl.deleteBuffer(g.duv);
      gl.deleteBuffer(g.luv);
      gl.deleteBuffer(g.idx);
    }
    for (const t of this.designTex) gl.deleteTexture(t);
    gl.deleteTexture(this.envTex);
    gl.deleteTexture(this.shadowTex);
    gl.deleteProgram(this.mainProg);
    gl.deleteProgram(this.unlitProg);
  }
}
