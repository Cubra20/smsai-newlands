create table shops(id serial primary key, name text not null, timezone text not null default 'Asia/Manila',
  currency text not null default 'PHP', queue_prefix text not null default 'N');
create table users(id uuid primary key, shop_id int not null references shops, name text not null,
  email text not null unique, role text not null check(role in('admin','manager','staff')), active boolean not null default true);
create table staff_sessions(token_hash text primary key, user_id uuid not null references users on delete cascade, expires_at timestamptz not null);
create table categories(id serial primary key, shop_id int not null references shops, name text not null, position int not null default 0, archived boolean not null default false);
create table products(id serial primary key, category_id int not null references categories, name text not null, description text not null default '',
  price numeric(10,2) not null check(price>=0), stock int not null default 0 check(stock>=0), available boolean not null default true,
  archived boolean not null default false, image_path text);
create table modifier_groups(id serial primary key, shop_id int not null references shops, name text not null,
  min_select int not null default 0, max_select int not null default 1, check(min_select>=0 and max_select>=min_select));
create table modifier_options(id serial primary key, group_id int not null references modifier_groups, name text not null,
  price numeric(10,2) not null default 0 check(price>=0), available boolean not null default true);
create table product_modifier_groups(product_id int references products, group_id int references modifier_groups, primary key(product_id,group_id));
create table queue_counters(shop_id int references shops, business_date date, last_no int not null, primary key(shop_id,business_date));
create table orders(id uuid primary key default gen_random_uuid(), shop_id int not null references shops, business_date date not null,
  queue_number text not null, customer_name text, mobile text, order_type text not null check(order_type in('pickup','dine_in')),
  payment_method text not null default 'counter', note text, total numeric(10,2) not null,
  status text not null default 'awaiting_confirmation' check(status in('awaiting_confirmation','confirmed','preparing','ready','completed','rejected','cancelled')),
  token_hash text unique, idempotency_key uuid not null, request_hash text not null, created_at timestamptz not null default now(),
  unique(shop_id,business_date,queue_number), unique(shop_id,idempotency_key));
create index on orders(shop_id,status,created_at);
create table order_items(id serial primary key, order_id uuid not null references orders, product_id int references products,
  name text not null, unit_price numeric(10,2) not null, quantity int not null check(quantity>0), line_total numeric(10,2) not null);
create table order_item_modifiers(id serial primary key, order_item_id int not null references order_items, name text not null, price numeric(10,2) not null);
create table order_status_history(id serial primary key, order_id uuid not null references orders, status text not null,
  actor uuid references users, reason text, created_at timestamptz not null default now());
create table notification_outbox(id serial primary key, order_id uuid not null references orders, event text not null,
  channel text not null default 'in_page', status text not null default 'pending' check(status in('pending','sent','failed')),
  attempts int not null default 0, last_error text, created_at timestamptz not null default now(), unique(order_id,event,channel));
create table messages(id serial primary key, shop_id int not null references shops, name text not null, email text not null, body text not null, created_at timestamptz not null default now());
-- Block Supabase's public Data API: RLS on, no policies. Only this server (table owner) reads and writes.
do $$ declare t text; begin for t in select tablename from pg_tables where schemaname='public' loop
  execute format('alter table %I enable row level security',t); end loop; end $$;
