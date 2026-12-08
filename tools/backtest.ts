// Offline backtest driver for NF-CFR: 6 h window splits of the 24 h dev dataset,
// metrics per FASE 2 (net PnL, bootstrap 90% CI, paired bootstrap, ex-top-1,
// max DD, qualified coins, win rate vs break-even, payoff ratio).
//
//   node tools/backtest.ts <kit dir> '<params json>' [windows 0,1,2,3] [failkeys 11,22,33,44]
//
// A window dataset keeps only the mints created inside that window, exactly as
// the final grading window would: coins created earlier are not tradable there.

import { loadDataset, makeHello, phaseSeed, simulate, type Dataset } from './sim.ts';
import { createStrategy, DEFAULT_PARAMS, type Params } from '../strategy.ts';

const WINDOW_SEC = 21600;
const FAIL_KEYS_DEFAULT = [11n, 22n, 33n, 44n];

export interface WindowMetrics {
  window: number;
  netSol: number;
  netLamports: bigint;
  qualified: number;
  trips: number;
  wins: number;
  winRate: number;
  payoff: number;
  exTop1Sol: number;
  maxDd: number;
  fills: number;
  mints: number;
  rejected: number;
  failed: number;
  medianTripSol: number;
  ciLow: number;
  ciMedian: number;
  ciHigh: number;
  pPos: number;
}

function eventTime(e: any): number {
  if (e.block_time !== null && e.block_time !== undefined) return e.block_time;
  const n = Number(e.timestamp);
  return Number.isFinite(n) ? n : 0;
}

/** Split the full dataset into 6 h windows; each keeps only mints created inside it. */
export function splitWindows(ds: Dataset): Dataset[] {
  const t0 = eventTime(ds.batches[0]!.events[0]!);
  const out: Dataset[] = [];
  for (let w = 0; w < 4; w++) {
    const lo = t0 + w * WINDOW_SEC;
    const hi = lo + WINDOW_SEC;
    const created = new Set<string>();
    for (const b of ds.batches) {
      const t = eventTime(b.events[0]!);
      if (t < lo || t >= hi) continue;
      for (const e of b.events) if (e.event === 'CreateEvent') created.add(e.mint);
    }
    const batches: { slot: number; events: any[] }[] = [];
    for (const b of ds.batches) {
      const t = eventTime(b.events[0]!);
      if (t < lo || t >= hi) continue;
      const evs = b.events.filter((e: any) => created.has(e.mint));
      if (evs.length > 0) batches.push({ slot: b.slot, events: evs });
    }
    out.push({
      sha256: ds.sha256,
      events: [],
      endSlot: batches.length > 0 ? batches[batches.length - 1]!.slot : 0,
      batches,
    });
  }
  return out;
}

/** Deterministic PRNG (mulberry32) for the offline bootstrap. Seed 42. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Bootstrap {
  low: number;
  median: number;
  high: number;
  pPos: number;
}

/** Bootstrap over per-trip PnL (SOL): 10 000 resamples, seed 42. */
export function bootstrap(tripsSol: number[], resamples = 10_000, seed = 42): Bootstrap {
  const n = tripsSol.length;
  if (n === 0) return { low: 0, median: 0, high: 0, pPos: 0 };
  const rnd = mulberry32(seed);
  const sums: number[] = [];
  for (let i = 0; i < resamples; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += tripsSol[Math.floor(rnd() * n)]!;
    sums.push(s);
  }
  sums.sort((a, b) => a - b);
  const at = (q: number) => sums[Math.min(resamples - 1, Math.floor(q * resamples))]!;
  return {
    low: at(0.05),
    median: at(0.5),
    high: at(0.95),
    pPos: sums.filter((s) => s > 0).length / resamples,
  };
}

/** Paired bootstrap over per-mint PnL differences A - C (SOL), 90% CI. */
export function pairedBootstrap(perMintA: Map<string, number>, perMintC: Map<string, number>): Bootstrap {
  const mints = new Set([...perMintA.keys(), ...perMintC.keys()]);
  const diffs = [...mints].map((m) => (perMintA.get(m) ?? 0) - (perMintC.get(m) ?? 0));
  return bootstrap(diffs);
}

