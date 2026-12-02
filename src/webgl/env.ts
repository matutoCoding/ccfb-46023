// ============================================================
// 程序化摄影棚环境贴图（等距柱状投影 equirect）
// 深色棚景 + 多条柔光箱/灯条 —— 金属箔反射的高光带随视角移动
// ============================================================

export function createEnvCanvas(): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // 基础棚景竖向渐变（顶亮底暗）
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#57504a');
  bg.addColorStop(0.32, '#332e29');
  bg.addColorStop(0.55, '#221e1a');
  bg.addColorStop(1, '#12100d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 地面反弹光
  const floor = ctx.createLinearGradient(0, H * 0.62, 0, H);
  floor.addColorStop(0, 'rgba(120,100,80,0.0)');
  floor.addColorStop(1, 'rgba(150,120,90,0.28)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, H * 0.6, W, H * 0.4);

  /** 画一块柔光箱（带径向衰减），cx/cy 为中心，w/h 为尺寸 */
  const softbox = (cx: number, cy: number, w: number, h: number, color: string, alpha: number, blur = 26) => {
    ctx.save();
    ctx.filter = `blur(${blur}px)`;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(w, h) * 0.75);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.fillRect(cx - w, cy - h, w * 2, h * 2);
    // 灯芯矩形
    ctx.filter = `blur(${blur * 0.35}px)`;
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillStyle = color;
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.restore();
  };

  // 主柔光箱（暖，左前上方）—— 金箔主高光来源
  softbox(W * 0.16, H * 0.3, 150, 110, '#fff1d6', 0.95, 30);
  // 右侧冷色补光箱
  softbox(W * 0.52, H * 0.36, 120, 90, '#dce8ff', 0.7, 28);
  // 顶部长条灯（狭长反射带，在箔面上拉出长条高光）
  softbox(W * 0.74, H * 0.12, 260, 34, '#ffffff', 0.9, 18);
  // 后方轮廓灯条
  softbox(W * 0.9, H * 0.42, 40, 150, '#ffe9c4', 0.8, 22);
  // 左下方微弱反光板
  softbox(W * 0.34, H * 0.78, 200, 60, '#c8b39a', 0.35, 40);
  // 一条窄亮带（让转动视角时高光扫过箔面更明显）
  ctx.save();
  ctx.filter = 'blur(6px)';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(W * 0.62, H * 0.5, 10, 190);
  ctx.restore();

  return c;
}

/** 接触阴影径向渐变贴图 */
export function createShadowCanvas(): HTMLCanvasElement {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 6, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return c;
}
