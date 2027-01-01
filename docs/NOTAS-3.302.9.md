# Moov 3.302.9

- Painel do administrador: cada código de cadastro agora mostra
  quem usou (nome, e-mail e data/hora) ou que ainda não foi usado,
  junto dos dígitos, do estado e dos usos restantes.
- O registro é feito no servidor quando o cadastro por convite dá
  certo; cadastro que falha não deixa registro falso.
- Usos anteriores a esta versão não têm registro de quem usou, e o
  painel diz isso.
- Backend: migração `0015_signup_invite_uses.sql` e função `social`
  atualizada, já aplicadas no Supabase. A lista do painel continua
  sendo uma consulta só, ao abrir o painel.
