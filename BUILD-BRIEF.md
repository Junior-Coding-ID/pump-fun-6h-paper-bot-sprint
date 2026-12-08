# Pump.fun 6H — BUILD BRIEF (sesi tercatat, clean-room)
# Build agent: sesi 0c30b8a9-cfb7-47ac-8122-ac38e1d09793, sapuan 01:00 WIB 9 Des 2026
# Bounty: https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8
# Kit audit: ~/workspace/bounty-01h00-09des/pumpfun-kit-audit.txt
# FASE 1: ../pumpfun-fase1-chatgpt.txt | FASE 2: ../pumpfun-fase2-gemini.txt

## 1. KONTRAK I/O (protocol agent-fun/replay/v2 — dari sdk/ts/makefun-bot.ts)
- Grader menjalankan `node /bot/main.ts` (Node 22, type-stripping, tanpa build/install).
- Bot berbicara lewat stdin/stdout, satu baris JSON per pesan. stdout HANYA untuk reply; diagnostik ke stderr.
- Pesan masuk: `hello` (sekali: seed, universe, capital 10 SOL, caps, latency_slots=2, fees), lalu `batch` per slot yang berisi event (seq, slot, events[], marks[], fills[], account), lalu `done` (final account, posisi sudah di-flatten).
- `main.ts` memakai SDK shim kit (vendor/makefun-bot.ts, salinan byte-identik sdk/ts/makefun-bot.ts):
  `runBot({ onHello, onBatch(state, batch), onDone })`. Satu reply per batch (≤16 order, ≤64 KiB).
- Order: buy {side:'buy', mint, quote_lamports (SOL, fee kurva termasuk), max_slippage_bps};
  sell {side:'sell', mint, token_amount, max_slippage_bps}. client_id diisi shim (o1, o2, ...), jangan pakai awalan `_`.
- State yang disediakan shim: state.cash, state.positions (mint → {token_amount, cost_lamports}),
  state.curves (mint → {created_slot, virtual/real reserves, reserves_slot, trades, complete}),
  state.maxBuyLamports(mint) (= 1% real quote reserves), state.committedPositionCount(),
  state.freeCashLamports(), state.txFeeLamports() (= 5000 + 100000 lamports), state.pending.
- Aturan determinisme mutlak: TIDAK ADA Date.now()/wall-clock/Math.random/env; waktu HANYA dari
  block_time event; saldo/notional/PnL integer BigInt (lamports); iterasi mint terurut leksikografis;
  RNG hanya dari hello.seed (tidak dipakai — strategi deterministik penuh).

## 2. MODEL EKSEKUSI (dari sim/curve.ts + sim/engine.ts — terverifikasi dari source harness)
- Batch = satu slot yang berisi event universe. Dev dataset: 63.369 batch / 24 jam.
- Order diputuskan di batch slot s → fill di slot s+2 (latency_slots=2), pada reserves saat fill
  (plus offset aliran bot sendiri). Slippage check: fill ditolak bila hasil > max_slippage_bps
  lebih buruk dari ekspektasi pada reserves saat keputusan.
- Buy exact-in S lamports (fee termasuk): net0 = floor(S*10000/10125); fee = ceil(net0*95/10000);
  creatorFee = ceil(net0*30/10000); q = net0 - over(0/1); token = floor((q-1)*vt/(vq+q-1))
  pada virtual reserves saat fill; bila token > real token tersisa → capped ke rt (curve-completing).
  Bayar = q + fee + creatorFee (≤ S) + txFee 105.000 lamports.
- Sell t token: q = floor(t*vq/(vt+t)); fee = ceil(q*95/10000); creatorFee = ceil(q*30/10000);
  proceeds = q - fee - creatorFee; terima proceeds - txFee. Ditolak bila proceeds ≤ 0 atau q > rq.
- CompleteEvent: harness force-close posisi pada harga kurva saat itu (fee kurva + txFee);
  hanya write-off (proceeds 0) bila hasil tidak menutup tx fee. Setelah complete, order ditolak.
  Kurva complete pada real_quote_reserves ≈ 85,005359057 SOL (konstan, 35/35 complete di dev).
  Jadi progress kurva = rq / 85,005359057 SOL.
- Round trip TERHITUNG bila buy fills ≥ 10.000.000 lamports (curve fee termasuk, tx fee tidak).
  Guardrail: ≥20 koin berbeda dengan round trip terhitung; max DD ≤ 50%; net PnL > 0 syarat hadiah.
