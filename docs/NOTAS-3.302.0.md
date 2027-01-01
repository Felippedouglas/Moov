# Moov 3.302.0

## Rotas e histórico (voltar/avançar)

- O Moov inteiro ganhou sistema de rotas: cada tela do TV (início, filmes, séries, canais, eventos, detalhe, pessoa, canal, evento, categorias, pesquisar, minha lista, agenda, mensagens, perfil, sobre) e do Music (início, buscar, biblioteca, configurações, artista, álbum, playlist, música, curtidas, baixadas) tem endereço próprio no hash da URL, ex.: `#/tv/serie/123`, `#/music/artista/...`.
- Botões voltar/avançar do mouse e do navegador funcionam nos dois apps, incluindo trocar entre TV e Music. No aplicativo de PC os botões laterais do mouse são tratados pelo próprio app.
- Alternar entre TV e Music abre a página inicial do destino (não fica mais em Mensagens, por exemplo) e a troca entra no histórico: voltar retorna à tela anterior.
- Recarregar ou abrir um link numa página de detalhe/artista cai na tela certa.
- Botões de voltar internos e Esc usam o mesmo histórico, sem duplicar entradas. A rolagem da tela do TV é restaurada ao voltar.

## Mensagens

- Página reorganizada no padrão do resto do app: saiu o cartão com fundo e borda arredondada que envolvia busca, lista e ações (conversas e amigos); o conteúdo fica direto sobre o fundo.
- "Novo grupo" virou ação compacta na linha das abas Conversas/Amigos, em vez de botão grande na coluna.
- Coluna de conversas mais enxuta, abas e busca em pílula, conversa aberta com destaque discreto, estado vazio com ícone e texto curto, campo de escrever arredondado. No celular, lista e conversa seguem alternando como antes.
