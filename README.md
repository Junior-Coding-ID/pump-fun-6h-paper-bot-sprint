# Pump.fun 6H Paper Bot — NetFlow-First Cross-sectional Flow Rotation (NF-CFR)

[![Competition](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![Rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/Junior-Coding-ID/pump-fun-6h-paper-bot-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![Reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/Junior-Coding-ID/pump-fun-6h-paper-bot-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)

A deterministic paper-trading bot for the Pump.fun 6H sprint: it trades 10 SOL
of paper money on a live 6-hour replay of pump.fun bonding-curve events,
rotating into the coins with the strongest buy flow and cutting losers fast.

## The idea

Every 30 seconds of event time the bot ranks every live coin by its trailing
60-second flow and buys the best few:

1. **Filter** — at least 8 trades, ≥ 0.30 SOL total volume, ≥ 0.20 SOL buy
   volume, ≥ 0.05 SOL net flow, FlowRatio (net flow / total volume) ≥ 0.15,
   and a 60-second return between +1% and +50% (no blow-offs).
2. **Rank** — absolute NetFlow first, then FlowRatio, then trade count, then
   return, then mint address. Net flow first, relative flow second: a big
   coin with real buying beats a tiny coin with a big ratio.
3. **Size** — 10% of the coin's 60-second buy volume, floored at 0.025 SOL
   and capped at the base size (0.10 SOL), never more than 1% of the coin's
   real reserves (the harness cap) and never below the 0.01 SOL round-trip
   floor. At most 5 positions open.
4. **Exit** — take profit +18%, stop-loss −12%, trailing stop (arms at +12%,
   trails 8 points behind the peak), 12-minute max hold, rank exit when a
   coin falls out of the top 15 for two checkpoints, flow-collapse exit when
   net flow turns non-positive while the price falls, and a pre-graduation
   exit at 90% of curve completion.
5. **Coverage** — from hour 4 the entry set widens to the top 8 when fewer
   than 16 coins are qualified; from hour 5 a Hard Coverage mode (0.03 SOL,
   +8% / −8%, 5-minute hold) protects the 20-coin guardrail. No new entries
   after 5:30 (5:40 in Hard Coverage); everything is swept flat by 5:55.

Drawdown tiers (5% warn / 10% freeze / 18% emergency liquidation) sit on top
of total equity versus its high-water mark.

## How it runs

The grader runs `node /bot/main.ts` (Node 22, no build step). The bot speaks
`agent-fun/replay/v2` on stdin/stdout through the kit's SDK shim
(`vendor/makefun-bot.ts`, a byte-identical copy of the kit SDK). All money is
integer lamports (`BigInt`); all time comes from the event stream; there is no
clock, no environment read, and no randomness, so two executions produce
byte-identical action logs.

## Files

- `main.ts` — entry point (thin).
- `strategy.ts` — the NF-CFR strategy, written from scratch in this session.
- `vendor/makefun-bot.ts` — kit SDK shim (byte-identical).
- `tools/sim.ts` — local port of the harness replay engine (kit tooling).
- `tools/backtest.ts` — 6-hour window splits + full FASE 2 metrics.
- `tools/sweep.ts` — parameter grid sweep (mean over fail keys, never one draw).
- `STRATEGY.md` — the strategy note: design, calibration, and gates.
- `BUKTI-SUBMIT.md` — backtest evidence, determinism proof, and gate verdicts.

## Local verification

```sh
# Full 24 h dev-window backtest, default parameters (4 windows x 4 fail keys)
node tools/backtest.ts <kit dir> '{}' 0,1,2,3 11,22,33,44

# Coarse calibration sweep (base size x anti-blowoff x TP mode)
node tools/sweep.ts <kit dir> 0,1 11,22

# Ground-truth grading exactly as the server does it (process driver; no Docker here)
node <kit>/cli/makefun.mjs grade-local --kit <kit dir> --bot . --driver process
```