- Gagal tx: 2% order gagal (failed_tx_bps=200, seeded dari hello.seed) — bayar tx fee, tidak ada trade.
- Max posisi terbuka 5; max order 1% real reserve per mint per reply; max 16 order per reply.
- Biaya round trip 0,10 SOL: beli ≈ 1,25% kurva + 105k lamports tx; jual sama → break-even ≈ +2,7%.
  Pada 0,025 SOL: break-even ≈ +3,3%.

## 3. STRATEGI NF-CFR (FINAL LOCK FASE 2 + koreksi audit) — parameter di strategy.ts
- Nama: NetFlow-First Cross-sectional Flow Rotation (NF-CFR). Modal 10 SOL.
- Waktu: event-time dari block_time. Window = 6 jam sejak event pertama (t0); windowTime = (now - t0) mod 21600.
  Checkpoint evaluasi tiap 30 detik event-time (entry + ranking + exit checkpoint-based).
  Exit SL/TP/trailing/max-hold dievaluasi TIAP batch untuk posisi terbuka (murah: ≤5 posisi).
- Statistik per mint (trailing 60 detik, dari TradeEvent): BuyVol_60s, SellVol_60s, NetFlow = Buy-Sell,
  TotalVol, TradeCount, Return_60s = harga kini / harga 60 dtk lalu - 1 (harga = vq/vt virtual reserves),
  Return_30s analog. Umur = now - createdAt (CreateEvent block_time).
- Filter layak: TradeCount ≥ 8; TotalVol ≥ 0,30 SOL; BuyVol ≥ 0,20 SOL; NetFlow ≥ 0,05 SOL;
  FlowRatio = NetFlow/TotalVol ≥ 0,15; Return_60s +1%..+50% (anti-blowoff, parameter);
  umur 60 dtk..45 mnt; belum complete; belum pernah masuk di window ini (satu entry per token per window).
- Ranking: NetFlow desc → FlowRatio desc → TradeCount desc → Return desc → mint leksikografis asc.
  Entry: kandidat Top 5 (Top 8 bila windowTime ≥ 4 jam DAN qualified < 16); isi slot kosong (maks 5 posisi)
  dari kandidat terurut; satu order per mint per checkpoint.
- Sizing: size = clamp(0,10 SOL × BuyVol_60s[SOL], floor 0,025, cap base_size); dibatasi maxBuyLamports
  dan kas bebas; skip bila size < 0,01 SOL (tidak terhitung round trip). base_size parameter (default 0,10).
- Exit (posisi normal): TP +18% (C1) / C2 tanpa hard TP + trailing bertingkat (aktif +15% jarak 10% →
  peak +35% jarak 8% → peak +70% jarak 6%); SL −12%; trailing aktif +12% jarak 8%;
  max holding 12 mnt; rank exit bila rank > 15 selama 2 checkpoint berturut; flow-collapse
  (NetFlow_60s ≤ 0 DAN Return_30s < 0) 2 checkpoint berturut; pre-graduation exit bila progress ≥ 90%
  (parameter on/off — diuji); mode Hard Coverage: TP +8% / SL −8% / hold 5 mnt.
  Return posisi = (proceeds jual kini − txFee) / cost − 1, proceeds dihitung quoteSell eksak (BigInt).
- Drawdown: equity = cash + Σ MTM posisi (proceeds jual kini − txFee); HWM = max(10 SOL, peak equity).
  Warning 5% → base_size × 0,5; Freeze 10% → stop entry utama; Emergency 18% → likuidasi semua + halt.
- Coverage: qualified = koin berbeda dengan round trip tertutup & buy ≥ 0,01 SOL di window ini.
  windowTime ≥ 5 jam DAN qualified < 20 → Hard Coverage Protection (filter tetap, sizing 0,03 SOL,
  TP +8%/SL −8%/hold 5 mnt, entry sampai 5:40). Cutoff entry utama 5:30; exit sweep 5:45 (jual semua);
  5:55 target flat (harness flatten sisanya — sama saja, tapi sweep mengunci harga).
