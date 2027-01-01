# Moov 3.304.41 — Perfil: menu da conta, membro e Amigos

- Botão de copiar o código de amigo 100% redondo.
- "Sair da conta" vermelho, com ícone à esquerda do texto.
- "Trocar foto" e "Remover foto" saíram da linha da conta:
  ficam no menu de 3 pontos à esquerda do botão Sair, cada
  item com ícone à esquerda. No mesmo menu, "Trocar nome"
  abre o modal padrão e troca o nome de exibição de verdade
  (servidor grava no perfil, só na própria conta, com limite
  por conta; o nome da sessão acompanha sem novo login).
- Cartão de membro mostra o período: "Membro de <início> até
  <fim>". O início é a primeira concessão guardada no
  servidor (estender não muda o início). Vitalício mostra
  "desde <início>"; administrador, "membro desde <início>"
  quando há linha de membro, senão acesso sempre liberado.
  Sem início conhecido, mostra só o que existe.
- Atalho "Amigos" no Perfil abre direto a aba Amigos de
  Mensagens, onde a gestão já vive (adicionar pelo código,
  pedidos, remover, bloquear e bloqueados) — sem duplicar.
- Servidor: migração 0025 aplicada (estado do membro com
  início + renomear a si mesmo, RPCs só `service_role`) e
  função `social` v22 publicada, `verify_jwt` desligado e
  segredos preservados.
