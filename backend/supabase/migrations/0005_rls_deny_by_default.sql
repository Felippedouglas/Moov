-- Moov backend — 0005: RLS deny-by-default
-- NENHUMA policy é criada de propósito: com RLS ativado e sem policies,
-- anon e authenticated não leem nem escrevem nada diretamente.
-- Todo acesso passa por Edge Functions/RPCs autenticadas usando a
-- service role (que ignora RLS e nunca vai para o cliente), validando
-- amizade, bloqueio, participação ativa, papel e autoria a cada operação.
-- Se um dia alguma leitura direta for liberada, criar policy estreita e
-- testada — nunca policy ampla "using (true)".

alter table public.profiles enable row level security;
alter table public.invite_codes enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_pins enable row level security;
alter table public.rate_limits enable row level security;
alter table public.audit_events enable row level security;

-- Defesa em profundidade: além do RLS sem policies, revogar os grants
-- que o Supabase concede por padrão a anon/authenticated.
revoke all on table
  public.profiles,
  public.invite_codes,
  public.friend_requests,
  public.friendships,
  public.blocks,
  public.conversations,
  public.conversation_members,
  public.messages,
  public.message_reactions,
  public.message_pins,
  public.rate_limits,
  public.audit_events
from public, anon, authenticated;

-- Somente o servidor (service role) opera as tabelas.
grant all on table
  public.profiles,
  public.invite_codes,
  public.friend_requests,
  public.friendships,
  public.blocks,
  public.conversations,
  public.conversation_members,
  public.messages,
  public.message_reactions,
  public.message_pins,
  public.rate_limits,
  public.audit_events
to service_role;

grant usage, select on sequence public.audit_events_id_seq to service_role;

-- Tabelas futuras neste schema também nascem fechadas para o cliente.
alter default privileges in schema public
  revoke all on tables from public, anon, authenticated;
alter default privileges in schema public
  revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public
  revoke all on functions from public, anon, authenticated;
