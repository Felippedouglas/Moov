-- Conferência pós-migração (rodar em projeto de teste, não em produção).
-- Esperado: rowsecurity = true nas 12 tabelas e nenhuma policy.

select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'profiles', 'invite_codes', 'friend_requests', 'friendships', 'blocks',
    'conversations', 'conversation_members', 'messages',
    'message_reactions', 'message_pins', 'rate_limits', 'audit_events'
  )
order by tablename;

select schemaname, tablename, policyname
from pg_policies
where schemaname = 'public';
-- Esperado: 0 linhas (deny-by-default).

select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('anon', 'authenticated', 'PUBLIC')
order by table_name, grantee;
-- Esperado: 0 linhas.
