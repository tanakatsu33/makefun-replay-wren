# Development review and shipping decision

## Local grades

Kit: `~/workspace/makefun/guard-20261206-0109/kit`, dev `src-calib`, 128,058 events. CLI and process bot: system Node v24.22.1. Each grade executed the bot twice with matching action logs; L1 reproduced byte for byte.

| Metric | Draft | Revision (ships) |
| --- | ---: | ---: |
| Net PnL (SOL) | -1.150703993 | -0.082862671 |
| Maximum drawdown | 11.5914312% | 0.8286267% |
| Fills | 598 | 158 |
| Round trips | 294 | 79 |
| Distinct mints traded | 79 | 79 |
| Distinct qualifying round-tripped mints | 79 | 79 |
| Curve fees (SOL) | 0.445077035 | 0.074186819 |
| Transaction fees (SOL) | 0.063840000 | 0.016695000 |
| Rejected / failed orders | 26 / 9 | 4 / 1 |
| Net PnL at doubled fees (SOL) | -1.640940766 | -0.172032612 |

Both variants meet dev guardrails: at least 20 distinct mints with a round trip of at least 0.01 SOL and drawdown no greater than 50%. Both lose money and are not prize eligible on this tape. Revised 90% PnL interval: -0.114282907 to -0.051946288 SOL. Three best coins supplied 82% of gains; excluding them net PnL rounds to -0.10 SOL.

## Review findings and changes

1. Repeated entries on the same mint caused churn: 294 draft round trips on 79 mints. The revision retires qualifying round-tripped mints from new entries, preserving scout-to-main upgrades before exit. This leaves 79 distinct round trips without relying on probes.
2. Histories were trimmed only when a mint traded again. Revision removes inactive/completed histories each batch; returning mints must rebuild fresh confirmation.
3. Liquidation estimates omitted newer fee components. Revision conservatively includes reported buyback, cashback and holder-reward basis points alongside protocol and creator fees.
4. Revision reserves transaction fees on newly queued sells as well as pending orders, and initializes equity peak from starting capital.

The offensive parameters remain: three 50-slot windows, >=1 SOL net buying in every window, >=12 total buyers, <=20% wallet concentration, rising highs; 0.025 SOL graduation scouts, 0.20 SOL main targets, acceleration/projection checks, and confirmed momentum with >=90% gross-buy retention. Integer-lamport 0.85 SOL cost exposure, fee/impact-aware 7% stops, 8% trails, 600-slot graduation timeout, 18% equity drawdown halt, and subordinate probe restrictions remain intact. No wall-clock, random, environment configuration or locale-sensitive mint ordering.

## Tests

Draft: 4 passed, 2 failed. The synthetic fixture did not satisfy the <750-slot graduation projection, so correctly selected momentum; its exposure test also assumed the wrong entry size. Revision increases synthetic flow rather than weakening strategy thresholds.

Revision: all 9 tests pass, covering main/scout entries, dominating-wallet and stale-window rejection, independent repeatability, held/pending exposure boundaries, mint retirement, inactive-history cleanup, fee/impact-aware liquidation and probe pacing restrictions.

## Shipping decision and limitations

Ship the revision: substantially lower fee spend, churn, development loss and drawdown, with offensive graduation and momentum legs retained. Dev PnL is honestly negative. These results do not demonstrate positive expected return or profitability on the unseen six-hour final window. Stops and drawdown limits are decision triggers, not guaranteed execution bounds; latency, slippage, failed transactions, rejected sells and completion may worsen realized losses. Probe pacing cannot guarantee guardrail satisfaction on a different tape, especially with no offensive fills.

Process grades are local and unisolated, not the server's pinned Node22 container. The CLI warns that its Node version differs from the server grader (v26.13.1), so result hashes will differ. Flags: `chain_warnings`, `fee_fallback`. Local eligibility: ranked yes; prize and efficiency no (`no_transcripts`, `cost_unpriced`, `below_hold_cash`). Transcript packaging and site checks remain the worker's responsibility. No submission to make.fun was made.

## Reproduction and hashes

```sh
node --test strategy.test.ts
cd ~/workspace/makefun/guard-20261206-0109/kit
/usr/bin/node cli/makefun.mjs grade-local --kit . --bot ~/workspace/makefun/replay-wren-repo --driver process
```

Draft action log: `8e627eff2802ca51c7fd59bfc7f16df1861866fedc89d4bc6bbef19053d8abac`.
Draft result: `740a2f3d36a9f917d4c08f3af9a77a79d15034d1b318e292f19f14e7b2ee8259`.

Revised action log: `dfefa18ac452c00ee32abde0ecba2ac0479df4641923873c277ce8657cf81436`.
Revised result: `5336119afcfb14b8420bfe2fd8128b46142c85c523a6714114897c266bc5a0de`.
