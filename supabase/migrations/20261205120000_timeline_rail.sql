-- Phase 6: the journal. Dates are calendar dates in trips.timezone; times are
-- trip-local text like visited_at, for the same wall-clock reason (Phase 2).

-- Shape plus a real calendar time, the same rule as isValidTripLocal in
-- src/services/visitRecord.ts. Strict: null in, null out, so nullable columns
-- pass (without it, null and false is false and every unvisited row fails).
create function public.is_trip_local_timestamp(value text) returns boolean
language plpgsql immutable strict as $$
begin
  return value ~ '^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$' and value::timestamp is not null;
exception when others then
  return false;
end;
$$;

create table journal_entries (
  id               text primary key default gen_random_uuid()::text,
  trip_id          text not null references trips(id) on delete cascade,
  stop_id          text references stops(id) on delete set null,
  occurred_on      date not null,
  occurred_time    text,
  duration_minutes integer,
  title            text not null,
  note             text,
  place_name       text,
  lat              double precision,
  lng              double precision,
  source           text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint journal_entries_id check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint journal_entries_date check (occurred_on between date '1900-01-01' and date '2999-12-31'),
  constraint journal_entries_time check (occurred_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  constraint journal_entries_duration check (duration_minutes >= 0),
  constraint journal_entries_title check (title ~ '\S'),
  constraint journal_entries_coords check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180)
);

create table journal_media (
  id               text primary key default gen_random_uuid()::text,
  trip_id          text not null references trips(id) on delete cascade,
  taken_on         date not null,
  entry_id         text references journal_entries(id) on delete set null,
  activity_id      text references activities(id) on delete set null,
  waypoint_id      text references scenic_waypoints(id) on delete set null,
  stop_id          text references stops(id) on delete set null,
  kind             text not null check (kind in ('photo', 'video')),
  path             text not null,
  display_path     text not null,
  preview_path     text,
  mime_type        text not null,
  bytes            bigint check (bytes >= 0),
  width            integer check (width > 0),
  height           integer check (height > 0),
  duration_seconds numeric check (duration_seconds >= 0),
  taken_at         text check (public.is_trip_local_timestamp(taken_at)),
  caption          text,
  lat              double precision,
  lng              double precision,
  source           text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint journal_media_id check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint journal_media_date check (taken_on between date '1900-01-01' and date '2999-12-31'),
  constraint journal_media_one_parent check (num_nonnulls(entry_id, activity_id, waypoint_id) <= 1),
  constraint journal_media_preview check ((kind = 'video') = (preview_path is not null)),
  constraint journal_media_coords check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180),
  -- Canonical keys: one folder per media id, so two rows can never share a file.
  -- Exact prefix, then only an extension: no extra path segments.
  constraint journal_media_path check (
    left(path, length(trip_id) + length(id) + 11) = trip_id || '/' || id || '/original.'
    and substr(path, length(trip_id) + length(id) + 12) ~ '^[a-z0-9]{1,8}$'),
  constraint journal_media_display_path check (display_path = trip_id || '/' || id || '/display.jpg'),
  constraint journal_media_preview_path check (preview_path = trip_id || '/' || id || '/preview.mp4')
);

create index journal_entries_trip_id_idx on journal_entries(trip_id);
create index journal_media_trip_id_idx on journal_media(trip_id);

