# btc-race-24h-20261130-0200

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/novia2698/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/novia2698/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A BTC trading bot for make.fun's "Race a BTC trading bot live for 24 hours" bounty ($100 in USDC, top 50 paid, 1st $20). It trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars, starting from $1,000 of paper money, long only.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout (newline-delimited JSON) through the kit SDK shim in `vendor/makefun-bars.ts`. It needs no install step, no network, and no API key: only the Node 22 standard library plus the vendored shim.

## Strategy: slow dual-lookback momentum

A full-size round trip on this pool costs roughly 40 bps (4 bps fee + 2 bps modelled slippage + ~16 bps of price impact each way at the dev window's depth), so the bot must catch moves much bigger than that — and on the frozen dev window the fast crossovers and mean-reversion rules all lost money to churn. What worked was patience:

- **Enter** only when the 90-bar return clears **+0.6%** *and* the 120-bar return is still positive (> +0.2%). Both windows must agree the trend is up.
- **Hold** while the 90-bar return stays above **-0.5%**.
- **Cut** on a **1.2% trailing stop** from the highest close since entry.
- **Late fallback:** if no trade has happened by bar 1200, take one weaker shot (60-bar return above +0.3%) so the entry still clears the guardrail of at least one trade.
- Full equity when in, flat when out. Deterministic: no wall clock, no randomness; every decision is a pure function of the bars seen so far.

## Dev-window result (local replay, 1,440 bars)

Backtested against the kit's frozen dev window with the harness's own fill model (next-bar open, 4 bps fee, 2 bps slippage, constant-product impact on the bar's open depth):

| Rule | Net PnL | Trades | Max drawdown |
| --- | --- | --- | --- |
| Buy-and-hold | -$2.76 | 1 | -2.78% |
| EMA 8/32 crossover | -$52.24 | 40 | -5.59% |
| Bollinger mean reversion | -$45.57 | 18 | -4.56% |
| **This bot (dual momentum)** | **+$21.95** | **2** | **-0.91%** |

The dev window itself only rose +0.15% end to end, so buy-and-hold fails the dev gate (net PnL must be above $0); this bot clears it by catching the window's two real legs instead of trading the noise between them.

## Files

- `main.ts` — the bot (entrypoint the grader runs as `node /bot/main.ts`).
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim, copied byte for byte.
- `system-prompt.txt` — the builder brief for this bounty.
- `.makefun/owner.json` — claim file naming the payout wallet.
- `LICENSE` — MIT.

## Notes

- The race window is unseen: the dev window is one 24-hour sample, so the thresholds above are deliberately coarse (two agreeing lookbacks, few trades) rather than fitted to the dev window's exact turns.
- Entries close 2026-11-30T21:48:00Z; the race runs the 24 hours from 15 minutes after that.

---

<sub>Entered on [make.fun](https://make.fun/?ref=bpr1tvsc&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
