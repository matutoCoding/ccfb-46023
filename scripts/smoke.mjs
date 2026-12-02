// ============================================================
// 冒烟测试 v2：无头 Chrome + CDP
//  - 启动后逐一切换 6 个路由，轮询页面就绪标记
//  - 收集异常 / console.error / 网络错误并按路由标记
//  - 每页截图 + 设计器添加元素交互 + WebGL 画布状态检查
// 用法：node scripts/smoke.mjs [baseUrl]
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const SHOT_DIR = join(__dirname, 'shots2');
const PROFILE_DIR = join(ROOT, 'node_modules', `.smoke-profile-${process.pid}`);
mkdirSync(SHOT_DIR, { recursive: true });
mkdirSync(PROFILE_DIR, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9444 + (process.pid % 500);

const ROUTES = [
  { name: 'orders', hash: '#/orders', ready: `document.querySelectorAll('.data-table tbody tr').length >= 5`, settle: 1200 },
  { name: 'leathers', hash: '#/leathers', ready: `document.querySelectorAll('.leather-swatch').length === 5 && [...document.querySelectorAll('.leather-swatch')].every(c=>c.width>0)`, settle: 1500 },
  { name: 'patterns', hash: '#/patterns', ready: `!!document.querySelector('.pattern-svg-wrap svg')`, settle: 1200 },
  { name: 'design', hash: '#/design', ready: `(document.querySelector('#design-canvas')?.width||0) > 100 && document.querySelectorAll('.layer-item').length >= 3`, settle: 2500 },
  { name: 'preview', hash: '#/preview', ready: `(document.querySelector('#gl-canvas')?.width||0) > 100 && !document.querySelector('.webgl-fallback')`, settle: 5000 },
  { name: 'sheet', hash: '#/sheet', ready: `!!document.querySelector('.worksheet') && document.querySelectorAll('.worksheet svg').length >= 2`, settle: 2000 },
];

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE_DIR}`,
  '--no-sandbox',
  '--disable-gpu',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--window-size=1600,1000',
  '--hide-scrollbars',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });
let chromeStderr = '';
chrome.stderr.on('data', (d) => { chromeStderr += d.toString(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCdp(retries = 90) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return await r.json();
    } catch { /* wait */ }
    await sleep(500);
  }
  throw new Error('Chrome CDP 未启动。stderr:\n' + chromeStderr.slice(-2000));
}

function cdpConnect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      listeners.forEach((cb) => cb(msg));
    }
  };
  return new Promise((resolve, reject) => {
    ws.onerror = () => reject(new Error('WebSocket 连接失败'));
    ws.onopen = () => {
      const send = (method, params = {}) => new Promise((res, rej) => {
        const mid = ++id;
        pending.set(mid, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
      resolve({ send, onEvent: (cb) => listeners.add(cb), close: () => ws.close() });
    };
  });
}

const routeErrors = {};
let currentRoute = 'boot';
const allErrors = [];

function tagError(kind, text) {
  const line = `[${currentRoute}] ${kind}: ${text}`;
  allErrors.push(line);
  (routeErrors[currentRoute] ||= []).push(line);
}

let cdp;
try {
  await waitForCdp();
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const pageTarget = targets.find((t) => t.type === 'page');
  cdp = await cdpConnect(pageTarget.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');

  cdp.onEvent((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      tagError('exception', d?.exception?.description || d?.text || JSON.stringify(d));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const text = msg.params.args.map((a) => a.description || a.value || a.type).join(' ');
      tagError('console.error', text.slice(0, 500));
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') {
      const e = msg.params.entry;
      if (/favicon/i.test(e.text + e.url)) return;
      tagError('log.' + e.source, `${e.text} ${e.url || ''}`.slice(0, 400));
    }
  });

  // 首次完整加载
  currentRoute = 'orders';
  await cdp.send('Page.navigate', { url: `${BASE}/#/orders` });
  await pollReady(cdp, ROUTES[0].ready, 45000);
  await sleep(ROUTES[0].settle);
  await shot(cdp, 'orders');
  console.log('orders 就绪');

  for (let i = 1; i < ROUTES.length; i++) {
    const r = ROUTES[i];
    currentRoute = r.name;
    await cdp.send('Runtime.evaluate', { expression: `location.hash='${r.hash}'` });
    const ok = await pollReady(cdp, r.ready, 40000);
    console.log(`${r.name} 就绪=${ok}`);
    await sleep(r.settle);

    if (r.name === 'design') {
      // 交互：点击“添加烫金文字”，检查图层增加
      const inter = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const before = document.querySelectorAll('.layer-item').length;
          const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('添加烫金文字'));
          btn?.click();
          const after = document.querySelectorAll('.layer-item').length;
          const maps = document.querySelectorAll('.map-preview-row canvas').length;
          return JSON.stringify({ before, after, maps, canvasW: document.querySelector('#design-canvas')?.width });
        })()`,
        returnByValue: true,
      });
      console.log('design 交互:', inter.result?.value);
      await sleep(1500);
    }
    if (r.name === 'preview') {
      const gl = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const c = document.querySelector('#gl-canvas');
          if (!c) return 'no-canvas';
          const gl = c.getContext('webgl2');
          return JSON.stringify({ w: c.width, h: c.height, hasGL: !!gl, fallback: !!document.querySelector('.webgl-fallback'), chips: document.querySelectorAll('.preview-chip').length });
        })()`,
        returnByValue: true,
      });
      console.log('preview GL:', gl.result?.value);
    }
    await shot(cdp, r.name);
  }

  cdp.close();
} catch (e) {
  console.error('SMOKE FAILED:', e);
  process.exitCode = 1;
} finally {
  chrome.kill();
  await sleep(500);
}

async function pollReady(conn, expr, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const r = await conn.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.result?.value === true) return true;
    await sleep(700);
  }
  const r = await conn.send('Runtime.evaluate', { expression: `document.body.innerText.slice(0,300)`, returnByValue: true });
  console.log('  就绪超时，页面文本:', r.result?.value);
  return false;
}

async function shot(conn, name) {
  const s = await conn.send('Page.captureScreenshot', { format: 'png' });
  const file = join(SHOT_DIR, `${name}.png`);
  writeFileSync(file, Buffer.from(s.data, 'base64'));
  console.log('截图:', file);
}

console.log('\n===== 错误汇总 =====');
const uniq = [...new Set(allErrors)];
if (uniq.length === 0) console.log('✅ 所有页面无 JS 错误');
else uniq.forEach((l) => console.log(l));
const hardErrors = uniq.filter((l) => /exception|Shader|Program|Failed to|TypeError|ReferenceError|SyntaxError/.test(l));
if (hardErrors.length) {
  console.log('\n❌ 存在硬性错误');
  process.exitCode = 2;
}
setTimeout(() => process.exit(process.exitCode || 0), 300);
