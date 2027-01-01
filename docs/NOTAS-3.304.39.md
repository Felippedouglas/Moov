# Moov 3.304.39 — Perfil no modal grande

- A Conta/Perfil abre no mesmo modal grande de Mensagens e do
  painel do administrador, por cima de todo o app: fecha pelo X,
  clique fora, Esc e voltar do mouse, sem botão voltar ao lado
  do título.
- Mesmo padrão clean: título à esquerda na altura do X,
  conteúdo ocupando a largura do modal (até 1320px, igual ao
  painel), conta em cartão limpo (foto, trocar/remover foto,
  sair da conta) e seções sem a barrinha vermelha.
- Nada some: artistas favoritos, já vistos, diário de vistos
  (filtros, busca e exportar), títulos ocultos, vistos por
  último e sobre e privacidade continuam como estavam; clicar
  num título/pessoa/Sobre fecha o Perfil e abre no TV.
- Loading skeleton ao abrir, igual Mensagens/painel, com
  mínimo breve para não piscar.
- No celular, 100% da tela com área segura (título/X abaixo da
  barra de status/notch, fim acima da barra de gestos, laterais
  recuadas em paisagem), igual aos outros dois modais.
- Alternar TV/Music fecha o Perfil, como já fechava Mensagens
  (antes ele ficava aberto sobre o outro lado); a entrada dele
  no histórico é substituída pela do destino, então o voltar
  não o reabre. Navegação principal continua fechando, o menu
  da conta continua igual (incluindo abrir o painel do
  administrador a partir dele, sem fantasma de histórico) e o
  home não acende com o modal aberto.
