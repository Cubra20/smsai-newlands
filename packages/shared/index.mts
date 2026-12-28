// Business rules shared by every app. First TypeScript module of the migration.
export const ORDER_STATUSES = ['awaiting_confirmation', 'confirmed', 'preparing', 'ready', 'completed', 'rejected', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  awaiting_confirmation: ['confirmed', 'rejected', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: [], rejected: [], cancelled: [],
};
export const canMove = (from: OrderStatus, to: OrderStatus): boolean => TRANSITIONS[from].includes(to);

/** Money is added up in whole centavos to avoid rounding drift. */
export const cents = (value: number | string): number => Math.round(Number(value) * 100);
