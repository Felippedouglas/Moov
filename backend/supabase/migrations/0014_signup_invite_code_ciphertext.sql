-- 0014: dígitos do código de cadastro visíveis no painel do admin,
-- sem texto puro no banco.
--
-- A função Edge `social` guarda, além do HMAC (que valida o código),
-- o código cifrado com AES-GCM. A chave é derivada do
-- MOOV_INVITE_PEPPER, segredo que só existe no ambiente da função;
-- ela nunca entra no banco nem no app. Quem ler esta tabela vê só
-- HMAC + texto cifrado. A decifragem acontece na função, somente
-- para admin autenticado (requireAdmin, ID vindo do token).
--
-- Códigos criados antes desta migração ficam com code_ciphertext
-- nulo: os dígitos deles não são recuperáveis e o painel mostra
-- isso. Crie um código novo para ter um código exibível.
--
-- Ordem segura de ativação: rode esta migração primeiro e só depois
-- publique a função `social` atualizada. A função antiga continua
-- funcionando depois da migração (a assinatura antiga da RPC é
-- mantida), e a função nova também tolera a migração ainda não
-- aplicada (lista sem dígitos, criação pela assinatura antiga).

alter table public.signup_invite_codes
  add column if not exists code_ciphertext text;

-- Formato: base64 de IV (12 bytes) + texto cifrado AES-GCM de um
-- código de 4 dígitos. O limite de tamanho evita lixo na coluna.
alter table public.signup_invite_codes
  drop constraint if exists signup_invite_codes_code_ciphertext_len;
alter table public.signup_invite_codes
  add constraint signup_invite_codes_code_ciphertext_len
  check (code_ciphertext is null or char_length(code_ciphertext) between 20 and 128);

-- RLS continua ligado e sem políticas (deny by default), como nas
-- migrações anteriores: anon/authenticated não leem nem escrevem
-- nesta tabela. Reafirmado aqui para a coluna nova nascer fechada.
alter table public.signup_invite_codes enable row level security;
revoke all on public.signup_invite_codes from public, anon, authenticated;

-- Nova assinatura da RPC de criação, com o texto cifrado. A
-- assinatura antiga (sem p_code_ciphertext) é mantida de propósito
-- para a função antiga seguir funcionando durante a transição.
create or replace function public.moov_admin_create_signup_invite(
  p_admin_id uuid,
  p_code_hmac bytea,
  p_pepper_version integer,
  p_label text,
  p_max_uses integer,
  p_expires_at timestamp with time zone,
  p_code_ciphertext text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare v_id uuid;
begin
  if not public.moov_is_admin(p_admin_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.signup_invite_codes
     set revoked_at = now()
   where code_hmac = p_code_hmac
     and pepper_version = p_pepper_version
     and revoked_at is null
     and use_count >= max_uses;
  insert into public.signup_invite_codes
    (code_hmac, pepper_version, label, max_uses, expires_at, created_by, code_ciphertext)
  values (p_code_hmac, p_pepper_version, nullif(btrim(p_label), ''),
          least(greatest(p_max_uses, 1), 100), null, p_admin_id,
          nullif(btrim(p_code_ciphertext), ''))
  returning id into v_id;
  return v_id;
exception when unique_violation then
  return null;
end;
$function$;

-- Só service_role executa (a função Edge), como as outras RPCs.
revoke all on function public.moov_admin_create_signup_invite(
  uuid, bytea, integer, text, integer, timestamp with time zone, text)
  from public, anon, authenticated;
grant execute on function public.moov_admin_create_signup_invite(
  uuid, bytea, integer, text, integer, timestamp with time zone, text)
  to service_role;
