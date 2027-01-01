# Moov API — Cloudflare Worker (preparação)

Proxy fechado da TMDB e verificação do Turnstile para o backend do Moov.
**Ainda sem deploy e sem nenhuma chave real.** Nada aqui edita o app.

## Rotas

| Rota | Método | O que faz |
| --- | --- | --- |
| `/health` | GET | Estado do serviço, sem segredos. |
| `/api/tmdb/<rota>` | GET | Proxy da TMDB só para rotas/parâmetros da allowlist (`src/tmdb.js`). |
| `/api/turnstile/verify` | POST | Verifica `{ token, action }` do Turnstile no servidor. |

Exemplos que o cliente passaria a usar (sem chave nenhuma):

```text
GET /api/tmdb/trending/movie/week
GET /api/tmdb/search/multi?query=exemplo
GET /api/tmdb/tv/1399?append_to_response=credits,videos,watch/providers
GET /api/tmdb/discover/movie?with_genres=28&sort_by=vote_average.desc
```

## Proteções

- **Allowlist de rotas e parâmetros**: URL arbitrária, rota de conta da TMDB,
  parâmetro desconhecido/duplicado/inválido e credencial vinda do cliente
  são recusados. `include_adult=false` é forçado; idioma padrão `pt-BR`.
- **Segredos só por ambiente**: `TMDB_API_READ_TOKEN` (Bearer, preferido) ou
  `TMDB_API_KEY` (legado), e `TURNSTILE_SECRET_KEY`. A chave TMDB hoje
  embutida no cliente deve ser considerada pública e **rotacionada** quando
  este proxy entrar.
- **Cache** na borda (Cache API) com TTL por tipo de rota: busca 60s,
  tendências 5min, listas/discover 10min, detalhes 1h, gêneros/provedores 24h.
  Erros nunca são cacheados.
- **Timeout** de 8s (configurável) e uma nova tentativa em falha 5xx/rede.
  Resposta do upstream limitada a 8 MB e validada como JSON; erros viram
  mensagens genéricas, sem corpo/URL do upstream.
- **Rate limit por IP**: TMDB 120/min e Turnstile 20/min (configuráveis),
  com `429` + `Retry-After`. Em memória vale por isolate; com o binding
  `RATE_LIMIT_KV` passa a ser compartilhado (consistência eventual). Para
  limite forte, somar regras de rate limiting da Cloudflare.
- **CORS por lista explícita** (`ALLOWED_ORIGINS`): site, Tauri
  (`https://tauri.localhost`) e localhost de desenvolvimento. Origem fora da
  lista recebe `403`; sem `Origin` (app nativo) segue sem cabeçalhos CORS.
- **Turnstile**: ações permitidas `login`, `signup`, `password-reset` e
  `invite`; confere ação e, se configurado, hostname. Token é de uso único —
  o cliente gera um novo a cada tentativa. A verificação definitiva de
  login/cadastro continua no servidor de autenticação; esta rota serve para
  pré-checagem e para fluxos próprios (ex.: convite).

## Testes locais

Sem dependências; usa o runner nativo do Node:

```bash
npm test
npm run check
```

Os testes injetam `fetch` e cache falsos: nenhum acesso à rede, nenhuma
chave real.

## Para publicar (quando autorizado)

1. Criar conta/projeto na Cloudflare e confirmar domínio/subdomínio da API.
2. Ajustar `ALLOWED_ORIGINS` em `wrangler.toml` para as origens finais
   (remover `http://localhost:*` se não quiser desenvolvimento contra produção).
3. `wrangler secret put TMDB_API_READ_TOKEN` com token **novo** da TMDB e
   revogar a chave antiga exposta no cliente.
4. Criar o widget do Turnstile e `wrangler secret put TURNSTILE_SECRET_KEY`;
   a chave pública do widget vai no cliente.
5. Opcional: criar o namespace KV e ativar `RATE_LIMIT_KV`.
6. `wrangler deploy` e apontar o cliente para `/api/tmdb/...`, removendo a
   chave do `app/tv.js`.

## Arquivos

```text
src/index.js       rotas, cache, timeout/retry, rate limit, CORS
src/tmdb.js        allowlist de rotas/parâmetros da TMDB
src/turnstile.js   verificação do Turnstile
src/cors.js        origens permitidas
src/rate-limit.js  janela fixa em memória ou KV
src/http.js        respostas e utilidades
test/worker.test.mjs
wrangler.toml      configuração sem segredos
```
