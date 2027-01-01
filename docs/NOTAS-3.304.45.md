# Moov 3.304.45

## Múltiplos dispositivos no Moov Music

- Cada aparelho logado se registra na conta (nome pela plataforma:
  Telefone Android, Computador Windows etc.) e publica o que está
  tocando: faixa, artista, capa, tocando/pausado, posição e fila.
- Botão de dispositivos no player (PC e mobile) abre a lista de
  aparelhos da conta; quando outro aparelho está tocando e este
  está parado, aparece também o aviso "Tocando em …" com
  **Ouvir aqui**.
- Ao alternar, o destino pede a posição fresca ao aparelho de
  origem: ele responde com a posição exata daquele instante e
  pausa; aqui a música continua corrigida pelo tempo decorrido
  até o som começar — de onde estava no momento da troca, com a
  fila junto. Se a origem não responder (fechada/sem rede), vale
  o último estado publicado corrigido pelo tempo decorrido.
- Presença expira em 75 segundos sem heartbeat; sair da conta
  remove o aparelho na hora. Aviso em tempo real pelo canal
  privado da conta, sem polling pesado.
- Só a própria conta vê e controla os próprios aparelhos
  (servidor valida pelo token; RPCs só `service_role`, RLS
  fechado). Migrações 0026/0027 aplicadas e função `social` v24
  publicada.
- **Preparado para múltiplos perfis** (próximo passo, ainda não
  implementado): presença e transferência já são chaveadas por
  conta+perfil, com o perfil padrão hoje. Mesmo perfil em outro
  aparelho avisa e alterna; outro perfil da mesma conta não vê
  nada. Quando os perfis existirem, o cliente só passa a enviar
  o perfil ativo.
