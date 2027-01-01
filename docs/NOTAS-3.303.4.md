# Moov 3.303.4

## Verificação de administrador sem sumir em silêncio

- Se a verificação do acesso de administrador falhar (por
  exemplo, abrindo o Moov numa origem que o servidor não
  aceita, como um servidor local de desenvolvimento), o item
  "Painel do administrador" continua sem aparecer, mas agora
  a falha fica registrada no console do navegador com a
  origem atual, em vez de sumir sem deixar rastro.
- Abrir o menu da conta tenta verificar de novo na hora, sem
  esperar o resfriamento de 30 segundos entre tentativas
  automáticas. Se a verificação passar, o item entra no menu
  aberto, como antes.
- Nenhum aviso aparece na tela para quem não é administrador,
  e quem autoriza continua sendo o servidor.
