/**
 * 产品 3D 几何构建（mm 单位）。
 * 关键：所有网格都携带「展开平面 mm 坐标」aFlatUV 与「装饰面板 UV」aDesignUV，
 * 折弯/隆起只改位置不改 UV → 皮纹与烫金压纹随皮面弯折自然变形。
 */
import type { StyleDef, StitchPath } from '../core/types';
import type { MeshData } from './gl-utils';

export interface ProductMeshData {
  data: MeshData;
  role: 'skin' | 'body' | 'thread' | 'metal' | 'lining';
  useDesign: boolean;
  matKind: 0 | 1 | 2;
  /** sRGB 0..1 染色 */
  tint: [number, number, number];
  roughnessOverride: number;
  clip?: { w: number; h: number; r: number };
}

export interface ProductBuild {
  meshes: ProductMeshData[];
  bounds: { min: [number, number, number]; max: [number, number, number]; center: [number, number, number]; radius: number };
  groundY: number;
}

type V3 = [number, number, number];

interface RawMesh {
  positions: number[];
  flatUV: number[];
  designUV: number[];
  indices: number[];
}

function newRaw(): RawMesh {
  return { positions: [], flatUV: [], designUV: [], indices: [] };
}

function addVertex(m: RawMesh, p: V3, flat: [number, number], duv: [number, number]): number {
  const idx = m.positions.length / 3;
  m.positions.push(p[0], p[1], p[2]);
  m.flatUV.push(flat[0], flat[1]);
  m.designUV.push(duv[0], duv[1]);
  return idx;
}

function toMeshData(m: RawMesh): MeshData {
  return {
    positions: new Float32Array(m.positions),
    flatUV: new Float32Array(m.flatUV),
    designUV: new Float32Array(m.designUV),
    indices: new Uint32Array(m.indices)
  };
}

function boundsOf(positions: number[]): { min: V3; max: V3; center: V3; radius: number } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
  }
  const center: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  let r = 0;
  for (let i = 0; i < positions.length; i += 3) {
    r = Math.max(r, Math.hypot(positions[i] - center[0], positions[i + 1] - center[1], positions[i + 2] - center[2]));
  }
  return { min, max, center, radius: r };
}

/** 把所有网格位置整体平移 */
function translateRaw(m: RawMesh, dx: number, dy: number, dz: number): void {
  for (let i = 0; i < m.positions.length; i += 3) {
    m.positions[i] += dx; m.positions[i + 1] += dy; m.positions[i + 2] += dz;
  }
}

/* ---------------- 网格片（参数化平面） ---------------- */

interface GridMapResult {
  p: V3;
  flat: [number, number];
  duv: [number, number];
}

function buildGrid(
  nx: number, ny: number,
  map: (px: number, py: number, i: number, j: number) => GridMapResult,
  flip = false
): RawMesh {
  const m = newRaw();
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const r = map(i / nx, j / ny, i, j);
      addVertex(m, r.p, r.flat, r.duv);
    }
  }
  const row = nx + 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const A = j * row + i;
      const B = A + 1;
      const C = (j + 1) * row + i;
      const D = C + 1;
      if (!flip) m.indices.push(A, C, B, B, C, D); // 朝向 +Z（i→+X, j→-Y 时）
      else m.indices.push(A, B, C, B, D, C);
    }
  }
  return m;
}

/* ---------------- 两折钱包弯曲变形 ---------------- */

export interface BifoldCfg {
  totalW: number; heightH: number; coverW: number; hingeW: number;
  cornerR: number; angleDeg: number; thicknessMm: number; bodyThicknessMm: number;
}

/** 外皮展开坐标 (px 0..totalW 左→右, py 0..H 上→下) + 抬起量 lift(材料外法向 mm) → 3D */
export function deformBifoldPoint(cfg: BifoldCfg, px: number, py: number, lift = 0): V3 {
  const W = cfg.totalW;
  const H = cfg.heightH;
  const s = px - W / 2; // 相对对折中心
  const hb = cfg.hingeW / 2;
  const phi = (Math.max(0, Math.min(180, cfg.angleDeg)) * Math.PI) / 180;
  const y = H / 2 - py;
  if (phi < 0.03) {
    return [s + lift * 0, y, lift]; // 近似展开
  }
  const R = cfg.hingeW / phi;
  let X: number, Z: number, nx: number, nz: number; // 位置与材料外法向(XZ)
  if (s <= -hb) {
    X = s; Z = 0; nx = 0; nz = 1;
  } else if (s >= hb) {
    X = -s; Z = -2 * R; nx = Math.sin(phi); nz = Math.cos(phi);
  } else {
    const u = (s + hb) / cfg.hingeW;
    const a = phi * u;
    X = -hb + R * Math.sin(a);
    Z = -R + R * Math.cos(a);
    nx = Math.sin(a); nz = Math.cos(a);
  }
  return [X + lift * nx, y, Z + lift * nz];
}

