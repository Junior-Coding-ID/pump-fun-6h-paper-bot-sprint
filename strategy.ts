// NetFlow-First Cross-sectional Flow Rotation (NF-CFR) — pump.fun 6H paper bot.
// Strategy written from scratch in this session from the FASE 1 / FASE 2 design
// (~/workspace/bounty-01h00-09des/pumpfun-fase1-chatgpt.txt,
//  ~/workspace/bounty-01h00-09des/pumpfun-fase2-gemini.txt) and the kit audit
// (~/workspace/bounty-01h00-09des/pumpfun-kit-audit.txt).
//
// Idea: on every 30 s event-time checkpoint, rank the coins with real buy flow
// over the trailing 60 s by absolute NetFlow first, then FlowRatio, and rotate
// into the top few with size proportional to their buy volume. Exits are
// hard TP / stop-loss / trailing / max-hold, plus a rank exit and a
// flow-collapse exit. A hard-coverage mode late in the window protects the
// 20-coin guardrail. Backup mode 'backup-a' is the Early Momentum Breakout.
//
// Determinism: all money is BigInt lamports; all time comes from event
// block_time; no clock, no environment, no randomness. Iterations over mints
// are sorted where the order affects an outcome.

import {
  LAMPORTS_PER_SOL,
  type Batch,
  type Bot,
  type BotState,
  type Fill,
  type OrderInput,
} from './vendor/makefun-bot.ts';

export interface Params {
  mode: 'nf-cfr' | 'backup-a' | 'spray' | 'burst' | 'launch' | 'whale';
  /** Base size per trade, SOL. */
  baseSizeSol: number;
  /** Size = clamp(sizeFactor * BuyVol_60s, floor, base). */
  sizeFactor: number;
  sizeFloorSol: number;
  minTrades60: number;
  minTotalVolSol: number;
  minBuyVolSol: number;
  minNetFlowSol: number;
  minFlowRatio: number;
  /** Return_60s must be >= this and <= maxReturn60 (0 = no upper bound). */
  minReturn60: number;
  maxReturn60: number;
  minAgeSec: number;
  maxAgeSec: number;
  /** Hard cap on open positions (harness caps.max_open_positions = 5). */
  maxPositions: number;
  topN: number;
  topNExpanded: number;
  /** Hard TP, fraction (C1). Ignored when tpMode is 'c2'. */
  tpPct: number;
  slPct: number;
  trailActivatePct: number;
  trailDistancePct: number;
  maxHoldSec: number;
  /** Rank exit: sell when rank is worse than this for rankExitStreak checkpoints. */
  rankExit: number;
  rankExitStreak: number;
  /** Curve progress (real SOL / 85.005359057) at which to exit; 0 = off. */
  preGradExit: number;
  tpMode: 'c1' | 'c2';
  c2Activate1: number;
  c2Dist1: number;
  c2Peak2: number;
  c2Dist2: number;
  c2Peak3: number;
  c2Dist3: number;
  ddWarn: number;
  ddFreeze: number;
  ddEmergency: number;
  hardCoverSizeSol: number;
  hardCoverTpPct: number;
  hardCoverSlPct: number;
  hardCoverHoldSec: number;
  /** Backup A only. */
  aMinAgeSec: number;
  aMaxAgeSec: number;
  aMinBuySellRatio: number;
  aTpPct: number;
  aTrailActivatePct: number;
  /** Slippage band for buys and sells, bps. */
  slippageBps: number;
  /** Mint-fold for offline cross-validation: -1 = trade every mint. */
  mintFold: number;
  /** Offline diagnostics only: log a one-line checkpoint summary to stderr. */
  debug: boolean;
  // ---- spray mode (early rq-threshold entry; see STRATEGY.md section 6) ----
  /** Buy when a coin's real SOL reserves first reach this (SOL). */
  sprayEntryRqSol: number;
  /** Only coins that reach the threshold within this of creation (sec). */
  sprayEntryMaxAgeSec: number;
  /** Stop-loss, fraction (spray). */
  sprayStopPct: number;
  /** Dead-coin exit: sell if net return < sprayDeadReturn after this long (sec). */
  sprayDeadSec: number;
  sprayDeadReturn: number;
  /** Trailing stop for spray winners: arms at this peak return, trails this far. */
  sprayTrailArmPct: number;
  sprayTrailDistPct: number;
  /** Max hold for spray positions (sec). */
  sprayMaxHoldSec: number;
  // ---- burst mode (10 s buy-volume spike; see STRATEGY.md section 7) ----
  /** Trailing-10 s buy volume that defines a burst (SOL). */
  burstBuyVol10Sol: number;
  /** Trailing-30 s return that must accompany a burst (fraction). */
  burstRet30Min: number;
  /** Only coins this young may be burst-bought (sec). */
  burstMaxAgeSec: number;
  /** Stop-loss, fraction (burst). */
  burstStopPct: number;
  /** Hard take-profit, fraction; 0 = no hard TP, trailing only. */
  burstTpPct: number;
  /** Trailing stop for burst positions: arms at this peak, trails this far. */
  burstTrailArmPct: number;
  burstTrailDistPct: number;
  /** Max hold for burst positions (sec). */
  burstMaxHoldSec: number;
  // ---- launch mode (opening buy-volume; see STRATEGY.md section 8) ----
  /** Cumulative buy volume since creation that defines a launch (SOL). */
  launchBuyVolSol: number;
  /** Only coins this young may be launch-bought (sec since creation). */
  launchMaxAgeSec: number;
  /** Stop-loss, fraction (launch). */
  launchStopPct: number;
  /** Hard take-profit, fraction; 0 = no hard TP, trailing only. */
  launchTpPct: number;
  /** Trailing stop for launch positions: arms at this peak, trails this far. */
  launchTrailArmPct: number;
  launchTrailDistPct: number;
  /** Max hold for launch positions (sec). */
  launchMaxHoldSec: number;
  // ---- whale mode (extreme 60 s net flow; see STRATEGY.md section 9) ----
  /** Trailing-60 s net flow that defines a whale (SOL). */
  whaleNetFlowSol: number;
  /** Only coins this young may be whale-bought (sec since creation). */
  whaleMinAgeSec: number;
  whaleMaxAgeSec: number;
  /** Stop-loss, fraction (whale). */
  whaleStopPct: number;
  /** Hard take-profit, fraction; 0 = no hard TP, trailing only. */
  whaleTpPct: number;
  /** Trailing stop for whale positions: arms at this peak, trails this far. */
  whaleTrailArmPct: number;
  whaleTrailDistPct: number;
  /** Max hold for whale positions (sec). */
  whaleMaxHoldSec: number;
  // ---- whale coverage (guardrail insurance; see STRATEGY.md section 9) ----
  /** After this window-time, loosen the whale threshold if qualified < 20. */
  whaleCoverAfterSec: number;
  /** Loosened net-flow threshold used only by coverage (SOL). */
  whaleCoverNfSol: number;
  /** Size used only by coverage entries (SOL). */
  whaleCoverSizeSol: number;
}

