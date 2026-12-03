/**
 * IndexedDB 持久化 + 全局应用状态。
 * 四个对象仓库：leathers / styles / orders / designs，均以 id 为主键。
 * 首次启动写入演示数据；「重置演示数据」可清空并重新播种。
 */
import type { DBRecord, DesignDoc, Leather, Order, StyleDef } from '../core/types';
import { createSeedDatabase } from './seed';

const DB_NAME = 'leather-foil-studio';
const DB_VERSION = 1;
const STORES = ['leathers', 'styles', 'orders', 'designs'] as const;
type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const req = fn(s);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.onerror = () => reject(t.error);
      })
  );
}

function txMany(ops: Array<{ store: StoreName; mode: IDBTransactionMode; run: (s: IDBObjectStore) => void }>): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(STORES as unknown as string[], 'readwrite');
        for (const op of ops) {
          const s = t.objectStore(op.store);
          op.run(s);
        }
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

async function getAll<T>(store: StoreName): Promise<T[]> {
  return tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

async function count(store: StoreName): Promise<number> {
  return tx<number>(store, 'readonly', (s) => s.count());
}

async function putRecord<T extends { id: string }>(store: StoreName, rec: T): Promise<void> {
  await tx(store, 'readwrite', (s) => s.put(rec));
}

async function deleteRecord(store: StoreName, id: string): Promise<void> {
  await tx(store, 'readwrite', (s) => s.delete(id));
}

async function clearStore(store: StoreName): Promise<void> {
  await tx(store, 'readwrite', (s) => s.clear());
}

/* ---------------- 全局 Store ---------------- */

export interface AppState {
  ready: boolean;
  leathers: Leather[];
  styles: StyleDef[];
  orders: Order[];
  designs: DesignDoc[];
}

type Listener = () => void;

class StudioStore {
  state: AppState = { ready: false, leathers: [], styles: [], orders: [], designs: [] };
  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  async init(): Promise<void> {
    await this.ensureSeed();
    await this.reload();
    this.state.ready = true;
    this.emit();
  }

  private async ensureSeed(): Promise<void> {
    const [lc, sc, oc] = await Promise.all([count('leathers'), count('styles'), count('orders')]);
    if (lc > 0 && sc > 0 && oc > 0) return;
    const seed: DBRecord = createSeedDatabase();
    const ops: Array<{ store: StoreName; mode: IDBTransactionMode; run: (s: IDBObjectStore) => void }> = [];
    if (lc === 0) for (const r of seed.leathers) ops.push({ store: 'leathers', mode: 'readwrite', run: (s) => s.put(r) });
    if (sc === 0) for (const r of seed.styles) ops.push({ store: 'styles', mode: 'readwrite', run: (s) => s.put(r) });
    if (oc === 0) {
      for (const r of seed.orders) ops.push({ store: 'orders', mode: 'readwrite', run: (s) => s.put(r) });
      for (const r of seed.designs) ops.push({ store: 'designs', mode: 'readwrite', run: (s) => s.put(r) });
    }
    if (ops.length) await txMany(ops);
  }

  async reload(): Promise<void> {
    const [leathers, styles, orders, designs] = await Promise.all([
      getAll<Leather>('leathers'),
      getAll<StyleDef>('styles'),
      getAll<Order>('orders'),
      getAll<DesignDoc>('designs')
    ]);
    this.state = { ...this.state, leathers, styles, orders, designs };
    this.emit();
  }

  async resetDemo(): Promise<void> {
    await txMany(STORES.map((store) => ({ store, mode: 'readwrite' as IDBTransactionMode, run: (s: IDBObjectStore) => s.clear() })));
    dbPromise = null; // 重新打开（同一 DB 连接也可，这里简单重置）
    await this.init();
  }

  /* ---- 选择器 ---- */
  leather(id: string): Leather | undefined {
    return this.state.leathers.find((l) => l.id === id);
  }
  style(id: string): StyleDef | undefined {
    return this.state.styles.find((s) => s.id === id);
  }
  order(id: string): Order | undefined {
    return this.state.orders.find((o) => o.id === id);
  }
  design(id: string): DesignDoc | undefined {
    return this.state.designs.find((d) => d.id === id);
  }
  designForOrder(orderId: string): DesignDoc | undefined {
    return this.state.designs.find((d) => d.orderId === orderId);
  }

  /** 获取订单对应设计；不存在则按款式装饰面板新建并持久化 */
  async ensureDesignForOrder(orderId: string): Promise<DesignDoc> {
    const existing = this.designForOrder(orderId);
    if (existing) return existing;
    const order = this.order(orderId);
    if (!order) throw new Error('订单不存在');
    const style = this.style(order.styleId);
    if (!style) throw new Error('款式不存在');
    const d = style.decoration;
    const design: DesignDoc = {
      id: `D-${orderId.slice(2)}-${Date.now().toString(36)}`,
      name: `${order.customer} · ${style.name}设计`,
      orderId,
      styleId: style.id,
      panelPieceId: d.pieceId,
      panelW: d.w,
      panelH: d.h,
      defaultDepthMm: 0.55,
      elements: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    await this.saveDesign(design);
    return design;
  }

  /* ---- 写操作 ---- */
  async saveOrder(o: Order): Promise<void> {
    await putRecord('orders', o);
    const idx = this.state.orders.findIndex((x) => x.id === o.id);
    if (idx >= 0) this.state.orders[idx] = o;
    else this.state.orders.push(o);
    this.emit();
  }

  async removeOrder(id: string): Promise<void> {
    await deleteRecord('orders', id);
    const d = this.designForOrder(id);
    if (d) {
      await deleteRecord('designs', d.id);
      this.state.designs = this.state.designs.filter((x) => x.id !== d.id);
    }
    this.state.orders = this.state.orders.filter((o) => o.id !== id);
    this.emit();
  }

  async saveLeather(l: Leather): Promise<void> {
    await putRecord('leathers', l);
    const idx = this.state.leathers.findIndex((x) => x.id === l.id);
    if (idx >= 0) this.state.leathers[idx] = l;
    else this.state.leathers.push(l);
    this.emit();
  }

  async removeLeather(id: string): Promise<void> {
    await deleteRecord('leathers', id);
    this.state.leathers = this.state.leathers.filter((l) => l.id !== id);
    this.emit();
  }

  async saveDesign(d: DesignDoc): Promise<void> {
    d.updatedAt = Date.now();
    await putRecord('designs', d);
    const idx = this.state.designs.findIndex((x) => x.id === d.id);
    if (idx >= 0) this.state.designs[idx] = d;
    else this.state.designs.push(d);
    this.emit();
  }
}

export const store = new StudioStore();
