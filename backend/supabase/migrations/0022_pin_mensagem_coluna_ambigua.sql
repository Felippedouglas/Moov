-- 0022: corrigir o pin de mensagem, que sempre falhava ao fixar.
--
-- Causa: moov_set_message_pin retorna TABLE(status, conversation_id),
-- entao conversation_id tambem e variavel de saida da funcao. Na
-- contagem do teto de pins, a referencia sem qualificar
-- (conversation_id = v_conv_id) era ambigua entre a variavel e a
-- coluna de message_pins, e o Postgres abortava com 42702. So o
-- caminho de FIXAR passava por ali; desfixar retornava antes e
-- funcionava. Nada era gravado: a tela dizia "Nao foi possivel
-- fixar" e nenhum pin existia no banco.
--
-- Correcao: qualificar as colunas de message_pins na contagem e no
-- delete. Assinatura, security definer, search_path e grants
-- inalterados (create or replace preserva o ACL: so service_role
-- executa, como antes). Nenhuma mudanca na funcao Edge.

create or replace function public.moov_set_message_pin(
  p_user_id uuid,
  p_message_id uuid,
  p_pinned boolean,
  p_max_pins_per_conversation integer default 100
)
returns table(status text, conversation_id uuid)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_conv_id uuid;
begin
  if p_pinned is null
     or p_max_pins_per_conversation < 1
     or p_max_pins_per_conversation > 1000 then
    raise exception 'invalid pin input';
  end if;

  select m.conversation_id into v_conv_id
  from public.messages m
  join public.conversation_members cm
    on cm.conversation_id = m.conversation_id
   and cm.user_id = p_user_id
   and cm.left_at is null
  where m.id = p_message_id
    and (m.deleted_at is null or not p_pinned);
  if v_conv_id is null then
    return query select 'forbidden'::text, null::uuid;
    return;
  end if;

  if not p_pinned then
    delete from public.message_pins mp
    where mp.user_id = p_user_id and mp.message_id = p_message_id;
    return query select 'unpinned'::text, v_conv_id;
    return;
  end if;

  if not exists (select 1 from public.message_pins mp
                 where mp.user_id = p_user_id and mp.message_id = p_message_id)
     and (select count(*) from public.message_pins mp
          where mp.user_id = p_user_id and mp.conversation_id = v_conv_id)
         >= p_max_pins_per_conversation then
    return query select 'limit'::text, v_conv_id;
    return;
  end if;

  insert into public.message_pins (conversation_id, message_id, user_id)
  values (v_conv_id, p_message_id, p_user_id)
  on conflict (user_id, message_id) do nothing;

  return query select 'pinned'::text, v_conv_id;
end;
$function$;
