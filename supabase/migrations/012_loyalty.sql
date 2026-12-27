create table members(id uuid primary key, shop_id int not null references shops, code text not null unique, name text not null, mobile text not null, email text not null default '',
  token_hash text not null unique, stamps int not null default 0 check(stamps>=0), points int not null default 0, lifetime int not null default 0, redeemed int not null default 0,
  active boolean not null default true, last_visit timestamptz, created_at timestamptz not null default now(), unique(shop_id,mobile));
create table loyalty_events(id serial primary key, member_id uuid not null references members, order_id uuid references orders, type text not null check(type in('earn','redeem','adjust','return')),
  stamps int not null, note text not null default '', actor uuid references users, created_at timestamptz not null default now(), unique(order_id,type));
alter table members enable row level security; alter table loyalty_events enable row level security;
alter table orders add member_id uuid references members, add reward boolean not null default false;
alter table feedback add public_ok boolean not null default false, add approved boolean not null default false;
alter table shops add loyalty jsonb not null default '{"needed":9,"silver":10,"gold":30,"pesosPerPoint":10}', add site jsonb not null default '{}',
  add review_url text not null default 'https://search.google.com/local/writereview?placeid=ChIJfc81C-N_vTMR9F2EBMZfQF0';
