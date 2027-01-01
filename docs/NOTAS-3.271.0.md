# Moov 3.271.0

- Canais e Eventos de volta: a troca de tela não reconhecia a
  página nova ao voltar da rede e a lista nunca aparecia, mesmo com
  a fonte de dados saudável. Corrigido na raiz, valendo também para
  o detalhe de canal/evento; continua só catálogo, programação e
  agenda, sem reprodução.
- Faixa superior do TV mais enxuta: Filmes, Séries, Canais, Eventos
  e Mais. Início e Minha lista continuam acessíveis pela logo, pela
  navegação inferior no telefone e pelo menu da conta.

- Conta e Mensagens ligados ao servidor: cadastro somente com código
  de convite válido, pedidos de amizade e conversas passam pela
  função social publicada, com as recusas e proteções validadas no
  servidor.
- Tela de acesso no formato de referência: no computador, cartão
  largo com a ilustração grande à esquerda, divisor e formulário
  proporcional à direita; no telefone, só o formulário centrado.
  Vale para entrar, criar conta e recuperar a senha, com o
  formulário direto e sem textos explicativos.
- Foto de perfil bem mais leve: a imagem é preparada no aparelho em
  192×192 (a foto é exibida pequena, então continua nítida em telas
  retina) e recomprimida em WebP até caber em 48 KB — fotos muito
  detalhadas baixam a qualidade e, se preciso, o tamanho, antes de
  subir. Uma foto típica fica entre 10 e 25 KB, um arquivo por
  pessoa, substituído no lugar ao trocar.
- O arquivo original nunca é enviado: se o aparelho não conseguir
  preparar a foto, o envio é interrompido com uma mensagem clara em
  vez de subir a imagem pesada. Arquivos acima de 8 MB são recusados
  logo na escolha, e o limite no servidor acompanha o novo teto
  (64 KB, somente WebP).
