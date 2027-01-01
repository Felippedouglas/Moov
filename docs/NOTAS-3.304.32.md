# Moov 3.304.32 — Imagem do grupo, cifrada, trocável por qualquer membro

- Novo item "Imagem do grupo" no menu de opções da conversa
  em grupo. **Qualquer membro ativo** pode definir, trocar ou
  remover a imagem — diferente de renomear e de mudar os
  membros, que seguem só de quem criou o grupo. A trava é no
  servidor (participante ativo de grupo + membro ativo da
  conta); quem não participa não lê nem troca.
- A foto é recortada quadrada e reduzida **neste aparelho**
  antes de enviar (até 512×512, JPEG; teto de 256 KiB
  decodificados, revalidado no servidor com tipo e
  assinatura do arquivo: JPEG/PNG/WebP).
- No banco a imagem fica **cifrada com AES-256-GCM**, no mesmo
  modelo das mensagens: chave versionada só no ambiente da
  função `social`, nonce aleatório por imagem, tabela
  separada (`conversation_images`) com RLS fechado e RPC só
  `service_role`. **Sem URL pública**: a decifragem acontece
  só no servidor, para participante ativo. Limite honesto:
  não é criptografia de ponta a ponta — protege contra
  vazamento isolado do banco; quem controla o servidor/função
  consegue decifrar, como nas mensagens.
- A lista de conversas carrega só metadados leves (tem
  imagem? qual versão?); o conteúdo é buscado **uma vez por
  versão** e fica em cache só na memória da sessão — não
  relê a cada abertura e não grava imagem decifrada no
  aparelho. Sem imagem, volta o ícone do grupo.
- Troca/remover avisa os outros membros pelo tempo real
  (aviso mínimo, só o id da conversa); com Mensagens aberta,
  a lista e o avatar atualizam sozinhos. Sem a página aberta,
  aparece na próxima abertura.
- Servidor: migração `0023_imagem_grupo_cifrada.sql` aplicada
  e função `social` republicada com segredos e origens
  preservados. Testado com as contas de teste no grupo de
  teste: membro não-dono definiu, leu e removeu a imagem;
  não-participante foi recusado.
- Mobile: no modal de Mensagens em largura estreita, o X de
  fechar ficava sobreposto ao botão de novo amigo/grupo no
  topo da lista. O topo da lista agora reserva o mesmo espaço
  do cabeçalho da conversa (60px), e os dois botões ficam lado
  a lado, na mesma linha e tamanho. Vista da conversa e
  painel admin conferidos na mesma largura: o X não cobre
  nada (ambos já reservavam esse espaço).
