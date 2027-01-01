# Moov 3.259.0

## Navegação e dados locais

- Módulos de navegação e de validação de dados integrados ao Moov TV:
  rotas com parâmetros completos (filtros de Filmes/Séries preservados
  ao voltar e ao tentar de novo) e respostas antigas de carregamento
  não pintam mais por cima da tela atual.
- Dados guardados no aparelho são validados na leitura: itens
  corrompidos, duplicados ou fora do formato são descartados sem
  quebrar a tela.
- Importação de backup com validação completa, limites, deduplicação
  e resumo do que entrou; arquivo sem dados reconhecidos é recusado.

## Conta e mensagens (preparação)

- Cliente social alinhado ao contrato do servidor: estado inicial
  composto das operações existentes, listas de amigos/pedidos/
  bloqueados, cancelar pedido, `@usuário` no formato do servidor,
  identificadores no formato esperado e código de convite de
  4 dígitos exibido uma única vez ao gerar. Backend ainda não
  publicado; nenhum login é fingido.

## Telas muito largas e muito estreitas

- Em monitores ultrawide, destaque, textos, Canais e Eventos mantêm
  a largura útil em vez de encolher com a margem crescente.
- Em telas de 320px, os rótulos da navegação cabem sem quebrar,
  mantendo a altura da barra e das abas fixas coerente.
