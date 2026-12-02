# Roteiro do vídeo (até 3 minutos)

Narração em inglês, que é o idioma dos jurados. A tradução de cada fala vem logo abaixo, só para você
entender. Leia a narração em ritmo de conversa, não de locução: são cerca de 320 palavras, o que dá
de 2min30 a 2min45 com as pausas e os cliques.

**Antes de gravar**

- Grave a tela em 1920×1080 (Loom, OBS ou Xbox Game Bar com `Win + Alt + R`). Navegador em tela cheia,
  zoom de 110%, barra de favoritos escondida.
- Deixe as abas abertas, na ordem das cenas, para não digitar endereço durante a gravação.
- **Os números mudam a cada 10 minutos.** Logo antes de gravar, abra a Overview e troque os números
  entre colchetes `[ ]` da narração pelos que estiverem na tela.
- Grave cada cena separada e junte no editor; é mais fácil refazer só um trecho.

**Abas, na ordem**

1. https://poolscope-eosin.vercel.app/
2. https://poolscope-eosin.vercel.app/pools/79kcBzFkGQv5k5JVqgAiJCcP63VZrFNuziGPbNKAti5r (ABRCOIN / USDC, liquidez falsa)
3. https://poolscope-eosin.vercel.app/pools/3CGQWR2cUvSir2Arkg19kdYVEFE9RubnxaYFR25CjPG2 (BUFFETT / SOL, drenado pelo provedor)
4. https://solscan.io/tx/3RFCC58V13EbeRSuUW5sTUm22LttrTcnDdZ5R4YFVzQ4Mn5DpxNhPQXdTCoJ53vH2QvH7zNtgg4pkZqptgREmGP4 (a retirada de 1.078,88 SOL)
5. https://poolscope-eosin.vercel.app/survival
6. https://poolscope-eosin.vercel.app/docs
7. https://github.com/JoaoPedro0305/poolscope

---

## Cena 1 · 0:00–0:20 · O achado

**Tela:** aba 1, Overview, rolada até o painel "Liquidity pulled by its own provider". Passe o mouse
sobre a curva perto de 1h para o tooltip aparecer.

> Since December first, PoolScope has watched [1,016] new Solana pools open with at least twelve and a
> half thousand dollars of real money in them. [723] have already been emptied by the same people who
> put the money in. The median time from launch to withdrawal on PumpSwap is [35] minutes.

*Desde 1º de dezembro, o PoolScope acompanhou [1.016] pools novos abrirem na Solana com pelo menos
US$ 12,5 mil de dinheiro real. [723] já foram esvaziados pelas mesmas pessoas que colocaram o dinheiro.
A mediana entre o lançamento e a retirada na PumpSwap é de [35] minutos.*

## Cena 2 · 0:20–0:45 · Por que ninguém via isso

**Tela:** aba 2, ABRCOIN / USDC. Aponte o cursor para "Reported reserve" e depois para "Verifiable
liquidity".

> The usual liquidity number can't show this. It values a token at its own pool price, so this pool
> reports seventy-three billion dollars of liquidity. The USDC actually inside is about fifteen
> thousand. PoolScope only counts the SOL, USDC or USDT side, computed from the pool's real balance.

*O número de liquidez de sempre não mostra isso. Ele avalia o token pelo preço do próprio pool, então
este pool diz ter US$ 73 bilhões. O USDC que está dentro dele é uns 15 mil. O PoolScope só conta o lado
em SOL, USDC ou USDT, calculado a partir do saldo real.*

## Cena 3 · 0:45–1:15 · Como funciona

**Tela:** aba 6, Documentation, rolando devagar pela seção "How the CoinGecko API is used".

> Every ten minutes a scheduler in Supabase triggers our collector. It finds new pools with the
> CoinGecko megafilter, reads them in batches of fifty with their composition, and keeps reading each
> one as it ages. When a pool loses half its liquidity between two readings, we pull its liquidity
> events from CoinGecko to see who took the money out.

*A cada dez minutos, um agendador no Supabase dispara o coletor. Ele encontra pools novos com o
megafilter da CoinGecko, lê em lotes de 50 com a composição e continua lendo cada pool conforme ele
envelhece. Quando um pool perde metade da liquidez entre duas leituras, buscamos os eventos de
liquidez na CoinGecko para ver quem tirou o dinheiro.*

## Cena 4 · 1:15–1:50 · Um caso, verificável

**Tela:** aba 3, BUFFETT / SOL. Mostre o quadro "Drained by the liquidity provider" e o gráfico do saldo
caindo a zero. Depois role até "Liquidity events" e clique no endereço da maior retirada (ou troque para
a aba 4, no Solscan).

> Here is one. This pool opened with eight hundred SOL, grew, and ten minutes after launch the provider
> started removing liquidity. One transaction took out over a thousand SOL. Every event links to the
> Solana transaction, so anyone can check it on Solscan instead of trusting us.

*Aqui está um. Este pool abriu com 800 SOL, cresceu, e dez minutos depois do lançamento o provedor
começou a retirar liquidez. Uma única transação tirou mais de mil SOL. Cada evento leva à transação na
Solana, então qualquer um confere no Solscan em vez de confiar na gente.*

## Cena 5 · 1:50–2:25 · Por que dá para confiar nos números

**Tela:** aba 1, Overview, na curva de Kaplan–Meier. Depois aba 5, Survival Analysis: mostre as coortes
com "Pending until" e role até a tabela "Why the cohorts start on December 1".

> The curve uses a Kaplan–Meier estimate, so a pool only counts from the moment we first saw it.
> One hour after launch, only [18] percent still have their liquidity. We also don't rebuild old
> cohorts from listings: we measured that public listings drop dead pools, so a thirty-day-old window
> shows ten pools where a fresh one shows two hundred seventy-four. Our thirty-day numbers will appear
> when the data exists, not before.

*A curva usa o estimador de Kaplan–Meier, então cada pool só conta a partir do momento em que o
vimos pela primeira vez. Uma hora depois do lançamento, só [18]% ainda têm a liquidez. Também não
reconstruímos coortes antigas a partir das listagens: medimos que as listagens públicas escondem os
pools mortos, então uma janela de 30 dias mostra 10 pools onde uma recente mostra 274. Nossos números de
30 dias aparecem quando os dados existirem, não antes.*

## Cena 6 · 2:25–2:50 · Para quem serve e fechamento

**Tela:** aba 1, Overview, rolando até o topo. Termine na aba 7, o repositório no GitHub.

> If you are about to buy into a pool that is an hour old, this is the base rate you are betting
> against. PoolScope is live, open source, and built on the CoinGecko on-chain API. The link and the
> full methodology are in the description.

*Se você vai comprar num pool de uma hora de vida, esta é a taxa base contra a qual você está apostando.
O PoolScope está no ar, tem código aberto e foi feito sobre a API on-chain da CoinGecko. O link e a
metodologia completa estão na descrição.*

---

## Descrição para colar no YouTube/Loom

> PoolScope tracks new Solana pools from the moment they appear and measures how long their real
> liquidity stays. Most of it is pulled by the provider within the first hour.
>
> Live app: https://poolscope-eosin.vercel.app
> Code and methodology: https://github.com/JoaoPedro0305/poolscope
>
> Built for the Long Tail hackathon (CoinGecko API × Superteam), Analytics, Data & Media track.
> Data provided by CoinGecko.

## Checklist depois de gravar

- [ ] Duração até 3:00.
- [ ] Números falados batem com os da tela no momento da gravação.
- [ ] Vídeo público ou "não listado" (qualquer pessoa com o link consegue ver).
- [ ] Link do vídeo colocado no README, na seção do topo.
