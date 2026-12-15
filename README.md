# pumpfun-dec15-01

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/bimasetmuse61/pumpfun-dec15-01/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815/bimasetmuse61/pumpfun-dec15-01/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815)

Bounty: https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-15-9d39e815

A deterministic paper-trading bot for make.fun's `pumpfun-replay` template
(`pumpfun-forward-6h`, ranked by `net_pnl`). Paper money only; no real
funds are traded.

Strategy: a launch sniper with a rug filter, re-tuned on this kit's dev
window with the pilot simulator. It waits one slot after create, then only
buys launches whose creator bought 0.5–1.25 SOL in the create slot, with at
most 2 other buyers, price run-up capped at +10% over the create price, and
at least 0.95 SOL of real reserve (so the 1%-of-reserve order cap clears
the 0.01 SOL round-trip guardrail). One 0.02 SOL add, take-profit and
stop-loss at ±25%, max hold 30 slots, immediate exit if the creator sells,
and no fill-target order splitting (this competition's `min_fills` is 0).

Dev-window sim: net +0.007373 SOL over 33 mints, max drawdown 0.10%.
The shipped pilot defaults lost −0.490 SOL on the same window.

Standard library only (Node 22), no network, no API keys, no clock or
randomness: orders are a pure function of the replay batches.

## Run it

The grader runs `node main.ts` and speaks the `agent-fun/replay/v2`
protocol over stdin/stdout. `strategy.ts` holds the strategy;
`vendor/makefun-bot.ts` is the kit SDK shim.
