-- 3.304.58: sincronização entre dispositivos rápida.
--
-- O aviso em tempo real passa a carregar o estado enxuto da
-- reprodução (sem a fila) e os dados do comando: o espelho
-- pinta na hora e a origem age sem buscar nada — antes cada
-- aviso exigia uma busca extra, e sem tempo real a espera caía
-- na reserva de 20–60s. Continua tudo no canal privado do
-- próprio usuário (RLS em realtime.messages); nada de outra
-- conta atravessa, e conteúdo de mensagem segue fora daqui.
--
-- Publicar sem a fila mescla com o estado guardado (a fila de
-- 60 faixas só viaja quando muda). Presença expira em 150s
-- (heartbeat de 15s; aba em segundo plano tem timer estrangulado
-- e o aparelho sumia da lista). Lista v2 enxuta por padrão.

create or replace function public.moov_notify_device()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  payload jsonb;
begin
  begin
    if tg_table_name = 'playback_devices' then
      if tg_op = 'DELETE' then
        payload := jsonb_build_object(
          'deviceId', old.device_id, 'removed', true);
      else
        payload := jsonb_build_object(
          'deviceId', new.device_id,
          'name', new.name,
          'platform', new.platform,
          -- Estado sem a fila: pequeno e suficiente para o
          -- espelho pintar e pré-carregar atual + próxima.
          'state', new.state - 'queue');
      end if;
      perform realtime.send(payload, 'device.updated',
        'user:' || coalesce(new.user_id, old.user_id)::text, true);
    else
      payload := jsonb_build_object(
        'deviceId', coalesce(new.to_device, old.to_device),
        'fromDevice', coalesce(new.from_device, old.from_device),
        'commandId', coalesce(new.id, old.id),
        'kind', coalesce(new.kind, old.kind),
        'status', coalesce(new.status, old.status),
        'payload', coalesce(new.payload, old.payload, '{}'::jsonb));
      perform realtime.send(payload, 'device.updated',
        'user:' || coalesce(new.user_id, old.user_id)::text, true);
    end if;
  exception when others then
    null; -- realtime é aviso; nunca derruba a escrita
  end;
  return coalesce(new, old);
end;
$function$;

create or replace function public.moov_device_publish(
  p_user_id uuid, p_profile_id text, p_device_id text, p_name text,
  p_platform text, p_state jsonb
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if p_device_id is null or char_length(p_device_id) not between 8 and 64
     or coalesce(char_length(p_profile_id), 0) not between 1 and 64
     or pg_column_size(coalesce(p_state, '{}'::jsonb)) > 60000 then
    return false;
  end if;
  insert into public.playback_devices
    (user_id, profile_id, device_id, name, platform, state, updated_at)
  values (p_user_id, p_profile_id, p_device_id,
          left(coalesce(p_name, ''), 60),
          left(coalesce(p_platform, ''), 40),
          coalesce(p_state, '{}'::jsonb), now())
  on conflict (user_id, profile_id, device_id) do update
    set name = excluded.name, platform = excluded.platform,
        -- Mescla: chave ausente no novo estado (a fila, quando
        -- não muda) mantém o valor guardado.
        state = public.playback_devices.state || excluded.state,
        updated_at = now();
  -- Faxina oportunista rara: não em toda publicação.
  if random() < 0.02 then
    delete from public.playback_devices
     where user_id = p_user_id and updated_at < now() - interval '7 days';
    delete from public.playback_commands
     where user_id = p_user_id and created_at < now() - interval '1 day';
  end if;
  return true;
end;
$function$;

-- Só aparelhos "vivos": heartbeat a cada ~15s, expira em 150s.
create or replace function public.moov_device_list(
  p_user_id uuid, p_profile_id text
) returns table (device_id text, name text, platform text,
               state jsonb, updated_at timestamp with time zone)
language sql stable security definer set search_path to ''
as $function$
  select d.device_id, d.name, d.platform, d.state, d.updated_at
    from public.playback_devices d
   where d.user_id = p_user_id and d.profile_id = p_profile_id
     and d.updated_at > now() - interval '150 seconds'
   order by d.updated_at desc;
$function$;

-- Lista v2: enxuta (sem a fila de cada aparelho) por padrão;
-- completa só quando pedida (reserva da transferência).
create or replace function public.moov_device_list_v2(
  p_user_id uuid, p_profile_id text, p_full boolean
) returns table (device_id text, name text, platform text,
               state jsonb, updated_at timestamp with time zone)
language sql stable security definer set search_path to ''
as $function$
  select d.device_id, d.name, d.platform,
         case when coalesce(p_full, false) then d.state
              else d.state - 'queue' end,
         d.updated_at
    from public.playback_devices d
   where d.user_id = p_user_id and d.profile_id = p_profile_id
     and d.updated_at > now() - interval '150 seconds'
   order by d.updated_at desc;
$function$;

create or replace function public.moov_device_transfer_request(
  p_user_id uuid, p_profile_id text,
  p_from_device text, p_to_device text, p_id uuid
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if p_from_device = p_to_device then return false; end if;
  if not exists (select 1 from public.playback_devices
                  where user_id = p_user_id
                    and profile_id = p_profile_id
                    and device_id = p_to_device
                    and updated_at > now() - interval '150 seconds') then
    return false;
  end if;
  insert into public.playback_commands
    (id, user_id, profile_id, from_device, to_device)
  values (p_id, p_user_id, p_profile_id, p_from_device, p_to_device)
  on conflict (id) do nothing;
  return true;
end;
$function$;

create or replace function public.moov_device_control_request(
  p_user_id uuid, p_profile_id text,
  p_from_device text, p_to_device text, p_id uuid,
  p_kind text, p_payload jsonb
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  if p_from_device = p_to_device
     or p_kind not in ('play', 'pause', 'next', 'prev', 'seek',
                       'shuffle', 'repeat')
     or pg_column_size(coalesce(p_payload, '{}'::jsonb)) > 1024 then
    return false;
  end if;
  if not exists (select 1 from public.playback_devices
                  where user_id = p_user_id
                    and profile_id = p_profile_id
                    and device_id = p_to_device
                    and updated_at > now() - interval '150 seconds') then
    return false;
  end if;
  insert into public.playback_commands
    (id, user_id, profile_id, from_device, to_device, kind, payload)
  values (p_id, p_user_id, p_profile_id, p_from_device, p_to_device,
          p_kind, coalesce(p_payload, '{}'::jsonb))
  on conflict (id) do nothing;
  return true;
end;
$function$;

revoke all on function
  public.moov_device_list_v2(uuid, text, boolean),
  public.moov_notify_device()
  from public, anon, authenticated;
grant execute on function
  public.moov_device_list_v2(uuid, text, boolean)
  to service_role;
