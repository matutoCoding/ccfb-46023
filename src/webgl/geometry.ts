// ============================================================
// 产品几何构建（mm 单位，Y 向上，正面 +Z）
//  - 两折短夹：沿路径扫出的对折皮页（折弯处 UV 为沿皮面 mm 坐标，粒面跟随弯曲）
//  - 长夹：圆角厚板 + U 形拉链
//  - 托特包：圆角截面沿 Y 放样 + 弧形提手管
//  - 独立设计面网格（UV 与打印稿 mm 严格对应）+ 缝线虚线盒
// ============================================================
import type { Style } from '../types';
import { roundRectOutline } from '../data/styles';
import type { Vec3 } from './glmath';

export type MatType = 0 | 1 | 2; // 0 设计皮革面 / 1 纯皮革 / 2 纯色实体

export interface MeshData {
  name: string;
  matType: MatType;
  positions: number[];
  normals: number[];
  designUv: number[];
  leatherUv: number[];
  indices: number[];
  colorHex?: string;
  rough?: number;
  metal?: number;
}

export interface ShadowPlane {
  positions: number[];
  uvs: number[];
  indices: number[];
  size: number;
  y: number;
}

export interface ProductBuild {
  meshes: MeshData[];
  shadow: ShadowPlane;
  cameraRadius: number;
}

function newMesh(name: string, matType: MatType, extra: Partial<MeshData> = {}): MeshData {
  return { name, matType, positions: [], normals: [], designUv: [], leatherUv: [], indices: [], ...extra };
}

