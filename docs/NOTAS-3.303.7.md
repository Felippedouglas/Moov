# Moov 3.303.7

- Mensagens > Amigos: corrigido o "Pedido não encontrado" ao clicar em Aceitar (e Recusar). Os botões enviavam o id do usuário, mas o servidor espera o id do pedido; agora enviam o id do pedido, e as funções de aceitar/recusar também resolvem o pedido a partir da lista carregada, por segurança.
- Sem mudança no servidor, sem migração.
