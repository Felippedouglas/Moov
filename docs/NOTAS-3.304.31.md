# Moov 3.304.31 — Modal grande fecha com um clique e skeleton em toda abertura de Mensagens

- Causa dos 2–3 cliques para fechar o modal de Mensagens
  depois de várias ações: cada modal interno (Novo amigo,
  Novo grupo, Membros) empilhava uma entrada no histórico,
  e fechar pela interface só apagava a marca dela — a
  entrada duplicada ("fantasma") ficava. Fechar o modal
  grande consumia um fantasma por clique, sem nada
  acontecer na tela. O mesmo valia para o menu da conta e
  para o modal padrão abertos sobre página global.
- Correção: camada sobre página global não empilha mais
  entrada — só marca a entrada atual. Fechar pela
  interface apaga a marca; o voltar do mouse fecha só a
  camada do topo (modal interno primeiro, depois o modal
  grande) e retorna à mesma entrada, sem fantasmas e sem
  perder o avançar. X, clique fora e Esc fecham o modal
  grande de uma vez, sempre, independente das ações
  anteriores.
- Painel do administrador conferido no mesmo esquema:
  ações internas (criar código, menu da conta) não deixam
  fantasma, X/fora/Esc fecham de uma vez e o voltar fecha
  só o painel, ficando na tela onde estava.
- Skeleton de Mensagens em toda abertura do modal, não só
  na primeira da sessão: abrir mostra o esqueleto enquanto
  carrega/atualiza e troca pelo conteúdo quando pronto,
  com um mínimo breve (350 ms) para não piscar conteúdo
  velho; com cache fresco a espera é só esse mínimo.
  Redesenho com a página já aberta (tempo real) continua
  sem esqueleto.
