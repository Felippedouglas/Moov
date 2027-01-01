# Ativação: registro de quem usou cada código de cadastro

Já aplicado no Supabase em 2026-12-31 (migração 0015 + função
`social` publicada com `verify_jwt=false`, segredos preservados).

Para reaplicar em outro ambiente, nesta ordem:

1. SQL Editor do Supabase: colar e rodar
   `migrations/0015_signup_invite_uses.sql`.
2. Publicar a função: de `backend/supabase`,
   `supabase functions deploy social --project-ref <ref> --no-verify-jwt`.
   A flag `--no-verify-jwt` é obrigatória: o cadastro por convite é
   sem sessão e cada operação autentica dentro da função.

Usos anteriores à migração não têm registro de quem usou; o painel
mostra isso. Códigos novos e cadastros novos já nascem registrados.
