// ============================================================
// IndexedDB 持久层：orders / leathers / kv(元数据)
// 首次启动写入种子数据
// ============================================================
import type { Leather, Order } from './types';
import { LEATHERS, SEED_ORDERS } from './data/seed';

const DB_NAME = 'leather-foil-studio';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('orders')) {
        db.createObjectStore('orders', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('leathers')) {
        db.createObjectStore('leathers', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const db = {
  async getAllOrders(): Promise<Order[]> {
    const list = await tx<Order[]>('orders', 'readonly', (s) => s.getAll() as IDBRequest<Order[]>);
    return list.sort((a, b) => b.createdAt - a.createdAt);
  },
  async putOrder(o: Order): Promise<void> {
    await tx('orders', 'readwrite', (s) => s.put(o));
  },
  async deleteOrder(id: string): Promise<void> {
    await tx('orders', 'readwrite', (s) => s.delete(id));
  },
  async getAllLeathers(): Promise<Leather[]> {
    return tx<Leather[]>('leathers', 'readonly', (s) => s.getAll() as IDBRequest<Leather[]>);
  },
  async putLeather(l: Leather): Promise<void> {
    await tx('leathers', 'readwrite', (s) => s.put(l));
  },
  async deleteLeather(id: string): Promise<void> {
    await tx('leathers', 'readwrite', (s) => s.delete(id));
  },
  async getKV<T>(key: string): Promise<T | undefined> {
    return tx<{ key: string; value: T } | undefined>('kv', 'readonly', (s) => s.get(key) as IDBRequest<{ key: string; value: T } | undefined>).then((r) => r?.value);
  },
  async setKV<T>(key: string, value: T): Promise<void> {
    await tx('kv', 'readwrite', (s) => s.put({ key, value }));
  },
  /** 首次运行播种；返回是否本次播种 */
  async seedIfEmpty(): Promise<boolean> {
    const [orders, leathers, seeded] = await Promise.all([
      this.getAllOrders(),
      this.getAllLeathers(),
      this.getKV<boolean>('seeded-v1'),
    ]);
    if (seeded) return false;
    if (orders.length === 0) for (const o of SEED_ORDERS) await this.putOrder(o);
    if (leathers.length === 0) for (const l of LEATHERS) await this.putLeather(l);
    await this.setKV('seeded-v1', true);
    return true;
  },
};
