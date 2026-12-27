-- safe to run on every start
alter table waitlist add column if not exists replacing int references bookings on delete set null;
alter table messages add column if not exists sending_at timestamptz;