-- A link into another trip fails loudly. Only links that change are checked:
-- during a stop delete the set-null cascades update rows whose other links
-- still name rows deleted in the same statement, and those must pass.
-- A row's trip and a media item's files never change, so the links checked
-- here stay valid and the cached paths are the committed ones.
create function public.journal_check_same_trip() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (new.id is distinct from old.id or new.trip_id is distinct from old.trip_id) then
    raise exception 'id and trip_id are fixed' using errcode = '23514';
  end if;
  -- Nested: PL/pgSQL plans a whole condition, and journal_entries has no kind.
  if tg_op = 'UPDATE' and tg_table_name = 'journal_media' then
    if (new.kind, new.path, new.display_path, new.preview_path)
       is distinct from (old.kind, old.path, old.display_path, old.preview_path) then
      raise exception 'a media item''s kind and files are fixed' using errcode = '23514';
    end if;
  end if;
  if new.stop_id is not null and (tg_op = 'INSERT' or new.stop_id is distinct from old.stop_id)
     and not exists (select 1 from stops where id = new.stop_id and trip_id = new.trip_id) then
    raise exception 'stop % is not in trip %', new.stop_id, new.trip_id using errcode = '23514';
  end if;
  if tg_table_name = 'journal_media' then
    if new.entry_id is not null and (tg_op = 'INSERT' or new.entry_id is distinct from old.entry_id)
       and not exists (select 1 from journal_entries where id = new.entry_id and trip_id = new.trip_id) then
      raise exception 'entry % is not in trip %', new.entry_id, new.trip_id using errcode = '23514';
    end if;
    if new.activity_id is not null and (tg_op = 'INSERT' or new.activity_id is distinct from old.activity_id)
       and not exists (select 1 from activities a join stops s on s.id = a.stop_id where a.id = new.activity_id and s.trip_id = new.trip_id) then
      raise exception 'activity % is not in trip %', new.activity_id, new.trip_id using errcode = '23514';
    end if;
    if new.waypoint_id is not null and (tg_op = 'INSERT' or new.waypoint_id is distinct from old.waypoint_id)
       and not exists (select 1 from scenic_waypoints w join stops s on s.id = w.stop_id where w.id = new.waypoint_id and s.trip_id = new.trip_id) then
      raise exception 'waypoint % is not in trip %', new.waypoint_id, new.trip_id using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger journal_same_trip before insert or update on journal_entries
  for each row execute function public.journal_check_same_trip();
create trigger journal_same_trip before insert or update on journal_media
  for each row execute function public.journal_check_same_trip();

-- The same-trip check holds only if its targets stay in their trip. No client
-- moves a stop or an item across trips, so forbidding it costs nothing.
create function public.forbid_cross_trip_move() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'stops' then
    if new.trip_id is distinct from old.trip_id then
      raise exception 'a stop cannot move to another trip' using errcode = '23514';
    end if;
  elsif new.stop_id is distinct from old.stop_id
     and (select trip_id from stops where id = new.stop_id) is distinct from (select trip_id from stops where id = old.stop_id) then
    raise exception 'an item cannot move to another trip' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger forbid_cross_trip_move before update of trip_id on stops
  for each row execute function public.forbid_cross_trip_move();
create trigger forbid_cross_trip_move before update of stop_id on activities
  for each row execute function public.forbid_cross_trip_move();
create trigger forbid_cross_trip_move before update of stop_id on scenic_waypoints
  for each row execute function public.forbid_cross_trip_move();

create trigger set_updated_at before update on journal_entries
  for each row execute procedure extensions.moddatetime(updated_at);
create trigger set_updated_at before update on journal_media
  for each row execute procedure extensions.moddatetime(updated_at);

alter table journal_entries enable row level security;
alter table journal_media enable row level security;
create policy authenticated_all on journal_entries for all to authenticated using (true) with check (true);
create policy authenticated_all on journal_media for all to authenticated using (true) with check (true);
grant select, insert, update, delete on journal_entries, journal_media to authenticated;
grant all on journal_entries, journal_media to service_role;

-- Hermes writes visit fields over REST now, past the TS validation in visitRecord.ts.
-- Validated (not NOT VALID): a check runs on every row update, so an unvalidated
-- bad row would block unrelated writes like a reorder.
alter table activities
  add constraint activities_visited_at_valid check (public.is_trip_local_timestamp(visited_at)),
  add constraint activities_visit_duration_nonneg check (visit_duration_minutes >= 0);
alter table scenic_waypoints
  add constraint scenic_waypoints_visited_at_valid check (public.is_trip_local_timestamp(visited_at)),
  add constraint scenic_waypoints_visit_duration_nonneg check (visit_duration_minutes >= 0);

-- Private bucket. The per-bucket limit can't exceed the project's global limit,
-- which is raised in the dashboard (Pro plan) before this ships.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('journal', 'journal', false, 5368709120, array['image/*', 'video/*']);

-- No update policy: uploads use x-upsert: false, and nothing rewrites a stored file.
create policy journal_select on storage.objects for select to authenticated using (bucket_id = 'journal');
create policy journal_insert on storage.objects for insert to authenticated with check (bucket_id = 'journal');
create policy journal_delete on storage.objects for delete to authenticated using (bucket_id = 'journal');
