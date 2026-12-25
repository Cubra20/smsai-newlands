alter table orders add paid_at timestamptz, add revision int not null default 0;
update orders set paid_at=created_at where source='counter' or status in('preparing','ready','completed');
