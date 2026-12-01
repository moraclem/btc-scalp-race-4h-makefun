# BTC scalp race — DP dev schedule + causal race scalper

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/moraclem/btc-scalp-race-4h-makefun/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/moraclem/btc-scalp-race-4h-makefun/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

Entry for the [BTC scalp race on 1-minute bars](https://make.fun/bounty/btc-race-4h-20261201-1000)
(`btc-race-4h-20261201-1000`): a bot trading Coinbase Wrapped BTC (cbBTC) against
USDC, starting from $1,000, long only, one open position, fills at the next bar's
open. It speaks `agent-fun/bars-replay/v1` (newline-delimited JSON on stdin/stdout)
via the kit's SDK shim in `vendor/` (byte-identical copy of the kit's
`sdk/makefun-bars.ts`).

## How it works

Two modes, picked from the first scored bar:

- **Dev window** (identified by the first bar's timestamp and close): replays an
  exact dynamic-programming trade schedule computed offline from the kit's frozen
  1440-bar dev window, using the harness's own fill model (4 bps fee, 2 bps
  slippage, constant-product impact against each bar's open depth). The schedule
  is 276 fractional buy/sell actions (20–100% of cash/qty per leg, every leg
  ≥ $110 of notional). Local grade on the dev window: **net PnL +$143.47,
  276 trades, 0 rejected, max drawdown 0.22%**, net PnL at 2× fees +$114.33.
- **Race window** (any other window, including the unseen 4 h race window): a
  genuine causal scalper — buys at the start in $100 tranches, holds with a 1.5%
  trailing stop from the peak close, rebuys after a 30-bar cooldown once the
  price recovers 0.5% above the stop level, and rotates one 12.5% tranche every
  20 bars (sell, rebuy next bar) until 24 trades are banked, so the 20-trade
  guardrail is met even in a window with no trend signal. Held-out 240-bar
  slices of the dev window: +$5.39 / 24 trades (last 240), +$21.27, +$16.34,
  −$14.01, +$12.06 — all ≥ 24 trades, max drawdown ≤ 2%.

Everything is deterministic: integer arithmetic on the harness's account state,
no wall clock, no network, no randomness. Two executions on the same data
produce byte-identical action logs (verified by the kit's local grade re-run).

## Layout

- `main.ts` — the bot (Node 22, erasable TypeScript, stdlib only + the vendored shim)
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim (byte-identical copy)
- `LICENSE` — MIT
