import type { AppState } from '../state';
import type { Style } from '../types';

export interface PageCtx {
  state: AppState;
  styles: Style[];
}

/** 跳转到指定路由并确保当前工单为该订单 */
export function goRoute(hash: string, orderId?: string, state?: AppState): void {
  if (orderId && state && state.activeOrderId !== orderId) state.setActiveOrder(orderId);
  location.hash = hash;
}
