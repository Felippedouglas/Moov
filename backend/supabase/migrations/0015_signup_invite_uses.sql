-- 0015: registro de quem usou cada código de cadastro.
--
-- Quando um cadastro por convite dá certo, a função Edge `social`
-- grava aqui qual código foi usado, por qual conta (user_id), com
-- nome e e-mail informados e a data/hora. Assim o painel do
-- administrador mostra quem usou e quem ainda não usou cada código.
--
-- Segurança: RLS ligado e sem políticas (deny by default), sem
-- grants para anon/authenticated. Só service_role (a função Edge)
-- escreve e lê, e a leitura para o painel passa por RPC que
-- confere moov_is_admin. Nome/e-mail são cópia do momento do
-- cadastro: se a conta for excluída depois, o registro continua
-- (user_id vira nulo) para o controle não se perder.
--
-- Usos anteriores a esta migração não têm registro: o painel diz
-- isso em vez de inventar. Cadastro que falha depois de reservar
-- o uso libera a reserva como antes e não grava registro nenhum,
-- porque o registro só acontece depois da conta criada.
--
-- Ordem segura de ativação: rode esta migração primeiro e só
-- depois publique a função `social` atualizada. A função antiga
-- continua funcionando depois da migração, e a função nova tolera
-- a migração ainda não aplicada (cadastro funciona, só não grava
-- o registro; painel lista sem os usos).

create table if not exists public.signup_invite_uses (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null
    references public.signup_invite_codes (id) on delete cascade,
  user_id uuid unique
    references auth.users (id) on delete set null,
  display_name text
    check (display_name is null or char_length(display_name) <= 60),
  email text not null
    check (char_length(email) between 3 and 254),
  used_at timestamp with time zone not null default now()
);

create index if not exists signup_invite_uses_invite_idx
  on public.signup_invite_uses (invite_id, used_at);

alter table public.signup_invite_uses enable row level security;
revoke all on public.signup_invite_uses from public, anon, authenticated;

-- Grava o uso (só a função Edge, via service_role). Um registro
-- por conta: repetir a chamada para o mesmo user_id não duplica.
create or replace function public.moov_record_signup_invite_use(
  p_invite_id uuid,
  p_user_id uuid,
  p_display_name text,
  p_email text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into public.signup_invite_uses
    (invite_id, user_id, display_name, email)
  values (p_invite_id, p_user_id,
          nullif(btrim(p_display_name), ''), lower(btrim(p_email)))
  on conflict (user_id) do nothing;
  return true;
end;
$function$;

revoke all on function public.moov_record_signup_invite_use(
  uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.moov_record_signup_invite_use(
  uuid, uuid, text, text)
  to service_role;

-- Lista do painel numa consulta só: cada código com os usos
-- agregados (sem N+1, sem polling; só quando o painel abre).
-- Só admin: o ID vem do token validado na função Edge e é
-- conferido aqui em app_admins, como nas outras RPCs de admin.
create or replace function public.moov_admin_list_signup_invites(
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
         c.pepper_version,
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
