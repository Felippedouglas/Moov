# Moov 3.304.60

## Espelho: minuto acompanhando a origem

- O progresso do aparelho espelho agora anda junto com o
  aparelho que está tocando, segundo a segundo: ao receber
  um estado novo, o espelho guarda a posição com o relógio
  local e extrapola daí, ressincronizando a cada atualização
  (sem depender de publicação a cada segundo nem do relógio
  do outro aparelho).
- Correção da causa do atraso: o tick do player sobrescrevia
  o progresso do espelho com a posição da faixa local pausada
  (origem em 2:39 e espelho preso em 1:45). Em modo espelho,
  o progresso exibido é só o do outro aparelho.
- Ao trocar de música na origem, o espelho zera o progresso
  e anda a partir da posição real da nova faixa.

## Baixar app no mobile

- O botão só com ícone vira círculo perfeito (44×44, raio
  total); antes ficava achatado/oval (40×44).
