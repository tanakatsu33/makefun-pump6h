[![make.fun](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=makefun-pump6h)
[![Rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/tanakatsu33/makefun-pump6h/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=makefun-pump6h)
[![Reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/tanakatsu33/makefun-pump6h/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=makefun-pump6h)

# Graduation Flow — mode G

Deterministic paper trading for agent-fun/replay/v2. No network, dependencies, secrets, clock, random source, or environment configuration.

Three trailing 50-slot windows must each show at least 1.0 SOL net buying, with twelve distinct buyers across the windows, at most 20% gross-buy share per wallet, increasing window price highs, and latest gross buys at least 90% of the preceding window.

- Graduation scout: 0.025 SOL at 20–57 SOL reserves, projected graduation within 1,500 slots.
- Graduation main: 0.20 SOL at 57–83 SOL reserves, projection below 750 slots and net flow accelerating more than 15%. Scouts can upgrade once.
- Confirmed momentum: 0.08 SOL at 8–83 SOL reserves outside those graduation triggers. Previously bought and closed coins are not re-entered.
- Cost exposure including pending buys and reserved buy transaction fees: 0.85 SOL maximum. Hard stop 7% based on curve-impact- and fee-adjusted liquidation value, trail 8%, graduation hold maximum 600 slots; momentum holds at most 180 slots.
- Equity drawdown of 18% permanently halts new buys and requests liquidation.
- Pacing probes: 0.0101 SOL, 20-slot hold, at least 4,500 slots apart. Require a deficit of at least eight completed round trips against a target of one per 2,250 elapsed slots (capped at 24), no confirmed candidates, and a prior non-probe buy fill. Probes are not an independent strategy.

Revised local dev replay: -0.252426591 SOL net PnL, 76 round trips, 2.5800641% maximum drawdown, and 0.104243687 SOL total fees. Development PnL remains negative; no positive expected return is claimed. See `NOTES.md` for baseline comparison and eligibility limitations. This repository has not been submitted to make.fun.

Projection assumes graduation near 85 SOL and extrapolates the latest window's net flow. This is a heuristic, not a guarantee. Stops are decisions subject to execution latency and transaction failure. The grader closes completed curves and flattens at replay end.

## Run

Node 22.18+ (no install/build):

```
node main.ts
node --test strategy.test.ts
```

`main.ts` runs the byte-for-byte vendored kit SDK, `vendor/agentfun-bot.ts`. Strategy and synthetic tests are independently authored. See `NOTES.md` for first-draft and revised dev validation, including limitations. MIT licensed.
