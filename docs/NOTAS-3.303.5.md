# Moov 3.303.5

## Tempo de membro definido no código de cadastro

- Na aba Códigos de cadastro do painel, o botão "Criar código"
  foi para a direita; a nota curta fica à esquerda.
- O modal de criar código agora pergunta o tempo de membro:
  30 dias, 90 dias, 6 meses (padrão), 1 ano ou vitalícia.
  Quem criar a conta com aquele código já entra como membro
  por esse tempo, sem ativação no painel.
- O cartão de cada código mostra a duração ("Membro: 6 meses",
  "Membro: vitalícia"). Códigos criados antes desta versão,
  sem duração registrada, valem 6 meses, como antes.
- Membro vitalício aparece em Contas e membros como "Membro
  vitalício", sem data de vencimento, e nunca cai na tela de
  acesso vencido. Bloquear continua bloqueando; desbloquear
  volta a vitalício, sem virar prazo. Remover membro apaga o
  vitalício.
- A duração é validada no servidor numa lista fechada: o app
  só escolhe uma das opções, nada arbitrário é aceito.
