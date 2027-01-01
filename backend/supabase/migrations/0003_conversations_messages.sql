-- Moov backend — 0003: conversas, membros, mensagens criptografadas,
-- reações e pins.
-- Corpo da mensagem (texto, compartilhamento e citação) é criptografado
-- no servidor com AES-256-GCM: ciphertext + nonce aleatório por mensagem
-- + versão da chave (chave fora do banco). Não é E2EE: o servidor
-- descriptografa para entregar aos participantes autorizados.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dm', 'group')),
  -- Título do grupo também criptografado (DM não tem título).
  title_ciphertext bytea check (title_ciphertext is null or octet_length(title_ciphertext) between 1 and 4096),
  title_nonce bytea check (title_nonce is null or octet_length(title_nonce) = 12),
  title_key_version integer check (title_key_version is null or title_key_version > 0),
  -- Par canônico da DM: impede conversa 1:1 duplicada entre amigos.
  dm_low uuid references public.profiles (id) on delete set null,
  dm_high uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz,
  deleted_at timestamptz,
  check (
    (kind = 'dm' and dm_low is not null and dm_high is not null and dm_low < dm_high
      and title_ciphertext is null and title_nonce is null)
    or
    (kind = 'group' and dm_low is null and dm_high is null)
  ),
  check (
    (title_ciphertext is null and title_nonce is null and title_key_version is null)
    or
    (title_ciphertext is not null and title_nonce is not null and title_key_version is not null)
  )
);

create unique index conversations_dm_pair_unique
  on public.conversations (dm_low, dm_high)
  where kind = 'dm';

create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function private.set_updated_at();

create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  -- Quem saiu perdeu acesso: toda leitura exige left_at is null.
  left_at timestamptz,
  -- Estados por usuário (não compartilhados com os outros membros).
  muted_until timestamptz,
  archived_at timestamptz,
  pinned_at timestamptz,
  last_read_message_id uuid, -- FK adicionada após messages existir
  last_read_at timestamptz,
  primary key (conversation_id, user_id)
);

create index conversation_members_user_active_idx
  on public.conversation_members (user_id)
  where left_at is null;

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  -- Remetente derivado da sessão no servidor, nunca enviado pelo cliente.
  -- SET NULL preserva o tombstone quando a conta é excluída.
  sender_id uuid references public.profiles (id) on delete set null,
  -- Idempotência: reenvio do mesmo cliente não duplica a mensagem.
  client_mutation_id uuid not null,
  ciphertext bytea not null check (octet_length(ciphertext) <= 65536),
  nonce bytea not null check (octet_length(nonce) = 12),
  key_version integer not null check (key_version > 0),
  payload_version integer not null default 1 check (payload_version > 0),
  reply_to_id uuid references public.messages (id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  -- Exclusão vira tombstone: conteúdo apagado, linha mantida p/ sincronizar.
  deleted_at timestamptz,
  unique (conversation_id, client_mutation_id),
  check (deleted_at is not null or octet_length(ciphertext) > 0),
  check (deleted_at is null or octet_length(ciphertext) = 0)
);

-- Paginação por cursor (created_at, id) dentro da conversa.
create index messages_conversation_cursor_idx
  on public.messages (conversation_id, created_at desc, id desc);
create index messages_sender_idx on public.messages (sender_id);

alter table public.conversation_members
  add constraint conversation_members_last_read_fk
  foreign key (last_read_message_id) references public.messages (id) on delete set null;

-- Citação só pode apontar para mensagem da mesma conversa.
create or replace function private.check_reply_same_conversation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.reply_to_id is not null and not exists (
    select 1 from public.messages m
    where m.id = new.reply_to_id and m.conversation_id = new.conversation_id
  ) then
    raise exception 'reply_to_id fora da conversa';
  end if;
  return new;
end;
$$;
revoke all on function private.check_reply_same_conversation() from public, anon, authenticated;

create trigger messages_reply_same_conversation
  before insert or update of reply_to_id, conversation_id on public.messages
  for each row execute function private.check_reply_same_conversation();

comment on table public.messages is
  'Mensagem criptografada no servidor (AES-256-GCM, nonce por mensagem, chave fora do banco). Vazamento isolado do banco não revela conteúdo.';

-- Uma reação por usuário por mensagem; trocar a reação atualiza a linha.
create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reaction text not null check (char_length(reaction) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- Pin compartilhado da conversa (fixar a conversa na lista é estado
-- por usuário, em conversation_members.pinned_at).
create table public.message_pins (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  pinned_by uuid references public.profiles (id) on delete set null,
  pinned_at timestamptz not null default now(),
  primary key (conversation_id, message_id)
);

create or replace function private.check_pin_same_conversation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.messages m
    where m.id = new.message_id and m.conversation_id = new.conversation_id
  ) then
    raise exception 'mensagem fixada fora da conversa';
  end if;
  return new;
end;
$$;
revoke all on function private.check_pin_same_conversation() from public, anon, authenticated;

create trigger message_pins_same_conversation
  before insert or update on public.message_pins
  for each row execute function private.check_pin_same_conversation();
