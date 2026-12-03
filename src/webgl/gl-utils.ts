/** WebGL2 小型工具：矩阵、着色器程序、纹理、网格缓冲 */

export type Mat4 = Float32Array;

export function mat4Identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function mat4Perspective(fovYRad: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovYRad / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

export function mat4LookAt(eye: number[], center: number[], up: number[]): Mat4 {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let zl = Math.hypot(zx, zy, zz) || 1;
  zx /= zl; zy /= zl; zz /= zl;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl; xy /= xl; xz /= xl;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[1] = yx; m[2] = zx; m[3] = 0;
  m[4] = xy; m[5] = yy; m[6] = zy; m[7] = 0;
  m[8] = xz; m[9] = yz; m[10] = zz; m[11] = 0;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

export function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    console.error('Shader compile error:', log, '\n', src);
    throw new Error('着色器编译失败: ' + log);
  }
  return sh;
}

export function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram()!;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p);
    console.error('Program link error:', log);
    throw new Error('程序链接失败: ' + log);
  }
  return p;
}

export interface TextureOptions {
  srgb?: boolean;
  flipY?: boolean;
  repeat?: boolean;
  mipmap?: boolean;
  linear?: boolean;
}

export function createTextureFromCanvas(
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement,
  opts: TextureOptions = {}
): WebGLTexture {
  const tex = gl.createTexture()!;
  uploadCanvas(gl, tex, canvas, opts);
  return tex;
}

export function uploadCanvas(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  canvas: HTMLCanvasElement,
  opts: TextureOptions = {}
): void {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, opts.flipY ?? true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const internal = opts.srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8;
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  const wrap = opts.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  const linear = opts.linear ?? true;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, opts.mipmap === false ? (linear ? gl.LINEAR : gl.NEAREST) : gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
  if (opts.mipmap !== false) gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

export interface MeshBuffers {
  vao: WebGLVertexArrayObject;
  indexCount: number;
  hasIndices: boolean;
  // 保留缓冲以便重建时释放
  buffers: WebGLBuffer[];
}

export interface MeshData {
  positions: ArrayLike<number> | Float32Array;
  normals?: ArrayLike<number> | Float32Array;
  flatUV: ArrayLike<number> | Float32Array;
  designUV: ArrayLike<number> | Float32Array;
  uv?: ArrayLike<number> | Float32Array;
  indices: ArrayLike<number> | Uint32Array;
}

export function createMesh(gl: WebGL2RenderingContext, program: WebGLProgram, data: MeshData): MeshBuffers {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const buffers: WebGLBuffer[] = [];

  const bindAttrib = (name: string, size: number, buf: WebGLBuffer, arr: Float32Array) => {
    buffers.push(buf);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  };

  bindAttrib('aPosition', 3, gl.createBuffer()!, new Float32Array(data.positions));

  const nrm = data.normals ?? computeNormals(new Float32Array(data.positions), new Uint32Array(data.indices));
  bindAttrib('aNormal', 3, gl.createBuffer()!, new Float32Array(nrm));

  bindAttrib('aFlatUV', 2, gl.createBuffer()!, new Float32Array(data.flatUV));
  bindAttrib('aDesignUV', 2, gl.createBuffer()!, new Float32Array(data.designUV));
  bindAttrib('aUV', 2, gl.createBuffer()!, data.uv ? new Float32Array(data.uv) : new Float32Array((data.positions.length / 3) * 2));

  const idxBuf = gl.createBuffer()!;
  buffers.push(idxBuf);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  const idx = new Uint32Array(data.indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return { vao, indexCount: idx.length, hasIndices: true, buffers };
}

export function disposeMesh(gl: WebGL2RenderingContext, m: MeshBuffers): void {
  gl.deleteVertexArray(m.vao);
  for (const b of m.buffers) gl.deleteBuffer(b);
}

/** 由索引三角形计算顶点法线 */
export function computeNormals(pos: Float32Array, idx: Uint32Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ax = pos[b] - pos[a], ay = pos[b + 1] - pos[a + 1], az = pos[b + 2] - pos[a + 2];
    const bx = pos[c] - pos[a], by = pos[c + 1] - pos[a + 1], bz = pos[c + 2] - pos[a + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
    n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
    n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

export function setUniforms(gl: WebGL2RenderingContext, program: WebGLProgram, names: string[], values: Record<string, unknown>): void {
  gl.useProgram(program);
  for (const name of names) {
    const loc = gl.getUniformLocation(program, name);
    if (!loc) continue;
    const v = values[name];
    if (typeof v === 'number') gl.uniform1f(loc, v);
    else if (Array.isArray(v) || v instanceof Float32Array) {
      const arr = v as ArrayLike<number>;
      if (arr.length === 2) gl.uniform2fv(loc, arr as Float32Array);
      else if (arr.length === 3) gl.uniform3fv(loc, arr as Float32Array);
      else if (arr.length === 4) gl.uniform4fv(loc, arr as Float32Array);
      else if (arr.length === 16) gl.uniformMatrix4fv(loc, false, arr as Float32Array);
    }
  }
}
