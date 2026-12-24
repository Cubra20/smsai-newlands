alter table shops add order_types text[] not null default '{pickup,dine_in}', add pickup_note text not null default 'Show your queue number at the counter. Payment is at the counter.',
  add prep_minutes int, add enforce_hours boolean not null default false,
  add weekday_open time not null default '16:30', add weekday_close time not null default '17:30',
  add weekend_open time not null default '09:00', add weekend_close time not null default '17:30';
create table shop_qr_codes(code text primary key, shop_id int not null references shops, label text not null, active boolean not null default true);
alter table shop_qr_codes enable row level security;
alter table orders add point_label text;
alter table order_items add note text not null default '';
