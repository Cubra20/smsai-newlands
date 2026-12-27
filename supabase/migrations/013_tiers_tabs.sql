alter table members add screen_at int not null default -1;
alter table orders add tab boolean not null default false;
alter table shops add slides jsonb not null default '[]';
update shops set loyalty = (loyalty - 'silver' - 'gold') || jsonb_build_object('tiers', jsonb_build_array(
  jsonb_build_object('name','Bronze','at',0,'style','bronze','perks',jsonb_build_array('1 stamp per order','Free drink after your stamps are full')),
  jsonb_build_object('name','Silver','at',500,'style','silver','perks',jsonb_build_array('Member-only updates')),
  jsonb_build_object('name','Gold','at',1000,'style','gold','perks',jsonb_build_array('Member-only updates'))));
alter table shops alter column loyalty set default '{"needed":9,"pesosPerPoint":10,"tiers":[{"name":"Bronze","at":0,"style":"bronze","perks":["1 stamp per order"]},{"name":"Silver","at":500,"style":"silver","perks":["Member-only updates"]},{"name":"Gold","at":1000,"style":"gold","perks":["Member-only updates"]}]}';
