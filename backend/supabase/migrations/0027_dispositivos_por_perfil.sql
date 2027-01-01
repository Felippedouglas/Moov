-- 3.304.45 (preparo): dispositivos por PERFIL, não só por conta.
--
-- Próximo passo anunciado: múltiplos perfis numa conta (3 a 4).
-- A presença/transferência já nasce chaveada por conta+perfil:
-- mesmo perfil em outro aparelho avisa e alterna; outro perfil
-- da mesma conta não vê nada. Hoje só existe o perfil padrão
-- ('default'); quando os perfis chegarem, basta o cliente passar
-- o profile_id real — servidor e tabelas já estão prontos.

alter table public.playback_devices
  add column if not exists profile_id text not null default 'default'
    check (char_length(profile_id) between 1 and 64);
alter table public.playback_commands
  add column if not exists profile_id text not null default 'default'
    check (char_length(profile_id) between 1 and 64);

alter table public.playback_devices
  drop constraint if exists playback_devices_pkey;
alter table public.playback_devices
  add primary key (user_id, profile_id, device_id);
create index if not exists playback_commands_profile_idx
  on public.playback_commands (user_id, profile_id, to_device, status);

drop function if exists public.moov_device_publish(uuid, text, text, text, jsonb);
drop function if exists public.moov_device_list(uuid);
drop function if exists public.moov_device_remove(uuid, text);
drop function if exists public.moov_device_transfer_request(uuid, text, text, uuid);
drop function if exists public.moov_device_commands(uuid, text);
drop function if exists public.moov_device_command_answer(uuid, text, uuid, text, jsonb);
drop function if exists public.moov_device_transfer_status(uuid, text, uuid);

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
        state = excluded.state, updated_at = now();
  delete from public.playback_devices
   where user_id = p_user_id and updated_at < now() - interval '7 days';
  delete from public.playback_commands
   where user_id = p_user_id and created_at < now() - interval '1 day';
  return true;
end;
$function$;

create or replace function public.moov_device_list(
  p_user_id uuid, p_profile_id text
) returns table (device_id text, name text, platform text,
               state jsonb, updated_at timestamp with time zone)
language sql stable security definer set search_path to ''
as $function$
  select d.device_id, d.name, d.platform, d.state, d.updated_at
    from public.playback_devices d
   where d.user_id = p_user_id and d.profile_id = p_profile_id
     and d.updated_at > now() - interval '75 seconds'
   order by d.updated_at desc;
$function$;

create or replace function public.moov_device_remove(
  p_user_id uuid, p_profile_id text, p_device_id text
) returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  delete from public.playback_devices
   where user_id = p_user_id and profile_id = p_profile_id
     and device_id = p_device_id;
  return found;
end;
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
                    and updated_at > now() - interval '75 seconds') then
    return false;
  end if;
  insert into public.playback_commands
    (id, user_id, profile_id, from_device, to_device)
  values (p_id, p_user_id, p_profile_id, p_from_device, p_to_device)
  on conflict (id) do nothing;
  return true;
end;
$function$;

create or replace function public.moov_device_commands(
  p_user_id uuid, p_profile_id text, p_device_id text
) returns table (id uuid, from_device text, created_at timestamp with time zone)
language sql stable security definer set search_path to ''
as $function$
  select c.id, c.from_device, c.created_at
    from public.playback_commands c
   where c.user_id = p_user_id and c.profile_id = p_profile_id
     and c.to_device = p_device_id and c.status = 'pending'
     and c.created_at > now() - interval '2 minutes'
   order by c.created_at;
$function$;

create or replace function public.moov_device_command_answer(
  p_user_id uuid, p_profile_id text, p_device_id text, p_id uuid,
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
     and profile_id = p_profile_id
     and to_device = p_device_id and status = 'pending';
  return found;
end;
$function$;

create or replace function public.moov_device_transfer_status(
  p_user_id uuid, p_profile_id text, p_from_device text, p_id uuid
) returns table (status text, result jsonb)
language sql stable security definer set search_path to ''
as $function$
  select c.status, c.result
    from public.playback_commands c
   where c.id = p_id and c.user_id = p_user_id
     and c.profile_id = p_profile_id
     and c.from_device = p_from_device;
$function$;

revoke all on function
  public.moov_device_publish(uuid, text, text, text, text, jsonb),
  public.moov_device_list(uuid, text),
  public.moov_device_remove(uuid, text, text),
  public.moov_device_transfer_request(uuid, text, text, text, uuid),
  public.moov_device_commands(uuid, text, text),
  public.moov_device_command_answer(uuid, text, text, uuid, text, jsonb),
  public.moov_device_transfer_status(uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function
  public.moov_device_publish(uuid, text, text, text, text, jsonb),
  public.moov_device_list(uuid, text),
  public.moov_device_remove(uuid, text, text),
  public.moov_device_transfer_request(uuid, text, text, text, uuid),
  public.moov_device_commands(uuid, text, text),
  public.moov_device_command_answer(uuid, text, text, uuid, text, jsonb),
  public.moov_device_transfer_status(uuid, text, text, uuid)
  to service_role;
