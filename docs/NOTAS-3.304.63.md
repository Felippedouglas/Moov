# Moov 3.304.63

## Espelho: tudo troca junto, sem informação da faixa anterior

- Ao trocar de música no aparelho que está tocando, o espelho
  atualiza tudo de uma vez: capa, título, artista, duração,
  posição, letra (linha atual, prévia e aba de letra), seções
  do player, fila e cor de fundo — no player, miniplayer,
  expandido e lateral.
- A falha era intermitente, corrida de estados: o player
  pintava a faixa local pausada e o espelho sobrescrevia por
  cima; repinturas locais e assíncronas (capa, cor, letra)
  resolvendo tarde vazavam a faixa anterior. Agora há uma
  fonte só (a faixa exibida) e uma pintura só.
- Estados publicados ganham sequência por sessão: estado velho
  que chega depois do novo (lista x tempo real, rede fora de
  ordem) é descartado sem depender de relógio entre aparelhos.
  O otimismo dos controles não envenena mais essa ordem.
- A origem não publica mais estado híbrido na transição
  (faixa nova com posição/duração da anterior), e o estado se
  corrige sozinho durante o carregamento.
- Estado corrigido da mesma faixa (capa/duração) repinta em
  vez de ser descartado como igual.

## Dispositivos: cartões limpos

- Cartões de aparelho sem capa e sem nome da música/cantor:
  só nome do aparelho, estado (Tocando agora/Pausado/Nada
  tocando), selo "Este aparelho" e "Ouvir aqui", na lateral
  do PC e na tela cheia.
