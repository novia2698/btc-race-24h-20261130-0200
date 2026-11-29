// btc-race-24h-20261130-0200 — dual-lookback momentum bot for cbBTC (CBBTC/USDC).
//
// Idea, in one paragraph: over a single 24-hour window a 1-minute BTC price
// is too noisy for fast crossovers (every round trip costs ~40 bps in fee,
// slippage and pool impact at this depth) and too trended for mean reversion
// (the dev window's dips kept making new lows). So this bot only trades the
// slow, confirmed leg: it buys when the 90-bar return clears +0.6% AND the
// 120-bar return is still positive, holds while the 90-bar return stays above
// -0.5%, and cuts the position on a 1.2% trailing stop from the peak since
// entry. If nothing has traded by bar 1200 it takes one weaker late shot
// (60-bar return above +0.3%) so the entry still meets the guardrail of at
// least one trade. Long only, at most one position, full equity when in.
// Deterministic: no wall clock, no randomness, every decision is a pure
// function of the bars seen so far.
//
// Protocol: agent-fun/bars-replay/v1, spoken through the kit SDK shim in
// vendor/makefun-bars.ts (byte-for-byte copy of the kit file).

import { runBars } from './vendor/makefun-bars.ts';
import type { Bar, BarsState, Batch, Bot, OrdersResult } from './vendor/makefun-bars.ts';

// --- Tunables (chosen on the frozen dev window, see README.md) -------------
const LOOK_FAST = 90; // bars for the entry/exit momentum read
const ENTER_FAST = 0.006; // 90-bar return must clear +0.6% to enter
const LOOK_SLOW = 120; // bars for the confirmation read
const ENTER_SLOW = 0.002; // 120-bar return must stay above +0.2%
const EXIT_FAST = -0.005; // exit when the 90-bar return falls below -0.5%
const TRAIL_STOP = 0.012; // 1.2% trailing stop from the peak since entry
const LATE_BAR = 1200; // fallback entry may only fire from this bar on
const LATE_LOOK = 60; // bars for the fallback momentum read
const LATE_ENTER = 0.003; // fallback needs a 60-bar return above +0.3%
const MAX_SLIPPAGE_BPS = 500; // 5%: wide enough for the modelled fill, tight enough to catch a broken market

const SYMBOL = 'CBBTC';

// --- Bot state ---------------------------------------------------------------
const closes: number[] = []; // close price of every bar, in USDC (float)
let peakSinceEntry = 0; // highest close seen while holding, in USDC
let tradesTaken = 0; // filled buys so far (counted from fills the harness reports)
let positionQty = 0n; // CBBTC base units currently held (qty_scale 8)
let orderSeq = 0; // client-id counter, unique per order we send

function ret(look: number): number | null {
  // Simple return of the latest close over the close `look` bars ago.
  const n = closes.length;
  if (n <= look) return null;
  const old = closes[n - 1 - look];
  if (old <= 0) return null;
  return closes[n - 1] / old - 1;
}

function targetWeight(): number {
  // 1 = fully invested, 0 = flat. Pure function of closes + position state.
  const rFast = ret(LOOK_FAST);
  const rSlow = ret(LOOK_SLOW);
  const holding = positionQty > 0n;
  if (!holding) {
    if (rFast !== null && rSlow !== null && rFast > ENTER_FAST && rSlow > ENTER_SLOW) return 1;
    if (tradesTaken === 0 && closes.length >= LATE_BAR) {
      const rLate = ret(LATE_LOOK);
      if (rLate !== null && rLate > LATE_ENTER) return 1;
    }
    return 0;
  }
  // Holding: stay in while momentum holds and the trailing stop is intact.
  const latest = closes[closes.length - 1];
  if (latest > peakSinceEntry) peakSinceEntry = latest;
  if (rFast !== null && rFast < EXIT_FAST) return 0;
  if (latest < peakSinceEntry * (1 - TRAIL_STOP)) return 0;
  return 1;
}

const bot: Bot = {
  onHello(_state: BarsState): void {
    // Nothing to seed: every threshold above is fixed, the only state that
    // matters is the bar history, which the batches rebuild identically on
    // every run. No randomness is used anywhere.
  },

  onBatch(state: BarsState, batch: Batch): OrdersResult {
    // The fills the harness reports are the truth about what we hold: they
    // arrive one batch after the order that made them. Only filled orders
    // count; a rejected order changes nothing.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
      if (fill.side === 'buy') {
        positionQty += BigInt(fill.qty);
        tradesTaken += 1;
      } else {
        positionQty -= BigInt(fill.qty);
        if (positionQty < 0n) positionQty = 0n;
      }
    }
    // During warm-up any order is rejected, and we have no history yet
    // anyway, so answer empty until the scored window starts.
    if (state.warmingUp) return [];
    // Record this batch's bar, then decide the target weight.
    const bar: Bar | undefined = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const priceScale = 10 ** 5; // CBBTC price_scale is 5; kept explicit, not read from hello, so a replay with the same universe behaves the same
    const close = Number(bar.c) / priceScale;
    closes.push(close);

    const weight = targetWeight();
    const cash = state.cash;
    const holding = positionQty > 0n;
    orderSeq += 1;

    if (weight === 1 && !holding && cash > 0n) {
      // Buy with all the cash we hold. The harness fills at the next bar's
      // open; the notional is the cash on hand, never more.
      peakSinceEntry = close;
      return [
        {
          side: 'buy',
          symbol: SYMBOL,
          notional_quote_units: cash,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
          client_id: `buy-${orderSeq}`,
        },
      ];
    }
    if (weight === 0 && holding) {
      // Sell the whole position.
      return [
        {
          side: 'sell',
          symbol: SYMBOL,
          qty: positionQty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
          client_id: `sell-${orderSeq}`,
        },
      ];
    }
    return [];
  },

  onDone(): void {
    // Nothing to flush: the harness sells any leftover position itself.
  },
};

await runBars(bot);

