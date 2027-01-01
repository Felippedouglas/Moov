-- Moov backend — 0001: base, schema privado e perfis
-- Preparação local. Não aplicar sem revisão. Nenhum segredo neste arquivo:
-- pepper do convite, chave AES e service role vivem fora do banco/cliente.

create extension if not exists pgcrypto;

-- Schema não exposto pela API do Supabase (não incluir em "Exposed schemas").
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Função utilitária de updated_at, usada por triggers das migrações seguintes.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

-- Perfil público mínimo. E-mail fica só no Supabase Auth (auth.users),
-- nunca duplicado aqui nem exposto a amigos.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- @usuário opcional, único sem diferenciar maiúsculas; busca só exata,
  -- feita no servidor. Nunca listar usuários a partir desta tabela.
  username text
    check (username is null or username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null default 'Usuário'
    check (char_length(btrim(display_name)) between 1 and 60),
  avatar_url text
    check (avatar_url is null or (avatar_url ~ '^https://' and char_length(avatar_url) <= 2048)),
  bio text check (bio is null or char_length(bio) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Exclusão de conta: anonimizar e depois apagar via função de conta.
  deleted_at timestamptz
);

create unique index profiles_username_unique
  on public.profiles (lower(username))
  where username is not null;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

comment on table public.profiles is
  'Perfil mínimo do Moov. Sem e-mail. Acesso direto negado por RLS; leitura/escrita só via Edge Functions/RPCs autenticadas.';
comment on column public.profiles.username is
  'Identificador opcional para pedido de amizade por @usuário exato. Nunca usar para listar/buscar usuários.';

-- Cria o perfil junto com a conta. Nome vem dos metadados do cadastro,
-- truncado; nenhum outro dado do cliente é confiado aqui.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 60), ''),
      'Usuário'
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
