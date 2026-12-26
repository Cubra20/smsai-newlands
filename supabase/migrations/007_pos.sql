alter table orders add discount numeric(10,2) not null default 0, add discount_reason text;
alter table print_jobs add drawer boolean not null default false;
