/**
 * F4 `podtui vitals` v1 data source. Pure, tested. NO fields are invented.
 *
 * Verified (F4-T1, real sandbox Podman): `host.cpus`; `host.cpuUtilization`
 * shape exists but is NOT instantaneous -> HOST CPU IS COMPUTED FROM
 * `/proc/stat` DELTAS (see `hostCpuPercent` + `ProcStat`); memory/swap keys;
 * `containers/stats` `{Error,Stats[]}`, per-core `CPU`, `AvgCPU`, `MemUsage`,
 * `MemLimit`, `MemPerc`, `Network`, `BlockInput/Output`, `PIDs`; `GET
 * /libpod/containers/stats?stream=true` WITHOUT `containers` streams ALL
 * running; `stream=false` one-shot; **7 API calls/tick**; `podman.socket`
 * idle-exit + restart. Container CPU is a percentage of ONE core; network/
 * block are running totals -> rates from consecutive samples; a counter that
 * went backwards is not a rate; aggregate container CPU is normalized by
 * `host.cpus`. Reuses `podman.ts`/`statsView.ts`. No env/labels/cmd/logs.
 */
import type { ContainerStats, NetworkStats } from "../api/types.ts";

/** The subset of `GET /libpod/info` `host` we use (verified in test/fixtures/info.json). */
export interface VitalsHostInfo {
  cpus?: number;
  /** present but NOT instantaneous (F4-T1); NOT used for host CPU. Host CPU = `/proc/stat` deltas. */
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
  /** host CPU % split, computed from `/proc/stat` deltas by `hostCpuPercent`. F4-T1 q1. */
  hostCpu?: { user: number; system: number };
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
      cpuUser: inputs.hostCpu?.user ?? 0,
      cpuSystem: inputs.hostCpu?.system ?? 0,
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


/** `/proc/stat` first `cpu` line. All fields are jiffies since boot. */
export interface ProcStat {
  user: number; nice: number; system: number; idle: number;
  iowait: number; irq: number; softirq: number; steal: number;
}

/** Parse the `cpu ` line of `/proc/stat`. (Read-only; F4-T1 q1.) */
export function parseProcStat(raw: string): ProcStat {
  const parts = raw.split("\n")[0]!.trim().split(/\s+/);
  const nums = parts[0] === "cpu" ? parts.slice(1) : parts; // tolerate a bare line
  const n = (i: number): number => Number(nums[i] ?? 0) || 0;
  return { user: n(0), nice: n(1), system: n(2), idle: n(3), iowait: n(4), irq: n(5), softirq: n(6), steal: n(7) };
}

function procTotal(s: ProcStat): number {
  return s.user + s.nice + s.system + s.idle + s.iowait + s.irq + s.softirq + s.steal;
}

/**
 * Host CPU % between two `/proc/stat` samples (F4-T1 q1: NOT
 * `host.cpuUtilization`, which is not instantaneous). `user`/`system` are
 * % of total; `idle` includes iowait. Returns nulls if no time elapsed.
 */
export function hostCpuPercent(prev: ProcStat, next: ProcStat): { user: number; system: number; idle: number } | null {
  const total = procTotal(next) - procTotal(prev);
  if (total <= 0) return null;
  const pct = (a: number, b: number): number => Math.max(0, (100 * (b - a)) / total);
  const user = pct(prev.user + prev.nice, next.user + next.nice);
  const system = pct(prev.system + prev.irq + prev.softirq + prev.steal, next.system + next.irq + next.softirq + next.steal);
  const idle = pct(prev.idle + prev.iowait, next.idle + next.iowait);
  return { user, system, idle };
}
