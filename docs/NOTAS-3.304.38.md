# Moov 3.304.38 — Área segura do celular nos modais

- Verificado: os três `index.html` (app, music, tv) já trazem
  `viewport-fit=cover`, então `env(safe-area-inset-*)` funciona.
- A 3.304.36 já descia cabeçalhos/X e subia o composer em retrato.
  Faltavam os insets laterais (notch em paisagem) e a paisagem de
  telefone largo (>820px), onde o modal ainda tinha margem.
- Agora, em retrato e paisagem: modal grande em 100% da tela,
  título/X/botões abaixo da barra de status/notch, composer e fim
  das listas acima da barra de gestos, laterais recuadas do notch
  (Mensagens e painel do administrador).
- Modais internos (novo amigo/grupo, criar código etc.) mantêm o
  cartão com margem, mas nunca sob a barra/notch.
- Se o sistema não sobrepõe a barra ao app, os insets vêm zerados
  e nada muda — sem espaço duplicado. PC sem mudança.
