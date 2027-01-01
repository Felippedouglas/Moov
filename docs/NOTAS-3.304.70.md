# Moov 3.304.70

## Download rápido

- Causa da lentidão: o link direto bate no teto de ~1 MiB do googlevideo (403 entre 1048576 e 1179648 bytes em todos os clientes) e o app repetia os quatro clientes em duas passadas, com esperas, antes de cair no HLS — minutos por faixa.
- Download puro agora busca ranges de 256 KiB em paralelo (4 trabalhadores), sem respiro entre pedidos.
- 403 repetido no mesmo ponto já com ~1 MiB baixado é reconhecido como o teto: aborta na hora com o parcial guardado e o HLS assume, sem repetir clientes nem segunda passada. Cliente que falha antes do teto ainda passa o ponto para o próximo, retomando do offset já baixado.
- HLS (resgate) baixa os segmentos em paralelo (6 trabalhadores, ordem preservada), sem respiro — antes era um a um.
- Reprodução intacta: quem toca enquanto baixa segue sequencial e ordenado, primeiro trecho de 32 KiB, com a mesma detecção rápida do teto.
