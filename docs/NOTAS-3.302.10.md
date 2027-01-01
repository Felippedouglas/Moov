# Moov 3.302.10

- Painel do administrador: no registro de quem usou cada código de
  cadastro, nome e e-mail agora aparecem censurados (ex.:
  "Fel*** (fe***@gmail.com)"), com a data e o estado visíveis.
- A censura é feita no servidor, antes de responder ao painel: o
  nome e o e-mail completos nem chegam ao aparelho nessa lista.
- Backend: função `social` atualizada e já publicada no Supabase.
  Sem migração nova; o registro completo continua guardado no
  servidor, só a exibição no painel é censurada.
