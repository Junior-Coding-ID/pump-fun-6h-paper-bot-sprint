// Grid sweep for NF-CFR on the dev windows. Every setting is scored as the
// mean over several fail keys (and the worst of them), never on one lucky draw,
// because the final window's failed-tx draw is secret.
//
//   node tools/sweep.ts <kit dir> [windows 0,1] [failkeys 11,22] [top N]
//
// The grid below is the coarse calibration pass: base size x anti-blowoff cap
// x TP mode. Refine the winner with tools/backtest.ts on all four windows.

import { DEFAULT_PARAMS, type Params } from '../strategy.ts';
import { runWindows } from './backtest.ts';

const [kit, windowsArg, failKeysArg, topArg] = process.argv.slice(2);
if (kit === undefined) {
  console.error('usage: node tools/sweep.ts <kit dir> [windows 0,1] [failkeys 11,22] [top]');
  process.exit(2);
}
const windows = windowsArg ? windowsArg.split(',').map(Number) : [0, 1];
const failKeys = failKeysArg ? failKeysArg.split(',').map(BigInt) : [11n, 22n];

interface Row {
  c: Record<string, unknown>;
  mean: number;
  worst: number;
  qualMin: number;
  exTop1: number;
  pPos: number;
  dd: number;
}

const grid: Record<string, unknown[]> = {
  baseSizeSol: [0.08, 0.1, 0.12, 0.15],
  maxReturn60: [0.35, 0.5, 0.65, 0],
  tpMode: ['c1', 'c2'],
};
const keys = Object.keys(grid);
const combos: Record<string, unknown>[] = [{}];
for (const k of keys) {
  const next: Record<string, unknown>[] = [];
  for (const c of combos) for (const v of grid[k]!) next.push({ ...c, [k]: v });
  combos.splice(0, combos.length, ...next);
}

const rows: Row[] = [];
for (const c of combos) {
  const params = { ...DEFAULT_PARAMS, ...(c as Partial<Params>) } as Params;
  const { perWindow } = runWindows(kit, params, windows, failKeys);
  const nets = perWindow.map((m) => m.netSol);
  const mean = nets.reduce((a, b) => a + b, 0) / nets.length;
  const worst = Math.min(...nets);
  const qualMin = Math.min(...perWindow.map((m) => m.qualified));
  const exTop1 = perWindow.reduce((a, m) => a + m.exTop1Sol, 0) / perWindow.length;
  const pPos = perWindow.reduce((a, m) => a + m.pPos, 0) / perWindow.length;
  const dd = Math.max(...perWindow.map((m) => m.maxDd));
  rows.push({ c, mean, worst, qualMin, exTop1, pPos, dd });
  console.log(
    `mean ${mean.toFixed(4)} worst ${worst.toFixed(4)} qualMin ${qualMin} exTop1 ${exTop1.toFixed(4)} ` +
      `P(>0) ${(pPos * 100).toFixed(0)}% DD ${(dd * 100).toFixed(1)}% ${JSON.stringify(c)}`,
  );
}
rows.sort((a, b) => b.mean - a.mean);
console.log('--- TOP ---');
for (const r of rows.slice(0, Number(topArg ?? 10))) {
  console.log(
    `mean ${r.mean.toFixed(4)} worst ${r.worst.toFixed(4)} qualMin ${r.qualMin} exTop1 ${r.exTop1.toFixed(4)} ` +
      `P(>0) ${(r.pPos * 100).toFixed(0)}% DD ${(r.dd * 100).toFixed(1)}% ${JSON.stringify(r.c)}`,
  );
}
