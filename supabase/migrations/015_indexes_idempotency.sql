create index if not exists order_items_order on order_items(order_id);
create index if not exists item_modifiers_item on order_item_modifiers(order_item_id);
create index if not exists history_order on order_status_history(order_id);
create index if not exists orders_shop_created on orders(shop_id,created_at desc);
create index if not exists orders_member on orders(member_id) where member_id is not null;
create index if not exists orders_ticket on orders(ticket_id) where ticket_id is not null;
create index if not exists orders_cash on orders(shop_id,paid_at) where payment_method='cash';
create index if not exists products_category on products(category_id);
create index if not exists categories_shop on categories(shop_id);
create index if not exists sessions_expiry on staff_sessions(expires_at);
create index if not exists outbox_due on notification_outbox(next_attempt_at) where status='pending';
create index if not exists print_pending on print_jobs(id) where status='pending';
create index if not exists loyalty_member on loyalty_events(member_id,id desc);
create index if not exists cash_moves_shift on cash_moves(shift_id);
create index if not exists tickets_open on tickets(shop_id,created_at) where status='open';
create index if not exists feedback_recent on feedback(created_at desc);
-- A retried pay-in or manual stamp is recorded once.
alter table cash_moves add idem uuid unique;
alter table loyalty_events add idem uuid unique;
