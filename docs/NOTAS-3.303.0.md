# Moov 3.303.0

Atualização única com Mensagens ligado ao servidor, membros e
gerenciamento de contas.

## Mensagens

- A página Mensagens agora usa o servidor de verdade: código de
  amigo registrado na conta (o código que já estava no aparelho é
  preservado se estiver livre), adicionar amigo por código,
  pedidos recebidos e enviados com aceitar e recusar, lista de
  amigos, conversas individuais e grupos, enviar e receber
  mensagens, reações, fixar, editar, apagar e compartilhar como
  já existia na tela.
- Mensagens novas chegam na hora pelo canal em tempo real, sem
  ficar consultando o banco em loop. Se o canal cair, a página
  confere de forma espaçada só enquanto estiver aberta e visível.
- Histórico paginado: abre nas últimas 50 mensagens e carrega
  mais ao rolar, nunca a conversa inteira de uma vez.
- Listas em consultas únicas em lote, sem uma consulta por
  conversa ou por amigo. Cache em memória na sessão: reabrir
  Mensagens ou trocar de aba não relê tudo.
- Mensagens gravadas cifradas no banco (AES-256-GCM), com a chave
  só no servidor. Vazamento só do banco não revela o conteúdo.
  Quem não participa da conversa ou do grupo não consegue ler.
  Não é criptografia de ponta a ponta: quem controla o servidor
  ainda consegue decifrar. Quem conversa com quem e as datas
  continuam visíveis no banco.
- Sem exclusão automática de mensagens antigas: para o uso
  previsto (poucas pessoas), não há necessidade.

## Membros e contas

- Conta nova nasce sem membro ativo: a pessoa entra, mas cai
  numa tela de bloqueio, sem acessar TV, Music ou Mensagens,
  até o administrador ativar. Administrador sempre acessa.
- Na tela de bloqueio dá para pedir renovação (um pedido por
  vez), verificar de novo e sair da conta.
- Painel do administrador pede a senha de novo antes de mexer,
  conferida no servidor com janela curta; sair do painel
  encerra a confirmação.
- Nova seção "Contas e membros" no painel: lista quem tem conta
  (e-mail censurado), estado do membro, código de cadastro que
  a pessoa usou, ativar ou estender por 7, 30, 90 ou 365 dias,
  bloquear, desbloquear, remover membro, aprovar ou recusar
  pedido de renovação, alterar o nome de exibição e excluir a
  conta (com confirmação; a conta do administrador não pode ser
  excluída).
- A trava vale no servidor, não só na tela: sem membro ativo, as
  operações sociais são recusadas e a lista da TV e o canal em
  tempo real também ficam fechados. O conteúdo de TV e Music vem
  de serviços externos no aparelho, então essa parte é fechada
  pela tela de bloqueio.
- Código de cadastro excluído e nunca usado pode ser removido
  de vez do histórico, com confirmação. Código que já foi usado
  fica registrado e o servidor recusa a remoção definitiva.
- Limites de tentativas nas operações sensíveis do painel e no
  pedido de renovação.

## Backend

- Migrações 0016 e 0017 aplicadas e função `social` publicada
  no Supabase pelo Muse, com autorização. Segredos preservados,
  nada de chave no aplicativo.