/** 由索引三角形累加面法线，得到平滑顶点法线 */
function computeNormals(m: MeshData): void {
  const n = new Array<number>(m.positions.length).fill(0);
  const p = m.positions;
  for (let i = 0; i < m.indices.length; i += 3) {
    const ia = m.indices[i] * 3;
    const ib = m.indices[i + 1] * 3;
    const ic = m.indices[i + 2] * 3;
    const ax = p[ib] - p[ia];
    const ay = p[ib + 1] - p[ia + 1];
    const az = p[ib + 2] - p[ia + 2];
    const bx = p[ic] - p[ia];
    const by = p[ic + 1] - p[ia + 1];
    const bz = p[ic + 2] - p[ia + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    for (const vi of [ia, ib, ic]) {
      n[vi] += nx;
      n[vi + 1] += ny;
      n[vi + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  m.normals = n;
}

function pushVertex(m: MeshData, p: Vec3, duv: [number, number] = [0, 0], luv: [number, number] = [0, 0]): number {
  const idx = m.positions.length / 3;
  m.positions.push(p[0], p[1], p[2]);
  m.normals.push(0, 0, 0);
  m.designUv.push(duv[0], duv[1]);
  m.leatherUv.push(luv[0], luv[1]);
  return idx;
}

/** 通用参数网格：u∈[0,1] 列，v∈[0,1] 行 */
function addGrid(
  m: MeshData,
  nx: number,
  ny: number,
  posFn: (u: number, v: number, i: number, j: number) => Vec3,
  uvFn?: (u: number, v: number, p: Vec3) => { d: [number, number]; l: [number, number] },
): void {
  const base = m.positions.length / 3;
  for (let j = 0; j <= ny; j++) {
    const v = j / ny;
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const p = posFn(u, v, i, j);
      const uv = uvFn ? uvFn(u, v, p) : { d: [u, v] as [number, number], l: [p[0], p[1]] as [number, number] };
      pushVertex(m, p, uv.d, uv.l);
    }
  }
  const row = nx + 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = base + j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      m.indices.push(a, b, c, b, d, c);
    }
  }
}

/** 设计面网格：FW×FH mm，中心原点，Y 向上；zFn 给出表面起伏 */
function addDesignSurface(m: MeshData, FW: number, FH: number, zFn: (x: number, y: number) => number, nx = 56, ny = 44): void {
  addGrid(
    m,
    nx,
    ny,
    (_u, v, i, j) => {
      const x = -FW / 2 + (i / nx) * FW;
      const y = -FH / 2 + (j / ny) * FH;
      return [x, y, zFn(x, y)];
    },
    (u, v, p) => ({ d: [u, v], l: [p[0] + FW / 2, p[1] + FH / 2] }),
  );
}

/** 圆角矩形居中轮廓（XY 平面），返回 [x,y] */
function centeredRoundRect(w: number, h: number, r: number, seg = 8): [number, number][] {
  return roundRectOutline(w, h, r, seg).map(([x, y]) => [x - w / 2, y - h / 2] as [number, number]);
}

/** 圆角厚板（沿 Z 挤出 + 上下倒角环） */
function addRoundedSlab(m: MeshData, w: number, h: number, d: number, r: number, seg = 10, bevel = 1.4): void {
  const b = Math.min(bevel, d / 3, r * 0.6);
  const rings: { z: number; pts: [number, number][]; arc: number[] }[] = [];
  const ringDefs = [
    { z: d / 2, w, h, r },
    { z: d / 2 - b, w: w - b * 2, h: h - b * 2, r: Math.max(0.6, r - b) },
    { z: -d / 2 + b, w: w - b * 2, h: h - b * 2, r: Math.max(0.6, r - b) },
    { z: -d / 2, w, h, r },
  ];
  for (const rd of ringDefs) {
    const pts = centeredRoundRect(rd.w, rd.h, rd.r, seg);
    const arc: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      arc.push(arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    rings.push({ z: rd.z, pts, arc });
  }
  const ringIdx: number[][] = [];
  for (const ring of rings) {
    const idxs: number[] = [];
    for (let i = 0; i < ring.pts.length; i++) {
      const [x, y] = ring.pts[i];
      idxs.push(pushVertex(m, [x, y, ring.z], [0, 0], [ring.arc[i], ring.z]));
    }
    ringIdx.push(idxs);
  }
  const N = rings[0].pts.length;
  // 环间侧壁
  for (let rI = 0; rI < rings.length - 1; rI++) {
    for (let i = 0; i < N; i++) {
      const i2 = (i + 1) % N;
      const a = ringIdx[rI][i];
      const bI = ringIdx[rI][i2];
      const c = ringIdx[rI + 1][i];
      const d2 = ringIdx[rI + 1][i2];
      m.indices.push(a, c, bI, bI, c, d2);
    }
  }
  // 前盖（+Z）扇形
  const frontCenter = pushVertex(m, [0, 0, d / 2], [0.5, 0.5], [0, 0]);
  for (let i = 0; i < N; i++) {
    m.indices.push(frontCenter, ringIdx[0][i], ringIdx[0][(i + 1) % N]);
  }
  // 后盖（-Z）
  const backCenter = pushVertex(m, [0, 0, -d / 2], [0.5, 0.5], [0, 0]);
  for (let i = 0; i < N; i++) {
    m.indices.push(backCenter, ringIdx[3][(i + 1) % N], ringIdx[3][i]);
  }
  computeNormals(m);
}

/** 沿 3D 路径扫圆管（提手、拉链带、包口滚边） */
function addTube(m: MeshData, path: Vec3[], radius: number, radial = 12, closed = false): void {
  const n = path.length;
  const ringStart: number[] = [];
  let arc = 0;
  const arcVals: number[] = [0];
  for (let i = 1; i < n; i++) arcVals.push((arc += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2])));
  for (let i = 0; i < n; i++) {
    const p = path[i];
    const prev = path[Math.max(0, i - 1)];
    const next = path[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let ty = next[1] - prev[1];
    let tz = next[2] - prev[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    // 参考轴：优先 Z，平行时改用 X
    let rx = 0;
    let ry = 0;
    let rz = 1;
    if (Math.abs(tz) > 0.92) {
      rx = 1;
      rz = 0;
    }
    // B1 = normalize(cross(T, ref))
    let b1x = ty * rz - tz * ry;
    let b1y = tz * rx - tx * rz;
    let b1z = tx * ry - ty * rx;
    const b1l = Math.hypot(b1x, b1y, b1z) || 1;
    b1x /= b1l;
    b1y /= b1l;
    b1z /= b1l;
    // B2 = cross(T, B1)
    const b2x = ty * b1z - tz * b1y;
    const b2y = tz * b1x - tx * b1z;
    const b2z = tx * b1y - ty * b1x;
    ringStart.push(m.positions.length / 3);
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = p[0] + radius * (ca * b1x + sa * b2x);
      const py = p[1] + radius * (ca * b1y + sa * b2y);
      const pz = p[2] + radius * (ca * b1z + sa * b2z);
      pushVertex(m, [px, py, pz], [0, 0], [arcVals[i], a * radius]);
    }
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const r0 = ringStart[i];
    const r1 = ringStart[(i + 1) % n];
    for (let k = 0; k < radial; k++) {
      const a = r0 + k;
      const b = r0 + k + 1;
      const c = r1 + k;
      const d = r1 + k + 1;
      m.indices.push(a, c, b, b, c, d);
    }
  }
  computeNormals(m);
}

/** 沿 3D 路径生成缝线虚线小盒（针脚） */
function addDashes(m: MeshData, path: Vec3[], opts: { dashLen?: number; gap?: number; width?: number; height?: number; closed?: boolean } = {}): void {
  const dashLen = opts.dashLen ?? 3.0;
  const gap = opts.gap ?? 1.6;
  const wid = opts.width ?? 0.7;
  const hei = opts.height ?? 0.5;
  const segs = opts.closed ? path.length : path.length - 1;
  const total: { a: Vec3; b: Vec3; len: number; start: number }[] = [];
  let acc = 0;
  for (let i = 0; i < segs; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    total.push({ a, b, len, start: acc });
    acc += len;
  }
  const pointAt = (dist: number): { p: Vec3; t: Vec3 } => {
    const d = ((dist % acc) + acc) % acc;
    for (const s of total) {
      if (d <= s.start + s.len) {
        const t0 = (d - s.start) / s.len;
        return {
          p: [s.a[0] + (s.b[0] - s.a[0]) * t0, s.a[1] + (s.b[1] - s.a[1]) * t0, s.a[2] + (s.b[2] - s.a[2]) * t0],
          t: [(s.b[0] - s.a[0]) / s.len, (s.b[1] - s.a[1]) / s.len, (s.b[2] - s.a[2]) / s.len],
        };
      }
    }
    const last = total[total.length - 1];
    return { p: last.b, t: [(last.b[0] - last.a[0]) / last.len, (last.b[1] - last.a[1]) / last.len, (last.b[2] - last.a[2]) / last.len] };
  };
  const addBox = (center: Vec3, along: Vec3, upHint: Vec3) => {
    // along 归一化；up = upHint 投影到垂直 along
    const al = Math.hypot(...along) || 1;
    const ax: Vec3 = [along[0] / al, along[1] / al, along[2] / al];
    let ux = upHint[0] - ax[0] * (upHint[0] * ax[0] + upHint[1] * ax[1] + upHint[2] * ax[2]);
    let uy = upHint[1] - ax[1] * (upHint[0] * ax[0] + upHint[1] * ax[1] + upHint[2] * ax[2]);
    let uz = upHint[2] - ax[2] * (upHint[0] * ax[0] + upHint[1] * ax[1] + upHint[2] * ax[2]);
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul;
    uy /= ul;
    uz /= ul;
    // side = up × along
    const sx = uy * ax[2] - uz * ax[1];
    const sy = uz * ax[0] - ux * ax[2];
    const sz = ux * ax[1] - uy * ax[0];
    const hx = dashLen / 2;
    const hy = wid / 2;
    const hz = hei / 2;
    // 6 个面，每面 4 顶点（硬边）
    const faces: { n: Vec3; c: Vec3[] }[] = [
      { n: ax, c: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
      { n: [-ax[0], -ax[1], -ax[2]], c: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]] },
      { n: [sx, sy, sz], c: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
      { n: [-sx, -sy, -sz], c: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
      { n: [ux, uy, uz], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
      { n: [-ux, -uy, -uz], c: [[-1, 1, -1], [1, 1, -1], [1, -1, -1], [-1, -1, -1]] },
    ];
    for (const f of faces) {
      const base = m.positions.length / 3;
      for (const [cx, cy, cz] of f.c) {
        const px = center[0] + ax[0] * cx * hx + sx * cy * hy + ux * cz * hz;
        const py = center[1] + ax[1] * cx * hx + sy * cy * hy + uy * cz * hz;
        const pz = center[2] + ax[2] * cx * hx + sz * cy * hy + uz * cz * hz;
        const vi = pushVertex(m, [px, py, pz]);
        m.normals[vi * 3] = f.n[0];
        m.normals[vi * 3 + 1] = f.n[1];
        m.normals[vi * 3 + 2] = f.n[2];
      }
      m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };
  for (let d = dashLen / 2; d < acc; d += dashLen + gap) {
    const { p, t } = pointAt(d);
    addBox(p, t, [0, 0, 1]);
  }
}

/** 把版型缝线折线（裁片左上 mm 坐标）映射到正面世界坐标 */
function stitchPathOnFront(points: [number, number][], pieceW: number, pieceH: number, zAt: (x: number, y: number) => number): Vec3[] {
  return points.map(([px, py]) => {
    const x = px - pieceW / 2;
    const y = pieceH / 2 - py;
    return [x, y, zAt(x, y)] as Vec3;
  });
}

function shadowPlane(size: number, y: number): ShadowPlane {
  const s = size / 2;
  return {
    positions: [-s, y, -s, s, y, -s, s, y, s, -s, y, s],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    indices: [0, 1, 2, 0, 2, 3],
    size,
    y,
  };
}

// ------------------------------------------------------------
// 款式一：两折短钱包
// ------------------------------------------------------------
function buildBifold(style: Style): ProductBuild {
  const W = style.width; // 105
  const H = style.height; // 92
  const D = style.depth; // 20
  const R = D / 2;
  const meshes: MeshData[] = [];

  // 对折皮页（沿路径扫面）
  const sheet = newMesh('folded-sheet', 1);
  const path: Vec3[] = [];
  const sVals: number[] = [];
  let s = 0;
  const N1 = 26;
  for (let i = 0; i <= N1; i++) {
    const t = i / N1;
    path.push([W / 2 - W * t, 0, R]);
    if (i > 0) s += W / N1;
    sVals.push(s);
  }
  const N2 = 30;
  for (let i = 1; i <= N2; i++) {
    const a = (i / N2) * Math.PI;
    path.push([-W / 2 - R * Math.sin(a), 0, R * Math.cos(a)]);
    s += (R * Math.PI) / N2;
    sVals.push(s);
  }
  const N3 = 26;
  for (let i = 1; i <= N3; i++) {
    const t = i / N3;
    path.push([-W / 2 + W * t, 0, -R]);
    s += W / N3;
    sVals.push(s);
  }
  const ySeg = 20;
  const rowLen = ySeg + 1;
  const base = sheet.positions.length / 3;
  for (let i = 0; i < path.length; i++) {
    for (let j = 0; j <= ySeg; j++) {
      const y = -H / 2 + (j / ySeg) * H;
      pushVertex(sheet, [path[i][0], y, path[i][2]], [0, 0], [sVals[i], y]);
    }
  }
  for (let i = 0; i < path.length - 1; i++) {
    for (let j = 0; j < ySeg; j++) {
      const a = base + i * rowLen + j;
      const b = a + rowLen;
      const c = a + 1;
      const d = b + 1;
      sheet.indices.push(a, b, c, c, b, d);
    }
  }
  computeNormals(sheet);
  meshes.push(sheet);

  // 内腔（深色）
  const inner = newMesh('inner', 2, { colorHex: '#241a12', rough: 0.95, metal: 0 });
  addRoundedSlab(inner, W - 8, H - 8, D - 5, 6, 8, 1.2);
  meshes.push(inner);

  // 设计面（前片 +Z 外侧）
  const design = newMesh('design-face', 0);
  const zFront = R + 0.45;
  addDesignSurface(design, style.faceWidth, style.faceHeight, () => zFront, 60, 52);
  computeNormals(design);
  meshes.push(design);

  // 前片缝线（内缩 5mm 圆角矩形）
  const thread = newMesh('stitches-front', 2, { colorHex: '#e3d2ac', rough: 0.85, metal: 0 });
  const frontPts = centeredRoundRect(W, H, 8, 8).map(([x, y]) => [x, y, zFront + 0.55] as Vec3);
  addDashes(thread, frontPts, { closed: true, dashLen: 2.8, gap: 1.5, width: 0.75, height: 0.55 });
  // 折脊压线
  addDashes(thread, [[-W / 2 + 6, -H / 2 + 8, zFront + 0.55], [-W / 2 + 6, H / 2 - 8, zFront + 0.55]], { dashLen: 2.8, gap: 1.5 });
  meshes.push(thread);

  // 后片缝线
  const threadBack = newMesh('stitches-back', 2, { colorHex: '#d8c69e', rough: 0.85, metal: 0 });
  const backPts = centeredRoundRect(W, H, 8, 8).map(([x, y]) => [x, y, -R - 0.55] as Vec3);
  addDashes(threadBack, backPts, { closed: true, dashLen: 2.8, gap: 1.5, width: 0.75, height: 0.55 });
  meshes.push(threadBack);

  return {
    meshes,
    shadow: shadowPlane(Math.max(W, H) * 1.9, -H / 2 - 4),
    cameraRadius: Math.max(W, H, D) * 1.5 + 90,
  };
}

// ------------------------------------------------------------
// 款式二：长款拉链钱包
// ------------------------------------------------------------
function uZipPath(W: number, H: number, r: number, drop: number, z: number): Vec3[] {
  // U 形：左侧下段 -> 左上圆角 -> 顶边 -> 右上圆角 -> 右侧下段
  const pts: Vec3[] = [];
  const xL = -W / 2 + 4;
  const xR = W / 2 - 4;
  const yTop = H / 2 - 4;
  const yBot = -H / 2 + drop;
  const rr = Math.min(r, 10);
  pts.push([xL, yBot, z]);
  pts.push([xL, yTop - rr, z]);
  // 左上角弧（中心 xL+rr, yTop-rr），角度 π -> π/2
  for (let i = 1; i <= 8; i++) {
    const a = Math.PI - (i / 8) * (Math.PI / 2);
    pts.push([xL + rr + Math.cos(a) * rr, yTop - rr + Math.sin(a) * rr, z]);
  }
  pts.push([xR - rr, yTop, z]);
  // 右上角弧（中心 xR-rr, yTop-rr），角度 π/2 -> 0
  for (let i = 1; i <= 8; i++) {
    const a = Math.PI / 2 - (i / 8) * (Math.PI / 2);
    pts.push([xR - rr + Math.cos(a) * rr, yTop - rr + Math.sin(a) * rr, z]);
  }
  pts.push([xR, yBot, z]);
  return pts;
}

function buildLongWallet(style: Style): ProductBuild {
  const W = style.width;
  const H = style.height;
  const D = style.depth;
  const meshes: MeshData[] = [];

  const body = newMesh('body', 1);
  addRoundedSlab(body, W, H, D, 10, 12, 1.6);
  meshes.push(body);

  const zFront = D / 2 + 0.45;
  const design = newMesh('design-face', 0);
  addDesignSurface(design, style.faceWidth, style.faceHeight, () => zFront, 72, 40);
  computeNormals(design);
  meshes.push(design);

  // 拉链带（深色圆管）+ 金属链齿（银管）
  const zipPath = uZipPath(W - 2, H - 2, 10, 20, 0);
  const tape = newMesh('zip-tape', 2, { colorHex: '#19191d', rough: 0.85, metal: 0 });
  addTube(tape, zipPath, 2.0, 8);
  meshes.push(tape);
  const teeth = newMesh('zip-teeth', 2, { colorHex: '#d6dbe6', rough: 0.22, metal: 1 });
  addTube(teeth, zipPath, 1.05, 8);
  meshes.push(teeth);
  // 拉链头
  const slider = newMesh('zip-slider', 2, { colorHex: '#c9ceda', rough: 0.25, metal: 1 });
  const sliderPath: Vec3[] = [[0, H / 2 - 5, 0], [0, H / 2 - 1, 0]];
  addTube(slider, sliderPath, 2.6, 10);
  meshes.push(slider);

  // 前片缝线
  const thread = newMesh('stitches-front', 2, { colorHex: '#e6d6b2', rough: 0.85, metal: 0 });
  const stitch2d = centeredRoundRect(W, H, 10, 10);
  const frontPts = stitchPathOnFront(stitch2d.map(([x, y]) => [x + W / 2, H / 2 - y] as [number, number]), W, H, () => zFront + 0.55);
  addDashes(thread, frontPts, { closed: true, dashLen: 3.2, gap: 1.7, width: 0.8, height: 0.6 });
  meshes.push(thread);

  return {
    meshes,
    shadow: shadowPlane(Math.max(W, H) * 1.8, -H / 2 - 4),
    cameraRadius: Math.max(W, H, D) * 1.4 + 100,
  };
}

// ------------------------------------------------------------
// 款式三：通勤托特包
// ------------------------------------------------------------
function toteFrontZ(style: Style, x: number, y: number): number {
  const W = style.width;
  const H = style.height;
  const D = style.depth;
  const tY = (y + H / 2) / H;
  const scaleY = 1 + 0.04 * tY;
  const baseZ = (D / 2) * scaleY;
  const puff = 5 * Math.cos((x / (style.faceWidth / 2)) * (Math.PI / 2)) * Math.cos((y / (style.faceHeight / 2)) * (Math.PI / 2));
  return baseZ + puff + 0.5;
}

function buildTote(style: Style): ProductBuild {
  const W = style.width;
  const H = style.height;
  const D = style.depth;
  const meshes: MeshData[] = [];

  // 包身：圆角截面（XZ）沿 Y 放样，上口略放宽
  const cross = centeredRoundRect(W, D, 30, 12).map(([x, z0]) => [x, -z0] as [number, number]); // 翻转使 outline 顶边朝 +Z
  const body = newMesh('tote-body', 1);
  const ySeg = 26;
  const N = cross.length;
  const ringBase = body.positions.length / 3;
  const arc: number[] = [0];
  for (let i = 1; i < N; i++) arc.push(arc[i - 1] + Math.hypot(cross[i][0] - cross[i - 1][0], cross[i][1] - cross[i - 1][1]));
  for (let j = 0; j <= ySeg; j++) {
    const t = j / ySeg;
    const y = -H / 2 + t * H;
    const sc = 1 + 0.04 * t;
    for (let i = 0; i < N; i++) {
      pushVertex(body, [cross[i][0] * sc, y, cross[i][1] * sc], [0, 0], [arc[i], y]);
    }
  }
  for (let j = 0; j < ySeg; j++) {
    for (let i = 0; i < N; i++) {
      const i2 = (i + 1) % N;
      const a = ringBase + j * N + i;
      const b = ringBase + j * N + i2;
      const c = ringBase + (j + 1) * N + i;
      const d = ringBase + (j + 1) * N + i2;
      body.indices.push(a, c, b, b, c, d);
    }
  }
  // 底盖
  const bottomCenter = pushVertex(body, [0, -H / 2, 0], [0.5, 0.5], [0, 0]);
  for (let i = 0; i < N; i++) body.indices.push(bottomCenter, ringBase + i, ringBase + (i + 1) % N);
  computeNormals(body);
  meshes.push(body);

  // 上口内衬暗盖（制造开口深度感）
  const innerTop = newMesh('tote-inner', 2, { colorHex: '#1c140e', rough: 0.95, metal: 0 });
  const topY = H / 2 - 10;
  const topRing: Vec3[] = cross.map(([x, z]) => [x * 0.94, topY, z * 0.94] as Vec3);
  const cIdx = innerTop.positions.length / 3;
  for (const p of topRing) pushVertex(innerTop, p);
  const cc = pushVertex(innerTop, [0, topY - 2, 0]);
  for (let i = 0; i < N; i++) innerTop.indices.push(cc, cIdx + (i + 1) % N, cIdx + i);
  computeNormals(innerTop);
  meshes.push(innerTop);

  // 包口滚边
  const rim = newMesh('tote-rim', 1);
  const rimPath: Vec3[] = cross.map(([x, z]) => [x * 1.04, H / 2, z * 1.04] as Vec3);
  addTube(rim, rimPath, 2.4, 10, true);
  meshes.push(rim);

  // 设计面（前片微鼓）
  const design = newMesh('design-face', 0);
  addDesignSurface(design, style.faceWidth, style.faceHeight, (x, y) => toteFrontZ(style, x, y), 64, 52);
  computeNormals(design);
  meshes.push(design);

  // 两条提手（贝塞尔拱管，前后各一）
  const handles = newMesh('handles', 1);
  const zAttachF = toteFrontZ(style, 95, H / 2 - 50) - 0.5;
  const arch = (zBase: number, zArch: number): Vec3[] => {
    const p0: Vec3 = [-95, H / 2 - 52, zBase];
    const p1: Vec3 = [-96, H / 2 + 150, zArch];
    const p2: Vec3 = [96, H / 2 + 150, zArch];
    const p3: Vec3 = [95, H / 2 - 52, zBase];
    const out: Vec3[] = [];
    for (let i = 0; i <= 44; i++) {
      const t = i / 44;
      const mt = 1 - t;
      out.push([
        mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
        mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1],
        mt * mt * mt * p0[2] + 3 * mt * mt * t * p1[2] + 3 * mt * t * t * p2[2] + t * t * t * p3[2],
      ]);
    }
    return out;
  };
  addTube(handles, arch(zAttachF, zAttachF + 3), 6.2, 14);
  addTube(handles, arch(-zAttachF, -zAttachF - 3), 6.2, 14);
  meshes.push(handles);

  // 前片缝线（版型 b01-front 内缩 8）
  const thread = newMesh('stitches-front', 2, { colorHex: '#e8d8b4', rough: 0.85, metal: 0 });
  const stitchPts2d = centeredRoundRect(340, 280, 22, 12).map(([x, y]) => [x + 170, 140 - y] as [number, number]);
  const frontPath = stitchPts2d.map(([px, py]) => {
    const x = px - 170;
    const y = 140 - py;
    return [x, y, toteFrontZ(style, x, y) + 0.9] as Vec3;
  });
  addDashes(thread, frontPath, { closed: true, dashLen: 4.0, gap: 2.0, width: 0.9, height: 0.6 });
  meshes.push(thread);

  return {
    meshes,
    shadow: shadowPlane(Math.max(W, H) * 1.5, -H / 2 - 6),
    cameraRadius: Math.max(W, H, D) * 1.25 + 160,
  };
}

export function buildProduct(style: Style): ProductBuild {
  switch (style.model) {
    case 'bifold':
      return buildBifold(style);
    case 'longwallet':
      return buildLongWallet(style);
    case 'tote':
      return buildTote(style);
    default:
      return buildBifold(style);
  }
}
