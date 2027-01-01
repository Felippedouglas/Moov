# Moov 3.303.6

- Painel do administrador no app PC: a função `social` agora aceita a origem local do aplicativo em qualquer porta (localhost, subdomínios de localhost, 127.0.0.1, ::1 e esquemas do app como tauri/capacitor/asset/ipc), além da lista exata de origens da web em `MOOV_ALLOWED_ORIGINS`. A origem exata do app em modo de desenvolvimento variava e tinha ficado fora da lista reconstruída ao liberar o localhost:3000, então a verificação de administrador era recusada e o item sumia do menu.
- Isso é só CORS: toda operação continua exigindo o token da sessão e a autorização no servidor (admin continua sendo quem está em `app_admins`).
- Origem recusada agora fica registrada no log da função (só a origem), para diagnosticar sem chute.
- Função `social` publicada na v16, ativa, `verify_jwt` desligado, segredos preservados. Sem migração nova.
