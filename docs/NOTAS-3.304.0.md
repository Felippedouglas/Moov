# Moov 3.304.0

- Mensagens redesenhadas como chat profissional: bolhas (próprias à direita em vermelho, dos outros à esquerda), agrupamento de mensagens seguidas do mesmo autor, avatar só no fim do grupo, nome do autor em grupos, hora dentro da bolha e separador de dia discreto.
- Conversa cronológica: mensagem antiga em cima, nova embaixo, rolando para o fim ao abrir, enviar e receber; rolar para cima carrega o histórico mantendo a posição.
- Ações da mensagem (reagir, responder, fixar, copiar, editar, apagar) fora da bolha: aparecem no hover/foco no PC e com toque longo no celular. Reações viram selo sobreposto à bolha, com contagem.
- Cabeçalho da conversa com avatar, nome e nº de membros em grupo; buscar/opções viraram botões de ícone discretos.
- Lista de conversas com avatar (foto quando houver), prévia da última mensagem, hora/data à direita, selo de não lidas e destaque da conversa aberta.
- Composer novo: campo arredondado que cresce com o texto, Enter envia e Shift+Enter quebra linha, botão de enviar circular só ativo com texto. Mensagem que falha fica na conversa com "Tentar de novo"; carregando mostra skeleton discreto.
- Removido o botão "+" de compartilhar no chat e tudo associado no cliente: painel de compartilhar (filme/série/música/álbum/playlist/artista), busca de títulos no composer, rascunho de compartilhamento e filtro/ordenação por tipo na busca da conversa. Mensagens antigas já compartilhadas continuam legíveis na conversa; o servidor não foi alterado (o campo continua lá para o sistema futuro).
- Sem biblioteca nova: a react-bits é React e o Moov é vanilla JS; as microinterações (entrada da bolha, hover das ações, skeleton) foram refeitas em CSS puro, respeitando `prefers-reduced-motion`. Ícones `reply` e `smile` entraram na biblioteca única (`app/shared/icons.js`).
