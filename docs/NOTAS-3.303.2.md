# Moov 3.303.2

## Conta nova já entra com 6 meses de acesso

- Quem cria a conta com um código de cadastro já nasce com
  membro ativo por 6 meses corridos, contados da criação da
  conta. Não precisa mais ativar a conta nova no Painel do
  administrador.
- No painel, em Contas e membros, a conta nova aparece como
  "Membro ativo até" a data de vencimento, como qualquer outro
  membro. Bloquear, remover, estender e aprovar renovação
  continuam funcionando do mesmo jeito depois.
- Contas que já existiam não mudam: quem estava sem membro ou
  com pedido de renovação aguardando continua como estava,
  para decisão no painel.
- Se a ativação inicial falhar por algum problema no servidor,
  a conta é criada do mesmo jeito e a pessoa cai na tela de
  pedir renovação, como antes; o admin ativa pelo painel.
- Migração 0020 aplicada no servidor e função `social`
  publicada.

## Senha do painel: uma vez por sessão do app

- Confirmar a senha do Painel do administrador agora vale
  enquanto o app estiver aberto: sair do painel e voltar não
  pede a senha de novo. Fechar e reabrir o app pede outra vez,
  e sair da conta também encerra a confirmação na hora.
- A confirmação fica só na memória do app, nada fica salvo no
  aparelho. No servidor ela tem um teto de 12 horas, para não
  ficar valendo para sempre se o app ficar aberto por dias.
- O limite de tentativas continua o mesmo: só senha errada
  conta, 5 por hora.
