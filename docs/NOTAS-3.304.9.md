# Moov 3.304.9

- Busca da conversa ("Buscar nas mensagens…") sem o arco/borda estranho perto da direita: era uma regra antiga que dava borda própria ao campo dentro da pílula de busca, desenhando um segundo contorno. Agora é um contorno só, o da pílula, com o mesmo foco dos outros campos. A mesma correção vale para "Buscar conversa ou grupo…" e "Buscar entre seus amigos…", que tinham o mesmo padrão.
- Busca alinhada à coluna da conversa: mesma largura máxima (1100px) e margens das mensagens e do campo de digitar, com o contador e o X dentro da coluna. No celular continua ocupando a largura útil.
- Contador da busca honesto: a busca filtra só as mensagens já carregadas na tela, sem ler o banco nem carregar o histórico. O rótulo agora diz "3 carregadas" (e, filtrando, "X de Y carregadas") em vez de "3 mensagens".
