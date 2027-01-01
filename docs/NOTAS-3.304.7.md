# Moov 3.304.7

- Mensagens próprias de volta à direita (vermelhas) e as dos outros à esquerda, em conversa pessoal e em grupo. A 3.304.5 tinha jogado as próprias para a esquerda ao ancorar as ações na bolha: a linha era invertida e o alinhamento ao fim apontava para o lado errado.
- Ações continuam coladas ao lado da bolha (nas próprias, à esquerda dela; nas dos outros, à direita), separador de dia centrado e coluna da conversa em 1100px no PC, sem mudança.
- Fixar mensagem corrigido no servidor (migração 0022, já aplicada): a função do banco que fixa abortava por uma coluna ambígua só no caminho de fixar — desfixar já funcionava e nada ficava gravado. Não precisa publicar função nova; já vale sem extrair o ZIP. O aviso de erro agora distingue fixar de desfixar.
- Loading skeleton na página de Mensagens: ao abrir sem cache, a lista de conversas/amigos e a área da conversa nascem como esqueleto no mesmo layout (mesmo brilho dos outros skeletons do app), em vez de tela em branco até a rede responder. Com cache, abre direto no conteúdo, sem piscar; no celular segue a vista atual (lista ou conversa) e respeita a preferência de movimento reduzido.
