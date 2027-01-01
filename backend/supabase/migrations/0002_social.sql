-- Moov backend — 0002: convite de 4 dígitos, pedidos, amizades e bloqueios
-- O código de convite NUNCA é gravado em texto puro: só o
-- HMAC-SHA256(código, pepper) calculado no servidor (Edge Function),
-- com o pepper fora do banco. Aceite é sempre manual.

create table public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- HMAC-SHA256 = 32 bytes. Sem o pepper (fora do banco), um vazamento
  -- desta tabela não revela os códigos de 4 dígitos.
  code_hmac bytea not null check (octet_length(code_hmac) = 32),
  pepper_version integer not null default 1 check (pepper_version > 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  check (expires_at > created_at)
);

-- Um código ativo por usuário: gerar outro revoga o anterior
-- (a função do servidor revoga/expira antes de inserir o novo).
create unique index invite_codes_one_active_per_user
  on public.invite_codes (user_id)
  where revoked_at is null;

-- Unicidade global entre códigos ativos: o mesmo HMAC não pode pertencer
-- a duas pessoas ao mesmo tempo. Códigos expirados devem ser revogados
-- pela função do servidor antes de gerar um novo com o mesmo valor.
create unique index invite_codes_active_hmac_unique
  on public.invite_codes (code_hmac)
  where revoked_at is null;

create index invite_codes_expires_at_idx
  on public.invite_codes (expires_at)
  where revoked_at is null;

comment on table public.invite_codes is
  'Convite de 4 dígitos guardado só como HMAC-SHA256 com pepper fora do banco. Resposta ao pedido é sempre genérica; aceite manual obrigatório.';

create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'refused', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null default (now() + interval '30 days'),
  check (requester_id <> addressee_id),
  check (expires_at > created_at)
);

-- No máximo um pedido pendente entre o par, em qualquer direção.
create unique index friend_requests_one_pending_per_pair
  on public.friend_requests (
    least(requester_id, addressee_id),
    greatest(requester_id, addressee_id)
  )
  where status = 'pending';

create index friend_requests_addressee_pending_idx
  on public.friend_requests (addressee_id, created_at desc)
  where status = 'pending';
create index friend_requests_requester_idx
  on public.friend_requests (requester_id, created_at desc);

comment on table public.friend_requests is
  'Pedido de amizade com aceite manual. Nunca criar pedido antes de validar convite/bloqueio/limites no servidor.';

-- Amizade como par ordenado: uma linha por par, sem duplicação invertida.
create table public.friendships (
  user_low uuid not null references public.profiles (id) on delete cascade,
  user_high uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);

create index friendships_user_high_idx on public.friendships (user_high);

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index blocks_blocked_idx on public.blocks (blocked_id);

comment on table public.blocks is
  'Bloqueio impede novos pedidos e DMs mesmo após regenerar o código de convite. A função do servidor valida nos dois sentidos.';
