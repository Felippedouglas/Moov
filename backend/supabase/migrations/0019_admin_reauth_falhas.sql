-- 0019: limite da senha do painel contando só tentativas incorretas.
--
-- Antes, admin.reauth registrava a tentativa no rate limit antes de
-- conferir a senha, então acertar também consumia o limite de 5/hora.
-- Agora a função:
--   1. consulta o limite sem contar (moov_rate_limit_check);
--   2. confere a senha;
--   3. só em caso de senha errada registra a falha
--      (moov_rate_limit_hit, que já existia);
--   4. em caso de acerto, limpa o contador da janela atual
--      (moov_rate_limit_reset).
-- A proteção contra força bruta continua: 5 senhas erradas por hora
-- (conta e IP) barram novas tentativas, com o bloqueio progressivo
-- que moov_rate_limit_hit já aplicava.
--
-- As duas funções novas seguem o padrão das existentes: security
-- definer, search_path vazio, execução só para service_role. A tabela
-- rate_limits segue com RLS ligado e sem acesso para anon/authenticated.

create or replace function public.moov_rate_limit_check(
  p_subject_type text,
  p_subject_hmac bytea,
  p_action text,
  p_window_start timestamptz,
  p_window_seconds integer,
  p_limit integer
)
returns table(allowed boolean, attempt_count integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_blocked_until timestamptz;
  v_count integer;
  v_retry integer;
begin
  if p_limit < 1 or p_window_seconds < 1
     or octet_length(p_subject_hmac) <> 32 then
    raise exception 'invalid rate limit input';
  end if;

  -- Bloqueio progressivo ainda vigente barra sem contar nada.
  select max(rl.blocked_until) into v_blocked_until
  from public.rate_limits rl
  where rl.subject_type = p_subject_type
    and rl.subject_hmac = p_subject_hmac
    and rl.action = p_action
    and rl.blocked_until > now();
  if v_blocked_until is not null then
    return query select false, 0,
      greatest(1, ceil(extract(epoch from (v_blocked_until - now())))::integer);
    return;
  end if;

  -- Falhas já registradas nesta janela: atingiu o limite, barra
  -- até a janela virar (sem registrar tentativa nova).
  select rl.attempt_count into v_count
  from public.rate_limits rl
  where rl.subject_type = p_subject_type
    and rl.subject_hmac = p_subject_hmac
    and rl.action = p_action
    and rl.window_start = p_window_start;
  v_count := coalesce(v_count, 0);
  if v_count >= p_limit then
    v_retry := greatest(1, ceil(extract(epoch from
      (p_window_start + make_interval(secs => p_window_seconds) - now())))::integer);
    return query select false, v_count, v_retry;
    return;
  end if;

  return query select true, v_count, 0;
end;
$function$;

create or replace function public.moov_rate_limit_reset(
  p_subject_type text,
  p_subject_hmac bytea,
  p_action text,
  p_window_start timestamptz
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if octet_length(p_subject_hmac) <> 32 then
    raise exception 'invalid rate limit input';
  end if;
  -- Só a janela atual: o histórico de bloqueios de janelas
  -- anteriores fica, para o bloqueio progressivo continuar valendo.
  delete from public.rate_limits rl
  where rl.subject_type = p_subject_type
    and rl.subject_hmac = p_subject_hmac
    and rl.action = p_action
    and rl.window_start = p_window_start;
end;
$function$;

revoke all on function public.moov_rate_limit_check(text, bytea, text, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function public.moov_rate_limit_check(text, bytea, text, timestamptz, integer, integer)
  to service_role;

revoke all on function public.moov_rate_limit_reset(text, bytea, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.moov_rate_limit_reset(text, bytea, text, timestamptz)
  to service_role;
