alter table shops add payment_methods text[] not null default '{cash,card,gcash,qrpay}', add discounts jsonb not null default '[]';
