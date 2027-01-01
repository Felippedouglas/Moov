# Moov 3.304.34

- Grupo cujo último membro ativo sai é apagado por completo do
  banco (conversa, mensagens, reações, fixadas e imagem), na
  mesma transação (migração 0024). Conversa pessoal não muda.
  A confirmação avisa quando você é o último membro.
- Grupo que fica sem membro ativo por exclusão de conta também
  é apagado.
- Excluir uma conta pelo painel agora apaga também o avatar
  dela do armazenamento de arquivos (antes ele ficava para
  trás, pois excluir o usuário não apaga arquivo).
