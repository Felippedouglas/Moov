# Moov 3.304.33 — Imagem do grupo em 200×200

- A imagem do grupo agora é recortada quadrada e reduzida
  neste aparelho para **200×200** (antes, 512×512), JPEG.
  Se ainda passar do teto, reduz a qualidade e depois para
  160×160.
- Teto de tamanho coerente nos dois lados: **64 KiB**
  decodificados (antes, 256 KiB), revalidado no servidor
  com tipo e assinatura do arquivo (JPEG/PNG/WebP). O limite
  de corpo da operação na função `social` caiu junto.
- Imagem já guardada maior continua exibindo normalmente;
  só as novas entram em 200×200. Nada muda no modelo de
  segurança: cifrada com AES-256-GCM no banco, sem URL
  pública, decifragem só no servidor para participante.
- Modal "Imagem do grupo" sem o texto explicativo
  ("Qualquer membro pode trocar a imagem…") — removido,
  sem texto substituto.
- Servidor: função `social` republicada (v20, ativa,
  `verify_jwt` desligado, segredos e origens preservados).
  Sem migração nova.
