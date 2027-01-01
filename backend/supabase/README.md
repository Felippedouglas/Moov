# Moov — migrações do banco (preparação)

SQL para Supabase (Postgres), preparado localmente. **Nada foi aplicado em
nuvem** e não há segredos nestes arquivos.

## Ordem

1. `migrations/0001_profiles.sql` — `pgcrypto`, schema `private` não exposto,
   perfis (sem e-mail) e criação automática do perfil no cadastro.
2. `migrations/0002_social.sql` — convite de 4 dígitos (só HMAC), pedidos de
   amizade com aceite manual, amizades e bloqueios.
3. `migrations/0003_conversations_messages.sql` — conversas (DM canônica e
   grupos), membros com estados por usuário, mensagens criptografadas,
   reações e pins.
4. `migrations/0004_rate_limits_audit.sql` — rate limits por HMAC e auditoria
   mínima.
5. `migrations/0005_rls_deny_by_default.sql` — RLS em tudo, **sem policies**:
   `anon`/`authenticated` não acessam nada diretamente.

`tests/rls_check.sql` — consultas de conferência para rodar depois de aplicar
em um projeto de teste (esperado: RLS ativo em todas, zero policies).

## Regras que o servidor precisa cumprir (Edge Functions/RPCs)

- Acesso às tabelas só com **service role** no servidor; a chave publicável do
  cliente não lê tabela sensível nenhuma.
- **Convite de 4 dígitos**: gerar com CSPRNG no servidor, gravar só
  `HMAC-SHA256(código, pepper)` com pepper fora do banco, validade de 30 dias,
  regenerar revoga o anterior (revogar expirados antes de inserir, por causa
  da unicidade entre ativos), resposta sempre genérica, aceite manual,
  limite de 3–5 códigos distintos/hora por conta e IP (máximo 10), bloqueio
  progressivo/Turnstile após falhas. Bloqueio impede pedido mesmo com código
  novo.
- **Mensagens**: criptografar no servidor com AES-256-GCM, nonce aleatório de
  12 bytes por mensagem, chave versionada fora do banco; `sender_id` vem da
  sessão, nunca do cliente; `client_mutation_id` garante idempotência;
  exclusão apaga o `ciphertext` e mantém tombstone. Isso protege contra
  vazamento isolado do banco, mas **não é E2EE**.
- Toda operação valida amizade, bloqueio, participação ativa
  (`left_at is null`), papel no grupo e autoria antes de ler/escrever.
- Nunca gravar código de convite, token, senha, e-mail ou conteúdo de
  mensagem em `audit_events.metadata` nem em logs. IP só como HMAC.
- Limpezas periódicas no servidor: códigos expirados, pedidos expirados,
  janelas antigas de `rate_limits` e retenção de `audit_events`.

## Antes de aplicar

- Criar projeto Supabase novo (não usar o Firebase antigo nem reaproveitar
  projeto de outro app).
- Não expor o schema `private` na API.
- Testar com três contas (A, B, C): acesso cruzado, convite, bloqueio,
  DM duplicada, reenvio idempotente e exclusão/exportação de conta.
