create table businesses (id text primary key, settings jsonb not null, texts jsonb not null);
create table contacts (
  id int generated always as identity primary key,
  business_id text not null references businesses,
  channel text not null, address text not null, lang text,
  step text, step_data jsonb not null default '{}',
  opted_out_at timestamptz, last_in_at timestamptz,
  unique (business_id, channel, address));
create table consents (
  contact_id int not null references contacts on delete cascade,
  business_id text not null references businesses,
  kind text not null check (kind in ('visit','recall')),
  granted_at timestamptz not null, revoked_at timestamptz,
  primary key (contact_id, kind));
create table bookings (
  id int generated always as identity primary key,
  business_id text not null references businesses,
  slot_at timestamptz not null,
  contact_id int not null references contacts on delete cascade,
  name text not null, details jsonb not null default '{}',
  status text not null check (status in ('offered','booked','confirmed','cancelled','expired','done')),
  refill_of int references bookings on delete set null,
  feedback text, created_at timestamptz not null default now());
-- the rule that matters: one active booking per slot
create unique index one_active_booking on bookings (business_id, slot_at)
  where status in ('offered','booked','confirmed','done');
create table waitlist (
  id int generated always as identity primary key,
  business_id text not null references businesses,
  contact_id int not null references contacts on delete cascade,
  name text not null, details jsonb not null default '{}', day date,
  status text not null default 'waiting' check (status in ('waiting','offered','done')),
  created_at timestamptz not null default now());
create unique index one_wait on waitlist (business_id, contact_id) where status <> 'done';
create table messages (
  id int generated always as identity primary key,
  business_id text not null references businesses,
  contact_id int not null references contacts on delete cascade,
  direction text not null check (direction in ('in','out')),
  external_id text, reply_to int references messages on delete cascade,
  purpose text, booking_id int references bookings on delete cascade,
  body jsonb not null, status text not null, why text,
  attempts int not null default 0, created_at timestamptz not null default now());
create unique index one_message on messages (business_id, external_id) where external_id is not null;
create index out_pending on messages (created_at) where direction = 'out' and status = 'pending';
create table jobs (
  id int generated always as identity primary key,
  business_id text not null references businesses,
  kind text not null, run_at timestamptz not null, payload jsonb not null default '{}',
  status text not null default 'pending', attempts int not null default 0,
  locked_until timestamptz);
create index jobs_due on jobs (run_at) where status in ('pending','running');
create table alerts (
  id int generated always as identity primary key,
  business_id text not null references businesses,
  type text not null, text text not null, created_at timestamptz not null default now());
