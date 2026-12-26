create table staff_calls(id serial primary key, shop_id int not null references shops, label text not null, done boolean not null default false, created_at timestamptz not null default now());
create unique index on staff_calls(shop_id,label) where not done;
alter table staff_calls enable row level security;
