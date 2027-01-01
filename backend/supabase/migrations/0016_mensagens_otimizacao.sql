-- 0016: código de amigo exibível ao dono + lote de conversas.
--
-- 1) invite_codes ganha code_ciphertext: além do HMAC (que valida o
-- código), a função Edge `social` guarda o código cifrado com
-- AES-GCM, chave derivada do MOOV_INVITE_PEPPER (segredo só do
-- ambiente da função, nunca do banco nem do app), com info/AAD
-- próprios de código de amigo, separados dos de cadastro. Assim o
-- dono vê o próprio código de novo e pode escolher um código
-- (social.invite_code.claim) sem o banco guardar texto puro: quem
-- ler a tabela vê só HMAC + texto cifrado. Códigos criados antes
-- desta migração ficam com code_ciphertext nulo e não são
-- exibíveis; gerar/escolher um código novo resolve.
--
-- 2) RPCs de leitura em lote para social.conversations.list, que
-- antes fazia 1 consulta de participações + 1 por conversa + 3-4
-- por conversa da página (membros, perfis, não lidas): agora a
-- lista inteira sai em 6 consultas, sem depender do número de
-- conversas. moov_unread_counts conta as não lidas de todas as
-- conversas de uma vez e moov_last_messages traz a última
-- mensagem de cada uma (para a prévia na lista).
--
-- 3) moov_set_group_members: trocar os membros de um grupo numa
-- transação só, com as validações dentro dela (papel do ator,
-- amizade, bloqueio nos dois sentidos, perfil ativo), para não
-- haver janela entre validar e aplicar.
--
-- Segurança: RLS ligado e sem políticas (deny by default), sem
-- grants para anon/authenticated; as RPCs são SECURITY DEFINER
-- com search_path vazio e execute só para service_role (a função
-- Edge), como nas migrações anteriores. O ID do usuário vem do
-- token validado na função, nunca do corpo do pedido.
--
-- Ordem segura de ativação: rode esta migração primeiro e só
-- depois publique a função `social` atualizada. A função antiga
-- continua funcionando depois da migração (a assinatura antiga de
-- moov_rotate_invite_code é mantida); a função nova depende das
-- RPCs/coluna daqui.

alter table public.invite_codes
  add column if not exists code_ciphertext text;

-- Formato: base64 de IV (12 bytes) + texto cifrado AES-GCM de um
-- código de 4 dígitos. O limite de tamanho evita lixo na coluna.
alter table public.invite_codes
  drop constraint if exists invite_codes_code_ciphertext_len;
alter table public.invite_codes
  add constraint invite_codes_code_ciphertext_len
  check (code_ciphertext is null or char_length(code_ciphertext) between 20 and 128);

-- RLS continua ligado e sem políticas (deny by default), como nas
-- migrações anteriores: anon/authenticated não leem nem escrevem
-- nesta tabela. Reafirmado aqui para a coluna nova nascer fechada.
alter table public.invite_codes enable row level security;
revoke all on public.invite_codes from public, anon, authenticated;