export const DEFAULT_PARAMS: Params = {
  mode: 'whale',
  baseSizeSol: 0.1,
  sizeFactor: 0.1,
  sizeFloorSol: 0.025,
  minTrades60: 8,
  minTotalVolSol: 0.3,
  minBuyVolSol: 0.2,
  minNetFlowSol: 0.05,
  minFlowRatio: 0.15,
  minReturn60: 0.01,
  maxReturn60: 0.5,
  minAgeSec: 60,
  maxAgeSec: 2700,
  maxPositions: 5,
  topN: 5,
  topNExpanded: 8,
  tpPct: 0.18,
  slPct: 0.12,
  trailActivatePct: 0.12,
  trailDistancePct: 0.08,
  maxHoldSec: 720,
  rankExit: 15,
  rankExitStreak: 2,
  preGradExit: 0.9,
  tpMode: 'c1',
  c2Activate1: 0.15,
  c2Dist1: 0.1,
  c2Peak2: 0.35,
  c2Dist2: 0.08,
  c2Peak3: 0.7,
  c2Dist3: 0.06,
  ddWarn: 0.05,
  ddFreeze: 0.1,
  ddEmergency: 0.18,
  hardCoverSizeSol: 0.03,
  hardCoverTpPct: 0.08,
  hardCoverSlPct: 0.08,
  hardCoverHoldSec: 300,
  aMinAgeSec: 30,
  aMaxAgeSec: 900,
  aMinBuySellRatio: 1.5,
  aTpPct: 0.25,
  aTrailActivatePct: 0.15,
  slippageBps: 10000,
  mintFold: -1,
  debug: false,
  sprayEntryRqSol: 2.5,
  sprayEntryMaxAgeSec: 3600,
  sprayStopPct: 0.05,
  sprayDeadSec: 180,
  sprayDeadReturn: 0.02,
  sprayTrailArmPct: 0.25,
  sprayTrailDistPct: 0.15,
  sprayMaxHoldSec: 900,
  burstBuyVol10Sol: 0.1,
  burstRet30Min: 0.005,
  burstMaxAgeSec: 2700,
  burstStopPct: 0.05,
  burstTpPct: 0,
  burstTrailArmPct: 0.1,
  burstTrailDistPct: 0.08,
  burstMaxHoldSec: 180,
  launchBuyVolSol: 3,
  launchMaxAgeSec: 5,
  launchStopPct: 0.08,
  launchTpPct: 0,
  launchTrailArmPct: 0.25,
  launchTrailDistPct: 0.2,
  launchMaxHoldSec: 900,
  whaleNetFlowSol: 10,
  whaleMinAgeSec: 30,
  whaleMaxAgeSec: 2700,
  whaleStopPct: 0.12,
  whaleTpPct: 0.25,
  whaleTrailArmPct: 0.2,
  whaleTrailDistPct: 0.2,
  whaleMaxHoldSec: 180,
  whaleCoverAfterSec: 19800,
  whaleCoverNfSol: 5,
  whaleCoverSizeSol: 0.05,
};

const SOL = LAMPORTS_PER_SOL;
const WINDOW_SEC = 21600; // 6 h
const CHECKPOINT_SEC = 30;
const COMPLETE_SOL = 85.005359057; // real SOL at which a curve completes (measured: 35/35)
const MIN_BUY_LAMPORTS = 10_000_000n; // round-trip floor: buy fills >= 0.01 SOL
const FEE_PROTO_BPS = 95n;
const FEE_CREATOR_BPS = 30n;

