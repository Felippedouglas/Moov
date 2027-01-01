-- 0021: duração do membro definida no código de cadastro,
-- incluindo assinatura vitalícia.
--
-- No modal de criar código, o admin escolhe quanto tempo o
-- membro vale para quem criar conta com aquele código:
-- 30 dias, 90 dias, 6 meses (padrão), 1 ano ou vitalícia.
-- A duração fica guardada no código (member_duration) e é
-- aplicada na concessão inicial do cadastro. Códigos antigos,
-- sem duração registrada (nulo), valem 6 meses, como antes.
--
-- Vitalícia: memberships.lifetime = true e expires_at nulo.
-- Membro vitalício nunca vence; bloquear mantém o vitalício
-- (desbloquear volta a vitalício, não vira prazo), estender
-- não converte para prazo e remover membro apaga o vitalício.
--
-- Segurança: lista fechada de durações validada aqui e na
-- função Edge; RLS continua ligado e sem políticas nas duas
-- tabelas; RPCs só service_role (exceção antiga e consciente:
-- moov_has_active_membership também para authenticated, porque
-- é chamada nas policies RLS — ver 0017).
--
-- Ordem segura: migração primeiro, função depois. A função
-- antiga continua funcionando (assinaturas antigas mantidas);
-- a nova tolera a migração ainda não aplicada na criação do
-- código (cai na assinatura antiga, duração padrão).

alter table public.memberships
  add column if not exists lifetime boolean not null default false;

alter table public.signup_invite_codes
  add column if not exists member_duration text;
alter table public.signup_invite_codes
  drop constraint if exists signup_invite_codes_member_duration_check;
alter table public.signup_invite_codes
  add constraint signup_invite_codes_member_duration_check
  check (member_duration is null or member_duration in
    ('30d', '90d', '6m', '1y', 'lifetime'));

alter table public.memberships enable row level security;
alter table public.signup_invite_codes enable row level security;
revoke all on public.memberships from public, anon, authenticated;
revoke all on public.signup_invite_codes from public, anon, authenticated;

-- Admin OU membro ativo (vitalício conta como ativo).
create or replace function public.moov_has_active_membership(
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    public.moov_is_admin(p_user_id)
    or exists (
      select 1
        from public.memberships m
       where m.user_id = p_user_id
         and m.blocked_at is null
         and (m.lifetime or m.expires_at > now())
    ),
    false
  );
$function$;

revoke all on function public.moov_has_active_membership(uuid)
  from public, anon;
grant execute on function public.moov_has_active_membership(uuid)
  to service_role, authenticated;

-- Estado da membresia, agora com o vitalício. A assinatura de
-- retorno muda (coluna lifetime), por isso o drop antes.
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
  request_created_at timestamp with time zone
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
         r.created_at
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

