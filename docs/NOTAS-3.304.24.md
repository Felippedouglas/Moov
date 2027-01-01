# Moov 3.304.24

- URLs sem #: `/music`, `/tv/serie/123`, `/tv/mensagens` (antes `/#/music`). Links antigos com # continuam abrindo e são convertidos para a URL limpa na abertura.
- Histórico intacto: voltar/avançar, botões do mouse, rolagem restaurada, modais fechando no voltar e alternar TV/Music mantendo cada lado onde estava.
- Recarregar em rota interna: o `index.html` resolve os arquivos a partir da raiz do app; na hospedagem estática (GitHub Pages), o novo `404.html` devolve a rota para a raiz na primeira visita e, depois dela, o service worker entrega a interface guardada também quando o servidor responde 404. Limite: servidor local sem fallback e sem servir o `404.html` (ex.: servidor de arquivos puro) ainda responde 404 ao recarregar numa rota profunda como `/tv/serie/123` — navegar dentro do app não é afetado.