function buildBifoldSkin(style: StyleDef, cfg: BifoldCfg): RawMesh {
  const deco = style.decoration;
  return buildGrid(170, 30, (u, v) => {
    const px = u * cfg.totalW;
    const py = v * cfg.heightH;
    const p = deformBifoldPoint(cfg, px, py, 0);
    return {
      p,
      flat: [px, -py],
      duv: [(px - deco.offsetX) / deco.w, 1 - (py - deco.offsetY) / deco.h]
    };
  });
}

/* ---------------- 圆角棱柱（内膛/包体） ---------------- */

function roundedContour(w: number, h: number, r: number, seg = 10): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const cw = w / 2 - r, ch = h / 2 - r;
  const arcs: Array<[number, number, number, number]> = [
    [cw, ch, 0, Math.PI / 2],
    [-cw, ch, Math.PI / 2, Math.PI],
    [-cw, -ch, Math.PI, Math.PI * 1.5],
    [cw, -ch, Math.PI * 1.5, Math.PI * 2]
  ];
  for (const [cx, cy, a0, a1] of arcs) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + ((a1 - a0) * i) / seg;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return pts;
}

function buildRoundedPrism(w: number, h: number, d: number, r: number): RawMesh {
  const m = newRaw();
  const contour = roundedContour(w, h, r, 10);
  const n = contour.length;
  // 前盖中心 + 环
  const cF = addVertex(m, [0, 0, d / 2], [0, 0], [0, 0]);
  const fRing: number[] = [];
  const bRing: number[] = [];
  for (const [x, y] of contour) {
    fRing.push(addVertex(m, [x, y, d / 2], [x, -y], [0, 0]));
  }
  const cB = addVertex(m, [0, 0, -d / 2], [0, 0], [0, 0]);
  for (const [x, y] of contour) {
    bRing.push(addVertex(m, [x, y, -d / 2], [x, -y], [0, 0]));
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    m.indices.push(cF, fRing[i], fRing[j]);
    m.indices.push(cB, bRing[j], bRing[i]);
    // 侧壁
    m.indices.push(fRing[i], bRing[i], fRing[j]);
    m.indices.push(fRing[j], bRing[i], bRing[j]);
  }
  return m;
}

/* ---------------- 扫掠管/带（提手、拉链） ---------------- */

function buildSweep(points: V3[], rx: number, ry: number, radialSeg: number, closed: boolean, flatAlong = true): RawMesh {
  const m = newRaw();
  const rings: number[][] = [];
  let arc = 0;
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    arc += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1], points[i][2] - points[i - 1][2]);
    cum.push(arc);
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    // 宽度轴：与 Z 叉积（曲线多在 XY 平面）
    let wx = ty * 1 - tz * 0;
    let wy = tz * 0 - tx * 1;
    let wz = tx * 0 - ty * 0;
    const wl = Math.hypot(wx, wy, wz) || 1;
    wx /= wl; wy /= wl; wz /= wl;
    // 厚度轴 = T × W
    const hx = ty * wz - tz * wy;
    const hy = tz * wx - tx * wz;
    const hz = tx * wy - ty * wx;
    const ring: number[] = [];
    for (let k = 0; k < radialSeg; k++) {
      const a = (k / radialSeg) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = p[0] + wx * ca * rx + hx * sa * ry;
      const py = p[1] + wy * ca * rx + hy * sa * ry;
      const pz = p[2] + wz * ca * rx + hz * sa * ry;
      ring.push(addVertex(m, [px, py, pz], [flatAlong ? cum[i] : k * 2, k * 1.5], [0, 0]));
    }
    rings.push(ring);
  }
  const ringCount = rings.length;
  const segs = closed ? ringCount : ringCount - 1;
  for (let i = 0; i < segs; i++) {
    const r0 = rings[i];
    const r1 = rings[(i + 1) % ringCount];
    for (let k = 0; k < radialSeg; k++) {
      const k2 = (k + 1) % radialSeg;
      const A = r0[k], B = r0[k2], C = r1[k], D = r1[k2];
      m.indices.push(A, C, B, B, C, D);
    }
  }
  return m;
}

