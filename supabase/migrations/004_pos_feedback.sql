alter table orders add source text not null default 'qr' check(source in('qr','counter'));
create table feedback(order_id uuid primary key references orders, rating int not null check(rating between 1 and 5),
  shop_rating int check(shop_rating between 1 and 5), comment text not null default '', created_at timestamptz not null default now());
alter table feedback enable row level security;
