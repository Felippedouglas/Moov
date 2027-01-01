-- 3.304.45: múltiplos dispositivos no Moov Music.
--
-- Cada aparelho logado publica o estado de reprodução na própria
-- conta; outro aparelho da mesma conta vê onde está tocando e
-- pode transferir para si. A transferência pede a posição FRESCA
-- ao aparelho de origem (comando pendente): ele responde com a
-- posição exata daquele instante e pausa. Sem resposta (origem
-- fechada/sem rede), o destino usa o último estado publicado
-- corrigido pelo tempo decorrido.
--
-- Tudo passa pela função `social` (id tirado do token); as RPCs
-- são só service_role e as tabelas têm RLS fechado, sem policy
-- para anon/authenticated. Ninguém vê aparelho de outra conta:
-- toda RPC filtra por p_user_id vindo do token validado.

create table if not exists public.playback_devices (
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 64),
  name text not null default '' check (char_length(name) <= 60),
  platform text not null default '' check (char_length(platform) <= 40),
  state jsonb not null default '{}'::jsonb
    check (pg_column_size(state) <= 60000),
  updated_at timestamp with time zone not null default now(),
  primary key (user_id, device_id)
);
alter table public.playback_devices enable row level security;

create table if not exists public.playback_commands (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  from_device text not null,
  to_device text not null,
  kind text not null default 'transfer' check (kind in ('transfer')),
  status text not null default 'pending'
    check (status in ('pending', 'done', 'refused')),
  result jsonb check (result is null or pg_column_size(result) <= 60000),
  created_at timestamp with time zone not null default now(),
  answered_at timestamp with time zone
);
alter table public.playback_commands enable row level security;
create index if not exists playback_commands_pending_idx
  on public.playback_commands (user_id, to_device, status, created_at);

-- Aviso em tempo real no canal privado do próprio usuário, no
-- mesmo padrão das mensagens: só o tipo do evento, sem conteúdo.
-- O cliente busca o estado pela função autenticada.
create or replace function public.moov_notify_device()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  begin
    perform realtime.send(
      jsonb_build_object('deviceId',
        case when tg_table_name = 'playback_devices'
             then coalesce(new.device_id, old.device_id)
             else coalesce(new.to_device, old.to_device) end),
      'device.updated',
      'user:' || coalesce(new.user_id, old.user_id)::text,
      true);
  exception when others then
    null; -- realtime é aviso; nunca derruba a escrita
  end;
  return coalesce(new, old);
end;
$function$;

drop trigger if exists playback_devices_notify on public.playback_devices;
create trigger playback_devices_notify
  after insert or update or delete on public.playback_devices
  for each row execute function public.moov_notify_device();
drop trigger if exists playback_commands_notify on public.playback_commands;
create trigger playback_commands_notify
  after insert or update on public.playback_commands
  for each row execute function public.moov_notify_device();

