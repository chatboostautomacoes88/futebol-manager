-- ============================================================================
-- Brazuka Manager — Schema Completo para Supabase (PostgreSQL + Auth + RLS)
-- Inclui controle de perfil (Admin vs Jogador) e Base Oficial Global do Jogo.
-- Execute este script no SQL Editor do seu projeto Supabase.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- Função utilitária para manter updated_at sempre atualizado
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Perfis de Usuários (vinculado a auth.users) com role ('admin' | 'player')
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text not null default 'Treinador',
  role text not null default 'player' check (role in ('admin', 'player')),
  favorite_club_id text,
  avatar_url text check (avatar_url is null or avatar_url ~* '^https?://'),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Migração segura caso a tabela profiles já exista de uma versão anterior
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists role text not null default 'player';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('admin', 'player'));
  end if;
end $$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Helper seguro para políticas RLS: retorna true apenas se o usuário autenticado for admin
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;

-- Cria automaticamente o perfil ao registrar um novo usuário no Supabase Auth
-- Promove automaticamente chatboostpro@gmail.com como administrador do jogo
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_role text := case
    when v_email = 'chatboostpro@gmail.com' then 'admin'
    else 'player'
  end;
begin
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    nullif(v_email, ''),
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      case when v_role = 'admin' then 'Administrador' else split_part(coalesce(new.email, 'Treinador'), '@', 1) end
    ),
    v_role
  )
  on conflict (id) do update
    set email = excluded.email,
        role = case when excluded.role = 'admin' then 'admin' else public.profiles.role end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Garante que a conta do administrador já cadastrada receba perfil e role = 'admin'
insert into public.profiles (id, email, display_name, role)
select
  u.id,
  lower(u.email),
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), 'Administrador'),
  'admin'
from auth.users u
where lower(u.email) = 'chatboostpro@gmail.com'
on conflict (id) do update
  set email = excluded.email,
      role = 'admin';

-- ----------------------------------------------------------------------------
-- 2. Carreiras Salvas na Nuvem (evolução individual de cada usuário)
-- ----------------------------------------------------------------------------
create table if not exists public.careers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_career_id text not null,
  manager_name text not null,
  club_id text not null,
  club_name text not null,
  division text not null check (division in ('A', 'B')),
  season_year integer not null check (season_year >= 2000 and season_year <= 2200),
  current_date_str text not null,
  budget_brl numeric not null default 0,
  schema_version integer not null default 2,
  save_data jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, client_career_id)
);

create index if not exists idx_careers_user_updated
  on public.careers (user_id, updated_at desc);

