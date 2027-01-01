-- Moov TV: Minha lista sincronizada com a conta.
-- Isolamento por dono de verdade: RLS com auth.uid() = user_id em
-- todas as operações e nenhum acesso para anon/public. A identidade
-- vem do token validado pelo PostgREST, nunca do corpo: gravar com
-- user_id de outra pessoa é recusado pela política de escrita.
create table if not exists public.tv_list_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  media_type text not null check (media_type in ('movie', 'tv')),
  tmdb_id bigint not null check (tmdb_id > 0),
  title text not null check (char_length(title) between 1 and 300),
  poster text check (poster is null or (char_length(poster) <= 300 and poster ~ '^/[A-Za-z0-9._/-]+$')),
  year integer check (year is null or (year between 1800 and 2200)),
  rate numeric(3,1) check (rate is null or (rate > 0 and rate <= 10)),
  position integer not null default 0 check (position >= 0 and position < 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, media_type, tmdb_id)
);

create index if not exists tv_list_items_user_position_idx
  on public.tv_list_items (user_id, position);

alter table public.tv_list_items enable row level security;

revoke all on public.tv_list_items from public, anon;
grant select, insert, update, delete on public.tv_list_items to authenticated;

drop policy if exists tv_list_items_select_own on public.tv_list_items;
create policy tv_list_items_select_own on public.tv_list_items
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists tv_list_items_insert_own on public.tv_list_items;
create policy tv_list_items_insert_own on public.tv_list_items
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists tv_list_items_update_own on public.tv_list_items;
create policy tv_list_items_update_own on public.tv_list_items
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists tv_list_items_delete_own on public.tv_list_items;
create policy tv_list_items_delete_own on public.tv_list_items
  for delete to authenticated
  using (auth.uid() = user_id);
