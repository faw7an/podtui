/**
 * F4 PROTOTYPE (not shipped; pending F4-T1 sandbox verification).
 *
 * Pure, tested producer of the `podtui vitals` v1 numbers. NO fields are
 * invented: only keys verified against recorded fixtures and existing types
 * are read. Reuses the rules already in `podman.ts`/`statsView.ts`:
 * container CPU is a percentage of ONE core; network/block are running
 * totals, so rates come from consecutive samples; a counter that went
 * backwards (restart) is not a rate; aggregate container CPU needs a second
 * number divided by `host.cpus`.
 *
 * Open until F4-T1 (sandbox): host `cpuUtilization` semantics
 * (instantaneous vs since-boot); whether `GET /libpod/containers/stats`
 * without `containers` streams all; `podman.socket` activation cost;
 * API calls per tick. If F4-T1 contradicts these, F4-T1 wins.
 */
import type { ContainerStats, NetworkStats } from "../api/types.ts";

/** The subset of `GET /libpod/info` `host` we use (verified in test/fixtures/info.json). */
export interface VitalsHostInfo {
  cpus?: number;
  /** host CPU%; NOT instantaneous on real Podman (F4-T1 q1: since-boot) -> use /proc/stat deltas; kept raw. */
  cpuUtilization?: { userPercent?: number; systemPercent?: number; idlePercent?: number };
  memTotal?: number;
  memFree?: number;
  memAvailable?: number;
  swapTotal?: number;
  swapFree?: number;
}

export interface ContainerVitals {
  id: string;
  name: string;
  state: string;
  health?: string;
  cpuPercent: number;
  memUsed: number;
  memLimit: number;
  memPercent: number;
  netRxTotal: number;
  netTxTotal: number;
  pids: number;
}

export interface VitalsSnapshot {
  v: 1;
  t: number;
  state: "ok";
  host: {
    cpus: number;
    cpuUser: number;
    cpuSystem: number;
    memTotal: number;
    memAvailable: number;
    memFree: number;
    swapTotal: number;
    swapFree: number;
  };
  counts: { running: number; exited: number; paused: number; unhealthy: number };
  totals: { cpuPercent: number; memUsed: number };
  containers: ContainerVitals[];
}

function sumRx(n: Record<string, NetworkStats> | null | undefined): number {
  return n ? Object.values(n).reduce((s, x) => s + (x.RxBytes || 0), 0) : 0;
}
function sumTx(n: Record<string, NetworkStats> | null | undefined): number {
  return n ? Object.values(n).reduce((s, x) => s + (x.TxBytes || 0), 0) : 0;
}

/** One snapshot from one `/info` host block + one `/containers/stats` read. */
export function buildSnapshot(inputs: {
  t: number;
  host: VitalsHostInfo;
  stats: ContainerStats[];
  stateOf?: (id: string) => string;
  healthOf?: (id: string) => string | undefined;
}): VitalsSnapshot {
  const cpus = inputs.host.cpus ?? 1;
  const containers: ContainerVitals[] = inputs.stats.map((s) => ({
    id: s.ContainerID,
    name: s.Name,
    state: inputs.stateOf?.(s.ContainerID) ?? "unknown",
    health: inputs.healthOf?.(s.ContainerID),
    cpuPercent: s.CPU, // percentage of one core
    memUsed: s.MemUsage,
    memLimit: s.MemLimit,
    memPercent: s.MemPerc,
    netRxTotal: sumRx(s.Network),
    netTxTotal: sumTx(s.Network),
    pids: s.PIDs || 0,
  }));
  const totalCpu = containers.reduce((s, c) => s + c.cpuPercent, 0);
  return {
    v: 1,
    t: inputs.t,
    state: "ok",
    host: {
      cpus,
      cpuUser: inputs.host.cpuUtilization?.userPercent ?? 0,
      cpuSystem: inputs.host.cpuUtilization?.systemPercent ?? 0,
      memTotal: inputs.host.memTotal ?? 0,
      memAvailable: inputs.host.memAvailable ?? 0,
      memFree: inputs.host.memFree ?? 0,
      swapTotal: inputs.host.swapTotal ?? 0,
      swapFree: inputs.host.swapFree ?? 0,
    },
    counts: {
      running: containers.filter((c) => c.state === "running").length,
      exited: containers.filter((c) => c.state === "exited").length,
      paused: containers.filter((c) => c.state === "paused").length,
      unhealthy: containers.filter((c) => c.health === "unhealthy").length,
    },
    // per-core sum AND a core-normalized number, because `cpuPercent` can exceed 100
    totals: { cpuPercent: totalCpu / cpus, memUsed: containers.reduce((s, c) => s + c.memUsed, 0) },
    containers,
  };
}

export interface VitalsRates {
  netRxRate: number;
  netTxRate: number;
  blockReadRate: number;
  blockWriteRate: number;
}

/** Per-second rates from two consecutive container samples; counter reset => 0. */
export function rates(prev: ContainerStats, next: ContainerStats, dtMs: number): VitalsRates {
  const dt = dtMs / 1000;
  if (dt <= 0) return { netRxRate: 0, netTxRate: 0, blockReadRate: 0, blockWriteRate: 0 };
  const rate = (a: number, b: number): number => {
    const d = b - a;
    return d < 0 ? 0 : d / dt; // a counter that went backwards is not a rate
  };
  return {
    netRxRate: rate(sumRx(prev.Network), sumRx(next.Network)),
    netTxRate: rate(sumTx(prev.Network), sumTx(next.Network)),
    blockReadRate: rate(prev.BlockInput || 0, next.BlockInput || 0),
    blockWriteRate: rate(prev.BlockOutput || 0, next.BlockOutput || 0),
  };
}
