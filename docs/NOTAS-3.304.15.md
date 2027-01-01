# Moov 3.304.15

- Correção: ao trocar de página no Moov TV, a tela do Moov Music não aparece mais no fundo durante a transição. A entrada da página do TV tinha fade (opacidade de 0 a 1) e a tela inteira do TV também entrava com fade ao alternar/voltar — como o Music fica montado atrás, ele vazava por alguns milissegundos.
- Agora a transição do TV só desliza, sem fade: a página e as seções sobem levemente sobre o fundo opaco do próprio TV, e a área de rolagem/corpo da página têm fundo sólido em toda a extensão.
- A animação de entrada da tela do TV só acontece ao alternar do Music para o TV, não a cada voltar/avançar dentro do TV.
- Caminho inverso conferido: no Music as páginas não têm fade de entrada e o layout ganhou fundo opaco próprio, então o TV também não vaza atrás. Alternância mantendo o estado de cada lado, miniplayer e demais animações sem mudança.
