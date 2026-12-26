create table subscribers(email text primary key, created_at timestamptz not null default now());
alter table subscribers enable row level security;
