import { EventEmitter } from "node:events";
import type { OrderStatus } from "@prisma/client";

export interface OrderRealtimeEvent {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  groupOrderId?: string | null;
  participantUserIds?: string[];
  updatedAt: string;
}

const globalForOrderBus = globalThis as typeof globalThis & {
  __twiggyOrderEventsBus?: EventEmitter;
};

function getOrderEventsBus(): EventEmitter {
  if (!globalForOrderBus.__twiggyOrderEventsBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalForOrderBus.__twiggyOrderEventsBus = emitter;
  }
  return globalForOrderBus.__twiggyOrderEventsBus;
}

export function emitOrderStatusEvent(event: OrderRealtimeEvent): void {
  getOrderEventsBus().emit("order_status", event);
}

export function subscribeOrderStatusEvents(
  listener: (event: OrderRealtimeEvent) => void
): () => void {
  const bus = getOrderEventsBus();
  bus.on("order_status", listener);
  return () => {
    bus.off("order_status", listener);
  };
}