/** 圆角矩形轮廓 3D 点（XY 平面，y-up），用于拉链管 */
function roundedRectPath3D(w: number, h: number, r: number, z: number, seg = 12): V3[] {
  return roundedContour(w, h, r, seg).map(([x, y]) => [x, y, z] as V3);
}

/* ---------------- 缝线虚线合并网格 ---------------- */

interface StitchMapper {
  (px: number, py: number, lift: number): V3;
}

function buildStitches(paths: StitchPath[], map: StitchMapper, widthMm = 0.7): RawMesh {
  const m = newRaw();
  for (const sp of paths) {
    const pts = sp.points;
    if (pts.length < 2) continue;
    // 展开为线段（含闭合）
    const segs: Array<{ ax: number; ay: number; bx: number; by: number; len: number; cum: number }> = [];
    let total = 0;
    const count = sp.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], len, cum: total });
      total += len;
    }
    // 按针距放置虚线
    for (let d = 0; d < total; d += sp.pitchMm) {
      const dashLen = Math.min(sp.stitchLenMm, sp.pitchMm * 0.72);
      const d0 = d + (sp.pitchMm - dashLen) / 2;
      const d1 = d0 + dashLen;
      const sample = (dist: number): { x: number; y: number; tx: number; ty: number } => {
        let dd = dist;
        for (const s of segs) {
          if (dd <= s.len || s === segs[segs.length - 1]) {
            const t = s.len === 0 ? 0 : Math.max(0, Math.min(1, dd / s.len));
            const x = s.ax + (s.bx - s.ax) * t;
            const y = s.ay + (s.by - s.ay) * t;
            const tl = s.len || 1;
            return { x, y, tx: (s.bx - s.ax) / tl, ty: (s.by - s.ay) / tl };
          }
          dd -= s.len;
        }
        const last = segs[segs.length - 1];
        return { x: last.bx, y: last.by, tx: 0, ty: 1 };
      };
      const a = sample(d0);
      const b = sample(d1);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const tx = (b.x - a.x) / tl, ty = (b.y - a.y) / tl;
      const px = -ty, py = tx; // 平面法向（mm）
      const hw = widthMm / 2;
      const corners: Array<[number, number]> = [
        [mx - tx * dashLen / 2 + px * hw, my - ty * dashLen / 2 + py * hw],
        [mx + tx * dashLen / 2 + px * hw, my + ty * dashLen / 2 + py * hw],
        [mx + tx * dashLen / 2 - px * hw, my + ty * dashLen / 2 - py * hw],
        [mx - tx * dashLen / 2 - px * hw, my - ty * dashLen / 2 - py * hw]
      ];
      const ids = corners.map(([cx, cy]) => addVertex(m, map(cx, cy, 0.55), [cx, -cy], [0, 0]));
      m.indices.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    }
  }
  return m;
}

function threadTint(color?: string): [number, number, number] {
  if (!color) return [0.72, 0.64, 0.5];
  let h = color.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  // 线色压暗一点，避免强灯光下过曝成白色
  return [
    ((n >> 16) & 255) / 255 * 0.72,
    ((n >> 8) & 255) / 255 * 0.72,
    (n & 255) / 255 * 0.72
  ];
}

/* ---------------- 款式产品装配 ---------------- */

function decoUV(style: StyleDef, px: number, py: number): [number, number] {
  const d = style.decoration;
  return [(px - d.offsetX) / d.w, 1 - (py - d.offsetY) / d.h];
}

