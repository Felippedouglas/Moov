-- 3.304.55: modo espelho com controle remoto.
--
-- O aparelho ocioso acompanha a faixa do outro aparelho da mesma
-- conta (só a tela, sem áudio) e os controles dele (play/pause,
-- próxima/anterior, buscar posição, aleatório, repetir) comandam
-- o aparelho que está tocando de verdade, pelo mesmo canal de
-- comandos da transferência. Só a própria conta (id do token),
-- mesmo perfil, aparelho de destino vivo; RPC só service_role.

alter table public.playback_commands
  add column if not exists payload jsonb not null default '{}'::jsonb
    check (pg_column_size(payload) <= 1024);
alter table public.playback_commands
  drop constraint if exists playback_commands_kind_check;
alter table public.playback_commands
  add constraint playback_commands_kind_check
  check (kind in ('transfer', 'play', 'pause', 'next', 'prev',
                  'seek', 'shuffle', 'repeat'));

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
                    and updated_at > now() - interval '75 seconds') then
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

drop function if exists public.moov_device_commands(uuid, text, text);
create or replace function public.moov_device_commands(
  p_user_id uuid, p_profile_id text, p_device_id text
) returns table (id uuid, from_device text, kind text,
                 payload jsonb, created_at timestamp with time zone)
language sql stable security definer set search_path to ''
as $function$
  select c.id, c.from_device, c.kind, c.payload, c.created_at
    from public.playback_commands c
   where c.user_id = p_user_id and c.profile_id = p_profile_id
     and c.to_device = p_device_id and c.status = 'pending'
     and c.created_at > now() - interval '2 minutes'
   order by c.created_at;
$function$;

revoke all on function
  public.moov_device_control_request(uuid, text, text, text, uuid, text, jsonb),
  public.moov_device_commands(uuid, text, text)
  from public, anon, authenticated;
grant execute on function
  public.moov_device_control_request(uuid, text, text, text, uuid, text, jsonb),
  public.moov_device_commands(uuid, text, text)
  to service_role;