const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;
const feeOf = (amount: bigint, bps: bigint): bigint => ceilDiv(amount * bps, 10_000n);

/** Exact sell math from the harness curve (sim/curve.ts): quote out, fees, proceeds. */
function sellProceeds(tokens: bigint, vq: bigint, vt: bigint, feeProto: bigint, feeCreator: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - feeOf(q, feeProto) - feeOf(q, feeCreator);
}

/** FNV-1a 32-bit over the mint string: a stable, dependency-free partition for CV folds. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

interface TradeRec {
  t: number;
  buy: boolean;
  quote: bigint;
}

interface PriceRec {
  t: number;
  vq: bigint;
  vt: bigint;
}

interface Track {
  createdAt: number;
  complete: boolean;
  trades: TradeRec[];
  prices: PriceRec[];
  feeProto: bigint;
  feeCreator: bigint;
}

interface FlowStats {
  mint: string;
  buyVol: bigint;
  sellVol: bigint;
  netFlow: bigint;
  totalVol: bigint;
  trades: number;
  flowRatioNum: bigint; // netFlow
  flowRatioDen: bigint; // totalVol
  ret60: number | null;
  ret30: number | null;
}

interface OpenPos {
  mint: string;
  entryTime: number;
  mode: 'normal' | 'hard';
  peak: number;
  belowRank: number;
  collapse: number;
  buyPaid: bigint;
}

export interface StrategyStats {
  qualified: number;
  entered: number;
  openPositions: number;
  halted: boolean;
  windowIdx: number;
}

export function createStrategy(params: Params): Bot & { readStats(): StrategyStats } {
  const p = params;
  const baseSize = BigInt(Math.round(p.baseSizeSol * 1e9));
  const sizeFloor = BigInt(Math.round(p.sizeFloorSol * 1e9));
  const hardSize = BigInt(Math.round(p.hardCoverSizeSol * 1e9));

  let t0: number | null = null;
  let now = 0;
  let nextCheckpoint = 0;
  let windowIdx = 0;
  let halted = false;
  let peakEquity = 10n * SOL;
  const tracks = new Map<string, Track>();
  const open = new Map<string, OpenPos>();
  const entered = new Set<string>();
  const qualified = new Set<string>();
  const buyPending = new Set<string>();
  const sellPending = new Set<string>();
  const pendingBuyMode = new Map<string, 'normal' | 'hard'>();

  const windowTime = (): number => (t0 === null ? 0 : (now - t0) % WINDOW_SEC);
  const inFold = (mint: string): boolean => p.mintFold < 0 || fnv1a(mint) % 5 === p.mintFold;

  function eventTime(e: { block_time: number | null; timestamp: string }): number {
    if (e.block_time !== null && e.block_time !== undefined) return e.block_time;
    const n = Number(e.timestamp);
    return Number.isFinite(n) ? n : now;
  }

  function prune(tr: Track, horizon: number): void {
    while (tr.trades.length > 0 && tr.trades[0]!.t <= horizon) tr.trades.shift();
    while (tr.prices.length > 0 && tr.prices[0]!.t <= horizon) tr.prices.shift();
  }

  function priceAt(prices: PriceRec[], at: number): { vq: bigint; vt: bigint } | null {
    let found: PriceRec | null = null;
    for (const r of prices) {
      if (r.t <= at) found = r;
      else break;
    }
    return found;
  }

  function statsFor(mint: string, tr: Track): FlowStats | null {
    prune(tr, now - 150);
    let buy = 0n;
    let sell = 0n;
    let n = 0;
    for (const r of tr.trades) {
      if (r.t <= now - 60) continue;
      n++;
      if (r.buy) buy += r.quote;
      else sell += r.quote;
    }
    if (n === 0) return null;
    const total = buy + sell;
    const net = buy - sell;
    let ret60: number | null = null;
    let ret30: number | null = null;
    const last = tr.prices.length > 0 ? tr.prices[tr.prices.length - 1]! : null;
    if (last !== null && last.vt > 0n) {
      const old60 = priceAt(tr.prices, now - 60);
      if (old60 !== null && old60.vt > 0n) {
        // (vq1/vt1) / (vq0/vt0) - 1, exact BigInt ratio, then to a float.
        const num = last.vq * old60.vt;
        const den = last.vt * old60.vq;
        ret60 = Number(num - den) / Number(den);
      }
      const old30 = priceAt(tr.prices, now - 30);
      if (old30 !== null && old30.vt > 0n) {
        const num = last.vq * old30.vt;
        const den = last.vt * old30.vq;
        ret30 = Number(num - den) / Number(den);
      }
    }
    return { mint, buyVol: buy, sellVol: sell, netFlow: net, totalVol: total, trades: n, flowRatioNum: net, flowRatioDen: total, ret60, ret30 };
  }

  /** Flow filters shared by ranking (age/entry exclusions applied by the caller). */
  function passesFlow(s: FlowStats): boolean {
    if (s.trades < p.minTrades60) return false;
    if (s.totalVol < BigInt(Math.round(p.minTotalVolSol * 1e9))) return false;
    if (s.buyVol < BigInt(Math.round(p.minBuyVolSol * 1e9))) return false;
    if (s.netFlow < BigInt(Math.round(p.minNetFlowSol * 1e9))) return false;
    // FlowRatio = netFlow / totalVol >= minFlowRatio, exact cross-multiplication.
    if (s.netFlow * 1000n < s.totalVol * BigInt(Math.round(p.minFlowRatio * 1000))) return false;
    if (s.ret60 === null) return false;
    if (s.ret60 < p.minReturn60) return false;
    if (p.maxReturn60 > 0 && s.ret60 > p.maxReturn60) return false;
    return true;
  }

  function passesFlowA(s: FlowStats): boolean {
    if (s.trades < p.minTrades60) return false;
    if (s.buyVol < BigInt(Math.round(p.minBuyVolSol * 1e9))) return false;
    if (s.sellVol === 0n) return s.buyVol > 0n;
    // buy/sell ratio >= aMinBuySellRatio, exact.
    if (s.buyVol * 1000n < s.sellVol * BigInt(Math.round(p.aMinBuySellRatio * 1000))) return false;
    if (s.ret60 === null || s.ret60 < p.minReturn60) return false;
    if (s.ret30 === null || s.ret30 < -0.005) return false;
    return true;
  }

  function rankCompare(a: FlowStats, b: FlowStats): number {
    if (a.netFlow !== b.netFlow) return a.netFlow > b.netFlow ? -1 : 1;
    const left = a.flowRatioNum * b.flowRatioDen;
    const right = b.flowRatioNum * a.flowRatioDen;
    if (left !== right) return left > right ? -1 : 1;
    if (a.trades !== b.trades) return b.trades - a.trades;
    const ra = a.ret60 ?? -Infinity;
    const rb = b.ret60 ?? -Infinity;
    if (ra !== rb) return rb - ra;
    return a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0;
  }

  function rankCompareA(a: FlowStats, b: FlowStats): number {
    const ra = a.ret60 ?? -Infinity;
    const rb = b.ret60 ?? -Infinity;
    if (ra !== rb) return rb - ra;
    if (a.buyVol !== b.buyVol) return a.buyVol > b.buyVol ? -1 : 1;
    return a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0;
  }

  /** Net return of selling the whole position now (proceeds minus tx fee, over cost). */
  function netReturn(state: BotState, mint: string): number | null {
    const holding = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (holding === undefined || curve === undefined || curve.complete) return null;
    if (holding.token_amount <= 0n || holding.cost_lamports <= 0n) return null;
    const tr = tracks.get(mint);
    const proceeds = sellProceeds(
      holding.token_amount,
      curve.virtual_quote_reserves,
      curve.virtual_token_reserves,
      tr?.feeProto ?? FEE_PROTO_BPS,
      tr?.feeCreator ?? FEE_CREATOR_BPS,
    );
    const net = proceeds - state.txFeeLamports();
    return Number(net - holding.cost_lamports) / Number(holding.cost_lamports);
  }

  function equityNow(state: BotState): bigint {
    let e = state.cash;
    for (const [mint, holding] of state.positions) {
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const tr = tracks.get(mint);
      const proceeds = sellProceeds(
        holding.token_amount,
        curve.virtual_quote_reserves,
        curve.virtual_token_reserves,
        tr?.feeProto ?? FEE_PROTO_BPS,
        tr?.feeCreator ?? FEE_CREATOR_BPS,
      );
      const net = proceeds - state.txFeeLamports();
      if (net > 0n) e += net;
    }
    return e;
  }

  const bot: Bot & { readStats(): StrategyStats } = {
    readStats(): StrategyStats {
      return { qualified: qualified.size, entered: entered.size, openPositions: open.size, halted, windowIdx };
    },
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const orders: OrderInput[] = [];
      const txFee = state.txFeeLamports();

      // ---- 1. ingest fills: reconcile positions, round trips, retries ----
      for (const f of batch.fills as Fill[]) {
        const mint = f.mint;
        if (f.side === 'buy') {
          buyPending.delete(mint);
          if (f.status === 'filled') {
            const pos = open.get(mint);
            if (pos !== undefined) pos.buyPaid += BigInt(f.quote_lamports);
          } else {
            // rejected or failed: the entry never happened, allow a retry.
            entered.delete(mint);
            pendingBuyMode.delete(mint);
          }
        } else {
          sellPending.delete(mint);
        }
      }
      // Positions that vanished from the account closed (sold / complete / flatten).
      for (const mint of [...open.keys()]) {
        if (!state.positions.has(mint)) {
          const pos = open.get(mint)!;
          if (pos.buyPaid >= MIN_BUY_LAMPORTS) qualified.add(mint);
          open.delete(mint);
        }
      }

      // ---- 2. ingest events into per-mint tracks ----
      for (const e of batch.events) {
        const t = eventTime(e);
        if (t > now) now = t;
        if (t0 === null) {
          t0 = t;
          nextCheckpoint = t + CHECKPOINT_SEC;
        }
        if (e.event === 'CreateEvent') {
          if (!tracks.has(e.mint)) {
            tracks.set(e.mint, {
              createdAt: t,
              complete: false,
              trades: [],
              prices: [],
              feeProto: FEE_PROTO_BPS,
              feeCreator: FEE_CREATOR_BPS,
            });
          }
        } else if (e.event === 'TradeEvent') {
          const tr = tracks.get(e.mint);
          if (tr !== undefined) {
            tr.trades.push({ t, buy: e.is_buy, quote: BigInt(e.quote_amount) });
            tr.prices.push({ t, vq: BigInt(e.virtual_quote_reserves), vt: BigInt(e.virtual_token_reserves) });
            tr.feeProto = BigInt(e.fee_basis_points);
            tr.feeCreator = BigInt(e.creator_fee_basis_points);
          }
        } else {
          const tr = tracks.get(e.mint);
          if (tr !== undefined) tr.complete = true;
        }
      }
      if (t0 === null) return orders;

      // ---- 3. window rollover ----
      const wIdx = Math.floor((now - t0) / WINDOW_SEC);
      if (wIdx !== windowIdx) {
        windowIdx = wIdx;
        entered.clear();
        qualified.clear();
      }

      // ---- 4. new positions appeared (buy fills landed) ----
      for (const [mint, holding] of state.positions) {
        if (!open.has(mint) && holding.token_amount > 0n) {
          open.set(mint, {
            mint,
            entryTime: now,
            mode: pendingBuyMode.get(mint) ?? 'normal',
            peak: 0,
            belowRank: 0,
            collapse: 0,
            buyPaid: holding.cost_lamports,
          });
          pendingBuyMode.delete(mint);
        }
      }

      // ---- 5. drawdown tiers from live equity ----
      const eq = equityNow(state);
      if (eq > peakEquity) peakEquity = eq;
      const dd = peakEquity > 0n ? Number(peakEquity - eq) / Number(peakEquity) : 0;
      let ddTier: 'ok' | 'warn' | 'freeze' | 'emergency' = 'ok';
      if (dd >= p.ddEmergency) ddTier = 'emergency';
      else if (dd >= p.ddFreeze) ddTier = 'freeze';
      else if (dd >= p.ddWarn) ddTier = 'warn';
      if (ddTier === 'emergency' && !halted) {
        halted = true;
        for (const [mint, holding] of [...state.positions.entries()].sort()) {
          if (sellPending.has(mint)) continue;
          orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: p.slippageBps });
          sellPending.add(mint);
        }
        return orders;
      }

      // ---- 6. per-batch exits (TP / SL / trailing / max-hold / pre-grad) ----
      for (const [mint, holding] of [...state.positions.entries()].sort()) {
        if (sellPending.has(mint)) continue;
        const pos = open.get(mint);
        if (pos === undefined) continue;
        const ret = netReturn(state, mint);
        if (ret === null) continue;
        if (ret > pos.peak) pos.peak = ret;
        const curve = state.curves.get(mint)!;
        let exit = false;
        if (p.mode === 'whale') {
          if (ret <= -p.whaleStopPct) exit = true;
          else if (p.whaleTpPct > 0 && ret >= p.whaleTpPct) exit = true;
          else if (pos.peak >= p.whaleTrailArmPct && ret <= pos.peak - p.whaleTrailDistPct) exit = true;
          else if (now - pos.entryTime >= p.whaleMaxHoldSec) exit = true;
        } else if (p.mode === 'launch') {
          if (ret <= -p.launchStopPct) exit = true;
          else if (p.launchTpPct > 0 && ret >= p.launchTpPct) exit = true;
          else if (pos.peak >= p.launchTrailArmPct && ret <= pos.peak - p.launchTrailDistPct) exit = true;
          else if (now - pos.entryTime >= p.launchMaxHoldSec) exit = true;
        } else if (p.mode === 'burst') {
          if (ret <= -p.burstStopPct) exit = true;
          else if (p.burstTpPct > 0 && ret >= p.burstTpPct) exit = true;
          else if (pos.peak >= p.burstTrailArmPct && ret <= pos.peak - p.burstTrailDistPct) exit = true;
          else if (now - pos.entryTime >= p.burstMaxHoldSec) exit = true;
        } else if (p.mode === 'spray') {
          if (ret <= -p.sprayStopPct) exit = true;
          else if (now - pos.entryTime >= p.sprayDeadSec && ret < p.sprayDeadReturn) exit = true;
          else if (pos.peak >= p.sprayTrailArmPct && ret <= pos.peak - p.sprayTrailDistPct) exit = true;
          else if (now - pos.entryTime >= p.sprayMaxHoldSec) exit = true;
        } else if (pos.mode === 'hard') {
          if (ret >= p.hardCoverTpPct) exit = true;
          else if (ret <= -p.hardCoverSlPct) exit = true;
          else if (now - pos.entryTime >= p.hardCoverHoldSec) exit = true;
        } else if (p.mode === 'backup-a') {
          if (ret >= p.aTpPct) exit = true;
          else if (ret <= -p.slPct) exit = true;
          else if (pos.peak >= p.aTrailActivatePct && ret <= pos.peak - p.trailDistancePct) exit = true;
          else if (now - pos.entryTime >= p.maxHoldSec) exit = true;
        } else if (p.tpMode === 'c2') {
          if (ret <= -p.slPct) exit = true;
          else if (now - pos.entryTime >= p.maxHoldSec) exit = true;
          else if (pos.peak >= p.c2Activate1) {
            const dist = pos.peak >= p.c2Peak3 ? p.c2Dist3 : pos.peak >= p.c2Peak2 ? p.c2Dist2 : p.c2Dist1;
            if (ret <= pos.peak - dist) exit = true;
          }
        } else {
          if (ret >= p.tpPct) exit = true;
          else if (ret <= -p.slPct) exit = true;
          else if (pos.peak >= p.trailActivatePct && ret <= pos.peak - p.trailDistancePct) exit = true;
          else if (now - pos.entryTime >= p.maxHoldSec) exit = true;
        }
        if (!exit && p.preGradExit > 0 && p.mode === 'nf-cfr') {
          const progress = Number(curve.real_quote_reserves) / (COMPLETE_SOL * 1e9);
          if (progress >= p.preGradExit) exit = true;
        }
        if (exit) {
          orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: p.slippageBps });
          sellPending.add(mint);
        }
      }

      // ---- 6b. spray entries: every batch, on real-reserve crossings ----
      // Real reserves only move on trades, so only mints that traded in this
      // batch can have crossed the threshold. No ranking, no flow filters.
      if (p.mode === 'spray' && !halted && ddTier !== 'freeze' && windowTime() < 5.5 * 3600) {
        const freeSlots = p.maxPositions - state.committedPositionCount();
        if (freeSlots > 0) {
          const moved = new Set<string>();
          for (const e of batch.events) if (e.event === 'TradeEvent') moved.add(e.mint);
          let remainingCash = state.freeCashLamports();
          let sent = 0;
          for (const mint of [...moved].sort()) {
            if (sent >= freeSlots) break;
            if (entered.has(mint) || open.has(mint) || buyPending.has(mint)) continue;
            if (!inFold(mint)) continue;
            const curve = state.curves.get(mint);
            const tr = tracks.get(mint);
            if (curve === undefined || curve.complete || tr === undefined) continue;
            if (curve.real_quote_reserves < BigInt(Math.round(p.sprayEntryRqSol * 1e9))) continue;
            if (now - tr.createdAt > p.sprayEntryMaxAgeSec) continue;
            let size = baseSize;
            const maxBuy = state.maxBuyLamports(mint);
            if (size > maxBuy) size = maxBuy;
            if (size < MIN_BUY_LAMPORTS) continue;
            if (remainingCash < size + txFee) continue;
            remainingCash -= size + txFee;
            orders.push({ side: 'buy', mint, quote_lamports: size, max_slippage_bps: p.slippageBps });
            entered.add(mint);
            buyPending.add(mint);
            pendingBuyMode.set(mint, 'normal');
            sent++;
          }
        }
      }

      // ---- 6c. burst entries: every batch, on a 10 s buy-volume spike ----
      if (p.mode === 'burst' && !halted && ddTier !== 'freeze' && windowTime() < 5.5 * 3600) {
        const freeSlots = p.maxPositions - state.committedPositionCount();
        if (freeSlots > 0) {
          const moved = new Set<string>();
          for (const e of batch.events) if (e.event === 'TradeEvent') moved.add(e.mint);
          let remainingCash = state.freeCashLamports();
          let sent = 0;
          for (const mint of [...moved].sort()) {
            if (sent >= freeSlots) break;
            if (entered.has(mint) || open.has(mint) || buyPending.has(mint)) continue;
            if (!inFold(mint)) continue;
            const curve = state.curves.get(mint);
            const tr = tracks.get(mint);
            if (curve === undefined || curve.complete || tr === undefined) continue;
            if (now - tr.createdAt > p.burstMaxAgeSec) continue;
            let buy10 = 0n; let net10 = 0n;
            for (let i = tr.trades.length - 1; i >= 0; i--) {
              const td = tr.trades[i]!;
              if (td.t <= now - 10) break;
              if (td.buy) { buy10 += td.quote; net10 += td.quote; } else net10 -= td.quote;
            }
            if (buy10 < BigInt(Math.round(p.burstBuyVol10Sol * 1e9))) continue;
            if (net10 <= 0n) continue;
            const oldRec = priceAt(tr.prices, now - 30);
            if (oldRec === null) continue;
            const lastRec = tr.prices[tr.prices.length - 1]!;
            if (lastRec === undefined) continue;
            const ret30 = (Number(lastRec.vq) * Number(oldRec.vt)) / (Number(lastRec.vt) * Number(oldRec.vq)) - 1;
            if (ret30 < p.burstRet30Min) continue;
            let size = baseSize;
            const maxBuy = state.maxBuyLamports(mint);
            if (size > maxBuy) size = maxBuy;
            if (size < MIN_BUY_LAMPORTS) continue;
            if (remainingCash < size + txFee) continue;
            remainingCash -= size + txFee;
            orders.push({ side: 'buy', mint, quote_lamports: size, max_slippage_bps: p.slippageBps });
            entered.add(mint);
            buyPending.add(mint);
            pendingBuyMode.set(mint, 'normal');
            sent++;
          }
        }
      }

      // ---- 6d. launch entries: every batch, on opening buy volume ----
      // Cumulative buy volume since creation, evaluated while the coin is
      // only seconds old. The mint's first batch already contains its
      // opening trades, so this fires 1-2 slots after creation.
      if (p.mode === 'launch' && !halted && ddTier !== 'freeze' && windowTime() < 5.5 * 3600) {
        const freeSlots = p.maxPositions - state.committedPositionCount();
        if (freeSlots > 0) {
          const moved = new Set<string>();
          for (const e of batch.events) if (e.event === 'TradeEvent') moved.add(e.mint);
          let remainingCash = state.freeCashLamports();
          let sent = 0;
          for (const mint of [...moved].sort()) {
            if (sent >= freeSlots) break;
            if (entered.has(mint) || open.has(mint) || buyPending.has(mint)) continue;
            if (!inFold(mint)) continue;
            const curve = state.curves.get(mint);
            const tr = tracks.get(mint);
            if (curve === undefined || curve.complete || tr === undefined) continue;
            if (now - tr.createdAt > p.launchMaxAgeSec) continue;
            let buyVol = 0n;
            for (const td of tr.trades) if (td.buy) buyVol += td.quote;
            if (buyVol < BigInt(Math.round(p.launchBuyVolSol * 1e9))) continue;
            let size = baseSize;
            const maxBuy = state.maxBuyLamports(mint);
            if (size > maxBuy) size = maxBuy;
            if (size < MIN_BUY_LAMPORTS) continue;
            if (remainingCash < size + txFee) continue;
            remainingCash -= size + txFee;
            orders.push({ side: 'buy', mint, quote_lamports: size, max_slippage_bps: p.slippageBps });
            entered.add(mint);
            buyPending.add(mint);
            pendingBuyMode.set(mint, 'normal');
            sent++;
          }
        }
      }

      // ---- 6e. whale entries: every batch, on extreme 60 s net flow ----
      // Per-batch (not 30 s checkpoint): a whale spike is over in 1-3 min,
      // so waiting for the next checkpoint means buying the top after the
      // fade has started. Only mints that traded in this batch can have
      // crossed the threshold.
      if (p.mode === 'whale' && !halted && ddTier !== 'freeze' && windowTime() < 5.5 * 3600) {
        const freeSlots = p.maxPositions - state.committedPositionCount();
        if (freeSlots > 0) {
          // Guardrail insurance: after hour 5, if fewer than 20 coins are
          // qualified, loosen the threshold and halve the size so the entry
          // still clears the 20-coin minimum instead of being disqualified.
          const cover = windowTime() >= p.whaleCoverAfterSec && qualified.size < 20;
          const nfThreshold = BigInt(Math.round((cover ? p.whaleCoverNfSol : p.whaleNetFlowSol) * 1e9));
          const sizeCap = cover ? BigInt(Math.round(p.whaleCoverSizeSol * 1e9)) : baseSize;
          const moved = new Set<string>();
          for (const e of batch.events) if (e.event === 'TradeEvent') moved.add(e.mint);
          const cands: { mint: string; netFlow: bigint }[] = [];
          for (const mint of [...moved].sort()) {
            if (entered.has(mint) || open.has(mint) || buyPending.has(mint)) continue;
            if (!inFold(mint)) continue;
            const curve = state.curves.get(mint);
            const tr = tracks.get(mint);
            if (curve === undefined || curve.complete || tr === undefined) continue;
            const age = now - tr.createdAt;
            if (age < p.whaleMinAgeSec || age > p.whaleMaxAgeSec) continue;
            const s = statsFor(mint, tr);
            if (s === null) continue;
            if (s.netFlow < nfThreshold) continue;
            cands.push({ mint, netFlow: s.netFlow });
          }
          cands.sort((a, b) =>
            a.netFlow > b.netFlow ? -1 : a.netFlow < b.netFlow ? 1 : a.mint < b.mint ? -1 : 1,
          );
          let remainingCash = state.freeCashLamports();
          let sent = 0;
          for (const c of cands) {
            if (sent >= freeSlots) break;
            let size = sizeCap;
            const maxBuy = state.maxBuyLamports(c.mint);
            if (size > maxBuy) size = maxBuy;
            if (size < MIN_BUY_LAMPORTS) continue;
            if (remainingCash < size + txFee) continue;
            remainingCash -= size + txFee;
            orders.push({ side: 'buy', mint: c.mint, quote_lamports: size, max_slippage_bps: p.slippageBps });
            entered.add(c.mint);
            buyPending.add(c.mint);
            pendingBuyMode.set(c.mint, 'normal');
            sent++;
          }
        }
      }

      // ---- 7. checkpoint: ranking exits + entries (NF-CFR / Backup A only) ----
      if (now >= nextCheckpoint && p.mode !== 'spray' && p.mode !== 'burst' && p.mode !== 'launch' && p.mode !== 'whale') {
        nextCheckpoint = now + CHECKPOINT_SEC;
        const wt = windowTime();

        // Rank all mints that pass the flow filters (no age/entry exclusions).
        // Every tracked mint is considered: a mint quiet for the last 30 s can
        // still carry trailing-60 s flow, so the active set is not used here.
        const ranked: FlowStats[] = [];
        for (const mint of [...tracks.keys()].sort()) {
          const tr = tracks.get(mint);
          if (tr === undefined || tr.complete) continue;
          const s = statsFor(mint, tr);
          if (s === null) continue;
          if (p.mode === 'backup-a' ? passesFlowA(s) : passesFlow(s)) ranked.push(s);
        }
        ranked.sort(p.mode === 'backup-a' ? rankCompareA : rankCompare);
        const rankOf = new Map<string, number>();
        ranked.forEach((s, i) => rankOf.set(s.mint, i + 1));
        if (p.debug) {
          console.error(
            `[dbg] t=${now - (t0 ?? 0)}s tracks=${tracks.size} ranked=${ranked.length} ` +
              `top=${ranked.slice(0, 3).map((s) => `${s.mint.slice(0, 6)}:nf${Number(s.netFlow) / 1e9}`).join(',')} ` +
              `pos=${state.positions.size} qual=${qualified.size} cash=${Number(state.cash) / 1e9}`,
          );
        }

        // Checkpoint exits for open positions.
        for (const [mint, holding] of [...state.positions.entries()].sort()) {
          if (sellPending.has(mint)) continue;
          const pos = open.get(mint);
          if (pos === undefined) continue;
          const tr = tracks.get(mint);
          const s = tr !== undefined ? statsFor(mint, tr) : null;
          const rank = rankOf.get(mint);
          if (rank === undefined || rank > p.rankExit) pos.belowRank += 1;
          else pos.belowRank = 0;
          let collapse = false;
          if (s !== null && s.netFlow <= 0n && s.ret30 !== null && s.ret30 < 0) collapse = true;
          if (collapse) pos.collapse += 1;
          else pos.collapse = 0;
          if (pos.belowRank >= p.rankExitStreak || pos.collapse >= 2) {
            orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: p.slippageBps });
            sellPending.add(mint);
          }
        }

        // Entries.
        const hardMode = wt >= 5 * 3600 && qualified.size < 20;
        const mainCutoff = wt < 5.5 * 3600;
        const hardCutoff = wt < (5 * 3600 + 40 * 60);
        if (!halted && ddTier !== 'freeze' && (mainCutoff || (hardMode && hardCutoff))) {
          const freeSlots = p.maxPositions - state.committedPositionCount() - 0;
          if (freeSlots > 0) {
            const topN = wt >= 4 * 3600 && qualified.size < 16 ? p.topNExpanded : p.topN;
            let remainingCash = state.freeCashLamports();
            let sent = 0;
            for (const s of ranked) {
              if (sent >= freeSlots) break;
              if (sent >= topN) break;
              const mint = s.mint;
              const tr = tracks.get(mint)!;
              if (p.debug && sent === 0) {
                console.error(
                  `[dbg-cand] t=${now - (t0 ?? 0)}s mint=${mint.slice(0, 8)} complete=${tr.complete} ` +
                    `entered=${entered.has(mint)} open=${open.has(mint)} buyPend=${buyPending.has(mint)} ` +
                    `fold=${inFold(mint)} age=${now - tr.createdAt}s freeSlots=${freeSlots} halted=${halted} ddTier=${ddTier}`,
                );
              }
              if (tr.complete) continue;
              if (entered.has(mint) || open.has(mint) || buyPending.has(mint)) continue;
              if (!inFold(mint)) continue;
              const age = now - tr.createdAt;
              const minAge = p.mode === 'backup-a' ? p.aMinAgeSec : p.minAgeSec;
              const maxAge = p.mode === 'backup-a' ? p.aMaxAgeSec : p.maxAgeSec;
              if (age < minAge || age > maxAge) continue;
              let size: bigint;
              let mode: 'normal' | 'hard' = 'normal';
              if (hardMode) {
                size = hardSize;
                mode = 'hard';
              } else {
                const scaled = (s.buyVol * BigInt(Math.round(p.sizeFactor * 1000))) / 1000n;
                size = scaled < sizeFloor ? sizeFloor : scaled;
                const cap = ddTier === 'warn' ? baseSize / 2n : baseSize;
                if (size > cap) size = cap;
              }
              const maxBuy = state.maxBuyLamports(mint);
              if (p.debug && sent === 0) {
                console.error(
                  `[dbg-entry] t=${now - (t0 ?? 0)}s mint=${mint.slice(0, 8)} age=${age}s ` +
                    `buyVol=${Number(s.buyVol) / 1e9} size=${Number(size) / 1e9} maxBuy=${Number(maxBuy) / 1e9} ` +
                    `rq=${Number(state.curves.get(mint)?.real_quote_reserves ?? 0n) / 1e9} cash=${Number(remainingCash) / 1e9}`,
                );
              }
              if (size > maxBuy) size = maxBuy;
              if (size < MIN_BUY_LAMPORTS) continue;
              if (remainingCash < size + txFee) continue;
              remainingCash -= size + txFee;
              orders.push({ side: 'buy', mint, quote_lamports: size, max_slippage_bps: p.slippageBps });
              entered.add(mint);
              buyPending.add(mint);
              pendingBuyMode.set(mint, mode);
              sent++;
            }
          }
        }
      }

      return orders;
    },
  };

  return bot;
}
