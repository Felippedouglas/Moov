# Moov 3.304.23

- Abrir o menu da conta (ou outra camada) estando em Mensagens não acende mais o ícone home do topo. A causa: a camada gravava no histórico a tela do Music que estava por baixo (a home), trocando a rota e repintando o home como ativo, sem a pessoa navegar. Agora a entrada preserva a rota da página global (Mensagens/Perfil) e o home só fica preenchido na página inicial de verdade, nos dois lados (TV e Music); o envelope segue preenchido só em Mensagens.
