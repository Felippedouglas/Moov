# Moov 3.304.62

## Dispositivos: cartão sem estourar a largura

- O cartão do aparelho que está tocando não estoura mais a
  largura da tela/lateral: título longo agora trunca com
  reticências dentro do cartão, com respiro lateral dos dois
  lados, tanto na tela cheia estreita quanto na lateral do PC.
- Causa: a lista de aparelhos era uma grade sem coluna travada,
  então o título longo esticava a coluna além do contêiner e o
  cartão cortava na borda direita. Coluna travada em
  `minmax(0, 1fr)` e textos com largura mínima zero truncando.

## Social: ícone de pessoas preenchido no topo

- O ícone de duas pessoas do botão Social no topo (Music e TV)
  agora é preenchido (sólido), não só contorno.
- Nova variante `users-filled` na biblioteca única de ícones,
  mesmo desenho e tamanho do `users`; os outros usos de pessoas
  (novo grupo, membros, atalho no Perfil) continuam em contorno.
