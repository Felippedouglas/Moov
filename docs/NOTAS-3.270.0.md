# Moov 3.270.0

- Mensagens e pedidos de amizade em tempo real: quando algo novo
  chega, o app avisa na hora ("Nova mensagem", "Novo pedido de
  amizade") e atualiza a conversa aberta, sem ficar recarregando.
  O aviso viaja por canal privado da própria conta e leva só o tipo
  do evento — o conteúdo da mensagem continua protegido e é lido
  pelo caminho autenticado de sempre.
- Foto de perfil: em Perfil > Conta, "Trocar foto" envia a imagem
  (reduzida no aparelho antes de subir) e ela passa a aparecer no
  topo e no Perfil; "Remover foto" apaga. Só a própria pessoa altera
  a própria foto, com limite de tamanho e formato no servidor.
- A ativação dos dois depende de aplicar a migração preparada no
  provedor de contas; até lá, nada é fingido e o restante segue igual.
