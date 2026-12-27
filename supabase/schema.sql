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
  new.updated_at = timezone('utc', now());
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

-- Força recarga do cache de schema do PostgREST
notify pgrst, 'reload schema';
