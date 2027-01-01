# Moov 3.304.59

## Moov TV temporariamente bloqueado

- O Moov TV ainda não foi finalizado e fica inacessível
  nesta atualização: o botão TV no alternador aparece
  apagado, com "Em breve", e clicar só avisa.
- Quem estava na aba TV ao atualizar é redirecionado para
  o Moov Music, inclusive com o último app salvo como TV.
- Links e rotas diretas do TV (filme, série, canais,
  eventos, agenda, lista etc.) caem no Music, e voltar/
  avançar para uma tela do catálogo também.
- Agenda e Minha lista saem do menu da conta enquanto o
  TV estiver bloqueado.
- Social, Perfil, login e Sobre/privacidade/termos (pelo
  Perfil) continuam funcionando: não são o catálogo.
- Bloqueio temporário por uma única chave na casca
  (`TV_ENABLED` em `app/shared/shell.js`); nenhum código
  ou dado do TV foi apagado, e liberar é voltar a chave.
