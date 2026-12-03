/** 跨页面的当前选择（localStorage 持久化） */
const KEY = 'foil-studio-session';

interface Session {
  orderId?: string;
  leatherId?: string;
  styleId?: string;
}

function read(): Session {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Session;
  } catch {
    return {};
  }
}

function write(s: Session): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 隐私模式忽略 */
  }
}

export const session = {
  getOrderId(): string | undefined { return read().orderId; },
  setOrderId(id: string): void { write({ ...read(), orderId: id }); },
  getLeatherId(): string | undefined { return read().leatherId; },
  setLeatherId(id: string): void { write({ ...read(), leatherId: id }); },
  getStyleId(): string | undefined { return read().styleId; },
  setStyleId(id: string): void { write({ ...read(), styleId: id }); }
};
