// ============================================================
// 全局应用状态：订单 / 皮料 / 当前工单 + 轻量事件
// ============================================================
import type { Leather, Order } from './types';
import { db } from './db';

type Listener = (payload?: unknown) => void;

export class AppState {
  orders: Order[] = [];
  leathers: Leather[] = [];
  activeOrderId = '';
  ready = false;
  private listeners = new Map<string, Set<Listener>>();

  on(evt: 'data' | 'active', cb: Listener): () => void {
    if (!this.listeners.has(evt)) this.listeners.set(evt, new Set());
    this.listeners.get(evt)!.add(cb);
    return () => this.listeners.get(evt)!.delete(cb);
  }
  private emit(evt: 'data' | 'active', payload?: unknown): void {
    this.listeners.get(evt)?.forEach((cb) => cb(payload));
  }

  async init(): Promise<void> {
    await db.seedIfEmpty();
    this.orders = await db.getAllOrders();
    this.leathers = await db.getAllLeathers();
    const saved = localStorage.getItem('gfs-active-order');
    this.activeOrderId = saved && this.orders.some((o) => o.id === saved) ? saved : this.orders[0]?.id ?? '';
    this.ready = true;
    this.emit('data');
  }

  activeOrder(): Order | undefined {
    return this.orders.find((o) => o.id === this.activeOrderId) ?? this.orders[0];
  }
  activeLeather(): Leather | undefined {
    const o = this.activeOrder();
    return this.leathers.find((l) => l.id === o?.leatherId) ?? this.leathers[0];
  }
  leatherById(id: string): Leather | undefined {
    return this.leathers.find((l) => l.id === id);
  }

  setActiveOrder(id: string): void {
    if (!this.orders.some((o) => o.id === id)) return;
    this.activeOrderId = id;
    localStorage.setItem('gfs-active-order', id);
    this.emit('active');
  }

  async saveOrder(order: Order): Promise<void> {
    order.design.updatedAt = Date.now();
    await db.putOrder(order);
    const i = this.orders.findIndex((o) => o.id === order.id);
    if (i >= 0) this.orders[i] = order;
    else this.orders.unshift(order);
    this.emit('data', { orderId: order.id });
  }

  async addOrder(order: Order): Promise<void> {
    await db.putOrder(order);
    this.orders.unshift(order);
    this.activeOrderId = order.id;
    localStorage.setItem('gfs-active-order', order.id);
    this.emit('data');
    this.emit('active');
  }

  async removeOrder(id: string): Promise<void> {
    await db.deleteOrder(id);
    this.orders = this.orders.filter((o) => o.id !== id);
    if (this.activeOrderId === id) {
      this.activeOrderId = this.orders[0]?.id ?? '';
      localStorage.setItem('gfs-active-order', this.activeOrderId);
      this.emit('active');
    }
    this.emit('data');
  }

  async saveLeather(l: Leather): Promise<void> {
    await db.putLeather(l);
    const i = this.leathers.findIndex((x) => x.id === l.id);
    if (i >= 0) this.leathers[i] = l;
    else this.leathers.push(l);
    this.emit('data');
  }

  async removeLeather(id: string): Promise<void> {
    await db.deleteLeather(id);
    this.leathers = this.leathers.filter((l) => l.id !== id);
    this.emit('data');
  }
}

export const state = new AppState();
