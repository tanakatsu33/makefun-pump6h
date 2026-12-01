# Fee-drag and risk revision

## Local development grades

| Metric | Draft (provided baseline) | Revised (ships) |
| --- | ---: | ---: |
| Net PnL (SOL) | -0.583 | -0.252426591 |
| Maximum drawdown | 6.2% | 2.5800641% |
| Fills | 416 | 152 |
| Round trips | 206 | 76 |
| Total fees (SOL) | 0.369 | 0.104243687 |

Draft figures are the supplied, rounded local results; the draft was not regraded here. Revised fees comprise 0.088283687 SOL curve fees plus 0.015960000 SOL transaction fees. Revised run: 76 coins, 25% win rate, 10 rejected orders, zero failed transactions. At doubled fees, net PnL was -0.352710920 SOL.

## Shipping decision

Ship the revised strategy: substantially fewer round trips, lower fee spend, smaller development loss, and lower drawdown, while retaining offensive graduation entries (including scout-to-main upgrades), not a probe-only strategy.

- Require at least 1.0 SOL net buying in each of three 50-slot windows, at least 12 buying wallets, and no wallet above 20% of gross buying (previously 0.35 SOL / 9 / 32%). Retain rising highs, momentum, and main-leg acceleration/projection checks.
- Allow probes only after an offensive fill, with no confirmed candidates, at least eight round trips behind pacing, and at least 4,500 slots between probes. Pacing target remains capped at 24.
- Preserve 0.025 SOL scouts and 0.20 SOL main entries. Enforce the 0.85 SOL aggregate cost-basis exposure ceiling with integer lamports, reserving pending-buy amounts and transaction fees. This is not a mark-to-market notional cap.
- Preserve the 7% position stop, now checking curve-impact- and fee-adjusted liquidation proceeds. Stops are decision triggers, not guaranteed loss limits: latency, slippage, failed/rejected sells, and completion can worsen realized losses.
- Reset absolute peak value on scout upgrades; avoid simultaneous exit/re-entry candidates; use a locale-independent mint tie-break. All pacing uses slots, not wall-clock time.

Nine tests pass, covering offensive main/scout entries, weak-flow and concentrated-wallet rejection, stale windows, held/pending exposure boundaries, fee-aware stops, probe boundaries, and repeatability. Tests verify pacing logic directly; the local replay additionally verifies the whole strategy twice.

## Reproduction

Node: `~/workspace/tools/node22/bin/node` (v22.18.0).

```sh
~/workspace/tools/node22/bin/node --test strategy.test.ts
cd ~/workspace/makefun/six-hour-pump-fun-paper-trading-7774ae05-kit/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05-kit
PATH="$HOME/workspace/tools/node22/bin:$PATH" node cli/makefun.mjs grade-local --kit . --bot ~/workspace/makefun/pump6h-repo --driver process
```

Revised action log SHA-256: `226ce70bc8c766be31f7bf56f4cffebaf18e72e210de6557265d8188eb49800d`.
Result SHA-256: `b7b1e2370be681cc97a118c11119b5c8ad4f91db34295803e431ae591385c2ec`.
L1 regrade reproduced byte for byte. Process-driver results are local and unisolated; server runtime/image differences can change result hashes. Grader flags: `chain_warnings`, `fee_fallback`. Guardrails met; ranked yes, prize no and efficiency no (`no_transcripts`, `cost_unpriced`, `below_hold_cash`).

## Limitations

Development PnL is still negative. Reduced churn and loss on this development tape do not establish positive expected return or out-of-sample profitability. The revised 90% PnL interval was -0.408507166 to -0.122573956 SOL. No claim of positive expected return is made. No submission to make.fun was performed.

During review, strategy.ts and strategy.test.ts changed on disk before the first edit. The exact-match edit safely failed; the files were re-read and the revision applied to the newer draft without replacing it wholesale.
