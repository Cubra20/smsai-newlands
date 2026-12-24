create table push_subscriptions(order_id uuid not null references orders on delete cascade, endpoint text not null,
  p256dh text not null, auth text not null, primary key(order_id,endpoint));
alter table push_subscriptions enable row level security;
alter table notification_outbox add next_attempt_at timestamptz not null default now(),
  drop constraint notification_outbox_status_check, add check(status in('pending','sent','failed','skipped'));
