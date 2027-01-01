# Moov 3.304.65

## Troca de música mais rápida

- A pré-carga da próxima faixa não espera mais a atual baixar
  inteira: com um colchão inicial baixado, ela já começa em
  paralelo. Pular rápido não cai mais numa faixa sem nada pronto.
- Se o pulo vier no meio da pré-carga, o play assume do ponto já
  baixado e a pré-carga para — sem baixar a mesma faixa duas
  vezes em paralelo disputando banda.
- O link da faixa é resolvido uma vez e reaproveitado por
  pré-carga, intenção (dedo/foco no item) e play, em vez de uma
  ida nova ao servidor em série a cada troca. Após recusa
  (403), o link continua sendo renovado de verdade.
- O primeiro trecho do áudio é menor, para o som começar antes;
  os seguintes mantêm o tamanho normal.
- Faixa já bufferizada ou em cache não repete a busca da versão
  áudio, e a conferência do arquivo local anda em paralelo com
  essa busca, não depois dela.

## Música nova sempre do começo

- Elemento de áudio reaproveitado volta ao pool já zerado e a
  posição de partida é aplicada antes do play, aguardando o
  ajuste pousar — não começa mais do minuto em que a anterior
  foi pulada.
- Erro ou pausa da faixa anterior durante a troca não empresta
  mais o minuto dela para a nova, nem no motor próprio nem no
  incorporado. Posição além da duração da faixa é descartada e
  a música começa do zero.
- Retomada explícita e transferência entre dispositivos
  continuam entrando na posição certa.
