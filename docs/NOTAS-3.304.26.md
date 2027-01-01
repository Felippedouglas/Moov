# Moov 3.304.26

- Corrigido o piscão das mensagens ao enviar: a conversa inteira era redesenhada (`innerHTML` novo) três vezes por envio — mensagem otimista, confirmação do servidor e eco do tempo real (que reconstruía a página toda) — e cada redesenho reiniciava a animação de entrada de todas as bolhas.
- Agora o feed reaproveita os nós já na tela: enviar, receber, reagir e editar atualizam só a mensagem afetada, sem redesenhar a conversa, sem perder rolagem, foco do compositor ou menus abertos. O tempo real repinta no lugar, sem reconstruir a página de Mensagens; listas laterais e barra de fixada só trocam o HTML quando o conteúdo muda.
- Animação suave de entrada só na mensagem nova (minha ou de outro usuário), respeitando `prefers-reduced-motion`. Abrir/trocar de conversa e carregar mensagens antigas não animam.
- "Membros" do grupo agora abre em modal (padrão do app), em vez de expandir espremido dentro do menu de opções: lista com avatar e seleção clara, contador, salvar só com pelo menos 2, cancelar, fecha por X, fora, Esc e voltar. No menu fica só o item "Membros (n)".
