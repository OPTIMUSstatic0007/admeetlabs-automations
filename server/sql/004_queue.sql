create table if not exists tokens (
  id int generated always as identity primary key,
  business_id text not null references businesses, day date not null, number int not null,
  contact_id int references contacts on delete cascade, name text not null,
  status text not null default 'waiting' check (status in ('waiting','called','done','left','skipped')),
  told int not null default 0, followup_days int, unique (business_id, day, number));
create table if not exists queue_days (business_id text not null references businesses, day date not null, closed boolean not null default false, late int not null default 0, primary key (business_id, day));
