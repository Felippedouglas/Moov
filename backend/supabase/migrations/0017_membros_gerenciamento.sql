-- 0017: membros (acesso por prazo), pedidos de acesso, reautenticação
-- do admin e gerenciamento de usuários/códigos pelo painel.
--
-- Modelo: conta criada por código de cadastro NÃO entra direto.
-- Ela pede acesso (membership_requests) e o admin aprova por um
-- prazo (memberships.expires_at), recusa, bloqueia ou desativa.
-- Admin (app_admins) sempre tem acesso. Membro ativo =
-- blocked_at nulo E expires_at > now(). A trava vale na função
-- Edge `social` (operações social.* de amigos/mensagens) e nas
-- policies de tv_list_items e do realtime (abaixo), que o app
-- acessa direto no banco.
--
-- Reautenticação: o painel administrativo pede a senha de novo e
-- grava em admin_reauth até quando vale (10 minutos, definido na
-- função). As operações admin de dados exigem essa confirmação
-- recente, para o caso de alguém pegar o aparelho desbloqueado.
--
-- Segurança: RLS ligado e sem políticas nas 3 tabelas novas (deny
-- by default), sem grants para anon/authenticated. Só service_role
-- (a função Edge) lê/escreve, e as RPCs de admin conferem
-- moov_is_admin por dentro (o ID vem do token validado na função).
-- Exceção comentada em moov_has_active_membership.
--
-- Ordem segura de ativação: rode esta migração primeiro e só
-- depois publique a função `social` atualizada. A função antiga
-- continua funcionando depois da migração (cadastro, painel de
-- códigos, amigos e mensagens não dependem das tabelas novas).
-- Atenção: as policies de tv_list_items/realtime passam a exigir
-- membresia assim que a migração roda; o admin não é afetado, mas
-- os demais usuários só voltam a sincronizar a lista de TV e a
-- receber realtime depois de aprovados pelo painel novo. Faça a
-- migração e a publicação da função na mesma janela.

-- Membresia por usuário: uma linha por conta. Sem linha = nunca
-- aprovado. expires_at no passado = vencida; blocked_at preenchido
-- = bloqueada (tem prioridade na exibição, mesmo se também venceu).
create table if not exists public.memberships (
  user_id uuid primary key
    references public.profiles (id) on delete cascade,
  expires_at timestamp with time zone,
  blocked_at timestamp with time zone,
  granted_by uuid
    references public.profiles (id) on delete set null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

-- Pedidos de acesso: no máximo 1 pendente por usuário (índice
-- único parcial). Histórico de aprovados/recusados fica guardado.
create table if not exists public.membership_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null
    references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'refused')),
  created_at timestamp with time zone not null default now(),
  decided_at timestamp with time zone,
  decided_by uuid
    references public.profiles (id) on delete set null
);

create unique index if not exists membership_requests_one_pending_idx
  on public.membership_requests (user_id)
  where status = 'pending';

create index if not exists membership_requests_status_created_idx
  on public.membership_requests (status, created_at);

-- Confirmação recente de senha do admin (uma linha por admin).
create table if not exists public.admin_reauth (
  user_id uuid primary key
    references public.profiles (id) on delete cascade,
  verified_until timestamp with time zone not null,
  updated_at timestamp with time zone not null default now()
);

alter table public.memberships enable row level security;
alter table public.membership_requests enable row level security;
alter table public.admin_reauth enable row level security;
revoke all on public.memberships from public, anon, authenticated;
revoke all on public.membership_requests from public, anon, authenticated;
revoke all on public.admin_reauth from public, anon, authenticated;

-- Admin OU membro ativo. Precisa de execute para authenticated
-- porque é chamada dentro das policies RLS de tv_list_items e
-- realtime.messages, avaliadas com o papel do usuário logado.
-- Aceite consciente: qualquer usuário logado pode chamar a função
-- direto e saber o booleano de um ID qualquer (só isso: não vaza
-- prazo, bloqueio nem pedido). Sem isso, a trava no banco não
-- funciona; a alternativa seria expor a tabela memberships, pior.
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
         and m.expires_at > now()
    ),
    false
  );
