# Ativar os dígitos dos códigos de cadastro no painel

A partir da 3.302.8 o painel do administrador mostra os 4 dígitos de
cada código de cadastro, com estado (ativo, esgotado ou excluído),
usos restantes, data e botão de copiar nos ativos.

Segurança: o banco **nunca** guarda o código em texto puro. Ele
guarda o HMAC (que valida o código no cadastro) e o código cifrado
com AES-GCM. A chave é derivada do `MOOV_INVITE_PEPPER`, segredo que
só existe no ambiente da função Edge `social`. A decifragem acontece
na função, somente para admin autenticado. Nenhum segredo novo é
necessário.

Códigos criados antes da ativação não têm os dígitos guardados de
forma recuperável: no painel eles aparecem como "Código não
exibível (criado antes)". Para ter um código exibível, crie um novo
depois de ativar.

## Passo a passo (nesta ordem)

1. **Migração no banco**
   - Supabase Dashboard → SQL Editor → New query.
   - Cole todo o conteúdo de
     `backend/supabase/migrations/0014_signup_invite_code_ciphertext.sql`
     e clique em Run. Deve terminar sem erro.
   - Isso só adiciona a coluna do texto cifrado e a nova assinatura
     da RPC de criação. O app e a função atuais continuam
     funcionando nesse meio-tempo.

2. **Publicar a função `social` atualizada**
   - O código-fonte completo está em
     `backend/supabase/functions/social/` (antes ele não estava no
     repositório; agora fica versionado junto).
   - Com a Supabase CLI, a partir da pasta `backend/supabase`:
     `supabase functions deploy social --project-ref coxstdnmkkwxvgcfxyqj --no-verify-jwt`
   - O `--no-verify-jwt` é obrigatório: o cadastro por convite é sem
     sessão e cada operação autentica no servidor, como hoje. Sem
     essa flag, o cadastro quebra.
   - Não mexa nos segredos da função: nenhum novo é necessário.

3. **Conferir**
   - Abra o Moov → Painel do administrador → Códigos de cadastro.
   - Crie um código novo: ele aparece na lista com os dígitos e o
     botão de copiar.
   - Os códigos antigos continuam listados com estado, usos e data,
     marcados como não exibíveis. Exclua o antigo se não for mais
     usar e passe o novo para a pessoa.

Se pular o passo 1 e publicar a função primeiro, nada quebra: o
painel lista sem dígitos e a criação usa a assinatura antiga, mas
os códigos criados nesse intervalo também nascem não exibíveis.
Por isso a ordem acima é a recomendada.
