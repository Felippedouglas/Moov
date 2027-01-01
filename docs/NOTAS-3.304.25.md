# Moov 3.304.25

- Reversão da 3.304.24: as URLs voltam a usar hash (`/#/music`, `/#/tv/serie/123`), exatamente como na 3.304.23. A versão sem hash quebrou o carregamento dos estilos ao recarregar no servidor local, então o hash fica.
- Removido o que a 3.304.24 tinha adicionado: base dinâmica no `index.html`, `app/404.html` e o fallback de navegação no service worker. Se o `app/404.html` continuar na pasta após extrair (zip não apaga arquivo), pode excluir — com hash ele não é usado.
- Todo o resto mantido: selo de conversas não lidas na aba Conversas, menu da conta sem acender o home, selos do envelope e de Amigos.
- Versão nova para o service worker atualizar e sair da tela quebrada da 3.304.24: extrair e recarregar a página (se ainda vier sem estilo, recarregar mais uma vez ou abrir pela raiz `/`).
