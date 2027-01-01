# Moov 3.304.8

- Barra de mensagem fixada no topo da conversa (abaixo do cabeçalho): mostra a fixada mais recente, com autor e prévia, e a quantidade quando há mais de uma. Sem fixadas, a barra não aparece.
- Clicar na barra abre um painel com a(s) mensagem(ns) fixada(s) inteira(s), autor e data — sem rolar o histórico e sem carregar páginas antigas. Dá para desfixar pelo painel ou pelo X da barra; fixar/desfixar pela bolha atualiza a barra na hora.
- Leituras: o servidor busca só as fixadas do usuário naquela conversa (consulta em lote pelos pins, conteúdo decifrado só delas) e devolve junto da primeira página de mensagens; abrir o painel não lê nada a mais. Função `social` v18 publicada, segredos e origens preservados.
- Menu da mensagem dinâmico: mede o espaço até o fim da conversa (sem passar do campo de digitar nem da tela) e abre para cima quando não cabe embaixo — antes abria sempre para baixo no fim da tela, quebrando o layout e criando rolagem. Vale também para o seletor de reações e para o menu do amigo na aba Amigos; o menu de opções da conversa e o de novo amigo/grupo já abrem no topo com altura limitada e ficaram como estavam.