- Backup A (Early Momentum Breakout, untuk duel): BuyVol ≥ 0,20; TradeCount ≥ 8; umur 30 dtk..15 mnt;
  breakout Return_60s ≥ +1% + retest (Return_30s ≥ −0,5%); buy/sell ratio ≥ 1,5; TP +25%; SL −12%;
  trailing aktif +15% jarak 8%; hold 12 mnt; CompleteEvent exit langsung; DD + coverage sama.
- Gate C→A: C gagal bila ADA window validasi/holdout: koin valid < 20 ATAU max DD > 40% ATAU
  median net PnL ≤ 0 ATAU total net PnL ≤ 0 ATAU win rate < break-even ATAU P(bootstrap PnL>0) < 60%.
  A ganti C hanya bila A lolos semua gate DAN total net PnL holdout A ≥ 1,10 × C DAN median A > median C.
- Falsifikasi CONFIRM: MFE heavy-tailed → C2 kalahkan C1 > 25% net PnL tanpa DD > 25%; atau filter
  BuyVol ≥ 0,20 diramaikan rug mikro → hanya koin ≥ 0,80–1,50 SOL yang net PnL positif setelah fee.

## 4. MESIN TES (tools/ — dari kit, bukan bagian entry)
- tools/sim.ts = port lokal engine harness (dari baselines/pilot/momentum/tools/sim.ts; hanya path
  import vendor yang disesuaikan). tools/sweep.ts + tools/backtest.ts = driver saya sendiri.
- Evaluasi: split dev 24 jam → 4× window 6 jam kronologis (kalibrasi / validasi / blind holdout) +
  5-fold mint-level CV + stress (±20% parameter, fee/slippage 1,25×/1,5×) + rata-rata atas fail keys
  [11,22,33,44] (fail draw final itu rahasia — jangan nilai dari satu draw).
- Metrik per uji: Net PnL (SOL & lamports), Bootstrap 90% CI [lower, median, upper] + P(PnL>0)
  (10.000 resamples, seed 42), Paired Bootstrap 90% CI (A−C, C2−C1), Net PnL ex-top-1 coin,
  Max DD %, Qualified Coins, Win Rate vs Empirical Break-Even WR, Payoff Ratio, Total Fee,
  estimasi slippage, Turnover.
- Verifikasi akhir: grade-local --driver process 2× (grader sendiri menjalankan 2× dan membandingkan
  action log byte-identical); sha256sum/diff -u action log 0 byte beda.

## 5. FILE DELIVERABLE (~/workspace/bounty-01h00-09des/pumpfun-build/)
- main.ts (entry tipis), strategy.ts (strategi orisinal — TULIS DARI NOL, dilarang salin strategy.ts pilot),
  vendor/makefun-bot.ts (SDK kit byte-identik), tools/sim.ts + tools/sweep.ts + tools/backtest.ts,
  README.md (3 badge live), LICENSE (MIT), STRATEGY.md (strategy note), BUKTI-SUBMIT.md,
  prompt file sesi ini. Commit lokal git. TIDAK push (VM tanpa auth GitHub).

## 6. ADDENDUM — PIVOT NF-CFR → WHALE (Tahap 4, hasil backtest)

§3 di atas adalah desain awal (FASE 2 FINAL LOCK). Selama kalibrasi,
desain itu **difalsifikasi oleh data**: sinyal momentum 60 dtk bersifat
anti-prediktif (median forward return −3,8% di +60 dtk … −29,1% di
+12 mnt); semua 32 config NF-CFR negatif di 16/16 sampel window×fail-key.
Lima keluarga strategi dibangun & di-sweep pada split 4×6 jam yang sama
(NF-CFR, Spray, Burst, Launch, Whale). Pemenang: **Whale**
(trailing-60 s NetFlow ≥ 10 SOL, entry per-batch, size 0,10 SOL,
TP +25% / SL −12% / trailing +20%/20pts / hold 180 dtk, slippage
10.000 bps; coverage NetFlow ≥ 5 SOL setelah 5:30 bila qualified < 20).
Parameter final terkunci di `DEFAULT_PARAMS` (`strategy.ts`, mode
`'whale'`); `main.ts` menjalankannya. Bukti lengkap (backtest 4×4,
5-fold mint CV, stress ±20%, duel holdout W3, determinisme grade-local
3×) di `BUKTI-SUBMIT.md` dan §3 `STRATEGY.md`. Kontrak I/O (§1–2,
§4) tidak berubah — hanya mode strategi yang diganti.
