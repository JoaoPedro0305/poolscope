# Metodologia do PoolScope

Este documento é a referência dos números que o PoolScope mostra. O código correspondente está em
`src/lib/analytics` (cálculos) e `src/collector/policy.ts` (critérios de coleta).

## 1. Liquidez verificável

`reserve_in_usd` (CoinGecko/GeckoTerminal) soma os dois lados do pool, e o token base é avaliado pelo
preço do próprio pool. Um token sem mercado externo pode, assim, "valer" milhões. Na primeira coleta
(02/12/2026) havia pools com US$ 167 mil de reserve e US$ 1,4 mil em SOL, e pools com até US$ 73 bilhões
de reserve contra 15 mil USDC.

O PoolScope usa como liquidez o **lado da moeda de cotação** (`include_composition=true`):

- `quote_balance`: saldo em unidades (SOL, USDC, USDT). **É a métrica padrão de variação e retenção**,
  porque não muda quando o preço do SOL muda.
- `quote_liquidity_usd`: **calculado pelo PoolScope** como `quote_balance × quote_token_price_usd`.
  O campo `quote_token_liquidity_usd` da API divergia do saldo em 3,9% das leituras de 02/12/2026
  (151 pools): valores presos em pools já drenados, valores inflados até 46× e um pool de US$ 500 mi
  com 0,06 USDC. O valor da API fica em `api_quote_liquidity_usd`, só para auditoria. Com o valor
  recalculado, 29 pools que haviam entrado deixaram de cumprir o critério de entrada e foram
  excluídos com o motivo `failed_entry_recomputed`.

Moedas de cotação aceitas: SOL, USDC e USDT.

## 2. Universo

| Universo | Como entra |
|---|---|
| `amm` | Pool criado em DEX AMM/CLMM/DLMM; megafilter com reserve ≥ US$ 25 mil como pré-filtro; na composição atual, cotação em SOL/USDC/USDT, lado da cotação ≥ US$ 12,5 mil e ≥ 20% da reserve. |
| `curve_sample` | 1 em cada 10 curvas de launchpad (pump.fun, letsbonk, meteora-dbc…), escolhidas por hash do endereço (amostragem sistemática, independente da ordem e do horário). |
| `migrated` | Pool de destino de uma curva da amostra que graduou. |

Pools que entraram e depois foram identificados como liquidez fabricada ficam no banco com
`excluded_reason` e saem de todas as análises. Cada rodada registra quantos candidatos foram rejeitados
e por qual critério (`collection_runs.entry_verdicts`).

**Viés declarado:** as conclusões valem para pools que nasceram com pelo menos US$ 12,5 mil de liquidez
real. Elas não descrevem os milhares de pools minúsculos criados por dia.

## 3. Frequência de observação

| Nível | Quando | Intervalo |
|---|---|---|
| young | < 48 h de vida | 1 h |
| mature | demais | 3 h |
| cold | lado da cotação < US$ 250, ou curva já graduada | 12 h |

Depois de 7 dias fica 1 snapshot por pool por dia (o primeiro do dia UTC). Agendamentos podem atrasar
alguns minutos; por isso toda comparação usa uma tolerância (seção 5).

## 4. Indicadores

| Indicador | Fórmula | Não calculado quando |
|---|---|---|
| Liquidity Change (janela J) | (L_t − L_{t−J}) / L_{t−J} × 100 | base 0, falta observação perto de t−J, última observação com mais de 4 h |
| Liquidity Retention | L_t / L_inicial × 100 | inicial ausente ou 0 |
| Liquidity Decay (janela J) | regressão de ln(L) no tempo → (e^b − 1) × 100 % por dia; acompanha r² e nº de pontos | < 3 pontos com L > 0 ou pontos cobrindo < 25% da janela |
| Volume/Liquidity Ratio | volume 24 h ÷ lado da cotação em USD | lado da cotação < US$ 250 (residual) ou ausente |
| Idade | agora − `pool_created_at` | data ausente ou no futuro |

L = saldo da cotação em unidades, salvo indicação em contrário. Toda variação percentual mostrada vem com
a janela. Volume/liquidez alto indica giro alto; **não** indica manipulação nem risco por si só.

## 5. Estados e sobrevivência

Estado de um pool num instante t, usando a observação mais próxima de t dentro da tolerância
(10% do horizonte, mínimo 30 min):

| Estado | Regra (na ordem) |
|---|---|
| MIGRATED | curva de launchpad concluída antes de t |
| UNAVAILABLE | ausente do `pools/multi` em 3 coletas seguidas **e** 404 no endpoint individual, antes de t |
| UNKNOWN | nenhuma observação dentro da tolerância, ou observação sem composição/transações |
| DRAINED | lado da cotação < US$ 250, ou saldo da cotação < 5% do inicial |
| DORMANT | liquidez presente e 0 transações em 24 h |
| ACTIVE | liquidez presente e ≥ 1 transação em 24 h |

Horizonte h de um pool = `pool_created_at` + h. Se ainda não chegou: NOT_REACHED.

**Taxa de sobrevivência(h) = ACTIVE ÷ (coorte − UNKNOWN − NOT_REACHED − MIGRATED)**, com intervalo de
confiança de Wilson 95%. MIGRATED sai do denominador porque a liquidez foi para outro pool. O PoolScope
sempre mostra o denominador e a contagem de cada estado ao lado da taxa.

### 5.1 Por que só coortes coletadas pelo próprio PoolScope

