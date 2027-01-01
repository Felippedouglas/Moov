# Moov 3.304.58

## Sincronização entre dispositivos rápida

- Abrir em outro aparelho já mostra o que está tocando:
  presença publicada na hora ao abrir, logar, voltar ao
  foco ou à rede, sem esperar heartbeat.
- Troca de música, play/pause e busca de posição aparecem
  no espelho praticamente na hora: o aviso em tempo real
  carrega o estado enxuto e a tela pinta sem buscar de novo.
- Canal em tempo real com vigia: join recusado, token
  vencido ou rede que cai sem fechar reconectam em poucos
  segundos; sem o canal, a reserva sincroniza a cada 4s
  (antes eram 20–60s de espera).
- "Ouvir aqui" rápido: a origem age direto pelo aviso, a
  resposta acorda a espera na hora e o teto caiu para 4s
  com reserva pelo último estado.
- O espelho pré-carrega a faixa atual (inteira, respeitando
  a economia de dados) e resolve o link da próxima: ao
  transferir, o som começa em poucos segundos, mesmo em
  redes diferentes.
- Publicar ficou leve: a fila só viaja quando muda, a lista
  de aparelhos vem enxuta e o servidor não revalida tudo a
  cada operação de dispositivo.
- Aparelho em segundo plano não some mais da lista à toa
  (presença expira em 150s, heartbeat de 15s).
