-- Dipakai mulai milestone 5. Hanya backend yang boleh mengakses tabel ini.
create table users (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) between 2 and 20),
  created_at timestamptz not null default now()
);

create table rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  settings jsonb not null,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index rooms_active_code on rooms (code) where closed_at is null;

create table matches (
  id uuid primary key,
  room_id uuid not null references rooms(id) on delete cascade,
  composition jsonb not null,
  winner text check (winner in ('village','werewolf','serial_killer','draw')),
  rounds int not null default 0,
  started_at timestamptz not null,
  ended_at timestamptz
);
create index matches_room on matches (room_id, started_at desc);

create table match_players (
  match_id uuid not null references matches(id) on delete cascade,
  seat_id text not null,
  user_id uuid references users(id) on delete set null,
  display_name text not null,
  is_ai boolean not null,
  assigned_role text not null,
  final_role text not null,
  won boolean,
  removed boolean not null default false,
  afk_strikes int not null default 0,
  primary key (match_id, seat_id)
);
create index match_players_user on match_players (user_id);

create table match_events (
  id bigint generated always as identity primary key,
  match_id uuid not null references matches(id) on delete cascade,
  round int not null,
  phase text not null,
  event jsonb not null,
  created_at timestamptz not null default now()
);
create index match_events_match on match_events (match_id, id);

create table reports (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references matches(id) on delete set null,
  reporter_seat text not null,
  reported_seat text not null,
  reason text not null check (char_length(reason) <= 300),
  chat_excerpt jsonb,
  created_at timestamptz not null default now()
);

-- Supabase: RLS aktif tanpa policy = anon/authenticated tidak bisa membaca apa pun.
alter table users enable row level security;
alter table rooms enable row level security;
alter table matches enable row level security;
alter table match_players enable row level security;
alter table match_events enable row level security;
alter table reports enable row level security;