$function$;

revoke all on function public.moov_has_active_membership(uuid)
  from public, anon;
grant execute on function public.moov_has_active_membership(uuid)
  to service_role, authenticated;

-- Policies existentes ganham "AND membresia ativa" preservando a
-- definição atual de cada uma (nome, comando, papéis e expressão),
-- lida de pg_policies: assim a migração não precisa adivinhar a
-- coluna de dono nem reescrever a regra à mão. Rodar de novo não
-- duplica o AND (pula quem já tem a função na expressão).
do $do$
declare
  p record;
  v_using text;
  v_check text;
begin
  for p in
    select policyname, cmd, roles, qual, with_check
      from pg_policies
     where (schemaname = 'public' and tablename = 'tv_list_items')
        or (schemaname = 'realtime' and tablename = 'messages'
            and policyname = 'moov realtime: canal proprio')
  loop
    if coalesce(p.qual, '') like '%moov_has_active_membership%'
       or coalesce(p.with_check, '') like '%moov_has_active_membership%' then
      continue;
    end if;
    v_using := case when p.qual is not null
      then 'using ((' || p.qual
           || ') and public.moov_has_active_membership(auth.uid()))'
      else '' end;
    v_check := case when p.with_check is not null
      then 'with check ((' || p.with_check
           || ') and public.moov_has_active_membership(auth.uid()))'
      else '' end;
    execute format('drop policy %I on %I.%I',
      p.policyname,
      case when p.policyname = 'moov realtime: canal proprio'
           then 'realtime' else 'public' end,
      case when p.policyname = 'moov realtime: canal proprio'
           then 'messages' else 'tv_list_items' end);
    execute format('create policy %I on %I.%I for %s to %s %s %s',
      p.policyname,
      case when p.policyname = 'moov realtime: canal proprio'
           then 'realtime' else 'public' end,
      case when p.policyname = 'moov realtime: canal proprio'
           then 'messages' else 'tv_list_items' end,
      lower(p.cmd),
      array_to_string(p.roles, ', '),
      v_using, v_check);
  end loop;
end;
$do$;

