-- Restaurants: many bookings can share a time, up to the "capacity" in the settings. Others keep one booking per time.
alter table bookings add column if not exists seat int not null default 0;
alter table bookings add column if not exists late_min int;
alter table bookings add column if not exists seated boolean not null default false;
alter table bookings drop constraint if exists bookings_status_check;
alter table bookings add constraint bookings_status_check check (status in ('offered','booked','confirmed','cancelled','expired','done','noshow'));
create unique index if not exists one_active_seat on bookings (business_id, slot_at, seat) where status in ('offered','booked','confirmed','done');
drop index if exists one_active_booking;
create or replace function check_capacity() returns trigger language plpgsql as $$
declare cap int; taken int;
begin
  select (settings->>'capacity')::int into cap from businesses where id = new.business_id;
  if cap is null then return new; end if;
  new.seat := new.id;
  if new.status not in ('offered','booked','confirmed','done') then return new; end if;
  perform pg_advisory_xact_lock(4502, hashtext(new.business_id));
  select coalesce(sum(coalesce((details->>'guests')::int, 1)), 0) into taken from bookings
    where business_id = new.business_id and slot_at = new.slot_at and id <> new.id and status in ('offered','booked','confirmed','done');
  if taken + coalesce((new.details->>'guests')::int, 1) > cap then raise exception 'this time is full'; end if;
  return new;
end $$;
create or replace trigger check_capacity before insert or update of status, slot_at, details on bookings for each row execute function check_capacity();
