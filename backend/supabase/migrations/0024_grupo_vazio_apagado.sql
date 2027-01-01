-- 0024: grupo sem nenhum membro ativo é apagado por completo.
--
-- Quando o último membro ativo sai do grupo, a conversa é
-- apagada do banco na mesma transação; as cascatas levam
-- mensagens, reações, fixadas, imagem cifrada e participações.
-- Conversa pessoal (dm) NÃO muda: sair continua só marcando a
-- saída, e o histórico volta ao reabrir.
--
-- Também limpa grupo que ficou sem membro ativo por exclusão de
-- conta (a participação some em cascata): a função social chama
-- moov_cleanup_empty_groups depois de excluir uma conta.
--
-- Segurança: SECURITY DEFINER, search_path vazio, execute só
-- para service_role. O ID do ator vem do token validado na
-- função Edge, nunca do corpo do pedido.

create or replace function public.moov_leave_conversation(
  p_actor_id uuid,
  p_conversation_id uuid
)
returns table (status text, deleted boolean)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_kind text;
begin
  select c.kind into v_kind
  from public.conversations c
  where c.id = p_conversation_id and c.deleted_at is null
  for update;
  if v_kind is null then
    return query select 'not_found'::text, false;
    return;
  end if;

  if not exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.user_id = p_actor_id
      and cm.left_at is null
  ) then
    return query select 'not_found'::text, false;
    return;
  end if;

  update public.conversation_members cm
  set left_at = now()
  where cm.conversation_id = p_conversation_id
    and cm.user_id = p_actor_id
    and cm.left_at is null;

  if v_kind = 'group' and not exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.left_at is null
  ) then
    delete from public.conversations c where c.id = p_conversation_id;
    return query select 'left'::text, true;
    return;
  end if;

  return query select 'left'::text, false;
end;
$function$;

revoke all on function public.moov_leave_conversation(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.moov_leave_conversation(uuid, uuid)
  to service_role;

create or replace function public.moov_cleanup_empty_groups()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_deleted integer;
begin
  delete from public.conversations c
  where c.kind = 'group'
    and not exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = c.id
        and cm.left_at is null
    );
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

revoke all on function public.moov_cleanup_empty_groups()
  from public, anon, authenticated;
grant execute on function public.moov_cleanup_empty_groups()
  to service_role;
