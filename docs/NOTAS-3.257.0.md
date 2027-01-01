# Moov 3.257.0

## Backend preparado, ainda desativado

- Clientes de autenticação e de mensagens/amigos integrados atrás de
  configuração pública vazia: sem projeto publicado, nenhum login é
  fingido e a parte pública segue aberta sem conta.
- Configuração que contenha segredo ou chave administrativa é recusada
  pelo próprio app; só valores públicos podem ser preenchidos.
- Quando o backend for publicado, entrar, criar conta, recuperar senha
  e sair da conta passam a funcionar na tela de login, e Perfil e
  Mensagens exigem sessão real com validade.
- Prévia local de Perfil/Mensagens restrita ao desenvolvimento,
  desligada na versão pública.
- Migrações do banco (permissões negadas por padrão, convite de
  4 dígitos guardado só como resumo com segredo do servidor, mensagens
  criptografadas no servidor) e o Worker de proxy do catálogo foram
  incluídos em `backend/`, ainda sem publicação.

## Segurança

- IDs e tipos vindos de APIs, backup importado ou mensagens são
  validados antes de entrar em tela, link ou chave guardada.
- Links e imagens compartilhados só abrem em HTTPS sem credenciais
  embutidas, mostrando o domínio de destino.
- Canais e Eventos são sanitizados na leitura, antes de qualquer
  cache: campos de reprodução nunca são guardados nem exibidos.
- O service worker guarda apenas os arquivos estáticos da interface;
  respostas de API/conta e respostas privadas nunca entram no cache.
- Respostas do catálogo têm limite de tamanho e, com o proxy
  configurado, a chave do catálogo sai do cliente.
