# STRATEGY.md — NetFlow-First Cross-sectional Flow Rotation (NF-CFR)

Bounty: https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8
Pot $2, top 3 (#1 $1). Free entry. Entries close 9 Dec 2026 12:45 WIB.
Final window: 6 hours of pump.fun chain data starting 12:45 WIB, scored by
house template `pumpfun-replay` on `pumpfun-forward-6h`, ranked by Net PnL.
Guardrails: a round trip of at least 0.01 SOL (buy side only) on at least
20 coins, max drawdown ≤ 50%, net PnL > 0 SOL to be prize-eligible.

## 1. What the kit actually says (verified from the kit, not assumed)

- **Round trip = buy side only.** `competition.yaml` sets
  `round_trips.min_buy_lamports = 10_000_000`; the harness source
  (`contracts/competition.ts`) counts a round trip "when its buy fills spent
  at least `min_buy_lamports` (curve fees included, tx fees not)". The sell
  side has no minimum.
- **CompleteEvent is not a trap.** The harness force-closes a position at the
  curve price when its curve completes (minus curve fees and one tx fee);
  only a close that cannot cover its tx fee is written off at zero. Curves
  complete at real quote reserves ≈ 85.005359057 SOL (constant, 35/35 in dev),
  so curve progress = real SOL / 85.005359057.
- **Fees (exact).** Protocol 95 bps + creator 30 bps on the curve quote, both
  `ceil`; tx fee 5 000 + 100 000 lamports per order; 2% of orders fail
  (`failed_tx_bps = 200`, seeded). Round-trip cost ≈ 2.5% curve fees +
  210 000 lamports tx ≈ 2.7% on a 0.10 SOL trade, ≈ 3.3% on a 0.025 SOL trade.
- **Caps that bind.** Max 5 open positions; a buy may spend at most 1% of the
  coin's real SOL reserves; at most 16 orders per reply; orders decided on
  slot s fill on slot s+2 against the reserves then (slippage band gates
  rejection, it does not set the price). No shorts, no leverage.
- **Dev dataset.** 24 h (2–3 Nov 2026), 128 058 events, 1 222 mints, 35
  completes. The universe is already the 1-in-16 sha256 sample. Per 6 h
  window: 235–436 mints created, 120–230 of them reaching ≥ 2.5 SOL real
  reserves, 57–136 reaching ≥ 10 SOL.
- **Baselines (grade-local, process driver).** Hold-cash: 0.000 SOL.
  Equal-weight (buy every coin once at 0.05 SOL, hold forever): −0.019 SOL
  over 5 coins, 0% win rate — buying everything early and holding loses.
  The 5-position cap is what stopped it at 5 coins: it never sells, so its
  slots never free up.

## 2. The design (FASE 2 FINAL LOCK, CONFIRM)

**Hypothesis.** In a 6-hour window, the coins that keep making money are the
ones with sustained buy flow *right now*, not the ones that already pumped.
Rank by absolute NetFlow (SOL) first — size of the buying — then by FlowRatio
— quality of the buying. Buy the top few, size with their flow, exit on
rules, rotate.

**Entry (30 s event-time checkpoint).** A coin is eligible when, over the
trailing 60 s: ≥ 8 trades, ≥ 0.30 SOL total volume, ≥ 0.20 SOL buy volume,
≥ 0.05 SOL net flow, FlowRatio ≥ 0.15, return +1%…+50%, age 60 s…45 min,
not complete, not already entered this window. Rank NetFlow desc →
FlowRatio desc → trade count desc → return desc → mint ascending. Take the
top 5 (top 8 from hour 4 when fewer than 16 coins are qualified) and fill
free position slots in rank order.

**Sizing.** `size = clamp(0.10 × BuyVol_60s, 0.025 SOL, base_size)`, capped by
the 1% real-reserve limit and by free cash, skipped below 0.01 SOL.
Base size 0.10 SOL (calibration range 0.08–0.15).

**Exits.** Hard TP +18% (variant C2: no hard TP, tiered trailing instead),
stop-loss −12%, trailing stop (arms +12%, trails 8 points), 12-minute max
hold, rank exit (out of top 15 for 2 checkpoints), flow-collapse exit
(net flow ≤ 0 and 30 s return < 0 for 2 checkpoints), pre-graduation exit
at 90% of curve completion. Returns are net: sell proceeds from exact
constant-product math minus tx fee, over cost. Drawdown tiers on total
equity vs high-water mark: 5% warn (halve base size), 10% freeze entries,
18% liquidate everything and halt.

**Coverage.** Hour 5, if fewer than 20 coins are qualified: Hard Coverage
Protection — same quality filters, 0.03 SOL size, +8% / −8%, 5-minute hold,
entries allowed until 5:40. Main entries stop 5:30; exit sweep from 5:45;
flat by 5:55 (the harness would flatten the rest at the curve price anyway).

**Backup A — Early Momentum Breakout.** Same sizing and risk rails; entry is
a +1% 60 s breakout with a retest (30 s return ≥ −0.5%), buy/sell ratio
≥ 1.5, age 30 s…15 min; TP +25%, SL −12%, trailing arms +15% / 8 points.

## 3. Calibration (from the dev window — final)

**The FASE 2 CONFIRM (NF-CFR) was falsified by the data.** Every NF-CFR
configuration loses in all 16 window × fail-key samples (best mean
−0.0868 SOL/window, 0/16 positive). The 60 s momentum signal is
*anti-predictive*: after a coin passes the NF-CFR filters, its median
forward return is −3.8% at +60 s, −9.3% at +3 min, −18.2% at +6 min,
−29.1% at +12 min. Buying after a +1%/60 s pump means buying the top.
The FASE 2 gate C→A therefore fired: C (NF-CFR) fails its own gate
(median net PnL ≤ 0 in every window), so the design was replaced, not
tuned. The replacement was chosen by backtest, not by hypothesis:
five strategy families were built and swept on the same 4×6 h windows
(see sections 6–9 and BUKTI-SUBMIT.md).

**Winner: Whale (extreme 60 s net flow, per-batch entry).**
Locked parameters (`DEFAULT_PARAMS` in `strategy.ts`, mode `'whale'`):

| Parameter | Value |
|---|---|
| Entry | trailing-60 s NetFlow ≥ 10 SOL, age 30 s…45 min, evaluated every batch |
| Size | 0.10 SOL per trade (capped at 1% of real reserves, min 0.01 SOL) |
| Slippage | 10 000 bps (wide open: a fast mover must never be refused for moving) |
| TP / SL | +25% / −12% (net return) |
| Trailing | arms at +20% peak, trails 20 points |
| Max hold | 180 s |
| Coverage | after 5:30, if qualified < 20: NetFlow ≥ 5 SOL, size 0.05 SOL |
| Positions | max 5 (harness cap), one entry per coin per window |

**Backtest (dev 24 h, split 4×6 h, fail key 11):**

| Window | Net PnL (SOL) | Qualified | Trips | Win | Payoff | Max DD | P(PnL>0) |
|---|---|---|---|---|---|---|---|
| W0 | +0.2964 | 28 | 28 | 50% | 2.64 | 0.9% | 99% |
| W1 | −0.0965 | 21 | 21 | 33% | 1.41 | 1.7% | 27% |
| W2 | −0.1134 | 40 | 40 | 28% | 2.08 | 2.1% | 27% |
| W3 | −0.2520 | 40 | 40 | 25% | 1.64 | 3.0% | 5% |
| **Mean** | **−0.0414** | **≥21** | **32** | **34%** | **1.94** | **≤3.0%** | **1/4 windows > 0** |

Full 4-window × 4-fail-key table, 5-fold mint CV, and ±20% stress are in
BUKTI-SUBMIT.md. Honest reading: the mean is still negative — this market
is hard (all three house pilots lose on dev too: momentum −9.61,
reversion −3.95, sniper −0.49 SOL/24 h). Whale is submitted because it is
the best of everything tested (mean −0.0414 vs burst −0.124, NF-CFR
−0.136, launch −0.330, spray −0.497) and the only family with a positive
window (+0.2964, bootstrap P(>0) 99%) — the final window is a fresh 6 h
draw, and this is the entry with the best chance of landing in the paid
zone. No claim is made that a positive final is guaranteed.

**Why whale works where the others fail.** A 10 SOL net flow in 60 s is
an extreme event (180 coins in 24 h). Its median 180 s maximum favourable
excursion is +25–27%, so a fast +25% TP banks the spike before the
−41% median fade at +180 s. The per-batch entry (not a 30 s checkpoint)
is worth +0.23 SOL/window on W0: waiting for the checkpoint means buying
after the fade starts. The −12% stop is wide on purpose — the grid shows
−12% beats −8% and −5% (whales dip 8–12% before running). Coverage never
fired on dev (qualified ≥ 21 by 5:30 in all windows); it is insurance
only, so it cannot have inflated the dev numbers.

**A/B and duel verdicts.** C1 (hard TP +18%) vs C2 (tiered trailing):
C2 wins on NF-CFR (best mean −0.0868 vs best C1 −0.0996) but both lose,
so neither was submitted. Duel on holdout window W3: Whale −0.2520 vs
NF-CFR (C2 best) −0.0667 vs Backup A — see BUKTI-SUBMIT.md §5. Note W3
is whale's worst window and NF-CFR's best; the submission decision rests
on the 4-window mean and the positive-window count, not on any single
window.

## 4. Determinism

All money is `BigInt` lamports; all time is event `block_time`; no clock,
no environment, no randomness. Mint iteration is sorted wherever order
matters. The grader executes the entry twice and requires byte-identical
action logs; `grade-local` regrade must report "reproduced byte for byte".

## 6. What was tried and rejected — Spray (early real-reserve threshold)

Buy every coin whose real reserves first reach 2.5 SOL (size = 1% cap =
0.025 SOL), stop −5%, dead-coin exit at 180 s, trailing +25%/15%, hold
15 min. Rationale: completers return a median +1360% from rq 2.5.
**Killed by the data:** 27 of 35 completers live their entire life in a
single slot (create + 7 buys + complete in one batch) — the bot first
sees them already complete and can never buy them. Only 8 multi-slot
completers exist in 24 h. Spray W0: −0.2159 SOL (101 trips, 0 completers
bought). Mean over 16 samples: −0.4967. Rejected.

## 7. What was tried and rejected — Burst (10 s buy-volume spike)

Buy on trailing-10 s buy volume ≥ 0.10 SOL with a +0.5% 30 s return
(per-batch entry), TP +18%, SL −5%, trailing +10%/8%, hold 60 s. The
10 s burst signal has the best short-horizon forward return measured
(+3.0% mean at +60 s, 31% above +5%). Best grid config (48 configs,
W0–1): −0.0953/window. Mean over 16 samples: −0.1238, 0/16 positive,
best window −0.0894. The TP caps every winner at +18% while the 2.7%
round-trip fee eats the median trade — a good scalper that cannot reach
the tail. Rejected in favour of whale (same speed, bigger fish).

## 8. What was tried and rejected — Launch (opening buy volume)

Buy a coin in its first 5 s if cumulative buy volume since creation
≥ 3 SOL (the multi-slot completers open with a median 19.7 SOL in
their first slot). Best grid config (36 configs): −0.2691/window;
mean over 16 samples: −0.3298, 0/16 positive. The filter is too weak
(39–44% of all coins open with ≥ 3 SOL) — 90–150 junk tries per window
at −8% median each drown the rare tail hit (one +0.104 trip in W0).
Rejected.

## 9. Whale — the submitted design (see §3)

Entry is trailing-60 s NetFlow ≥ 10 SOL evaluated **every batch**
(not at 30 s checkpoints — the per-batch version gains +0.13 SOL on W0
and improves the 4-window mean from −0.144 to −0.067; waiting for the
checkpoint means buying after the fade has started). The signal's 180 s MFE is
+25% median (50% reach +25%), so TP +25% with a 180 s hold banks the
spike; the −41% median fade at +180 s is why the hold is short. The
−12% stop beats −8%/−5% in the grid (whales dip before they run).
Buyer-count and max-buy-share splits do not separate winners
(buyers ≥ 10: median forward −5% at +60 s, same as all whales), so no
such filter was added. Coverage (NetFlow ≥ 5 SOL after 5:30 if
qualified < 20) never fired on dev and is guardrail insurance only.
Slippage is 10 000 bps: the pilot momentum bot lost 58 860 orders to
its 10% slippage band, and a whale that moves > 10% in the 2-slot
latency is exactly the whale to buy, not to refuse.

## 10. What is NOT in this entry

No pilot strategy code was copied: `strategy.ts` was written from scratch
in this session from the FASE 1 / FASE 2 design. The only kit code reused
verbatim is the SDK shim (`vendor/makefun-bot.ts`, as the kit instructs) and
the local replay-engine port used for offline sweeps (`tools/sim.ts`, test
tooling only — the graded bot never imports it).
