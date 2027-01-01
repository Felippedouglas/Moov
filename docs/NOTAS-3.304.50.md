# Moov 3.304.50

## Varredura de botões em todo o app

- Inventário completo (TV, Music, Social, Perfil, painel,
  login, diálogos, player, miniplayer e catálogo): mais de
  cem classes de botão e 87 valores de fundo diferentes.
- Todos os fundos, hovers, focos e bordas de botão agora
  apontam para os tokens de `app/shared/buttons.css` — o
  estilo mora num arquivo só, sem fundo solto espalhado.
- Diferenças intencionais viraram variantes nomeadas no
  mesmo arquivo: branco do catálogo e do play, play
  vermelho (com gradiente), sobre mídia/backdrop,
  superfícies por profundidade, chip sólido, estados suaves
  e marca do Discord. Layout aprovado não foi redesenhado.
- As páginas geradas de Music e TV agora também carregam o
  `buttons.css` (antes só a página principal carregava).
