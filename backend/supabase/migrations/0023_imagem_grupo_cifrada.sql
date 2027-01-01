-- 0023: imagem do grupo, cifrada no banco.
--
-- Qualquer membro ativo do grupo pode definir, trocar ou remover
-- a imagem (diferente de renomear/membros, que seguem só do
-- criador). A trava é aqui e na função Edge: participante ativo
-- de conversa do tipo grupo; o ID do ator vem do token validado
-- na função, nunca do corpo do pedido. Conta sem membro ativo
-- nem chega aqui (trava de membresia da função social).
--
-- A imagem em si NUNCA fica em texto puro nem em URL pública:
-- conversation_images guarda só o texto cifrado AES-256-GCM
-- (chave versionada fora do banco, no ambiente da função, mesmo
-- modelo das mensagens — protege contra vazamento isolado do
-- banco; não é E2EE). A decifragem acontece só no servidor,
-- para participante ativo. Tabela separada de conversations de
-- propósito: a lista de conversas (select *) não arrasta o
-- texto cifrado a cada leitura; em conversations ficam só os
-- metadados leves (has_image, image_version, image_updated_at,
-- image_updated_by) para o cliente saber se há imagem e se a
-- cópia em cache ainda vale, sem reler a imagem.
--
-- Limites: o app redimensiona para até 512x512 antes de enviar;
-- o servidor aceita no máximo 256 KiB decodificados, só
-- JPEG/PNG/WebP (assinatura conferida na função), e a coluna
-- tem teto próprio (texto cifrado = imagem + tag GCM de 16).
--
-- Segurança: RLS ligado e sem políticas (deny by default), sem
-- grants para anon/authenticated; a RPC é SECURITY DEFINER com
-- search_path vazio e execute só para service_role. A troca
-- avisa os outros membros pelo tempo real (aviso mínimo, só o
-- id da conversa — a imagem continua sendo buscada pela função
-- autenticada).
--
-- Ordem segura de ativação: rode esta migração primeiro e só
-- depois publique a função `social` atualizada. A função antiga
-- continua funcionando depois da migração (colunas novas com
-- padrão, tabela nova ignorada por ela).

alter table public.conversations
  add column if not exists has_image boolean not null default false,
  add column if not exists image_version bigint not null default 0,
  add column if not exists image_updated_at timestamp with time zone,
  add column if not exists image_updated_by uuid;

alter table public.conversations
  drop constraint if exists conversations_image_version_check;
alter table public.conversations
  add constraint conversations_image_version_check
  check (image_version >= 0);

create table if not exists public.conversation_images (
  conversation_id uuid primary key
    references public.conversations(id) on delete cascade,
  ciphertext bytea not null
    check (octet_length(ciphertext) between 17 and 262160),
  nonce bytea not null check (octet_length(nonce) = 12),
  key_version integer not null check (key_version > 0),
  content_type text not null
    check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  updated_by uuid,
  updated_at timestamp with time zone not null default now()
);

alter table public.conversation_images enable row level security;
revoke all on public.conversation_images from public, anon, authenticated;
grant select, insert, update, delete on public.conversation_images
  to service_role;

-- Definir/trocar (p_ciphertext presente) ou remover (nulo) a
-- imagem, numa transação: valida grupo e participação ativa,
-- grava/apaga o texto cifrado e avança image_version (inclusive
-- na remoção, para o cache dos aparelhos invalidar).
-- Retorna 'ok' | 'not_found' | 'forbidden' sem revelar existência
-- para quem não participa.
create or replace function public.moov_set_group_image(
  p_actor_id uuid,
  p_conversation_id uuid,
  p_ciphertext bytea,
  p_nonce bytea,
  p_key_version integer,
  p_content_type text
)
returns table (
  status text,
  image_version bigint,
  image_updated_at timestamp with time zone,
  has_image boolean
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_kind text;
  v_version bigint;
  v_updated_at timestamp with time zone := now();
begin
  if p_ciphertext is not null and (
       octet_length(p_ciphertext) not between 17 and 262160
       or p_nonce is null or octet_length(p_nonce) <> 12
       or p_key_version is null or p_key_version <= 0
       or p_content_type not in ('image/jpeg', 'image/png', 'image/webp')) then
    raise exception 'invalid group image input';
  end if;

  select c.kind into v_kind
  from public.conversations c
  where c.id = p_conversation_id and c.deleted_at is null
  for update;
  if v_kind is null or v_kind <> 'group' then
    return query select 'not_found'::text, null::bigint,
      null::timestamp with time zone, null::boolean;
    return;
  end if;

  if not exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = p_conversation_id
      and cm.user_id = p_actor_id
      and cm.left_at is null
  ) then
    return query select 'forbidden'::text, null::bigint,
      null::timestamp with time zone, null::boolean;
    return;
  end if;

  if p_ciphertext is null then
    delete from public.conversation_images ci
    where ci.conversation_id = p_conversation_id;
  else
    insert into public.conversation_images
      (conversation_id, ciphertext, nonce, key_version,
       content_type, updated_by, updated_at)
    values
      (p_conversation_id, p_ciphertext, p_nonce, p_key_version,
       p_content_type, p_actor_id, v_updated_at)
    on conflict (conversation_id) do update
      set ciphertext = excluded.ciphertext,
          nonce = excluded.nonce,
          key_version = excluded.key_version,
          content_type = excluded.content_type,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at;
  end if;

  update public.conversations c
     set has_image = p_ciphertext is not null,
         image_version = c.image_version + 1,
         image_updated_at = v_updated_at,
         image_updated_by = p_actor_id
   where c.id = p_conversation_id
  returning c.image_version into v_version;

  return query select 'ok'::text, v_version, v_updated_at,
    p_ciphertext is not null;
end;
$function$;

revoke all on function public.moov_set_group_image(
  uuid, uuid, bytea, bytea, integer, text)
  from public, anon, authenticated;
grant execute on function public.moov_set_group_image(
  uuid, uuid, bytea, bytea, integer, text)
  to service_role;

-- Tempo real: imagem trocada/removida avisa os outros membros
-- ativos (aviso mínimo, só o id da conversa), no mesmo padrão
-- de private.notify_message (0010). Quem trocou não recebe o
-- próprio aviso.
create or replace function private.notify_group_image()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  member uuid;
begin
  for member in
    select cm.user_id from public.conversation_members cm
    where cm.conversation_id = new.id
      and cm.left_at is null
      and cm.user_id is distinct from new.image_updated_by
  loop
    perform private.notify_user(member, 'conversation.updated',
      jsonb_build_object('conversationId', new.id));
  end loop;
  return null;
end;
$function$;

drop trigger if exists conversations_image_realtime_notify
  on public.conversations;
create trigger conversations_image_realtime_notify
  after update of image_version on public.conversations
  for each row
  when (new.image_version is distinct from old.image_version)
  execute function private.notify_group_image();
