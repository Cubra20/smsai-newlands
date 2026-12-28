create sequence ticket_no start 101;
create table tickets(id uuid primary key, shop_id int not null references shops, number text not null unique default 'TKT-'||nextval('ticket_no'),
  name text not null, point text, status text not null default 'open' check(status in('open','paid')), payment_method text,
  created_at timestamptz not null default now(), paid_at timestamptz);
alter table orders add ticket_id uuid references tickets;
-- Earlier single-order tickets become tickets with one order.
insert into tickets(id,shop_id,name,created_at) select id,shop_id,coalesce(customer_name,queue_number),created_at from orders where tab and paid_at is null and status not in('rejected','cancelled');
update orders set ticket_id=id where id in(select id from tickets);
create table shifts(id serial primary key, shop_id int not null references shops, opened_by uuid not null references users, opened_at timestamptz not null default now(),
  opening numeric(10,2) not null, closed_at timestamptz, counted numeric(10,2), expected numeric(10,2));
create unique index one_open_shift on shifts(shop_id) where closed_at is null;
create table cash_moves(id serial primary key, shift_id int not null references shifts, amount numeric(10,2) not null, note text not null, actor uuid not null references users, created_at timestamptz not null default now());
alter table tickets enable row level security; alter table shifts enable row level security; alter table cash_moves enable row level security;
alter table print_jobs add ticket_id uuid references tickets, drop constraint print_jobs_kind_check, add check(kind in('receipt','kitchen','drawer'));
alter table shops add pos jsonb not null default '{"secondScreen":true,"celebrations":true,"autoStatement":false,"tickets":true}';
alter table users add pin_hash text unique;
