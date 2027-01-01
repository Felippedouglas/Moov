# Moov 3.304.30 — Menu da conversa corrigido e seleção de amigos sem checkbox

- Menu dos três pontos da conversa (Fixar conversa, Silenciar,
  Arquivar, Renomear grupo, Membros, Sair do grupo): os itens
  estavam espremidos à esquerda, com o texto quebrando em
  várias linhas e metade do menu vazia. Causa: a regra do
  botão redondo dos três pontos (40×40 px, borda e fundo)
  alcançava os itens do menu, porque o painel mora dentro
  das ferramentas do cabeçalho. A regra agora vale só para o
  botão. Menu com largura pelo conteúdo, itens ocupando a
  largura toda, ícone e texto numa linha só, hover na linha
  inteira e "Sair do grupo" vermelho sem vazar.
- Mesmo padrão conferido nos outros menus: opções da
  mensagem e menu do amigo ganharam linha única sem quebra
  e largura toda (o do amigo, largura pelo conteúdo); menu
  Novo amigo/Novo grupo e menus do painel do administrador
  já estavam certos e não mudaram.
- Modal "Novo grupo": sem checkbox. Cada amigo é um chip
  com a imagem dele à esquerda do nome; selecionado aparece
  pelo visual (fundo e borda vermelhos, com um check
  discreto). Botão com `aria-pressed`, teclado igual.
- Modal "Membros do grupo": mesmo padrão — sem checkbox,
  avatar à esquerda do nome (já tinha), seleção pelo visual
  com check discreto, contador e salvar com mínimo de 2
  iguais.