Coortes do passado não podem ser montadas de forma confiável a partir das listagens da API, porque os
pools mortos deixam de aparecer. Medição em 02/12/2026 (`scripts/probe-backfill.mts`): pools da
pumpswap listados pelo `megafilter` numa janela de criação de 2 h, conforme a idade da janela:

| Idade da janela | Pools listados | Com reserve < US$ 100 | Reserve mediana |
|---|---|---|---|
| 6 h | 274 | 225 | US$ 0 |
| 7 dias | 149 | 100 | US$ 1 |
| 14 dias | 30 | 8 | US$ 1.436 |
| 30 dias | 10 | 1 | US$ 1.647 |

Uma coorte de 30 dias montada assim mostraria os ~4% que sobraram na listagem, e quase todos com
liquidez. Por isso, toda taxa de sobrevivência do PoolScope vem de pools registrados **no momento em que
surgiram** (coleta iniciada em 01/12/2026). Consequências:

- Sobrevivência de 24 h e 7 d disponível a partir das coortes de 01/12.
- Sobrevivência de 30 d da coorte de 01/12 só existe a partir de 31/12; até lá aparece como pendente,
  sem estimativa.

`liquidity_events` também não reconstrói o passado: registra adições e retiradas dos provedores, mas
não o depósito de criação nem as trocas, que também movem o saldo do pool.

### 5.2 Causa da drenagem

Quando o lado da cotação de um pool cai ≥ 50% entre duas observações (partindo de ≥ US$ 1 mil) ou
fica residual, o coletor busca `liquidity_events` do pool (e, a cada rodada, os drenados ainda não
consultados). Cada pool DRAINED recebe uma causa (`refresh_drain_metrics()`):

| Causa | Regra |
|---|---|
| `lp_removal` | eventos `remove` somam ≥ 50% do saldo inicial da cotação |
| `sell_off` | eventos consultados depois da queda, sem retirada desse tamanho |
| `undetermined` | DEX sem eventos na API (ex. orca) ou eventos ainda não consultados |

### 5.3 Tempo até a retirada (Kaplan–Meier com entrada atrasada)

Pools têm idades diferentes e entram no acompanhamento em momentos diferentes. Um percentual simples
trataria pools jovens como sobreviventes. Por isso o tempo até a retirada é estimado por Kaplan–Meier:

- entrada: idade do pool na primeira observação (antes disso ele não podia ser visto sendo esvaziado);
- evento: primeira retirada (`remove`) após a primeira observação, em pools com causa `lp_removal`;
- censura: última leitura dos demais pools.

S(t) = Π (1 − dᵢ/nᵢ), com nᵢ = pools com entrada < tᵢ ≤ saída. Intervalo de 95% por Greenwood em escala
log-log. Código e testes em `src/lib/analytics/kaplan-meier.ts`.

Achado de 02/12/2026 (834 pools AMM): 616 drenados, 581 deles por retirada do provedor; mediana de
35 min até a retirada na PumpSwap e 8 min na Meteora DAMM v2; só 18% (IC 15–22%) seguiam sem retirada
1 hora após a criação.

### 5.4 Histórico do desenvolvedor (aviso antecipado)

Para cada pool acompanhado, o coletor lê `/tokens/{address}/info` do token base e guarda o
`developer_address`. A carteira que retirou a liquidez é o primeiro evento `remove` do pool. Em
02/12/2026 as duas coincidiram em 755 das 758 retiradas em que ambas eram conhecidas, e 38 das 431
carteiras responderam por metade das 1.029 retiradas.

O histórico de um pool conta os outros pools do mesmo desenvolvedor que foram esvaziados pelo
provedor **antes da criação deste pool** (`refresh_developer_metrics()`); nada posterior ao
lançamento entra. A página Serial Pullers compara dois grupos por Kaplan–Meier com entrada atrasada:
desenvolvedor com retirada anterior × desenvolvedor sem retirada registrada. Pools cujo
desenvolvedor a API não informa ficam fora dos dois grupos.

Resultado em 02/12/2026: 1 h após a criação, 16% (IC 13–20%) dos pools do primeiro grupo seguiam sem
retirada, contra 42% (36–48%) do segundo; após 6 h, 2% contra 22%.

Limite: o histórico só cobre pools acompanhados (≥ US$ 12,5 mil reais na entrada). Uma carteira sem
retirada registrada pode ter retirado de pools menores. Uma carteira listada retirou liquidez; isso é
registro do que aconteceu, não afirmação sobre intenção.

Usos do mesmo histórico: **Live Warnings** (`/live`) lista pools ativos cujo desenvolvedor tem
retirada anterior. **Check a Wallet** (`/wallet`) lê os tokens Solana de uma carteira em
`/onchain/wallets/{address}/balances?networks=solana` (cache de 5 min, endereço não é guardado) e
marca cada token cujo desenvolvedor já retirou liquidez ou cujo pool já foi drenado. Conectar a
carteira só compartilha o endereço público; nada é assinado.

## 6. Classificação (Pool Health Analysis)

Não existe score. Cada rótulo vem com a evidência numérica:

| Rótulo | Critério |
|---|---|
| Stable Liquidity | \|variação 24 h\| ≤ 10% |
| Growing Liquidity | variação 24 h > +10% |
| Declining Liquidity | variação 24 h < −10% |
| High Liquidity Decay | decay 7 d ≤ −20%/dia com r² ≥ 0,5 |
| High Activity | volume 24 h ≥ 2× o lado da cotação |
| Low Activity | < 10 transações em 24 h |
| Insufficient Data | sem variação de 24 h nem tendência de 7 d |

Nenhum rótulo afirma que um pool é seguro ou que um token é legítimo.
