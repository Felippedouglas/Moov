# Moov 3.287.0

- As rotas `/tv` e `/music` agora abrem o Moov direto no aplicativo correspondente, também com barra no final e quando o site fica num subcaminho. Antes, acessar esses endereços num servidor de arquivos estáticos retornava erro 404, porque só existia a página inicial. As páginas das rotas são geradas automaticamente a partir da página principal, o modo offline passou a incluí-las e alternar entre TV e Music mantém o endereço correto.
