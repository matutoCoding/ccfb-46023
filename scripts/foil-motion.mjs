// ============================================================
// 重点验证：金属箔高光随视角变化（拖拽相机前后截图对比）
//  + 1:1 打印稿 SVG 尺寸契约校验
// 用法：node scripts/foil-motion.mjs [baseUrl]
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const SHOT_DIR = join(__dirname, 'shots3');
const PROFILE_DIR = join(ROOT, 'node_modules', `.foil-profile-${process.pid}`);
mkdirSync(SHOT_DIR, { recursive: true });
mkdirSync(PROFILE_DIR, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9555 + (process.pid % 400);
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE_DIR}`,
  '--no-sandbox', '--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist', '--window-size=1600,1000', '--hide-scrollbars', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCdp(retries = 90) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return;
    } catch { /* wait */ }
    await sleep(500);
  }
  throw new Error('CDP 未启动');
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    } else if (msg.method) events.push(msg);
  };
  return new Promise((resolve, reject) => {
    ws.onerror = () => reject(new Error('ws error'));
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        const mid = ++id;
        pending.set(mid, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: mid, method, params }));
      }),
      events, close: () => ws.close(),
    });
  });
}

const errors = [];
let cdp;
try {
  await waitForCdp();
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  cdp = await connect(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  cdp.events; // listener via polling not needed; capture exceptions via Runtime? add simple hook:
  // 用 CDP 事件需要订阅 onmessage；这里简化：评估期主动检查页面错误标记

  // 先打开源站写入目标工单（黑纳帕 + 金箔 CHEN MO，高光最明显）
  await cdp.send('Page.navigate', { url: `${BASE}/#/orders` });
  await sleep(6000);
  await cdp.send('Runtime.evaluate', { expression: `localStorage.setItem('gfs-active-order','SO-20261201-002')` });
  // 带查询串强制整页重载进入预览
  await cdp.send('Page.navigate', { url: `${BASE}/?foil=1#/preview` });

  // 等待 GL 画布就绪
  let ready = false;
  for (let i = 0; i < 40; i++) {
    await sleep(800);
    const r = await cdp.send('Runtime.evaluate', {
      expression: `JSON.stringify({ w: document.querySelector('#gl-canvas')?.width||0, fb: !!document.querySelector('.webgl-fallback') })`,
      returnByValue: true,
    });
    const v = JSON.parse(r.result.value);
    if (v.w > 100 && !v.fb) { ready = true; break; }
  }
  console.log('preview ready:', ready);
  await sleep(5000); // 多渲染若干帧 + SwiftShader 稳定

  const rectR = await cdp.send('Runtime.evaluate', {
    expression: `(() => { const c = document.querySelector('#gl-canvas'); const r = c.getBoundingClientRect(); return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height}); })()`,
    returnByValue: true,
  });
  const rect = JSON.parse(rectR.result.value);
  console.log('canvas rect:', rect);

  const shot = async (name) => {
    const s = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const f = join(SHOT_DIR, name);
    writeFileSync(f, Buffer.from(s.data, 'base64'));
    console.log('shot:', f);
  };
  await shot('foil-a-default.png');

  // 模拟在画布上水平拖拽 ~220px，旋转相机
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const mouse = (type, x, y, buttons = 0) => cdp.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons, clickCount: 1,
  });
  await mouse('mouseMoved', cx, cy);
  await mouse('mousePressed', cx, cy, 1);
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    await mouse('mouseMoved', cx + (220 * i) / steps, cy + 10 * Math.sin(i / steps * Math.PI), 1);
    await sleep(35);
  }
  await mouse('mouseReleased', cx + 220, cy, 0);
  await sleep(1800);
  await shot('foil-b-dragged.png');

  // 再拖一次反方向到另一侧，拍第三张
  await mouse('mousePressed', cx + 220, cy, 1);
  for (let i = 1; i <= steps; i++) {
    await mouse('mouseMoved', cx + 220 - (360 * i) / steps, cy, 1);
    await sleep(35);
  }
  await mouse('mouseReleased', cx - 140, cy, 0);
  await sleep(1800);
  await shot('foil-c-other-side.png');

  // 校验工艺单 1:1 SVG 尺寸契约
  await cdp.send('Runtime.evaluate', { expression: `location.hash='#/sheet'` });
  await sleep(4000);
  const svgR = await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const svg = document.querySelector('.ws-proof svg');
      const ruler = document.querySelector('.ws-ruler svg');
      return JSON.stringify({
        proofWidth: svg?.getAttribute('width'),
        proofViewBox: svg?.getAttribute('viewBox'),
        hasTextLength: !!svg?.querySelector('text[textLength]'),
        rulerWidth: ruler?.getAttribute('width'),
        worksheet: !!document.querySelector('.worksheet')
      });
    })()`,
    returnByValue: true,
  });
  console.log('PRINT CONTRACT:', svgR.result.value);

  cdp.close();
} catch (e) {
  console.error('FOIL TEST FAILED:', e);
  process.exitCode = 1;
} finally {
  chrome.kill();
  await sleep(400);
}
setTimeout(() => process.exit(process.exitCode || 0), 500);
