-- Moov backend — 0004: rate limits e auditoria
-- Nenhum IP, código de convite, token ou conteúdo de mensagem em texto
-- puro: sujeitos são identificados por HMAC com pepper fora do banco.

create table public.rate_limits (
  id uuid primary key default gen_random_uuid(),
  -- Ex.: 'account', 'ip', 'account_ip'. O sujeito real nunca é gravado.
  subject_type text not null check (subject_type in ('account', 'ip', 'account_ip')),
  subject_hmac bytea not null check (octet_length(subject_hmac) = 32),
  -- Ex.: 'invite_request', 'login', 'password_reset', 'message_send'.
  action text not null check (char_length(action) between 1 and 64),
  window_start timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  -- Bloqueio progressivo em abuso (convite de 4 dígitos exige isso).
  blocked_until timestamptz,
  updated_at timestamptz not null default now(),
  unique (subject_type, subject_hmac, action, window_start)
);

create index rate_limits_blocked_idx
  on public.rate_limits (blocked_until)
  where blocked_until is not null;
create index rate_limits_window_idx on public.rate_limits (window_start);

create trigger rate_limits_set_updated_at
  before update on public.rate_limits
  for each row execute function private.set_updated_at();

comment on table public.rate_limits is
  'Contadores por janela. Convite: limitar a 3-5 códigos distintos/hora por conta e IP (máx. 10), resposta genérica e bloqueio progressivo. Limpeza periódica das janelas antigas no servidor.';

create table public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  -- Ex.: 'invite_rotated', 'friend_request_created', 'user_blocked',
  -- 'account_deleted', 'data_exported'. Nunca conteúdo de mensagem.
  event_type text not null check (char_length(event_type) between 1 and 64),
  target_type text check (target_type is null or char_length(target_type) <= 64),
  target_id uuid,
  -- Somente metadados mínimos e não sensíveis (sem código, token, e-mail
  -- ou texto). Teto de tamanho evita virar depósito de dados.
  metadata jsonb not null default '{}'::jsonb
    check (octet_length(metadata::text) <= 2048),
  ip_hmac bytea check (ip_hmac is null or octet_length(ip_hmac) = 32),
  created_at timestamptz not null default now()
);

create index audit_events_actor_time_idx
  on public.audit_events (actor_id, created_at desc);
create index audit_events_type_time_idx
  on public.audit_events (event_type, created_at desc);

comment on table public.audit_events is
  'Auditoria mínima de segurança. Proibido gravar código de convite, token, senha, e-mail ou conteúdo de mensagem aqui.';
