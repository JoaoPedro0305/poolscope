# PoolScope — Auditoria técnica e plano (Etapa 1)

Data: 01/12/2026 · Hackathon: Long Tail (CoinGecko API + Superteam) · Janela de build: 1–15 dez · Resultado: 22 dez

## 0. Ambiente

- Node 22.17.1, npm 10.9.2, git 2.50. Sem PostgreSQL local (usaremos Postgres gerenciado).
- Não existe projeto PoolScope anterior. Pasta criada do zero: `Projetos/poolscope`.
- Nenhuma chave CoinGecko configurada na máquina.

## 1. O hackathon (o que muda o plano)

Track escolhida: **Analytics, Data & Media** (1º: US$ 3.000 + plano Lite; 2º: US$ 2.000; 3º: US$ 1.250; 4º/5º: só plano Analyst).

Critérios dos juízes: utilidade (alguém usaria semana que vem?), dados da CoinGecko no centro, execução de ponta a ponta (rodável pelo README), uso de Solana (dados on-chain da Solana contam), design + demo de 3 min. Lente da track: *"o insight é original e preciso, e as pessoas compartilhariam?"*

Regras que viram requisito:
- Construído a partir de 1/dez. Repo público. Vídeo ≤ 3 min. App publicado.
- README com setup, `.env.example`, seções "How CoinGecko API is used" e "How Solana is used", 2–4 screenshots/GIFs.
- Atribuição à CoinGecko onde os dados aparecem (attribution guide).
- **Chave vazada ou resultado fabricado = desclassificação.**
- Chave Analyst grátis: formulário até 12/dez 23:59 UTC (https://tally.so/r/4arjxO). Vale até **31/dez** — 500k chamadas, 500 req/min.

**Achado crítico:** a própria página da track sugere a ideia *"Launchpad survival study — follow every token from launch and show how many still have real liquidity after 7 and 30 days, by launchpad"*. Isso valida a ideia, mas significa que **haverá concorrentes fazendo quase o mesmo**. O diferencial precisa ser rigor metodológico e coisas que um projeto de fim de semana não terá (seção 10).

## 2. Endpoints que vamos usar

Base paga: `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`. Rede: `solana`.

| Uso no PoolScope | Endpoint | Plano | Observações |
|---|---|---|---|
| Descoberta de pools novos (principal) | `GET /onchain/pools/megafilter` | Analyst+ | 20/página. Filtros: `networks`, `dexes`, `reserve_in_usd_min`, `pool_created_hour_min/max`, `tx_count_min`, `h24_volume_usd_min`, checks (`no_honeypot`, `good_gt_score`). Sort `pool_created_at_desc`. Limite de páginas não documentado → medir. |
| Descoberta (fallback / cross-check) | `GET /onchain/networks/solana/new_pools` | todos | 20/página; sem chave só pág. 1; >10 páginas exige Analyst. |
| Universo estabelecido | `GET /onchain/networks/solana/pools` (top pools) | todos (>10 pág. Analyst) | sort `h24_tx_count_desc` ou `h24_volume_usd_desc`. |
| **Snapshots periódicos (núcleo)** | `GET /onchain/networks/solana/pools/multi/{addresses}` | todos | Endereços não encontrados são **ignorados silenciosamente** → ausência ≠ morte. Máx. de endereços por chamada: confirmar (doc histórica: 30). |
| Detalhe do pool | `GET /onchain/networks/solana/pools/{address}` | todos | Schema mais completo: `reserve_in_usd`, `locked_liquidity_percentage` (atualizado 1x/dia), `buy/sell_volume_usd`, `pool_fee_percentage`, `launchpad_details`, `include_composition`. |
| Histórico de preço/volume | `GET /onchain/networks/solana/pools/{addr}/ohlcv/{day\|hour\|minute}` | todos (Analyst: desde set/2021) | `limit` ≤ 1000, pagina com `before_timestamp`. **Não traz liquidez.** |
| Reconstrução de liquidez | `GET /onchain/networks/solana/pools/{addr}/liquidity_events` | Analyst+ | Campos ainda não verificados — é a aposta técnica mais valiosa (seção 5). |
| Atividade | `GET .../pools/{addr}/trades` | todos | últimas trades (limite a verificar). |
| Tokens | `GET .../tokens/{addr}`, `.../tokens/multi/{addrs}`, `.../tokens/{addr}/info` | todos | `total_reserve_in_usd`, `coingecko_coin_id`, `last_trade_timestamp`; info traz GT score, mint/freeze authority, distribuição de holders. |
| Concentração | `.../tokens/{addr}/top_holders`, `.../holders_chart` | Analyst+ | Só na página individual, sob demanda (custo). |
| DEXs | `GET /onchain/networks/solana/dexes` | todos | nomes para filtros. |
| Busca | `GET /onchain/search/pools?query=&network=solana` | todos | busca por endereço/símbolo fora do nosso universo. |

Campos confirmados nos pools: `reserve_in_usd`, `pool_created_at`, `volume_usd` (m5…h24), `transactions` (m5…h24: buys, sells, buyers, sellers), `price_change_percentage` (m5…h24), `fdv_usd`, `market_cap_usd`, relações `base_token`/`quote_token`/`dex`.

Endpoints que **não** vamos usar no MVP: wallets/PnL, trending, categories (opcional depois), WebSocket (não precisamos de tempo real).

## 3. Teste real feito hoje (sem chave)

- `new_pools` página 1: **200 OK**. Dos 20 pools mais novos, **18 eram `pump-fun`** (curva de ligação), 1 `meteora-damm-v2`, 1 `raydium`.
- `pools/multi` e `new_pools?page=10`: **401** sem chave.
- Após ~5 chamadas: **429** (limite keyless por IP é muito baixo).
- Conclusão: o projeto **depende da chave Analyst**. Sem ela não há como coletar histórico.

## 3.1 Sondagem com a chave Analyst (02/12, 72 chamadas)

Scripts: `scripts/probe.ts` e `scripts/probe2.ts`. Saída bruta em `probe-output/` (fora do git).

| Pergunta | Resposta medida |
|---|---|
| Máx. de endereços no `pools/multi` | **50** (100 → 400 "maximum 50 addresses allowed") |
| Endereço inexistente no `multi` | ignorado em silêncio (volta só o que existe) |
| Pool inexistente no endpoint individual | **404** "Not found" → usado para confirmar `UNAVAILABLE` |
| Páginas do `megafilter` | página 100 ainda responde; limite não atingido |
| Volume de pools novos com liquidez ≥ US$ 1k | 300 em **11 min** (~39 mil/dia), 81% `pump-fun` (curvas) |
| Pools AMM novos (pumpswap, meteora, raydium, orca…) | ~100 a cada 24 min (~6 mil/dia); 58% pumpswap (= tokens graduados) |
| Pools AMM novos com liquidez ≥ US$ 10k | ~100 a cada 2h48 (**~850/dia**) |
| `launchpad_details` | `graduation_percentage`, `completed`, `completed_at`, `migrated_destination_pool_address` → estado `MIGRATED` tem base real |
| `liquidity_events` | **funciona na pumpswap** (add/remove com quantidades e preços em USD por evento); orca responde 400 "not tracked for this network or DEX" |
| OHLCV diário | 183 candles por chamada (janela de 6 meses); paginar com `before_timestamp` |
| `token info` | `gt_score`, `holders`, `mint_authority`, `freeze_authority`, `is_honeypot`, `developer_holding_percentage` |
| `trades` | 300 últimas trades, com `is_anomalous` |
| `locked_liquidity_percentage` | `null` nos pools testados (pump-fun e pumpswap) |

**Consequências para o plano:**
1. Rastrear todos os pools com ≥ US$ 1k é inviável (~39 mil/dia). Universo revisto:
   - **A — pools AMM com ≥ US$ 10k na primeira observação** (~850/dia, ~11 mil até 15/dez). Snapshots em lotes de 50.
   - **B — curvas de launchpad por amostragem sistemática** (ex. 1 a cada 20 lançamentos de pump.fun, letsbonk, meteora-dbc), para medir **taxa de graduação** por launchpad em 24 h e 7 d.
2. **História principal: "a vida depois da graduação".** Tokens que saem da pump.fun para a pumpswap têm `liquidity_events`. Com isso dá para reconstruir a curva de liquidez de coortes **antigas** sem esperar 30 dias de coleta. Isso é original e verificável.
3. Retenção de liquidez reconstruída só vale para DEXs com eventos rastreados (pumpswap confirmada). Para as outras DEXs, a retenção vem só de snapshots próprios. A UI indica a fonte.
4. Viés a verificar no backfill: o `megafilter` mostra pools com liquidez 0, mas é preciso confirmar que pools antigos e drenados continuam listados. Se não continuarem, a coorte retroativa superestima a sobrevivência.

Orçamento revisto até 31/dez: snapshots ~8 mil/dia (jovens a cada 15 min, os demais de hora em hora), amostragem de curvas ~1 mil/dia, backfill ~30 mil. Total ~280 mil de 500 mil.

## 3.2 Primeira coleta (02/12): liquidez fabricada e critério revisto

A primeira rodada mostrou que `reserve_in_usd` não mede dinheiro real:
- 17 pools novos na fluxbeam com ~US$ 900 mil de "liquidez" cada, ~300 compras, **0 vendas**, sempre 20 compradores e FDV ≈ reserve. Com `include_composition`, o lado SOL de um deles tinha US$ 1,4 mil de um total de US$ 167 mil.
- UODF/USDC (raydium-clmm): US$ 32 milhões de reserve, com US$ 11 mil em USDC.
- GTA6/SOL (pumpswap): listado pelo megafilter acima de US$ 25 mil, mas drenado para US$ 0,02 após US$ 7,8 milhões de volume.

Decisões:
1. **Métrica central = liquidez verificável**: o lado da moeda de cotação (`quote_token_liquidity_usd` e `quote_token_balance`), obtido com `include_composition=true` no `pools/multi` (o endpoint aceita o parâmetro). A retenção é calculada sobre o **saldo em unidades da moeda de cotação**, o que elimina o efeito do preço do SOL.
2. **Entrada no universo AMM**: megafilter (reserve ≥ US$ 25 mil) como pré-filtro, e depois a composição atual com moeda de cotação SOL/USDC/USDT e lado da cotação ≥ US$ 12,5 mil. Cada rodada registra quantos candidatos foram rejeitados e por quê.
3. **Volume para caber no Supabase grátis (500 MB)**: snapshots a cada 1 h (pools com < 48 h), 3 h (demais) e 12 h (residuais). Depois de 7 dias fica 1 snapshot por pool por dia. O tamanho do banco é gravado em cada rodada (`collection_runs.db_bytes`).

## 3.3 Backfill retroativo descartado (02/12)

Hipótese do plano: montar coortes de outubro/novembro para ter sobrevivência de 30 dias já na entrega.
Testada e descartada:
1. **Viés de sobrevivência no megafilter**: numa janela de 2 h de criação, a pumpswap tem 274 pools
   listados com 6 h de idade, 149 com 7 dias, 30 com 14 dias e 10 com 30 dias, e a reserve mediana sobe
   de US$ 0 para US$ 1.647. Pools mortos saem da listagem; uma coorte antiga montada assim superestima a
   sobrevivência.
2. **`liquidity_events` não reconstrói a curva**: só traz adições e retiradas dos provedores (não o
   depósito de criação, nem as trocas).

Novo uso dos eventos: atribuir a causa quando um pool drena (retirada pelo LP × vendas).
A sobrevivência de 30 dias fica para depois da entrega (coorte de 01/12 → 31/12), mostrada como pendente.
A tabela da seção 1 do METODOLOGIA.md vira um achado do produto: listagens públicas escondem o cemitério.

## 4. Como obter os pools mais recentes

1. A cada 10 min: `megafilter` com `networks=solana`, `sort=pool_created_at_desc`, `pool_created_hour_max=1` e piso mínimo de liquidez (`reserve_in_usd_min`, ex. US$ 1.000), paginando até achar pools já vistos.
2. Inserção no universo com `first_seen_at`, liquidez da primeira observação e `launchpad`/`dex`.
3. `new_pools` como verificação cruzada (detectar o que o megafilter não devolve).

**Problema:** a Solana cria milhares de pools por dia, quase todos curvas pump.fun com poucos dólares. Rastrear todos estoura o orçamento e enche o dataset de lixo.
**Alternativas:** (a) rastrear tudo — inviável; (b) só pools acima de um piso de liquidez — viável, mas cria viés de seleção; (c) piso + amostra aleatória abaixo do piso.
**Escolha:** (b) com piso documentado e exibido na UI ("coorte = pools criados no dia D com liquidez ≥ US$ X na primeira observação"), segmentado por DEX/launchpad. (c) fica como melhoria se sobrar orçamento.

## 5. Como acompanhar a evolução histórica

Três fontes, cada uma com limite explícito:

| Fonte | O que dá | Limite |
|---|---|---|
| Snapshots próprios (`pools/multi`) | liquidez, volume, txs, preço ao longo do tempo | só existe a partir do dia em que o coletor ligar (~2/dez) → máx. ~13 dias até a entrega |
| OHLCV do pool | preço e volume diário/horário desde a criação | não traz liquidez |
| `liquidity_events` (Analyst) | adds/removes de liquidez | **a verificar**; se trouxer valores em USD/tokens por evento, dá para reconstruir a curva de liquidez de pools antigos |

**Coleta em níveis (tiering)** para caber no orçamento:
- Pools com < 48 h: snapshot a cada 15 min.
- 2–30 dias: a cada 1 h.
- Inativos/drenados: 1x/dia (para detectar retorno e confirmar estado).

**Orçamento estimado** (até 31/dez, 500k chamadas):
- Descoberta: ~720/dia.
- Snapshots: universo de ~3.000 pools ÷ 30 por chamada × frequência por nível ≈ 3–5k/dia.
- Backfill OHLCV + liquidity_events de coortes retroativas: ~10–20k uma vez.
- Total ≈ 150–200k. Folga para retries e para a demo ao vivo. Consumo será medido na tabela `api_calls`.

## 6. Sobrevivência e retenção

**Coorte:** pools com `pool_created_at` no dia D (UTC) que entraram no universo pelo critério da seção 4.

**Estado de um pool em um instante t** (usando o snapshot mais próximo de t, tolerância ±10% do horizonte):

| Estado | Regra |
|---|---|
| `ACTIVE` | retornado pela API, liquidez ≥ piso e ≥ 1 transação em 24 h |
| `DORMANT` | retornado, liquidez ≥ piso, zero transações em 24 h |
| `DRAINED` | retornado, liquidez < max(US$ 500, 5% da inicial) |
| `MIGRATED` | curva de launchpad concluída/migrada (via `launchpad_details`, a confirmar) — **não é morte** |
| `UNAVAILABLE` | ausente em N coletas seguidas do `multi` **e** 404 no endpoint individual |
| `UNKNOWN` | não há snapshot dentro da tolerância (falha de coleta, pool fora do nível) |

**Métricas:**
- Sobrevivência(h) = ACTIVE ÷ (coorte − UNKNOWN). O denominador e cada estado aparecem sempre ao lado.
- Retenção de liquidez(h) = liquidez(t0+h) ÷ liquidez inicial × 100. "Inicial" = primeira observação (com o atraso de observação mostrado) ou reconstruída por `liquidity_events`.
- Liquidity Change(janela) = (L_t − L_{t−janela}) / L_{t−janela} × 100, sempre com a janela no rótulo (1 h, 24 h, 7 d).
- Liquidity Decay = inclinação de log(liquidez) na janela (≈ % de queda por dia), só com ≥ 3 pontos.
- Volume/Liquidez = volume 24 h ÷ liquidez atual; indefinido se liquidez = 0 ou ausente.

**30 dias até a entrega é impossível com coleta própria** (começa ~2/dez). Solução: **coortes retroativas** de outubro/novembro, cuja sobrevivência de *atividade* (volume > 0 no dia 1/7/30) sai do OHLCV, e a de *liquidez* sai de `liquidity_events` se o endpoint permitir. A UI separa "medido por nós" de "reconstruído".

## 7. Limitações que podem comprometer o projeto

1. **Chave expira em 31/dez.** Depois disso o coletor para. Plano: modo "dataset congelado" + chave Demo para leitura mínima.
2. **Janela curta de histórico próprio** (~13 dias) — mitigada por coortes retroativas.
3. **Viés de seleção** pelo piso de liquidez — documentado e exibido.
4. **pump.fun domina**: pools de curva "somem" ao migrar; sem tratar isso, a taxa de "morte" fica errada.
5. **`multi` ignora endereços não encontrados** — por isso o estado UNAVAILABLE exige confirmação.
6. **Cache da API de 1–5 min** e `locked_liquidity_percentage` diário — snapshots mais frequentes que isso não agregam.
7. **Serverless não roda cron frequente de graça** (Vercel Hobby: 1x/dia) → coletor precisa rodar fora da Vercel.
8. `reserve_in_usd` depende do preço do token cotado; queda de preço do SOL reduz "liquidez" sem ninguém retirar nada. Mostrar também a liquidez em SOL quando a cotação for SOL.
9. Endpoints ainda não verificados com chave: limite do `multi`, páginas do megafilter, campos de `liquidity_events` e `launchpad_details`.

## 8. Arquitetura

```
GitHub Actions (cron 10–15 min) ──► collector (Node/TS) ──► CoinGecko API
                                         │
                                         ▼
                                Postgres (Supabase) ◄── Next.js (Vercel)
                                pools, snapshots,          ├─ API routes (leitura, validação zod, cache)
                                ohlcv, api_calls, runs     └─ páginas (RSC + Recharts)
```

Decisões:
- **Next.js 15 + React + TS + Tailwind + Recharts** (como pedido).
- **Postgres no Supabase** em vez de SQLite: a Vercel não tem disco persistente, então SQLite não sobrevive ao deploy. Você já usa Supabase em outro projeto.
- **Acesso ao banco com `postgres` (porsager) + migrations SQL**, sem ORM — menos dependências, SQL fica explícito para os cálculos de coorte.
- **Coletor fora da Vercel**: GitHub Actions agendado (grátis em repo público; atrasos de alguns minutos são tolerados pela janela de ±10%). Alternativa mais confiável: a VM que você já tem rodando com um timer systemd.
- **Cliente CoinGecko único** (`src/lib/coingecko`): fila com limite de taxa (≤ 400 req/min, margem sobre os 500), retry com backoff só em 429/5xx, cache em memória com deduplicação de requisições em andamento, log de cada chamada em `api_calls`.
- **Motor de análise puro** (`src/lib/analytics`): funções sem I/O, testadas com Vitest. A UI só consome o resultado.
- Chave só no servidor (`COINGECKO_API_KEY`), nunca com prefixo `NEXT_PUBLIC_`.

Tabelas:
- `pools` (address PK, name, dex_id, launchpad, base/quote token, pool_created_at, first_seen_at, initial_reserve_usd, initial_observed_at, tier, last_seen_at, status)
- `tokens` (address PK, symbol, name, decimals, coingecko_coin_id, info jsonb, updated_at)
- `pool_snapshots` (pool, observed_at, reserve_usd, volume m5…h24, txs h1/h24, buyers/sellers h24, price_usd, fdv_usd, market_cap_usd, price_change_h24, source) — PK (pool, observed_at)
- `pool_ohlcv` (pool, timeframe, ts, o, h, l, c, v)
- `liquidity_events` (se o endpoint servir)
- `collection_runs`, `api_calls` (consumo e erros)

## 9. MVP da primeira entrega

Prioridade 1 — sem isso não há produto:
1. Coletor rodando e gravando snapshots **o quanto antes** (cada dia de atraso é histórico perdido).
2. Motor de análise + testes.
3. Survival Analysis (coortes ao vivo 24 h/7 d + retroativas 7 d/30 d, por DEX/launchpad).
4. Página do pool com Pool Health Analysis explicável.
5. Overview e Explore Pools.
6. Documentation (metodologia).

Prioridade 2: Rankings, Compare, exportação CSV/JSON das coortes, cards compartilháveis.
Fora: score 0–100 (classificação interpretável basta), WebSocket, wallets.

## 10. Como ser competitivo

1. **Números de 30 dias no dia da entrega** via coortes retroativas — quem só coleta terá no máximo 13 dias.
2. **Taxonomia de estados honesta** (migrado ≠ morto, ausente ≠ morto, desconhecido separado). É exatamente a "precisão" da lente da track.
3. **"O que diferencia sobreviventes"**: comparar no t0 os pools que sobreviveram vs. os que drenaram (liquidez inicial, vol/liq, compradores únicos, liquidez travada, DEX). Mostrar distribuições, não conclusões causais.
4. **Compartilhável**: cartão de coorte com URL própria, gráficos embutíveis, dataset aberto em CSV — responde "as pessoas compartilhariam?".
5. **Metodologia pública** com fórmulas, pisos e limitações na própria UI.
6. Demo de 3 min contando uma história ("de 1.000 pools criados em 15/nov, quantos ainda negociam hoje?").

## 11. Plano de tarefas

| # | Tarefa | Etapa | Quando |
|---|---|---|---|
| 1 | Pegar a chave Analyst (você) e criar o projeto Supabase | 2 | **hoje** |
| 2 | Scaffold Next.js + TS + Tailwind + Vitest, `.env.example`, `.gitignore` | 2 | 2/dez |
| 3 | Cliente CoinGecko (rate limit, retry, cache, dedupe, log) | 2 | 2/dez |
| 4 | Script de sondagem: confirmar limite do `multi`, páginas do megafilter, campos de `liquidity_events` e `launchpad_details` | 2 | 2/dez |
| 5 | Normalização (JSON:API → tipos internos) + migrations | 2–3 | 2–3/dez |
| 6 | Coletor (descoberta + snapshots por nível) + agendamento | 3 | 3/dez |
| 7 | Motor de análise + testes unitários | 3 | 3–4/dez |
| 8 | Backfill de coortes retroativas | 3 | 4–5/dez |
| 9 | Layout, navegação, identidade visual | 4 | 5/dez |
| 10 | Survival Analysis + página do pool | 4 | 6–8/dez |
| 11 | Overview + Explore | 4 | 8–9/dez |
| 12 | Rankings + Compare + exportação | 4 | 10–11/dez |
| 13 | Testes de cenários sem dados, rate limit, consistência | 5 | 11–12/dez |
| 14 | README, screenshots, deploy, vídeo, submissão | 6 | 13–14/dez |
| — | Folga | — | 15/dez |
