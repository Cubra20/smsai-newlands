alter table shops add address text not null default '', add phone text not null default '', add vat_rate numeric(5,2) not null default 0,
  add print_config jsonb not null default '{"receipt":{"enabled":false,"type":"network","address":"","width":48},"kitchen":{"enabled":false,"type":"network","address":"","width":48}}';
alter table orders add sms_opt_in boolean not null default false;
create table print_jobs(id serial primary key, shop_id int not null references shops, order_id uuid references orders, kind text not null check(kind in('receipt','kitchen')),
  status text not null default 'pending' check(status in('pending','sent','failed')), attempts int not null default 0, error text, claimed_at timestamptz, created_at timestamptz not null default now());
alter table print_jobs enable row level security;
