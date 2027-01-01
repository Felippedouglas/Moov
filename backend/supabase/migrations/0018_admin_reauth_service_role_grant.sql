-- Moov 0018: grant que faltou na 0017.
--
-- A tabela admin_reauth (janela de 10 minutos da confirmação de
-- senha do painel) é lida/escrita pela função social via
-- PostgREST com service_role (upsert/select/delete diretos no
-- store). A 0017 criou a tabela com RLS ligado e revoke para
-- public/anon/authenticated, mas sem grant para service_role:
-- service_role ignora RLS, mas continua precisando do privilégio
-- na tabela. Sem ele, admin.reauth gravava a janela com erro de
-- permissão e o painel respondia o erro genérico
-- "Não foi possível concluir a operação", mesmo com a senha certa.
--
-- memberships/membership_requests/signup_invite_uses não precisam:
-- só são acessadas por RPCs security definer. Aqui o grant é só
-- para service_role; anon/authenticated continuam sem nada.
grant select, insert, update, delete
  on table public.admin_reauth
  to service_role;