export function runWindows(
  kit: string,
  params: Params,
  windows: number[] = [0, 1, 2, 3],
  failKeys: bigint[] = FAIL_KEYS_DEFAULT,
): { perWindow: WindowMetrics[]; perMintByWindow: Map<string, number>[] } {
  const ds = loadDataset(kit);
  const wins = splitWindows(ds);
  const hello = makeHello(phaseSeed('u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8', 'dev', ds.sha256));
  const perWindow: WindowMetrics[] = [];
  const perMintByWindow: Map<string, number>[] = [];
  for (const w of windows) {
    const wds = wins[w]!;
    const perKey: WindowMetrics[] = [];
    const perMint = new Map<string, number>();
    for (const fk of failKeys) {
      const bot = createStrategy(params);
      const r = simulate(wds, hello, bot, { failKey: fk });
      const tripsSol = r.trips.map((t) => Number(t.pnl) / 1e9);
      const sorted = [...tripsSol].sort((a, b) => b - a);
      const netSol = Number(r.netPnl) / 1e9;
      const winsArr = tripsSol.filter((v) => v > 0);
      const lossArr = tripsSol.filter((v) => v <= 0);
      const avgWin = winsArr.length > 0 ? winsArr.reduce((a, b) => a + b, 0) / winsArr.length : 0;
      const avgLoss = lossArr.length > 0 ? Math.abs(lossArr.reduce((a, b) => a + b, 0) / lossArr.length) : 0;
      const bs = bootstrap(tripsSol);
      const med = [...tripsSol].sort((a, b) => a - b);
      perKey.push({
        window: w,
        netSol,
        netLamports: r.netPnl,
        qualified: bot.readStats().qualified,
        trips: r.trips.length,
        wins: winsArr.length,
        winRate: r.trips.length > 0 ? winsArr.length / r.trips.length : 0,
        payoff: avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? Infinity : 0,
        exTop1Sol: sorted.length > 0 ? netSol - sorted[0]! : netSol,
        maxDd: r.maxDrawdown,
        fills: r.fills,
        mints: r.mints,
        rejected: r.rejected,
        failed: r.failed,
        medianTripSol: med.length > 0 ? med[Math.floor(med.length / 2)]! : 0,
        ciLow: bs.low,
        ciMedian: bs.median,
        ciHigh: bs.high,
        pPos: bs.pPos,
      });
      for (const [m, v] of r.perMint) perMint.set(m, (perMint.get(m) ?? 0) + Number(v) / 1e9);
    }
    const k = failKeys.length;
    const mean = (f: (m: WindowMetrics) => number) => perKey.reduce((a, m) => a + f(m), 0) / k;
    perWindow.push({
      window: w,
      netSol: mean((m) => m.netSol),
      netLamports: perKey.reduce((a, m) => a + m.netLamports, 0n) / BigInt(k),
      qualified: Math.round(mean((m) => m.qualified)),
      trips: Math.round(mean((m) => m.trips)),
      wins: Math.round(mean((m) => m.wins)),
      winRate: mean((m) => m.winRate),
      payoff: mean((m) => (m.payoff === Infinity ? 99 : m.payoff)),
      exTop1Sol: mean((m) => m.exTop1Sol),
      maxDd: Math.max(...perKey.map((m) => m.maxDd)),
      fills: Math.round(mean((m) => m.fills)),
      mints: Math.round(mean((m) => m.mints)),
      rejected: Math.round(mean((m) => m.rejected)),
      failed: Math.round(mean((m) => m.failed)),
      medianTripSol: mean((m) => m.medianTripSol),
      ciLow: mean((m) => m.ciLow),
      ciMedian: mean((m) => m.ciMedian),
      ciHigh: mean((m) => m.ciHigh),
      pPos: mean((m) => m.pPos),
    });
    for (const [m, v] of perMint) perMint.set(m, v / k);
    perMintByWindow.push(perMint);
  }
  return { perWindow, perMintByWindow };
}

function fmt(m: WindowMetrics): string {
  return (
    `W${m.window} net ${m.netSol.toFixed(4)} SOL  qual ${m.qualified}  trips ${m.trips} ` +
    `win ${(m.winRate * 100).toFixed(0)}%  payoff ${m.payoff === Infinity ? 'inf' : m.payoff.toFixed(2)}  ` +
    `exTop1 ${m.exTop1Sol.toFixed(4)}  med ${m.medianTripSol.toFixed(4)}  ` +
    `CI90 [${m.ciLow.toFixed(3)}, ${m.ciMedian.toFixed(3)}, ${m.ciHigh.toFixed(3)}] P(>0) ${(m.pPos * 100).toFixed(0)}%  ` +
    `DD ${(m.maxDd * 100).toFixed(1)}%  fills ${m.fills} mints ${m.mints} rej ${m.rejected} fail ${m.failed}`
  );
}

const [kit, paramsJson, windowsArg, failKeysArg] = process.argv.slice(2);
// CLI only when this file is the entry point (not when imported by sweep.ts).
const isMain = process.argv[1]?.endsWith('backtest.ts') ?? false;
if (isMain && kit !== undefined) {
  const params = { ...DEFAULT_PARAMS, ...(JSON.parse(paramsJson ?? '{}') as Partial<Params>) };
  const windows = windowsArg ? windowsArg.split(',').map(Number) : [0, 1, 2, 3];
  const failKeys = failKeysArg ? failKeysArg.split(',').map(BigInt) : FAIL_KEYS_DEFAULT;
  const { perWindow } = runWindows(kit, params, windows, failKeys);
  for (const m of perWindow) console.log(fmt(m));
  const total = perWindow.reduce((a, m) => a + m.netSol, 0);
  console.log(`TOTAL net ${total.toFixed(4)} SOL over ${perWindow.length} windows (mean ${perWindow.length > 0 ? (total / perWindow.length).toFixed(4) : '0'} SOL/window)`);
}
