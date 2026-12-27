create table if not exists orders (
  id int generated always as identity primary key,
  business_id text not null references businesses, number int not null,
  contact_id int not null references contacts on delete cascade, name text not null,
  items jsonb not null default '[]', mode text not null check (mode in ('pickup','delivery')),
  total int, status text not null default 'new' check (status in ('new','accepted','ready','out','done','declined')),
  created_at timestamptz not null, unique (business_id, number));
create table if not exists dues (
  id int generated always as identity primary key,
  business_id text not null references businesses, contact_id int not null references contacts on delete cascade,
  name text not null, amount int not null, status text not null default 'open' check (status in ('open','asked','paid')));
