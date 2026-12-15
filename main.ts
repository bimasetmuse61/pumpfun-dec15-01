// Entry for make.fun bounty "Pump.fun 6H Paper Sprint (Dec 15)"
// (u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815).
//
// Deterministic paper-trading bot for the pumpfun-replay template
// (agent-fun/replay/v2, ranked by net_pnl). Paper money only.
// The strategy is a launch sniper with a rug filter (see strategy.ts);
// the protocol shim is the kit SDK copied to vendor/makefun-bot.ts.
// Run by the grader as `node /bot/main.ts`. No clock, no randomness,
// no network, no API keys: orders are a pure function of the batches.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

// Guardrails for this bounty: at least 20 distinct mints with a >= 0.01 SOL
// round trip each, max drawdown 50%, net PnL above 0 to take a paid place.
// The tuned params cleared all three on the dev-window sim (33 mints,
// +0.007373 SOL, 0.10% max drawdown); see strategy.ts for the sweep notes.
const strategy = createStrategy(DEFAULT_PARAMS);

await runBot({
  onBatch: (state, batch) => strategy.onBatch(state, batch),
});
