# Launch-readiness composite radar

[![make.fun bounty](https://img.shields.io/badge/make.fun-token--radar--01-2dd4a8)](https://make.fun/bounty/token-radar-01)
[![pool](https://img.shields.io/badge/pool-%241%2C325-f5b84c)](https://make.fun/bounty/token-radar-01)
[![deadline](https://img.shields.io/badge/deadline-Dec%2014%2010%3A00%20UTC-6ab8f5)](https://make.fun/bounty/token-radar-01)

A token launch radar that ranks pre-token protocols by **launch readiness** —
how mature, large, fast-growing and category-typical their record is — and
shows a readiness-weighted implied value for the token they may one day issue.

## Method

Readiness is a 0–100 composite of four snapshot-only signals:

| Component | Weight | Definition |
| --- | ---: | --- |
| Maturity | 30 | Age since DefiLlama began tracking the protocol (`listed_at`), square-root scaled, full marks at 4 years. Years of running with no token is a record a launch can price. |
| Scale | 30 | Log TVL from the $10M board floor to $3B. Scale is what a launch distributes over. |
| Growth | 20 | The snapshot carries only `change_7d`, so it is compounded to a 90-day-equivalent rate, capped to −50%…+75% and tanh-squashed. This is a momentum proxy, **not** a measured 90-day change. |
| Propensity | 20 | Share of same-category peers in the full snapshot that already record a token, Laplace-smoothed `(tokenized + 2) / (peers + 4)`. Categories where peers routinely tokenize launch more readily. |

**Implied value** = `TVL × anchor × (0.30 + 0.70 × readiness/100)`, where the
anchor is one market-wide multiple — the median `mcap/TVL` of tokenized
protocols in the snapshot that report a market cap (0.2138× over 128 protocols
in the sealed snapshot). Category enters through propensity, not through a
per-category multiple. Rank is by implied value; readiness decides how much
of the anchor a protocol keeps, so a huge but young, shrinking protocol is
discounted instead of topping the board on size alone.

## Exclusions

Applied in order, and counted in the funnel on the dashboard
(758 → 153 on the board):

1. A token is already recorded (`gecko_id` or `symbol` present) — 416.
2. Wrapper/custodian categories: Bridge, Canonical Bridge, Cross Chain
   Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, CEX — products of
   a token that already trades, or custodians, not pre-token protocols — 129.
3. Name carries wrapped/staked/staking, begins with an exchange name, or ends
   in a version marker (V2, 2.0, …) — 16.
4. TVL below the $10M board floor — 44. The house watchlist ($50M floor) is
   covered in full (40/40) and tagged on the board; the board also carries
   earlier protocols below that floor, which is where a radar earns its keep.

Missing data is never invented: no `listed_at` scores a neutral 35% of the
maturity weight and is flagged; no `change_7d` scores half the growth weight
and is flagged; no category uses the market-wide tokenized share.

## Dashboard

- Board of 153 protocols with stacked readiness components per row,
  watchlist tags, search, category filter, readiness bands, watchlist-only
  toggle, and sorting by value / readiness / TVL / growth.
- Category launch-propensity chart (click to filter).
- Detail panel per protocol: component scores, peer tokenization, chains,
  data flags, and a five-step costed farm plan (capital range, duration,
  readiness-paced sizing, exit rule). No step promises an airdrop.

## Run

Node 22, standard library only, no network at runtime, deterministic for
identical snapshot bytes:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Reads `/input/snapshot.json` by default, writes `board.json`, `data.js`,
copies `dashboard/` and `screenshots/` to the output directory, and writes
`dossier.json` via `buildDossier` from `vendor/makefun-board.ts`.

Data: DefiLlama protocols snapshot sealed by the bounty (see `as_of`/`source`
in the snapshot). Implied value is this entry's claim, not a promise that any
protocol will issue a token or an airdrop.
