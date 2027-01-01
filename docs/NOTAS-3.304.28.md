# Moov 3.304.28 — modal grande único (Mensagens e administrador)

- Novo contêiner modal reutilizável (`MoovBigModal`, em
  `app/shared/global-ui.js` + estilos em `app/shared/global.css`):
  backdrop escurecido/desfocado por cima de todo o app (nav,
  player e miniplayer incluídos), janela centralizada de até
  1480×940 px com margem de 14 px nas bordas (no telefone,
  praticamente a tela toda, margem de 6 px), cantos
  arredondados, sombra e entrada suave (respeita
  `prefers-reduced-motion`).
- Mensagens abre dentro dele mantendo todo o comportamento:
  lista + conversa, abas, selos, tempo real, nenhuma conversa
  aberta ao entrar, fecha ao trocar TV/Music e ao navegar,
  voltar/avançar pelo histórico, lista/conversa alternando no
  celular. Fecha também pelo X e clicando fora (Esc e voltar
  como já eram; com modal interno aberto — novo amigo/grupo,
  membros, fixada — Esc fecha só o interno).
- Painel do administrador abre no mesmo modal: senha por
  sessão, abas, menus de 3 pontos e modais internos (criar
  código, confirmações) por cima dele. Conteúdo um pouco mais
  largo (1020 px) para aproveitar a janela.
- Modal padrão do app (`#modal-backdrop`) subiu acima do modal
  grande, para os modais internos de Mensagens abrirem por
  cima dele.
- Perfil continua página completa, sem mudança.
