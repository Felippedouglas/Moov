# Moov 3.302.8

- Painel do administrador: cada código de cadastro passa a mostrar os 4 dígitos, junto do estado (ativo, esgotado ou excluído), usos restantes e data, com botão de copiar só com ícone nos códigos ativos. Assim dá para saber qual código passar para a pessoa sem anotar na criação.
- Segurança: o banco não guarda o código em texto puro. Além do HMAC que valida o cadastro, o código fica cifrado com AES-GCM, com chave derivada de segredo que só existe no ambiente da função `social`; a decifragem acontece no servidor, só para admin autenticado.
- Para ativar no servidor: aplicar a migração `backend/supabase/migrations/0014_signup_invite_code_ciphertext.sql` e depois publicar a função `social` atualizada (código-fonte agora em `backend/supabase/functions/social/`). Passo a passo em `backend/supabase/ATIVACAO-CODIGOS-NO-PAINEL.md`.
- Códigos criados antes da ativação não têm dígitos recuperáveis e aparecem como "Código não exibível (criado antes)"; crie um novo depois de ativar. Antes da ativação, o painel continua funcionando como antes, sem dígitos.