-- Pedido de acesso: vitalício ativo também não precisa pedir.
create or replace function public.moov_request_membership(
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
  if exists (
    select 1 from public.memberships m
     where m.user_id = p_user_id
       and m.blocked_at is null
       and (m.lifetime or m.expires_at > now())
  ) then
    return 'active';
  end if;
  begin
    insert into public.membership_requests (user_id)
    values (p_user_id);
  exception when unique_violation then
    return 'already_pending';
  end;
  return 'ok';
end;
$function$;

revoke all on function public.moov_request_membership(uuid)
  from public, anon, authenticated;
grant execute on function public.moov_request_membership(uuid)
  to service_role;

-- Admin define a membresia (ver 0017), agora respeitando o
-- vitalício: bloquear mantém; conceder dias a quem é vitalício
-- só desbloqueia e mantém vitalício (não vira prazo);
-- desativar apaga o vitalício e vence agora.
create or replace function public.moov_admin_set_membership(
  p_admin_id uuid,
  p_user_id uuid,
  p_days integer,
  p_blocked boolean
)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_expires_at timestamp with time zone;
  v_blocked_at timestamp with time zone;
  v_lifetime boolean;
  v_base timestamp with time zone;
begin
  if not coalesce(public.moov_is_admin(p_admin_id), false) then
    return 'forbidden';
  end if;
  if coalesce(public.moov_is_admin(p_user_id), false) then
    return 'forbidden';
  end if;
  if not exists (
    select 1 from public.profiles pr
     where pr.id = p_user_id and pr.deleted_at is null
  ) then
    return 'not_found';
  end if;

  if p_blocked is true then
    insert into public.memberships (user_id, blocked_at, updated_at)
    values (p_user_id, now(), now())
    on conflict (user_id) do update
      set blocked_at = now(), updated_at = now();
    return 'ok';
  end if;

  if p_days is null then
    insert into public.memberships
      (user_id, expires_at, blocked_at, lifetime, updated_at)
    values (p_user_id, now(), null, false, now())
    on conflict (user_id) do update
      set expires_at = now(), blocked_at = null,
          lifetime = false, updated_at = now();
    return 'ok';
  end if;

  if p_days < 1 or p_days > 3650 then
    return 'invalid';
  end if;

  select m.expires_at, m.blocked_at, m.lifetime
    into v_expires_at, v_blocked_at, v_lifetime
    from public.memberships m
   where m.user_id = p_user_id;
  if coalesce(v_lifetime, false) then
    -- Vitalício: estender/desbloquear mantém vitalício.
    update public.memberships
       set blocked_at = null, granted_by = p_admin_id,
           updated_at = now()
     where user_id = p_user_id;
    return 'ok';
  end if;
  v_base := case
    when v_blocked_at is null and v_expires_at > now()
      then v_expires_at
    else now()
  end;
  insert into public.memberships
    (user_id, expires_at, blocked_at, granted_by, updated_at)
  values (p_user_id, v_base + make_interval(days => p_days),
          null, p_admin_id, now())
  on conflict (user_id) do update
    set expires_at = excluded.expires_at,
        blocked_at = null,
        granted_by = excluded.granted_by,
        updated_at = now();
  return 'ok';
end;
$function$;

revoke all on function public.moov_admin_set_membership(
  uuid, uuid, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.moov_admin_set_membership(
  uuid, uuid, integer, boolean)
  to service_role;

-- Lista de usuários do painel, agora com o vitalício (ver 0017).
drop function if exists public.moov_admin_list_users(uuid);
create function public.moov_admin_list_users(
  p_admin_id uuid
)
returns table (
  user_id uuid,
  display_name text,
  email text,
  created_at timestamp with time zone,
  is_admin boolean,
  membership_state text,
  expires_at timestamp with time zone,
  lifetime boolean,
  request_id uuid,
  request_created_at timestamp with time zone,
  invite_label text,
  invite_used_at timestamp with time zone,
  invite_code_ciphertext text,
  invite_pepper_version integer
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not coalesce(public.moov_is_admin(p_admin_id), false) then
    return;
  end if;
  return query
  select pr.id,
         pr.display_name,
         u.email::text,
         pr.created_at,
         coalesce(public.moov_is_admin(pr.id), false),
         case
           when coalesce(public.moov_is_admin(pr.id), false)
             then 'admin'
           when m.user_id is null then 'none'
           when m.blocked_at is not null then 'blocked'
           when m.lifetime or m.expires_at > now() then 'active'
           else 'expired'
         end,
         m.expires_at,
         coalesce(m.lifetime, false),
         r.id,
         r.created_at,
         inv.label,
         inv.used_at,
         inv.code_ciphertext,
         inv.pepper_version
    from public.profiles pr
    join auth.users u on u.id = pr.id
    left join public.memberships m on m.user_id = pr.id
    left join public.membership_requests r
      on r.user_id = pr.id and r.status = 'pending'
    left join lateral (
      select c.label, s.used_at, c.code_ciphertext, c.pepper_version
        from public.signup_invite_uses s
        join public.signup_invite_codes c on c.id = s.invite_id
       where s.user_id = pr.id
       order by s.used_at desc
       limit 1
    ) inv on true
   where pr.deleted_at is null
   order by pr.created_at asc
   limit 200;
end;
$function$;

revoke all on function public.moov_admin_list_users(uuid)
  from public, anon, authenticated;
grant execute on function public.moov_admin_list_users(uuid)
  to service_role;

-- Criação de código com a duração do membro. Assinatura nova;
-- as antigas ficam para a transição. Duração fora da lista
-- fechada é recusada aqui também (não só na função Edge).
create or replace function public.moov_admin_create_signup_invite(
  p_admin_id uuid,
  p_code_hmac bytea,
  p_pepper_version integer,
  p_label text,
  p_max_uses integer,
  p_expires_at timestamp with time zone,
  p_code_ciphertext text,
  p_member_duration text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare v_id uuid;
begin
  if not public.moov_is_admin(p_admin_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if coalesce(p_member_duration, '6m') not in
      ('30d', '90d', '6m', '1y', 'lifetime') then
    raise exception 'invalid_member_duration' using errcode = '22023';
  end if;
  update public.signup_invite_codes
     set revoked_at = now()
   where code_hmac = p_code_hmac
     and pepper_version = p_pepper_version
     and revoked_at is null
     and use_count >= max_uses;
  insert into public.signup_invite_codes
    (code_hmac, pepper_version, label, max_uses, expires_at,
     created_by, code_ciphertext, member_duration)
  values (p_code_hmac, p_pepper_version, nullif(btrim(p_label), ''),
          least(greatest(p_max_uses, 1), 100), null, p_admin_id,
          nullif(btrim(p_code_ciphertext), ''),
          coalesce(p_member_duration, '6m'))
  returning id into v_id;
  return v_id;
exception when unique_violation then
  return null;
end;
$function$;

revoke all on function public.moov_admin_create_signup_invite(
  uuid, bytea, integer, text, integer, timestamp with time zone,
  text, text)
  from public, anon, authenticated;
grant execute on function public.moov_admin_create_signup_invite(
  uuid, bytea, integer, text, integer, timestamp with time zone,
  text, text)
  to service_role;

-- Lista de códigos do painel, agora com a duração (ver 0015).
drop function if exists public.moov_admin_list_signup_invites(uuid);
create function public.moov_admin_list_signup_invites(
  p_admin_id uuid
)
returns table (
  id uuid,
  label text,
  max_uses integer,
  use_count integer,
  expires_at timestamp with time zone,
  revoked_at timestamp with time zone,
  created_at timestamp with time zone,
  code_ciphertext text,
  pepper_version integer,
  member_duration text,
  uses jsonb
)
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not public.moov_is_admin(p_admin_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select c.id, c.label, c.max_uses, c.use_count, c.expires_at,
         c.revoked_at, c.created_at, c.code_ciphertext,
         c.pepper_version, c.member_duration,
         coalesce(u.uses, '[]'::jsonb)
    from public.signup_invite_codes c
    left join lateral (
      select jsonb_agg(
               jsonb_build_object(
                 'user_id', s.user_id,
                 'display_name', s.display_name,
                 'email', s.email,
                 'used_at', s.used_at)
               order by s.used_at) as uses
        from public.signup_invite_uses s
       where s.invite_id = c.id
    ) u on true
   order by c.created_at desc
   limit 200;
end;
$function$;

revoke all on function public.moov_admin_list_signup_invites(uuid)
  from public, anon, authenticated;
grant execute on function public.moov_admin_list_signup_invites(uuid)
  to service_role;

-- Concessão inicial lendo a duração do código usado. Código
-- antigo (sem duração) ou código não encontrado: 6 meses,
-- como antes. A assinatura de 1 argumento (0020) continua
-- existindo para a função antiga durante a transição.
create or replace function public.moov_grant_signup_membership(
  p_user_id uuid,
  p_invite_id uuid
)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_duration text;
  v_expires_at timestamp with time zone;
  v_lifetime boolean := false;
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
  select c.member_duration into v_duration
    from public.signup_invite_codes c
   where c.id = p_invite_id;
  v_duration := coalesce(v_duration, '6m');
  if v_duration = 'lifetime' then
    v_lifetime := true;
    v_expires_at := null;
  elsif v_duration = '30d' then
    v_expires_at := now() + interval '30 days';
  elsif v_duration = '90d' then
    v_expires_at := now() + interval '90 days';
  elsif v_duration = '1y' then
    v_expires_at := now() + interval '1 year';
  else
    v_expires_at := now() + interval '6 months';
  end if;
  insert into public.memberships
    (user_id, expires_at, blocked_at, lifetime, granted_by,
     updated_at)
  values (p_user_id, v_expires_at, null, v_lifetime, null, now())
  on conflict (user_id) do nothing;
  if not found then
    return 'exists';
  end if;
  return 'ok';
end;
$function$;

revoke all on function public.moov_grant_signup_membership(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.moov_grant_signup_membership(uuid, uuid)
  to service_role;