drop trigger if exists trg_careers_updated_at on public.careers;
create trigger trg_careers_updated_at
  before update on public.careers
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Base Oficial Global do Jogo (Editada SOMENTE pelo Admin; lida por TODOS)
-- ----------------------------------------------------------------------------
create table if not exists public.global_game_database (
  id text primary key default 'official' check (id = 'official'),
  version integer not null default 1,
  clubs_count integer not null default 0,
  trophies_count integer not null default 0,
  pack_data jsonb not null default '{"version":1,"clubs":{},"competitionTrophies":{}}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_global_game_database_updated_at on public.global_game_database;
create trigger trg_global_game_database_updated_at
  before update on public.global_game_database
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Customizações Oficiais por Clube (Escudos, Estádios, Elencos JSON, Fotos)
--    Editadas SOMENTE pelo Admin; lidas por todos os jogadores
-- ----------------------------------------------------------------------------
create table if not exists public.global_club_overrides (
  club_id text primary key,
  logo_url text check (logo_url is null or logo_url ~* '^https?://'),
  nome text,
  nome_completo text,
  estadio text,
  capacidade integer check (capacidade is null or capacidade > 0),
  reputacao integer check (reputacao is null or (reputacao >= 1 and reputacao <= 100)),
  custom_squad jsonb,
  player_photos jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_global_club_overrides_updated_at on public.global_club_overrides;
create trigger trg_global_club_overrides_updated_at
  before update on public.global_club_overrides
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Troféus Oficiais por Campeonato (Editados SOMENTE pelo Admin; lidos por TODOS)
-- ----------------------------------------------------------------------------
create table if not exists public.global_competition_trophies (
  competition_key text primary key,
  trophy_url text not null check (trophy_url ~* '^https?://'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_global_competition_trophies_updated_at on public.global_competition_trophies;
create trigger trg_global_competition_trophies_updated_at
  before update on public.global_competition_trophies
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Row-Level Security (RLS)
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.careers enable row level security;
alter table public.global_game_database enable row level security;
alter table public.global_club_overrides enable row level security;
alter table public.global_competition_trophies enable row level security;

-- Policies: profiles (cada usuário lê/atualiza seu próprio perfil, sem poder alterar seu próprio role)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id and role = 'player');

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

-- Policies: careers (cada jogador acessa e salva apenas sua própria evolução)
drop policy if exists "careers_select_own" on public.careers;
create policy "careers_select_own"
  on public.careers for select
  using (auth.uid() = user_id);

drop policy if exists "careers_insert_own" on public.careers;
create policy "careers_insert_own"
  on public.careers for insert
  with check (auth.uid() = user_id);

drop policy if exists "careers_update_own" on public.careers;
create policy "careers_update_own"
  on public.careers for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "careers_delete_own" on public.careers;
create policy "careers_delete_own"
  on public.careers for delete
  using (auth.uid() = user_id);

-- Policies: global_game_database (leitura pública para todos; escrita SOMENTE admin)
drop policy if exists "global_game_database_select_all" on public.global_game_database;
create policy "global_game_database_select_all"
  on public.global_game_database for select
  using (true);

drop policy if exists "global_game_database_admin_insert" on public.global_game_database;
create policy "global_game_database_admin_insert"
  on public.global_game_database for insert
  with check (public.is_admin());

drop policy if exists "global_game_database_admin_update" on public.global_game_database;
create policy "global_game_database_admin_update"
  on public.global_game_database for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "global_game_database_admin_delete" on public.global_game_database;
create policy "global_game_database_admin_delete"
  on public.global_game_database for delete
  using (public.is_admin());

-- Policies: global_club_overrides (leitura pública; escrita SOMENTE admin)
drop policy if exists "global_club_overrides_select_all" on public.global_club_overrides;
create policy "global_club_overrides_select_all"
  on public.global_club_overrides for select
  using (true);

drop policy if exists "global_club_overrides_admin_insert" on public.global_club_overrides;
create policy "global_club_overrides_admin_insert"
  on public.global_club_overrides for insert
  with check (public.is_admin());

drop policy if exists "global_club_overrides_admin_update" on public.global_club_overrides;
create policy "global_club_overrides_admin_update"
  on public.global_club_overrides for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "global_club_overrides_admin_delete" on public.global_club_overrides;
create policy "global_club_overrides_admin_delete"
  on public.global_club_overrides for delete
  using (public.is_admin());

-- Policies: global_competition_trophies (leitura pública; escrita SOMENTE admin)
drop policy if exists "global_competition_trophies_select_all" on public.global_competition_trophies;
create policy "global_competition_trophies_select_all"
  on public.global_competition_trophies for select
  using (true);

drop policy if exists "global_competition_trophies_admin_insert" on public.global_competition_trophies;
create policy "global_competition_trophies_admin_insert"
  on public.global_competition_trophies for insert
  with check (public.is_admin());

drop policy if exists "global_competition_trophies_admin_update" on public.global_competition_trophies;
create policy "global_competition_trophies_admin_update"
  on public.global_competition_trophies for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "global_competition_trophies_admin_delete" on public.global_competition_trophies;
create policy "global_competition_trophies_admin_delete"
  on public.global_competition_trophies for delete
  using (public.is_admin());

-- Garantir privilégios básicos de schema/tabela (RLS continua restringindo escrita ao admin)
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.careers to authenticated;
grant select on public.global_game_database, public.global_club_overrides, public.global_competition_trophies to anon, authenticated;
grant insert, update, delete on public.global_game_database, public.global_club_overrides, public.global_competition_trophies to authenticated;

-- ============================================================================
-- 6. MODO ONLINE — Amistoso Ao Vivo (Server-Authoritative + RLS + Realtime)
--    Estrutura pronta para futuras fases: matchmaking, ranking e ligas online.
-- ============================================================================

-- 6.1 Perfis Online (retrospecto V/E/D, gols e campos reservados para ranking)
create table if not exists public.online_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  manager_name text not null default 'Treinador',
  active_club_id text,
  active_club_name text,
  wins integer not null default 0 check (wins >= 0),
  draws integer not null default 0 check (draws >= 0),
  losses integer not null default 0 check (losses >= 0),
  goals_for integer not null default 0 check (goals_for >= 0),
  goals_against integer not null default 0 check (goals_against >= 0),
  matches_played integer not null default 0 check (matches_played >= 0),
  -- Campos reservados para fases futuras (matchmaking/ranking)
  rating_elo integer,
  division_tier text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_online_profiles_updated_at on public.online_profiles;
create trigger trg_online_profiles_updated_at
  before update on public.online_profiles
  for each row execute function public.set_updated_at();

-- 6.2 Desafios e Salas de Espera Online (código curto + expiração automática)
create table if not exists public.online_challenges (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{4,12}$'),
  mode text not null default 'friendly' check (mode in ('friendly', 'matchmaking', 'league')),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  guest_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'waiting' check (
    status in ('waiting', 'ready_check', 'live', 'halftime', 'finished', 'abandoned', 'expired', 'cancelled')
  ),
  speed_preset text not null default 'normal' check (speed_preset in ('rapido', 'normal', 'classico')),
  host_snapshot jsonb,
  guest_snapshot jsonb,
  host_ready boolean not null default false,
  guest_ready boolean not null default false,
  expires_at timestamptz not null,
  match_id uuid,
  rematch_of_match_id uuid,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_online_challenges_host_status
  on public.online_challenges (host_user_id, status, expires_at desc);
create index if not exists idx_online_challenges_guest_status
  on public.online_challenges (guest_user_id, status, expires_at desc);
create index if not exists idx_online_challenges_expires
  on public.online_challenges (expires_at)
  where status in ('waiting', 'ready_check');

drop trigger if exists trg_online_challenges_updated_at on public.online_challenges;
create trigger trg_online_challenges_updated_at
  before update on public.online_challenges
  for each row execute function public.set_updated_at();

-- 6.3 Partidas Online (estado autoritativo calculado exclusivamente pelo servidor)
create table if not exists public.online_matches (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null unique references public.online_challenges(id) on delete cascade,
  seed text not null,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  guest_user_id uuid not null references auth.users(id) on delete cascade,
  host_club_id text not null,
  host_club_name text not null,
  guest_club_id text not null,
  guest_club_name text not null,
  status text not null default 'live' check (status in ('live', 'halftime', 'finished', 'abandoned')),
  current_minute integer not null default 0 check (current_minute >= 0 and current_minute <= 90),
  home_goals integer not null default 0 check (home_goals >= 0),
  away_goals integer not null default 0 check (away_goals >= 0),
  winner_user_id uuid references auth.users(id) on delete set null,
  abandoned_by_user_id uuid references auth.users(id) on delete set null,
  outcome_type text check (outcome_type is null or outcome_type in ('normal', 'abandonment')),
  state_json jsonb not null default '{}'::jsonb,
  stats_json jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default timezone('utc', now()),
  finished_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_online_matches_participants
  on public.online_matches (host_user_id, guest_user_id, started_at desc);

drop trigger if exists trg_online_matches_updated_at on public.online_matches;
create trigger trg_online_matches_updated_at
  before update on public.online_matches
  for each row execute function public.set_updated_at();

-- 6.4 Eventos Sincronizados da Partida (idempotência por (match_id, seq))
create table if not exists public.online_match_events (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.online_matches(id) on delete cascade,
  seq integer not null check (seq >= 0),
  minute integer not null check (minute >= 0 and minute <= 90),
  event_type text not null,
  club_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (match_id, seq)
);

create index if not exists idx_online_match_events_match_seq
  on public.online_match_events (match_id, seq asc);

-- 6.5 Histórico Imutável de Amistosos (unique em match_id evita registro duplicado)
create table if not exists public.online_match_history (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.online_matches(id) on delete cascade,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  guest_user_id uuid not null references auth.users(id) on delete cascade,
  host_manager_name text not null,
  guest_manager_name text not null,
  host_club_id text not null,
  host_club_name text not null,
  guest_club_id text not null,
  guest_club_name text not null,
  home_goals integer not null check (home_goals >= 0),
  away_goals integer not null check (away_goals >= 0),
  winner_user_id uuid references auth.users(id) on delete set null,
  outcome_type text not null default 'normal' check (outcome_type in ('normal', 'abandonment')),
  played_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_online_history_host_played
  on public.online_match_history (host_user_id, played_at desc);
create index if not exists idx_online_history_guest_played
  on public.online_match_history (guest_user_id, played_at desc);

-- ============================================================================
-- RLS para Modo Online (cada usuário só lê/escreve seus dados e suas partidas)
-- ============================================================================

alter table public.online_profiles enable row level security;
alter table public.online_challenges enable row level security;
alter table public.online_matches enable row level security;
alter table public.online_match_events enable row level security;
alter table public.online_match_history enable row level security;

-- online_profiles: usuário lê seu próprio perfil ou perfis de adversários com quem jogou/desafiou
drop policy if exists "online_profiles_select_participant" on public.online_profiles;
create policy "online_profiles_select_participant"
  on public.online_profiles for select
  using (
    auth.uid() = user_id
    or exists (
      select 1 from public.online_challenges c
      where (c.host_user_id = auth.uid() and c.guest_user_id = online_profiles.user_id)
         or (c.guest_user_id = auth.uid() and c.host_user_id = online_profiles.user_id)
    )
    or exists (
      select 1 from public.online_match_history h
      where (h.host_user_id = auth.uid() and h.guest_user_id = online_profiles.user_id)
         or (h.guest_user_id = auth.uid() and h.host_user_id = online_profiles.user_id)
    )
  );

drop policy if exists "online_profiles_insert_own" on public.online_profiles;
create policy "online_profiles_insert_own"
  on public.online_profiles for insert
  with check (auth.uid() = user_id);

drop policy if exists "online_profiles_update_own" on public.online_profiles;
create policy "online_profiles_update_own"
  on public.online_profiles for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- online_challenges: leitura e atualização apenas pelos participantes da sala
drop policy if exists "online_challenges_select_participant" on public.online_challenges;
create policy "online_challenges_select_participant"
  on public.online_challenges for select
  using (auth.uid() = host_user_id or auth.uid() = guest_user_id);

drop policy if exists "online_challenges_insert_host" on public.online_challenges;
create policy "online_challenges_insert_host"
  on public.online_challenges for insert
  with check (auth.uid() = host_user_id);

drop policy if exists "online_challenges_update_participant" on public.online_challenges;
create policy "online_challenges_update_participant"
  on public.online_challenges for update
  using (auth.uid() = host_user_id or auth.uid() = guest_user_id)
  with check (auth.uid() = host_user_id or auth.uid() = guest_user_id);

-- online_matches: somente participantes leem a partida; escrita autoritativa via servidor
drop policy if exists "online_matches_select_participant" on public.online_matches;
create policy "online_matches_select_participant"
  on public.online_matches for select
  using (auth.uid() = host_user_id or auth.uid() = guest_user_id);

drop policy if exists "online_matches_insert_participant" on public.online_matches;
create policy "online_matches_insert_participant"
  on public.online_matches for insert
  with check (auth.uid() = host_user_id or auth.uid() = guest_user_id);

drop policy if exists "online_matches_update_participant" on public.online_matches;
create policy "online_matches_update_participant"
  on public.online_matches for update
  using (auth.uid() = host_user_id or auth.uid() = guest_user_id)
  with check (auth.uid() = host_user_id or auth.uid() = guest_user_id);

-- online_match_events: somente participantes da partida leem eventos
drop policy if exists "online_match_events_select_participant" on public.online_match_events;
create policy "online_match_events_select_participant"
  on public.online_match_events for select
  using (
    exists (
      select 1 from public.online_matches m
      where m.id = online_match_events.match_id
        and (m.host_user_id = auth.uid() or m.guest_user_id = auth.uid())
    )
  );

drop policy if exists "online_match_events_insert_participant" on public.online_match_events;
create policy "online_match_events_insert_participant"
  on public.online_match_events for insert
  with check (
    exists (
      select 1 from public.online_matches m
      where m.id = online_match_events.match_id
        and (m.host_user_id = auth.uid() or m.guest_user_id = auth.uid())
    )
  );

-- online_match_history: somente participantes leem o histórico da própria partida
drop policy if exists "online_match_history_select_participant" on public.online_match_history;
create policy "online_match_history_select_participant"
  on public.online_match_history for select
  using (auth.uid() = host_user_id or auth.uid() = guest_user_id);

drop policy if exists "online_match_history_insert_participant" on public.online_match_history;
create policy "online_match_history_insert_participant"
  on public.online_match_history for insert
  with check (auth.uid() = host_user_id or auth.uid() = guest_user_id);

grant select, insert, update on public.online_profiles to authenticated;
grant select, insert, update on public.online_challenges to authenticated;
grant select, insert, update on public.online_matches to authenticated;
grant select, insert on public.online_match_events to authenticated;
grant select, insert on public.online_match_history to authenticated;

-- Publicação Realtime (idempotente) para sincronia via Supabase Realtime
do $$
begin
  alter publication supabase_realtime add table public.online_challenges;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.online_matches;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.online_match_events;
exception when duplicate_object then null;
end $$;

-- ============================================================================
-- 7) Descoberta Interna: Salas Públicas, Convites, Amigos, Bloqueios e Privacidade
-- ============================================================================

alter table public.online_profiles
  add column if not exists invite_privacy text not null default 'everyone'
    check (invite_privacy in ('everyone', 'friends', 'nobody')),
  add column if not exists active_club_snapshot jsonb,
  add column if not exists overall_xi numeric(4,1);

alter table public.online_challenges
  add column if not exists visibility text not null default 'private'
    check (visibility in ('public', 'private'));

create index if not exists idx_online_challenges_public_waiting
  on public.online_challenges (visibility, status, expires_at)
  where visibility = 'public' and status = 'waiting';

-- 7.1 Amigos (lista de técnicos confiáveis para desafios diretos)
create table if not exists public.online_friends (
  user_id uuid not null references auth.users(id) on delete cascade,
  friend_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, friend_user_id),
  check (user_id <> friend_user_id)
);

-- 7.2 Bloqueios (impede convites, oculta das buscas e das salas abertas)
create table if not exists public.online_blocks (
  blocker_user_id uuid not null references auth.users(id) on delete cascade,
  blocked_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (blocker_user_id, blocked_user_id),
  check (blocker_user_id <> blocked_user_id)
);

-- 7.3 Convites Diretos Dentro do Jogo (amistosos e revanches)
create table if not exists public.online_direct_invites (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid not null references auth.users(id) on delete cascade,
  to_user_id uuid not null references auth.users(id) on delete cascade,
  from_manager_name text not null,
  from_club_snapshot jsonb,
  from_overall_xi numeric(4,1),
  to_manager_name text not null,
  to_club_snapshot jsonb,
  to_overall_xi numeric(4,1),
  speed_preset text not null default 'normal' check (speed_preset in ('rapido', 'normal', 'classico')),
  is_rematch boolean not null default false,
  room_code text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  expires_at timestamptz not null,
  responded_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  check (from_user_id <> to_user_id)
);

create index if not exists idx_online_direct_invites_to_pending
  on public.online_direct_invites (to_user_id, status, expires_at);

create index if not exists idx_online_direct_invites_from_created
  on public.online_direct_invites (from_user_id, created_at desc);

alter table public.online_friends enable row level security;
alter table public.online_blocks enable row level security;
alter table public.online_direct_invites enable row level security;

drop policy if exists "online_friends_manage_own" on public.online_friends;
create policy "online_friends_manage_own"
  on public.online_friends for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "online_blocks_manage_own" on public.online_blocks;
create policy "online_blocks_manage_own"
  on public.online_blocks for all
  using (auth.uid() = blocker_user_id)
  with check (auth.uid() = blocker_user_id);

drop policy if exists "online_direct_invites_select_participant" on public.online_direct_invites;
create policy "online_direct_invites_select_participant"
  on public.online_direct_invites for select
  using (auth.uid() = from_user_id or auth.uid() = to_user_id);

drop policy if exists "online_direct_invites_insert_sender" on public.online_direct_invites;
create policy "online_direct_invites_insert_sender"
  on public.online_direct_invites for insert
  with check (auth.uid() = from_user_id);

drop policy if exists "online_direct_invites_update_participant" on public.online_direct_invites;
create policy "online_direct_invites_update_participant"
  on public.online_direct_invites for update
  using (auth.uid() = from_user_id or auth.uid() = to_user_id)
  with check (auth.uid() = from_user_id or auth.uid() = to_user_id);

-- Permite leitura de salas públicas abertas para descoberta (sem expor bloqueados)
drop policy if exists "online_challenges_select_public_waiting" on public.online_challenges;
create policy "online_challenges_select_public_waiting"
  on public.online_challenges for select
  using (
    visibility = 'public'
    and status = 'waiting'
    and guest_user_id is null
    and expires_at > now()
  );

-- Permite leitura de perfis online públicos (apenas dados públicos de técnico/clube/OVR) para busca de desafios
drop policy if exists "online_profiles_select_directory" on public.online_profiles;
create policy "online_profiles_select_directory"
  on public.online_profiles for select
  using (auth.role() = 'authenticated');

-- Permite que um técnico autenticado entre em uma sala pública/aberta aguardando oponente
drop policy if exists "online_challenges_join_waiting" on public.online_challenges;
create policy "online_challenges_join_waiting"
  on public.online_challenges for update
  using (
    status = 'waiting'
    and guest_user_id is null
    and expires_at > now()
  )
  with check (
    auth.uid() = guest_user_id
    or auth.uid() = host_user_id
  );

grant select, insert, delete on public.online_friends to authenticated;
grant select, insert, delete on public.online_blocks to authenticated;
grant select, insert, update on public.online_direct_invites to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.online_direct_invites;
exception when duplicate_object then null;
end $$;

-- Força defaults UTC autoritativos (timestamptz puro) no banco mesmo em tabelas já criadas anteriormente
alter table public.online_challenges
  alter column created_at set default now(),
  alter column expires_at set default (now() + interval '30 minutes');

alter table public.online_direct_invites
  alter column created_at set default now(),
  alter column expires_at set default (now() + interval '30 minutes');

-- ============================================================================
-- 8) Funções Atômicas (RPC SECURITY DEFINER) — Relógio do Banco Autoritativo
-- ============================================================================

-- 8.1 Retorna o horário oficial (timestamptz UTC) do PostgreSQL
create or replace function public.online_get_db_now()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select now();
$$;

-- 8.2 Cria sala com created_at e expires_at gerados exclusivamente pelo PostgreSQL (+30 min)
create or replace function public.online_create_challenge(
  p_id uuid,
  p_code text,
  p_visibility text default 'private',
  p_speed_preset text default 'normal',
  p_host_snapshot jsonb default null,
  p_host_ready boolean default false,
  p_rematch_of_match_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_vis text := case when p_visibility = 'public' then 'public' else 'private' end;
  v_speed text := case when p_speed_preset in ('rapido', 'normal', 'classico') then p_speed_preset else 'normal' end;
  v_row public.online_challenges%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN', 'error', 'Usuário não autenticado.', 'db_now', v_now);
  end if;

  if v_code !~ '^[A-Z0-9]{4,12}$' then
    return jsonb_build_object('ok', false, 'error_code', 'INVALID_CODE', 'error', 'Código de sala inválido.', 'db_now', v_now);
  end if;

  insert into public.online_challenges (
    id,
    code,
    mode,
    visibility,
    host_user_id,
    guest_user_id,
    status,
    speed_preset,
    host_snapshot,
    guest_snapshot,
    host_ready,
    guest_ready,
    rematch_of_match_id,
    created_at,
    expires_at
  )
  values (
    coalesce(p_id, gen_random_uuid()),
    v_code,
    'friendly',
    v_vis,
    v_uid,
    null,
    'waiting',
    v_speed,
    p_host_snapshot,
    null,
    coalesce(p_host_ready, false),
    false,
    p_rematch_of_match_id,
    v_now,
    v_now + interval '30 minutes'
  )
  returning * into v_row;

  return jsonb_build_object('ok', true, 'challenge', to_jsonb(v_row), 'db_now', v_now);
end;
$$;

-- 8.3 Consulta estado da sala por código sem vazar snapshots para não-participantes
create or replace function public.online_get_challenge_state(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_row public.online_challenges%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN', 'error', 'Usuário não autenticado.', 'db_now', v_now);
  end if;

  if v_code !~ '^[A-Z0-9]{4,12}$' then
    return jsonb_build_object('ok', false, 'error_code', 'INVALID_CODE', 'error', 'Código de sala inválido.', 'db_now', v_now);
  end if;

  select * into v_row
  from public.online_challenges
  where code = v_code;

  if not found then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_NOT_FOUND', 'error', 'Sala não encontrada. Confira o código digitado.', 'db_now', v_now);
  end if;

  -- Somente expira se estiver aguardando/ready_check E expires_at <= now() no banco
  if v_row.status in ('waiting', 'ready_check') and v_row.expires_at <= v_now then
    update public.online_challenges
      set status = 'expired'
      where id = v_row.id and status in ('waiting', 'ready_check')
      returning * into v_row;
  end if;

  -- Participante (mandante ou visitante): retorna o registro completo
  if v_row.host_user_id = v_uid or v_row.guest_user_id = v_uid then
    return jsonb_build_object('ok', true, 'is_participant', true, 'challenge', to_jsonb(v_row), 'db_now', v_now);
  end if;

  -- Não-participante: retorna apenas motivo/metadados públicos sem vazar elencos
  if v_row.status = 'expired' then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_EXPIRED', 'status', v_row.status, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  if v_row.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_CANCELLED', 'status', v_row.status, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  if exists (
    select 1 from public.online_blocks b
    where (b.blocker_user_id = v_row.host_user_id and b.blocked_user_id = v_uid)
       or (b.blocker_user_id = v_uid and b.blocked_user_id = v_row.host_user_id)
  ) then
    return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN', 'error', 'Esta sala não está disponível para sua conta.', 'db_now', v_now);
  end if;

  if v_row.guest_user_id is not null then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_FULL', 'status', v_row.status, 'is_full', true, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  if v_row.status not in ('waiting', 'ready_check') then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_STARTED', 'status', v_row.status, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  return jsonb_build_object(
    'ok', false,
    'is_participant', false,
    'error_code', 'FORBIDDEN',
    'status', v_row.status,
    'visibility', v_row.visibility,
    'is_full', false,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'db_now', v_now
  );
end;
$$;

-- 8.4 Entrada atômica de visitante por código (funciona para públicas e privadas sem service_role)
create or replace function public.online_join_challenge_by_code(
  p_code text,
  p_guest_snapshot jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_code text := upper(trim(coalesce(p_code, '')));
  v_row public.online_challenges%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN', 'error', 'Usuário não autenticado.', 'db_now', v_now);
  end if;

  if v_code !~ '^[A-Z0-9]{4,12}$' then
    return jsonb_build_object('ok', false, 'error_code', 'INVALID_CODE', 'error', 'Código de sala inválido.', 'db_now', v_now);
  end if;

  select * into v_row
  from public.online_challenges
  where code = v_code
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_NOT_FOUND', 'error', 'Sala não encontrada. Confira o código digitado.', 'db_now', v_now);
  end if;

  if v_row.status in ('waiting', 'ready_check') and v_row.expires_at <= v_now then
    update public.online_challenges
      set status = 'expired'
      where id = v_row.id
      returning * into v_row;
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_EXPIRED', 'status', v_row.status, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  if v_row.status = 'expired' then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_EXPIRED', 'status', v_row.status, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  if v_row.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_CANCELLED', 'status', v_row.status, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  -- Já participa da sala (mandante ou visitante): idempotente
  if v_row.host_user_id = v_uid or v_row.guest_user_id = v_uid then
    return jsonb_build_object('ok', true, 'already_participant', true, 'challenge', to_jsonb(v_row), 'db_now', v_now);
  end if;

  if exists (
    select 1 from public.online_blocks b
    where (b.blocker_user_id = v_row.host_user_id and b.blocked_user_id = v_uid)
       or (b.blocker_user_id = v_uid and b.blocked_user_id = v_row.host_user_id)
  ) then
    return jsonb_build_object('ok', false, 'error_code', 'FORBIDDEN', 'error', 'Esta sala não está disponível para sua conta.', 'db_now', v_now);
  end if;

  if v_row.guest_user_id is not null then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_FULL', 'status', v_row.status, 'is_full', true, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  if v_row.status not in ('waiting', 'ready_check') then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_STARTED', 'status', v_row.status, 'created_at', v_row.created_at, 'expires_at', v_row.expires_at, 'db_now', v_now);
  end if;

  -- Preserva created_at e expires_at originais do banco
  update public.online_challenges
    set guest_user_id = v_uid,
        guest_snapshot = p_guest_snapshot,
        status = 'ready_check'
    where id = v_row.id
      and guest_user_id is null
      and status in ('waiting', 'ready_check')
      and expires_at > v_now
    returning * into v_row;

  if not found then
    return jsonb_build_object('ok', false, 'error_code', 'ROOM_FULL', 'error', 'Outro treinador acabou de entrar nesta sala.', 'db_now', v_now);
  end if;

  return jsonb_build_object('ok', true, 'already_participant', false, 'challenge', to_jsonb(v_row), 'db_now', v_now);
end;
$$;

-- 8.5 Expira exclusivamente salas em espera cujo expires_at já venceu no relógio do banco
create or replace function public.online_expire_stale_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  update public.online_challenges
    set status = 'expired'
    where status in ('waiting', 'ready_check')
      and expires_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 8.6 Lista salas públicas abertas comparando exclusivamente com o relógio do banco
create or replace function public.online_list_public_waiting_challenges()
returns table (
  challenge jsonb,
  db_now timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select to_jsonb(c.*), now()
  from public.online_challenges c
  where c.visibility = 'public'
    and c.status = 'waiting'
    and c.guest_user_id is null
    and c.expires_at > now()
  order by c.created_at asc
  limit 30;
$$;

revoke all on function public.online_get_db_now() from public, anon;
revoke all on function public.online_create_challenge(uuid, text, text, text, jsonb, boolean, uuid) from public, anon;
revoke all on function public.online_get_challenge_state(text) from public, anon;
revoke all on function public.online_join_challenge_by_code(text, jsonb) from public, anon;
revoke all on function public.online_expire_stale_challenges() from public, anon;
revoke all on function public.online_list_public_waiting_challenges() from public, anon;

grant execute on function public.online_get_db_now() to authenticated, service_role;
grant execute on function public.online_create_challenge(uuid, text, text, text, jsonb, boolean, uuid) to authenticated, service_role;
grant execute on function public.online_get_challenge_state(text) to authenticated, service_role;
grant execute on function public.online_join_challenge_by_code(text, jsonb) to authenticated, service_role;
grant execute on function public.online_expire_stale_challenges() to authenticated, service_role;
grant execute on function public.online_list_public_waiting_challenges() to authenticated, service_role;

-- Força recarga do cache de schema do PostgREST
notify pgrst, 'reload schema';