create or replace function public.moov_device_publish(
  p_user_id uuid, p_device_id text, p_name text,
  p_platform text, p_state jsonb
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if p_device_id is null or char_length(p_device_id) not between 8 and 64
     or pg_column_size(coalesce(p_state, '{}'::jsonb)) > 60000 then
    return false;
  end if;
  insert into public.playback_devices
    (user_id, device_id, name, platform, state, updated_at)
  values (p_user_id, p_device_id, left(coalesce(p_name, ''), 60),
          left(coalesce(p_platform, ''), 40),
          coalesce(p_state, '{}'::jsonb), now())
  on conflict (user_id, device_id) do update
    set name = excluded.name, platform = excluded.platform,
        state = excluded.state, updated_at = now();
  -- Faxina oportunista: aparelho sumido há mais de 7 dias e
  -- comandos velhos não ficam guardados.
  delete from public.playback_devices
   where user_id = p_user_id and updated_at < now() - interval '7 days';
  delete from public.playback_commands
   where user_id = p_user_id and created_at < now() - interval '1 day';
  return true;
end;
$function$;

-- Só aparelhos "vivos": heartbeat a cada ~20s, expira em 75s.
create or replace function public.moov_device_list(p_user_id uuid)
returns table (device_id text, name text, platform text,
               state jsonb, updated_at timestamp with time zone)
language sql stable security definer set search_path to ''
as $function$
  select d.device_id, d.name, d.platform, d.state, d.updated_at
    from public.playback_devices d
   where d.user_id = p_user_id
     and d.updated_at > now() - interval '75 seconds'
   order by d.updated_at desc;
$function$;

create or replace function public.moov_device_remove(
  p_user_id uuid, p_device_id text
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  delete from public.playback_devices
   where user_id = p_user_id and device_id = p_device_id;
  return found;
end;
$function$;

-- Destino pede a transferência: comando para a origem responder
-- com a posição fresca e pausar. Origem precisa estar viva.
create or replace function public.moov_device_transfer_request(
  p_user_id uuid, p_from_device text, p_to_device text, p_id uuid
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if p_from_device = p_to_device then return false; end if;
  if not exists (select 1 from public.playback_devices
                  where user_id = p_user_id
                    and device_id = p_to_device
                    and updated_at > now() - interval '75 seconds') then
    return false;
  end if;
  insert into public.playback_commands
    (id, user_id, from_device, to_device)
  values (p_id, p_user_id, p_from_device, p_to_device)
  on conflict (id) do nothing;
  return true;
end;
$function$;

-- Origem busca comandos pendentes para si e responde.
create or replace function public.moov_device_commands(
  p_user_id uuid, p_device_id text
) returns table (id uuid, from_device text, created_at timestamp with time zone)
language sql stable security definer set search_path to ''
as $function$
  select c.id, c.from_device, c.created_at
    from public.playback_commands c
   where c.user_id = p_user_id and c.to_device = p_device_id
     and c.status = 'pending'
     and c.created_at > now() - interval '2 minutes'
   order by c.created_at;
$function$;

create or replace function public.moov_device_command_answer(
  p_user_id uuid, p_device_id text, p_id uuid,
  p_status text, p_result jsonb
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if p_status not in ('done', 'refused')
     or pg_column_size(coalesce(p_result, '{}'::jsonb)) > 60000 then
    return false;
  end if;
  update public.playback_commands
     set status = p_status, result = p_result, answered_at = now()
   where id = p_id and user_id = p_user_id
     and to_device = p_device_id and status = 'pending';
  return found;
end;
$function$;

-- Destino consulta a resposta do próprio pedido.
create or replace function public.moov_device_transfer_status(
  p_user_id uuid, p_from_device text, p_id uuid
) returns table (status text, result jsonb)
language sql stable security definer set search_path to ''
as $function$
  select c.status, c.result
    from public.playback_commands c
   where c.id = p_id and c.user_id = p_user_id
     and c.from_device = p_from_device;
$function$;

revoke all on function public.moov_device_publish(uuid, text, text, text, jsonb),
  public.moov_device_list(uuid),
  public.moov_device_remove(uuid, text),
  public.moov_device_transfer_request(uuid, text, text, uuid),
  public.moov_device_commands(uuid, text),
  public.moov_device_command_answer(uuid, text, uuid, text, jsonb),
  public.moov_device_transfer_status(uuid, text, uuid),
  public.moov_notify_device()
  from public, anon, authenticated;
grant execute on function public.moov_device_publish(uuid, text, text, text, jsonb),
  public.moov_device_list(uuid),
  public.moov_device_remove(uuid, text),
  public.moov_device_transfer_request(uuid, text, text, uuid),
  public.moov_device_commands(uuid, text),
  public.moov_device_command_answer(uuid, text, uuid, text, jsonb),
  public.moov_device_transfer_status(uuid, text, uuid)
  to service_role;