export function buildProduct(style: StyleDef, angleDeg?: number): ProductBuild {
  const meshes: ProductMeshData[] = [];
  const allPositions: number[] = [];
  const collect = (m: RawMesh, role: ProductMeshData['role'], opts: Partial<ProductMeshData> = {}) => {
    meshes.push({
      data: toMeshData(m),
      role,
      useDesign: opts.useDesign ?? false,
      matKind: opts.matKind ?? 0,
      tint: opts.tint ?? [1, 1, 1],
      roughnessOverride: opts.roughnessOverride ?? 0,
      clip: opts.clip
    });
    allPositions.push(...m.positions);
  };

  const model = style.model;

  if (model.kind === 'bifold') {
    const cfg: BifoldCfg = {
      totalW: model.totalW, heightH: model.heightH, coverW: model.coverW, hingeW: model.hingeW,
      cornerR: model.cornerR, angleDeg: angleDeg ?? model.defaultAngleDeg,
      thicknessMm: model.thicknessMm, bodyThicknessMm: model.bodyThicknessMm
    };
    const skin = buildBifoldSkin(style, cfg);
    const b = boundsOf(skin.positions);
    // 统一居中偏移
    const cx = b.center[0], cy = b.center[1], cz = b.center[2];
    translateRaw(skin, -cx, -cy, -cz);
    collect(skin, 'skin', { useDesign: true, clip: { w: cfg.totalW, h: cfg.heightH, r: cfg.cornerR } });

    // 内膛（卡位/钞位堆叠），放在两层皮之间
    const R = cfg.hingeW / Math.max(0.03, (cfg.angleDeg * Math.PI) / 180);
    const body = buildRoundedPrism(model.coverW - 6, cfg.heightH - 10, model.bodyThicknessMm, 8);
    translateRaw(body, -65 - cx, 0 - cy, -R - cz);
    collect(body, 'body', { tint: [0.32, 0.22, 0.15], roughnessOverride: 0.7 });

    // 外皮周边缝线（随弯曲变形）
    const outerPiece = style.pieces.find((p) => p.id === style.decoration.pieceId)!;
    const stitches = buildStitches(outerPiece.stitches, (px, py, lift) => deformBifoldPoint(cfg, px, py, lift));
    translateRaw(stitches, -cx, -cy, -cz);
    collect(stitches, 'thread', { matKind: 1, tint: threadTint(outerPiece.stitches[0]?.color) });

    const fb = boundsOf(allPositions);
    return { meshes, bounds: fb, groundY: fb.min[1] - 6 };
  }

  if (model.kind === 'zipwallet') {
    const { w, h, depth, cornerR, domeMm } = model;
    const frontZ = depth / 2 + 0.4;
    const domeAt = (px: number, py: number) => {
      const u = px / w, v = py / h;
      return domeMm * Math.max(0, Math.cos((u - 0.5) * Math.PI)) * Math.max(0, Math.cos((v - 0.5) * Math.PI));
    };
    const frontMap = (px: number, py: number): GridMapResult => ({
      p: [px - w / 2, h / 2 - py, frontZ + domeAt(px, py)],
      flat: [px, -py],
      duv: decoUV(style, px, py)
    });
    const front = buildGrid(96, 56, (u, v) => frontMap(u * w, v * h));
    collect(front, 'skin', { useDesign: true, clip: { w, h, r: cornerR } });

    const back = buildGrid(64, 40, (u, v) => {
      const px = u * w, py = v * h;
      return { p: [px - w / 2, h / 2 - py, -(frontZ + domeAt(px, py) * 0.7)], flat: [px, -py], duv: decoUV(style, px, py) };
    }, true);
    collect(back, 'skin', { clip: { w, h, r: cornerR }, tint: [0.92, 0.92, 0.94] });

    // 包体（围条）
    const body = buildRoundedPrism(w - 2, h - 2, depth, cornerR - 2);
    collect(body, 'body', { tint: [0.5, 0.42, 0.34], roughnessOverride: 0.62 });

    // 拉链：布带管 + 金属齿管 + 拉头
    const zipPath = roundedRectPath3D(w - 6, h - 6, cornerR - 3, 0, 14);
    const tape = buildSweep(zipPath, 2.6, 2.6, 8, true);
    collect(tape, 'lining', { matKind: 1, tint: [0.16, 0.14, 0.13] });
    const teethPath = roundedRectPath3D(w - 6, h - 6, cornerR - 3, 1.6, 14);
    const teeth = buildSweep(teethPath, 1.15, 1.15, 6, true);
    collect(teeth, 'metal', { matKind: 2, tint: [0.78, 0.8, 0.85], roughnessOverride: 0.18 });
    // 拉头
    const pull = buildRoundedPrism(7, 12, 2.4, 2);
    translateRaw(pull, w / 2 - 26, h / 2 + 4, 1.5);
    collect(pull, 'metal', { matKind: 2, tint: [0.82, 0.84, 0.88], roughnessOverride: 0.2 });

    // 前片缝线
    const frontPiece = style.pieces.find((p) => p.id === 'p_front') ?? style.pieces[0];
    const st = buildStitches(frontPiece.stitches, (px, py, lift) => {
      const q = frontMap(px, py).p;
      return [q[0], q[1], q[2] + lift];
    });
    collect(st, 'thread', { matKind: 1, tint: threadTint(frontPiece.stitches[0]?.color) });

    const fb = boundsOf(allPositions);
    return { meshes, bounds: fb, groundY: fb.min[1] - 4 };
  }

  // tote
  const { w, h, depth, cornerR, domeMm, handleDropMm, handleSpanMm, handleWidthMm } = model;
  const frontZ = depth / 2 + 0.5;
  const domeAt = (px: number, py: number) => {
    const u = px / w, v = py / h;
    return domeMm * Math.max(0, Math.cos((u - 0.5) * Math.PI)) * Math.max(0, Math.cos((v - 0.5) * Math.PI));
  };
  const frontMap = (px: number, py: number): GridMapResult => ({
    p: [px - w / 2, h / 2 - py, frontZ + domeAt(px, py)],
    flat: [px, -py],
    duv: decoUV(style, px, py)
  });
  const front = buildGrid(110, 90, (u, v) => frontMap(u * w, v * h));
  collect(front, 'skin', { useDesign: true, clip: { w, h, r: cornerR } });

  const back = buildGrid(90, 70, (u, v) => {
    const px = u * w, py = v * h;
    return { p: [px - w / 2, h / 2 - py, -(frontZ + domeAt(px, py) * 0.6)], flat: [px, -py], duv: decoUV(style, px, py) };
  }, true);
  collect(back, 'skin', { clip: { w, h, r: cornerR }, tint: [0.94, 0.94, 0.96] });

  // 侧片（左右）
  for (const side of [-1, 1]) {
    const sideMesh = buildGrid(24, 80, (u, v) => {
      const pz = u * depth; // 0..depth
      const py = v * h;
      const bulge = 3 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      return {
        p: [side * (w / 2 + bulge), h / 2 - py, pz - depth / 2],
        flat: [pz, -py],
        duv: [0, 0]
      };
    }, side < 0);
    collect(sideMesh, 'skin', { clip: { w: depth, h, r: 16 }, tint: [0.9, 0.9, 0.92] });
  }
  // 底片
  const bottom = buildGrid(80, 30, (u, v) => {
    const px = u * w, pz = v * depth;
    const sag = -4 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
    return { p: [px - w / 2, -h / 2 + sag, pz - depth / 2], flat: [px, -pz], duv: [0, 0] };
  });
  collect(bottom, 'skin', { clip: { w, h: depth, r: 16 }, tint: [0.85, 0.85, 0.88] });

  // 提手（前后各一，拱形扁带）
  const attachY = h / 2 - 34;
  for (const zSide of [1, -1]) {
    const pts: V3[] = [];
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = -handleSpanMm / 2 + handleSpanMm * t;
      const y = attachY + handleDropMm * Math.sin(Math.PI * t);
      pts.push([x, y, zSide * (frontZ + 2)]);
    }
    const handle = buildSweep(pts, handleWidthMm / 2, 2.2, 10, false);
    collect(handle, 'skin', { tint: [0.96, 0.9, 0.82], roughnessOverride: 0.5 });
    // 固定袢
    for (const sx of [-1, 1]) {
      const tab = buildRoundedPrism(handleWidthMm + 6, 46, 3.4, 4);
      translateRaw(tab, sx * handleSpanMm / 2, attachY - 12, zSide * (frontZ + 1));
      collect(tab, 'skin', { tint: [0.9, 0.84, 0.76], roughnessOverride: 0.55 });
    }
  }

  // 前片缝线
  const frontPiece = style.pieces.find((p) => p.id === 'p_front') ?? style.pieces[0];
  const st = buildStitches(frontPiece.stitches, (px, py, lift) => {
    const q = frontMap(px, py).p;
    return [q[0], q[1], q[2] + lift];
  });
  collect(st, 'thread', { matKind: 1, tint: threadTint(frontPiece.stitches[0]?.color) });

  const fb = boundsOf(allPositions);
  return { meshes, bounds: fb, groundY: fb.min[1] - 6 };
}

/** 地面阴影/光斑平面数据 */
export function buildGroundQuad(size: number, y: number): MeshData {
  const s = size / 2;
  return {
    positions: new Float32Array([-s, y, -s, s, y, -s, s, y, s, -s, y, s]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    flatUV: new Float32Array(8),
    designUV: new Float32Array(8),
    uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 2, 1, 0, 3, 2])
  };
}
