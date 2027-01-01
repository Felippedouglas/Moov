-- 0020: conta nova criada com código de cadastro já nasce com
-- membro ativo por 6 meses corridos (interval '6 months' a
-- partir da criação), sem precisar ativar no painel.
--
-- A função Edge `social` chama esta RPC logo depois de criar a
-- conta no cadastro por convite. Se a chamada falhar, a conta
-- não é desfeita: ela cai no fluxo de pedir renovação e o admin
-- ativa pelo painel. Contas já existentes não são alteradas.
-- Admin continua sempre liberado (não ganha linha de membresia).
-- Bloqueio manual, expiração e renovação pelo painel continuam
-- valendo depois, como antes.
--
-- Segurança: RPC security definer com search_path vazio,
-- executável só por service_role (a função Edge). Nenhuma
-- tabela nova; memberships segue com RLS ligado e sem políticas.

create or replace function public.moov_grant_signup_membership(
  p_user_id uuid
)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not exists (
    select 1 from public.profiles pr
     where pr.id = p_user_id and pr.deleted_at is null
  ) then
    return 'not_found';
  end if;
  if coalesce(public.moov_is_admin(p_user_id), false) then
    return 'admin';
  end if;
  -- Só cria a membresia inicial: se já houver linha (não é o
  -- caso de conta recém-criada), não estende nem desbloqueia.
  insert into public.memberships
    (user_id, expires_at, blocked_at, granted_by, updated_at)
  values (p_user_id, now() + interval '6 months', null, null, now())
  on conflict (user_id) do nothing;
  if not found then
    return 'exists';
  end if;
  return 'ok';
end;
$function$;

revoke all on function public.moov_grant_signup_membership(uuid)
  from public, anon, authenticated;
grant execute on function public.moov_grant_signup_membership(uuid)
  to service_role;
