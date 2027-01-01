# Moov 3.304.64

## Correção urgente: app abria quebrado na 3.304.63

- A 3.304.63 derrubava a abertura: biblioteca e centro vazios,
  "Nada tocando" e a versão sumia do rodapé.
- Causa: o loop de destaque da letra roda já na avaliação do
  módulo e, na 3.304.63, passou a ler o estado da letra antes
  de ele ser declarado — o módulo inteiro morria ali, antes de
  pintar biblioteca, home e versão.
- Correção: o estado da letra é declarado antes do loop, e a
  busca do aparelho tocando virou função (sem zona morta para
  o tick de 250 ms e o loop da letra na abertura).
- Verificado executando a abertura de verdade (módulo completo
  em DOM simulado): sem faixa e com fila restaurada, versão,
  biblioteca e home pintam, sem erros.

## Ouvir junto no padrão limpo dos modais

- Modal no mesmo padrão de Social/Perfil/admin/Dispositivos:
  sóbrio, hierarquia clara e respiro, sem gradiente nem brilho
  no botão vermelho.
- Botões e campos nos tokens únicos do app; rótulos alinhados
  à esquerda; divisória "ou" discreta, sem círculo.
- Sala criada sem cartão dentro de cartão: código e QR
  centrados, participantes em linhas limpas, ações padronizadas.
- Página do Ouvir junto (engrenagem) no mesmo padrão, sem o
  cabeçalho decorado.
- No celular, tela cheia com safe-area, como Dispositivos.
