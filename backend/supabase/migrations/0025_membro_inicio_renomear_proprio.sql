-- 3.304.41: Perfil mostra de quando até quando a pessoa é
-- membro e permite trocar o próprio nome de exibição.
--
-- memberships.created_at já guarda quando a linha de membro
-- nasceu (primeira concessão; estender não muda o início),
-- só não era exposto. moov_membership_state passa a devolver
-- started_at junto do restante.
--
-- Renomear a si mesmo: RPC própria, separada da do admin
-- (moov_admin_rename_user exige admin). Aqui quem chama é a
-- função `social` com o id tirado do token validado — a pessoa
-- só alcança a própria linha, nunca a de outra conta.

drop function if exists public.moov_membership_state(uuid);
create function public.moov_membership_state(
  p_user_id uuid
)
returns table (
  is_admin boolean,
  state text,
  expires_at timestamp with time zone,
  lifetime boolean,
  request_pending boolean,
  request_created_at timestamp with time zone,
  started_at timestamp with time zone
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_is_admin boolean := coalesce(public.moov_is_admin(p_user_id), false);
begin
  return query
  select v_is_admin,
         case
           when v_is_admin then 'admin'
           when m.user_id is null then 'none'
           when m.blocked_at is not null then 'blocked'
           when m.lifetime or m.expires_at > now() then 'active'
           else 'expired'
         end,
         m.expires_at,
         coalesce(m.lifetime, false),
         r.id is not null,
         r.created_at,
         m.created_at
    from (select 1) anchor
    left join public.memberships m on m.user_id = p_user_id
    left join public.membership_requests r
      on r.user_id = p_user_id and r.status = 'pending';
end;
$function$;

revoke all on function public.moov_membership_state(uuid)
  from public, anon, authenticated;
grant execute on function public.moov_membership_state(uuid)
  to service_role;

create or replace function public.moov_rename_self(
  p_user_id uuid,
  p_display_name text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if nullif(btrim(p_display_name), '') is null
     or char_length(btrim(p_display_name)) > 60 then
    return false;
  end if;
  update public.profiles
     set display_name = btrim(p_display_name),
         updated_at = now()
   where id = p_user_id and deleted_at is null;
  return found;
end;
$function$;

revoke all on function public.moov_rename_self(uuid, text)
  from public, anon, authenticated;
grant execute on function public.moov_rename_self(uuid, text)
  to service_role;
