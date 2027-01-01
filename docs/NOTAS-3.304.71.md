# Moov 3.304.71

## Teto do direto aprendido na sessão

- Registro na 3.304.70: o teto de ~1 MiB do link direto seguia em toda faixa — o player tentava ranges direto, falhava no meio, tentava download direto de novo e só então HLS; downloads idem, faixa a faixa.
- Agora o teto, uma vez provado (403 em ~1 MiB), é lembrado por 12 horas na sessão (só em memória): reprodução, pré-carga e download vão direto para o HLS paralelo, sem tentar o direto de novo a cada faixa e sem aviso repetido. Vencido o prazo, a próxima faixa retesta o direto uma vez.
- Com o teto aprendido, a reprodução toca pelo HLS em streaming: init + segmentos entram na ordem no MediaSource enquanto o download segue em paralelo atrás — som nos primeiros segmentos, tempo até tocar rápido mantido.
- A faixa que bateu no teto troca para o HLS enquanto o buffer já tocado ainda soa e assume na posição viva, sem pausa perceptível nem recomeçar do zero.
- A última tentativa com espera (retry do download direto) não roda com o teto aprendido — a rota já foi HLS.
