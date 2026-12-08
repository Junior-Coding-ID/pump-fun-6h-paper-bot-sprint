# BUKTI-SUBMIT — Pump.fun 6H Paper Bot Sprint

Bounty: https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8
Pot $2 top 3 (#1 $1). Free. Entries close 9 Des 2026 12:45 WIB.
Bot: `~/workspace/bounty-01h00-09des/pumpfun-build/` — `main.ts` + `strategy.ts`
(mode `'whale'`, `DEFAULT_PARAMS` = locked final config).
Repo (to be created by parent via browser):
https://github.com/Junior-Coding-ID/pump-fun-6h-paper-bot-sprint

## 1. Parameter final (terkunci dari hasil, bukan hipotesis)

| Parameter | Nilai |
|---|---|
| mode | `whale` |
| baseSizeSol | 0.10 SOL |
| slippageBps | 10000 (wide open) |
| whaleNetFlowSol | 10 SOL (trailing-60 s NetFlow, per-batch) |
| whaleMinAgeSec / whaleMaxAgeSec | 30 / 2700 |
| whaleStopPct | 0.12 |
| whaleTpPct | 0.25 |
| whaleTrailArmPct / whaleTrailDistPct | 0.20 / 0.20 |
| whaleMaxHoldSec | 180 s |
| whaleCoverAfterSec / whaleCoverNfSol / whaleCoverSizeSol | 19800 (5:30) / 5 SOL / 0.05 SOL |
| maxPositions | 5 (harness cap) |

## 2. Backtest penuh — final params, 4 window × 4 fail key (16 sampel)

Dev dataset 24 jam (2–3 Nov 2026), split kronologis 4×6 jam.

| Window | fail 11 | fail 22 | fail 33 | fail 44 | Mean | Qual | Trips | Win | Payoff | Max DD |
|---|---|---|---|---|---|---|---|---|---|---|
| W0 | +0.2964 | +0.2974 | +0.3023 | +0.2972 | +0.2983 | 28 | 28 | 50% | 2.64 | 0.9% |
| W1 | −0.0965 | −0.1009 | −0.0965 | −0.0965 | −0.0976 | 21 | 21 | 33% | 1.41 | 1.7% |
| W2 | −0.1134 | −0.1154 | −0.0900 | −0.1105 | −0.1073 | 40 | 40 | 28% | 2.08 | 2.1% |
| W3 | −0.2520 | −0.2495 | −0.2543 | −0.2528 | −0.2522 | 40 | 40 | 25% | 1.64 | 3.0% |

**Overall: mean −0.0397 SOL/window, best +0.3023, worst −0.2543,
P(net > 0) = 4/16 (semua W0).** Fail-key sensitivity ≤ 0.006 SOL
(2% failed-tx tidak material). Drawdown ≤ 3.1% (guardrail ≤ 50%).
Qualified 21–40 (guardrail ≥ 20; W1 = 21, paling ketat).
Bootstrap 90% CI per window (fail 11): W0 [0.082, 0.294, 0.515] P(>0)
99%; W1 [−0.358, −0.090, 0.152] 27%; W2 [−0.424, −0.120, 0.215] 27%;
W3 [−0.516, −0.253, 0.008] 5%.

Pembacaan jujur: mean masih negatif — pasar ini keras (tiga pilot house
juga kalah di dev: momentum −9.61, reversion −3.95, sniper −0.49
SOL/24 jam). Whale diajukan karena (a) mean terbaik dari semua yang
diuji, (b) satu-satunya keluarga dengan window positif (+0.2964,
bootstrap P(>0) 99%), (c) guardrail selalu lolos dengan margin.
Tidak ada klaim final pasti positif.

## 3. 5-fold mint-level CV (fail 11, semua window)

| Fold | Mean/window | Nets per window (W0, W1, W2, W3) |
|---|---|---|
| 0 | −0.0214 | +0.048, −0.038, −0.071, −0.025 |
| 1 | +0.0085 | +0.031, +0.109, −0.067, −0.038 |
| 2 | −0.0471 | +0.101, −0.120, −0.169, 0.000 |
| 3 | +0.0021 | +0.055, +0.007, +0.075, −0.128 |
| 4 | +0.0166 | +0.062, −0.054, +0.119, −0.061 |

Setiap fold punya window positif; W0 positif di semua 5 fold. Tidak ada
overfit ke mint tertentu (mean per fold ≈ mean penuh / 5, sesuai skala
1/5 trips per fold).

## 4. Stress test ±20% (fail 11, semua window)

| Variasi | Mean/window | vs locked (−0.0414) |
|---|---|---|
| nf 8 (−20%) | −0.1277 | lebih buruk |
| nf 12 (+20%) | −0.0595 | lebih buruk |
| tp 0.20 (−20%) | −0.0803 | lebih buruk |
| tp 0.30 (+20%) | −0.0479 | lebih buruk |
| stop 0.096 (−20%) | −0.0959 | lebih buruk |
| stop 0.144 (+20%) | −0.0547 | lebih buruk |
| size 0.08 (−20%) | −0.0345 | sedikit lebih baik (mean), tapi best window +0.236 vs +0.296 |
| size 0.12 (+20%) | −0.0511 | lebih buruk |

Semua ±20% memperburuk mean kecuali size 0.08 (trade-off: mean
+0.007/window lebih baik, upside −0.06 lebih kecil — 0.10 dipertahankan
karena turnamen menghargai upside saat window bagus). Config terkunci
berada di optimum lokal yang stabil.
Fee stress: lihat baris "at 2x fees" pada output grade-local §6
(fee kit bersifat tetap; grader menghitung sensitivitas 2× sendiri).

## 5. Duel — Whale vs NF-CFR (C) vs Backup-A, holdout W3 (fail 11)

| Strategi | W0 | W1 | W2 | W3 (holdout) | Mean 4W | Best |
|---|---|---|---|---|---|---|
| **Whale (diajukan)** | **+0.2964** | −0.0965 | −0.1134 | −0.2520 | **−0.0414** | **+0.2964** |
| NF-CFR C2 (best) | −0.1200 | −0.0584 | −0.2836 | −0.0667 | −0.1322 | −0.0584 |
| Backup-A | −0.0895 | −0.0685 | −0.1066 | −0.0771 | −0.0854 | −0.0685 |

**Gate C→A (FASE 2): TIDAK menyala.** Di holdout W3, A (−0.0771) tidak
mengalahkan C (−0.0667), jadi A tidak menggantikan C. Whale menggantikan
keduanya bukan lewat gate C→A, melainkan lewat kriteria 4-window:
mean terbaik (−0.0414 vs −0.0854 vs −0.1322) dan satu-satunya window
positif. W3 adalah window terburuk Whale dan terbaik NF-CFR — keputusan
didasarkan pada mean 4 window, bukan satu window.

**Falsifikasi FASE 2 CONFIRM (NF-CFR):** sinyal momentum 60 dtk bersifat
anti-prediktif — setelah koin lolos filter NF-CFR, median forward return
−3.8% (+60 dtk), −9.3% (+3 mnt), −18.2% (+6 mnt), −29.1% (+12 mnt).
Semua 32 config NF-CFR negatif di W0–1; 0/16 sampel positif di turnamen
4-window × 4-fail-key. FASE 2 CONFIRM gugur atas buktinya sendiri.

## 6. Determinisme — grade-local 2× (dan 3×)

Perintah:
`node cli/makefun.mjs grade-local --kit . --bot <build> --driver process`
(dijalankan 3×; run 1 dan 2 disimpan di `grade/final-1`, `grade/final-2`).

| Run | status | valid | net PnL (24 jam penuh) | DD | Win | Trips | Fills | action_log_sha256 |
|---|---|---|---|---|---|---|---|---|
| 1 | finished | true | −0.120309076 SOL | 4.77% | 32.8% | 128 | 256 | 7ec670ae8d13c40a3ba2d3c0ba12d3d1636633f29bba9bd5887662a1c3d31466 |
| 2 | finished | true | −0.120309076 SOL | 4.77% | 32.8% | 128 | 256 | 7ec670ae8d13c40a3ba2d3c0ba12d3d1636633f29bba9bd5887662a1c3d31466 |
| 3 | finished | true | −0.120309076 SOL | 4.77% | 32.8% | 128 | 256 | 7ec670ae8d13c40a3ba2d3c0ba12d3d1636633f29bba9bd5887662a1c3d31466 | |

- **Action log byte-identical**: `diff grade/final-1/action-log.json
  grade/final-2/action-log.json` = 0 byte beda; sha256 sama di kedua run;
  "L1 regrade reproduced byte for byte" di kedua run.
- **result_sha256 berbeda antar run** (b0a51554… vs c8212aec…) — sesuai
  catatan grader sendiri: result hash memuat Node grader (v24.22.1 lokal
  vs v26.13.1 server) dan bukan hash entry; yang harus identik adalah
  action log, dan itu identik.
- Net 24 jam penuh (−0.1203) berbeda dari jumlah 4 window split (−0.1656)
  karena grade-local menjalankan replay kontinu 24 jam (posisi bisa
  melewati batas window 6 jam; windowTime membungkus) — keduanya valid,
  yang satu mengukur per-window, yang satu mengukur replay kontinu.
- Guardrail grade-local: distinct mints 128 (≥ 20 ✓), DD 4.77% (≤ 50% ✓),
  rejected 0, failed tx 1 (dari 2% failed_tx_bps, sesuai seed).
- Fee: curve 0.3189 SOL + tx 0.0270 SOL = 0.3459 SOL; **at 2× fees net
  PnL −0.461129196 SOL** (baris grader di grade/final-3-stdout.txt).
  90% interval net PnL (bootstrap grader): −0.6619 … +0.3971 SOL.
- Eligibility: ranked yes; prize no (alasan: no_transcripts,
  cost_unpriced, below_hold_cash — net dev negatif). "authored 0.000 of
  N lines" di grade-local BUKAN kegagalan: tanpa transkrip yang
  dilampirkan, grader lokal tidak bisa mengukur authorship. Bukti
  authorship adalah transkrip sesi build tercatat ini (sesi
  0c30b8a9-cfb7-47ac-8122-ac38e1d09793) + `strategy.ts` yang ditulis dari
  nol di sesi ini; agen submit WAJIB melampirkan transkrip sesi saat
  submit (gate transkrip berjalan di server).

## 7. Keluarga strategi lain yang diuji & ditolak

| Keluarga | Hasil terbaik | Alasan tolak (bukti) |
|---|---|---|
| NF-CFR (momentum 60 dtk) | −0.0868/window (grid 32 config) | sinyal anti-prediktif (lihat §5) |
| Spray (rq 2.5 SOL) | −0.194 (W0) / mean −0.4967 (16 sampel) | 27/35 completer hidup 1 slot — tidak bisa dibeli |
| Burst (volume 10 dtk) | −0.0953/window (grid 48 config) | TP +18% memotong semua winner; 0/16 positif |
| Launch (volume buka) | −0.2691/window (grid 36 config) | filter terlalu lemah (40% koin lolos); 0/16 positif |
| Pilot house | momentum −9.61, reversion −3.95, sniper −0.49 SOL/24 jam | semua kalah di dev |

## 8. Verifikasi file & pola terlarang

sha256 (diukur setelah semua edit selesai, sebelum commit):

| File | sha256 |
|---|---|
| main.ts | dd43467b2c663120264927debd4d7c232f8b996b67f182aa077e1aed383759a1 |
| strategy.ts (931 baris) | e39b25aa54096c14794aebe2face295e5b856dc14b56e931207156303400abf2 |
| vendor/makefun-bot.ts | 4e243d4a0adce99b66b6124dd5a9c06867a92f7a0dd03dc6d65195f2f9ebbf08 |
| README.md | abc3649b8c33d5266726a9a184813e0331e6802393eaff9851159a9799d8254f |
| LICENSE | f08b88d6768f63f0bb23457f4b2d9b39d74bfa9bd9babfa042c377fac9e942e1 |
| STRATEGY.md | 9e90d4fd4854a8575cc3d7c6f53b6440df085cca2c940c156166bd5db1917068 |
| BUILD-BRIEF.md | c09c70cc0832ce0e131e6fabfa271a987b8edc5210ca546d52b3af1610219cee |
| tools/sim.ts | 113575dcd245055bd613920cf472f5837e21838c833b94ad947d619913675831 |
| tools/backtest.ts | 15b0afbe294999bfc36b4fbfdf8628c83f3ae36d99e6f1bfb9e84ba1e5391a92 |
| tools/sweep.ts | 102917721d21ff2f13687abaee485cdbdb2b06942853accd17fd834c26b606a1 |

(`BUKTI-SUBMIT.md` ini hash-nya tercatat di laporan build ke parent,
karena file ini sendiri memuat daftar hash.)

Pola terlarang (`Date.now`, `Math.random`, `process.cwd`, `__dirname`,
`argv[2]`, `OUTPUT_DIR`, `rmSync`, `new Date(`, `performance.now`,
`crypto.random`) di `main.ts` + `strategy.ts` + `tools/` + `vendor/`:
**0 match di kode.** Satu-satunya kemunculan kata `Math.random` adalah
sebuah baris KOMENTAR di `vendor/makefun-bot.ts:35` (SDK kit verbatim,
terverifikasi byte-identik dengan `sdk/ts/makefun-bot.ts` via `diff`) —
bukan kode, bukan pemakaian.

`grade-local` (3×): status finished, valid true, guardrails met
(128 koin ≥ 0.01 SOL, DD 4.77%), action log byte-identical.

## 9. Catatan untuk agen submit (di luar build ini)

- JANGAN submit sebelum repo GitHub berusia ≥ 2 jam (syarat G-M1);
  repo dibuat via browser oleh parent. Submit paling cepat ~03:52 WIB
  bila repo dibuat ~01:52 WIB — konfirmasi jam pembuatan repo sebelum
  submit; entries close 12:45 WIB 9 Des 2026.
- Bundle HANYA dari direktori ini (`main.ts`, `strategy.ts`,
  `vendor/makefun-bot.ts`, `README.md`, `LICENSE`, `STRATEGY.md`,
  `BUKTI-SUBMIT.md`, `BUILD-BRIEF.md`, `tools/`, `grade/`).
- Pre-submit: cek duplikat (exact-phrase web search jawaban akhir),
  verifikasi About repo (description/homepage/topics) + 3 badge live di
  README, verifikasi API + usage row.
