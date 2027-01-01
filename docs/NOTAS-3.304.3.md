# Moov 3.304.3

- Reação corrigida no servidor: a reação gravava no banco, mas a função quebrava ao ler a resposta vazia da escrita e devolvia erro, então a tela mostrava "Não foi possível reagir" mesmo com a reação salva. O mesmo valia para fixar mensagem. Função `social` publicada (v17), segredos e origens preservados.
- Selo de reação inteiro visível, sem corte na borda da bolha nem sobrepor o composer (respiro abaixo da última mensagem).
- Citação (resposta) compacta, proporcional ao conteúdo.
- Ações da mensagem só na mensagem sob hover ou foco visível.
- Coluna da conversa contida no PC (largura máxima alinhada entre mensagens e composer), sem quebrar o mobile.
- Histórico continua paginado: últimas 50 mensagens, mais 50 ao rolar para cima.
