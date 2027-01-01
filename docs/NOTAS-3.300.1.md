# Moov 3.300.1

## Conta e segurança

- A sessão da conta não fica mais em texto puro no armazenamento do aparelho: ela é cifrada (AES-GCM) com uma chave não extraível guardada no IndexedDB, então copiar o armazenamento do app não entrega os tokens de acesso. A sessão já salva é migrada automaticamente na primeira abertura, sem precisar entrar de novo.