-- Estado da membresia de uma conta (a função Edge chama a cada
-- operação social.* e no member.state do app). state:
-- admin | active | blocked | expired | none. Bloqueio tem
-- prioridade sobre vencimento na exibição.
create or replace function public.moov_membership_state(
  p_user_id uuid
)
returns table (
  is_admin boolean,
  state text,
  expires_at timestamp with time zone,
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
           when m.expires_at > now() then 'active'
           else 'expired'
         end,
         m.expires_at,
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

-- Pedido de acesso do próprio usuário. Admin/membro ativo não
-- precisam pedir; 1 pendente por vez (índice único parcial).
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
       and m.expires_at > now()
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

-- Admin define a membresia de um usuário:
--   p_blocked = true            -> bloqueia (mantém o prazo)
--   p_blocked = false, sem dias -> desativa (vence agora)
--   p_days 1..3650              -> ativa/estende a partir de
--     greatest(now(), prazo atual se ainda ativo e não bloqueado)
--     e desbloqueia. Alvo admin é recusado: admin não se bloqueia.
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
      (user_id, expires_at, blocked_at, updated_at)
    values (p_user_id, now(), null, now())
    on conflict (user_id) do update
      set expires_at = now(), blocked_at = null, updated_at = now();
    return 'ok';
  end if;

  if p_days < 1 or p_days > 3650 then
    return 'invalid';
  end if;

  select m.expires_at, m.blocked_at
    into v_expires_at, v_blocked_at
    from public.memberships m
   where m.user_id = p_user_id;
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

-- Admin decide um pedido pendente. Aprovar exige prazo válido e
-- aplica a mesma extensão de moov_admin_set_membership; recusar
-- só marca o pedido. Pedido já decidido/inexistente: not_found.
create or replace function public.moov_admin_decide_membership_request(
  p_admin_id uuid,
  p_request_id uuid,
  p_approve boolean,
  p_days integer
)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid;
  v_result text;
begin
  if not coalesce(public.moov_is_admin(p_admin_id), false) then
    return 'forbidden';
  end if;
  select r.user_id into v_user_id
    from public.membership_requests r
   where r.id = p_request_id and r.status = 'pending'
   for update;
  if not found then
    return 'not_found';
  end if;
  if p_approve is true then
    if p_days is null or p_days < 1 or p_days > 3650 then
      return 'invalid';
    end if;
    v_result := public.moov_admin_set_membership(
      p_admin_id, v_user_id, p_days, false);
    if v_result <> 'ok' then
      return v_result;
    end if;
  end if;
  update public.membership_requests
     set status = case when p_approve is true
                       then 'approved' else 'refused' end,
         decided_at = now(),
         decided_by = p_admin_id
   where id = p_request_id;
  return 'ok';
end;
$function$;

revoke all on function public.moov_admin_decide_membership_request(
  uuid, uuid, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.moov_admin_decide_membership_request(
  uuid, uuid, boolean, integer)
  to service_role;

-- Lista de usuários do painel numa consulta só (sem N+1, só quando
-- o painel abre): perfil, e-mail, membresia, pedido pendente e o
-- código de cadastro usado (o mais recente, com o texto cifrado
-- para a função decifrar os dígitos). Quem não é admin recebe
-- zero linhas. E-mail sai daqui completo e é mascarado na função
-- Edge antes de responder ao aparelho.
create or replace function public.moov_admin_list_users(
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
           when m.expires_at > now() then 'active'
           else 'expired'
         end,
         m.expires_at,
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

-- Admin renomeia um usuário (nome de exibição público no app).
create or replace function public.moov_admin_rename_user(
  p_admin_id uuid,
  p_user_id uuid,
  p_display_name text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not coalesce(public.moov_is_admin(p_admin_id), false) then
    return false;
  end if;
  if nullif(btrim(p_display_name), '') is null then
    return false;
  end if;
  update public.profiles
     set display_name = btrim(p_display_name),
         updated_at = now()
   where id = p_user_id and deleted_at is null;
  return found;
end;
$function$;

revoke all on function public.moov_admin_rename_user(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.moov_admin_rename_user(uuid, uuid, text)
  to service_role;

-- Remoção definitiva de um código de cadastro do histórico: só
-- código já excluído (revoked_at) e nunca usado. Código com uso
-- fica para sempre: signup_invite_uses referencia o código com
-- ON DELETE CASCADE, então apagar o código apagaria o registro de
-- quem usou. Esta RPC nunca apaga uso nenhum.
create or replace function public.moov_admin_delete_signup_invite(
  p_admin_id uuid,
  p_id uuid
)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_revoked_at timestamp with time zone;
  v_use_count integer;
begin
  if not coalesce(public.moov_is_admin(p_admin_id), false) then
    return 'forbidden';
  end if;
  select c.revoked_at, c.use_count
    into v_revoked_at, v_use_count
    from public.signup_invite_codes c
   where c.id = p_id;
  if not found then
    return 'not_found';
  end if;
  if v_revoked_at is null then
    return 'not_revoked';
  end if;
  if v_use_count > 0 or exists (
    select 1 from public.signup_invite_uses s
     where s.invite_id = p_id
  ) then
    return 'has_uses';
  end if;
  delete from public.signup_invite_codes where id = p_id;
  return 'ok';
end;
$function$;

revoke all on function public.moov_admin_delete_signup_invite(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.moov_admin_delete_signup_invite(uuid, uuid)
  to service_role;