-- Nova assinatura da rotação, com o texto cifrado. Mesmo
-- comportamento da antiga: revoga códigos expirados, recusa
-- código ativo de outra pessoa (retorna false; é o que permite
-- escolher um código e saber que ele já está em uso), revoga o
-- código antigo do dono e insere o novo. A assinatura antiga
-- (sem p_code_ciphertext) é mantida de propósito para a função
-- antiga seguir funcionando durante a transição.
create or replace function public.moov_rotate_invite_code(
  p_user_id uuid,
  p_code_hmac bytea,
  p_pepper_version integer,
  p_expires_at timestamp with time zone,
  p_code_ciphertext text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  update public.invite_codes
     set revoked_at = now()
   where revoked_at is null
     and expires_at <= now();
  if exists (
    select 1
      from public.invite_codes
     where code_hmac = p_code_hmac
       and pepper_version = p_pepper_version
       and revoked_at is null
       and expires_at > now()
       and user_id <> p_user_id
  ) then
    return false;
  end if;
  update public.invite_codes
     set revoked_at = now()
   where user_id = p_user_id
     and revoked_at is null;
  insert into public.invite_codes
    (user_id, code_hmac, pepper_version, expires_at, code_ciphertext)
  values (p_user_id, p_code_hmac, p_pepper_version, p_expires_at,
          nullif(btrim(p_code_ciphertext), ''));
  return true;
exception when unique_violation then
  -- Corrida com outra rotação/escolha do mesmo código.
  return false;
end;
$function$;

revoke all on function public.moov_rotate_invite_code(
  uuid, bytea, integer, timestamp with time zone, text)
  from public, anon, authenticated;
grant execute on function public.moov_rotate_invite_code(
  uuid, bytea, integer, timestamp with time zone, text)
  to service_role;

-- Não lidas de todas as conversas do usuário numa consulta só:
-- mensagens de outras pessoas, não apagadas, depois do marcador
-- last_read_message_id (comparando (created_at, id) do marcador;
-- sem marcador, contam todas). Teto de 1000 por conversa, como o
-- countUnread antigo fazia com limit.
create or replace function public.moov_unread_counts(
  p_user_id uuid
)
returns table (
  conversation_id uuid,
  unread bigint
)
language sql
security definer
set search_path to ''
as $function$
  select cm.conversation_id,
         (select count(*)
            from (
              select 1
                from public.messages m
               where m.conversation_id = cm.conversation_id
                 and m.sender_id <> p_user_id
                 and m.deleted_at is null
                 and (marker.id is null
                      or (m.created_at, m.id) > (marker.created_at, marker.id))
               limit 1000
            ) capped)::bigint as unread
    from public.conversation_members cm
    join public.conversations c
      on c.id = cm.conversation_id
     and c.deleted_at is null
    left join public.messages marker
      on marker.id = cm.last_read_message_id
   where cm.user_id = p_user_id
     and cm.left_at is null;
$function$;

revoke all on function public.moov_unread_counts(uuid)
  from public, anon, authenticated;
grant execute on function public.moov_unread_counts(uuid)
  to service_role;

-- Última mensagem de cada conversa do usuário (prévia da lista),
-- uma linha por conversa, na mesma ordem da lista de mensagens
-- (created_at desc, id desc). Mensagem apagada entra como está
-- (tombstone): quem apresenta decide o texto, como em
-- social.messages.list.
create or replace function public.moov_last_messages(
  p_user_id uuid
)
returns table (
  conversation_id uuid,
  id uuid,
  sender_id uuid,
  client_mutation_id uuid,
  ciphertext bytea,
  nonce bytea,
  key_version integer,
  payload_version integer,
  reply_to_id uuid,
  created_at timestamp with time zone,
  edited_at timestamp with time zone,
  deleted_at timestamp with time zone
)
language sql
security definer
set search_path to ''
as $function$
  select distinct on (m.conversation_id)
         m.conversation_id, m.id, m.sender_id, m.client_mutation_id,
         m.ciphertext, m.nonce, m.key_version, m.payload_version,
         m.reply_to_id, m.created_at, m.edited_at, m.deleted_at
    from public.messages m
    join public.conversation_members cm
      on cm.conversation_id = m.conversation_id
     and cm.user_id = p_user_id
     and cm.left_at is null
    join public.conversations c
      on c.id = m.conversation_id
     and c.deleted_at is null
   order by m.conversation_id, m.created_at desc, m.id desc;
$function$;

revoke all on function public.moov_last_messages(uuid)
  from public, anon, authenticated;
grant execute on function public.moov_last_messages(uuid)
  to service_role;

-- Trocar os membros de um grupo atomicamente.
-- 'not_found': conversa inexistente/apagada, não é grupo ou o ator
--   não é membro ativo (não revela existência para quem está fora).
-- 'forbidden': ator sem papel de owner/admin, lista fora de
--   2-50 membros (sem o ator, distintos), algum membro da lista
--   não é amigo do ator, há bloqueio em qualquer sentido entre
--   ator e membro, ou perfil inativo/inexistente.
-- 'ok': quem saiu da lista (exceto o ator) recebe left_at; quem
--   entrou/voltou é inserido/reativado como 'member', sem
--   rebaixar owner/admin já existente; quem ficou mantém tudo.
create or replace function public.moov_set_group_members(
  p_actor_id uuid,
  p_conversation_id uuid,
  p_member_ids uuid[]
)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_kind text;
  v_deleted_at timestamp with time zone;
  v_role text;
  v_members uuid[];
begin
  select c.kind, c.deleted_at
    into v_kind, v_deleted_at
    from public.conversations c
   where c.id = p_conversation_id
   for update;
  if not found or v_deleted_at is not null or v_kind <> 'group' then
    return 'not_found';
  end if;

  select cm.role
    into v_role
    from public.conversation_members cm
   where cm.conversation_id = p_conversation_id
     and cm.user_id = p_actor_id
     and cm.left_at is null;
  if not found then
    return 'not_found';
  end if;
  if v_role not in ('owner', 'admin') then
    return 'forbidden';
  end if;

  select coalesce(array_agg(distinct member_id), '{}'::uuid[])
    into v_members
    from unnest(coalesce(p_member_ids, '{}'::uuid[])) as member_id
   where member_id is not null
     and member_id <> p_actor_id;
  if cardinality(v_members) < 2 or cardinality(v_members) > 50 then
    return 'forbidden';
  end if;

  if exists (
    select 1
      from unnest(v_members) as member_id
      left join public.profiles pr on pr.id = member_id
     where pr.id is null or pr.deleted_at is not null
  ) then
    return 'forbidden';
  end if;
  if exists (
    select 1
      from unnest(v_members) as member_id
     where not exists (
       select 1
         from public.friendships f
        where f.user_low = least(p_actor_id, member_id)
          and f.user_high = greatest(p_actor_id, member_id)
     )
  ) then
    return 'forbidden';
  end if;
  if exists (
    select 1
      from unnest(v_members) as member_id
      join public.blocks b
        on (b.blocker_id = p_actor_id and b.blocked_id = member_id)
        or (b.blocker_id = member_id and b.blocked_id = p_actor_id)
  ) then
    return 'forbidden';
  end if;

  update public.conversation_members cm
     set left_at = now()
   where cm.conversation_id = p_conversation_id
     and cm.left_at is null
     and cm.user_id <> p_actor_id
     and not (cm.user_id = any (v_members));

  insert into public.conversation_members
    (conversation_id, user_id, role, joined_at, left_at)
  select p_conversation_id, member_id, 'member', now(), null
    from unnest(v_members) as member_id
  on conflict (conversation_id, user_id) do update
     set left_at = null,
         role = case
                  when public.conversation_members.role in ('owner', 'admin')
                    then public.conversation_members.role
                  else 'member'
                end;

  return 'ok';
end;
$function$;

revoke all on function public.moov_set_group_members(uuid, uuid, uuid[])
  from public, anon, authenticated;
grant execute on function public.moov_set_group_members(uuid, uuid, uuid[])
  to service_role;
