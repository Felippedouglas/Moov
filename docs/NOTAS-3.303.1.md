# Moov 3.303.1

Correções no Painel do administrador.

## Layout de Contas e membros

- O cartão de uma conta com muitos botões (por exemplo, com pedido
  de renovação aguardando) espremia o nome e os dados numa coluna
  vertical, letra por letra. Agora o bloco de texto tem largura
  mínima de leitura e os botões quebram para baixo quando não
  cabem ao lado, no PC e no celular. A aba Códigos de cadastro usa
  o mesmo cartão e recebe a mesma correção.

## Senha do painel: limite só para tentativas incorretas

- O limite de 5 tentativas por hora para confirmar a senha do
  painel contava também os acertos. Agora só a senha errada conta;
  acertar não consome o limite e limpa o contador de falhas da
  hora. A proteção continua: 5 senhas erradas por hora (na conta e
  no endereço) barram novas tentativas até a hora virar, com o
  bloqueio progressivo em caso de reincidência.
- Migração 0019 aplicada no servidor e função `social` publicada
  (v9). A migração 0018, que já estava aplicada, entra neste pacote
  para o repositório ficar completo.
