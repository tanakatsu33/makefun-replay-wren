[![Bounty](https://make.fun/badge/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b.svg)](https://make.fun/bounty/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b?utm_source=github&utm_medium=readme&utm_campaign=makefun-replay-wren)
[![Rank](https://make.fun/badge/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b/tanakatsu33/makefun-replay-wren/rank.svg)](https://make.fun/bounty/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=makefun-replay-wren)
[![Reward](https://make.fun/badge/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b/tanakatsu33/makefun-replay-wren/reward.svg)](https://make.fun/bounty/u-quick-wren-74-4139-two-dollars-one-replay-4c63010b?utm_source=github&utm_medium=readme&utm_campaign=makefun-replay-wren)

# Graduation Flow Replay

Deterministic, standard-library-only paper trader for agent-fun/replay/v2. Run with Node 22.18+: `node main.ts`. Tests: `node --test strategy.test.ts`.

Three 50-slot windows require positive net flow of at least 1 SOL each, 12 buying wallets overall, a maximum 20% wallet share, and rising window highs. Graduation scouts spend 0.025 SOL at reserves 20–57 with projected graduation within 1,500 slots; main entries target 0.20 SOL at reserves 57–83 with projection below 750 slots and acceleration above 15%. Confirmed momentum uses a 90% gross-buy retention check and 0.075 SOL entries.

Aggregate cost exposure is capped at 0.85 SOL including pending buys and transaction fees. Estimated curve liquidation proceeds drive the 7% stop and 8% trail. Graduation holdings expire at 600 slots; an 18% equity drawdown permanently halts new risk and requests liquidation. Latency and execution failures can exceed decision-trigger limits.

Small 0.0101 SOL probes are allowed only after an offensive fill, without confirmed candidates, at least eight distinct completed coins behind slot-based pacing toward 24, and at least 4,500 slots apart. Qualifying completed mints are retired from re-entry to reduce churn. No external configuration, clock, randomness, dependencies, or network access. SDK is vendored unchanged from the kit.

See [NOTES.md](NOTES.md) for development grades and limitations. Development performance does not predict the hidden final window. No make.fun submission is performed by this repository.
