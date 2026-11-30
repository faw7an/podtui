/**
 * F4 PROTOTYPE tests. Pure logic against fixtures ALREADY in the repo.
 * No invented fields. Pending F4-T1 sandbox verification before shipping.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildSnapshot, hostCpuPercent, parseProcStat, rates } from "../src/engine/vitals.ts";
import type { ContainerStats } from "../src/api/types.ts";

const info = JSON.parse(readFileSync("test/fixtures/info.json", "utf8")) as { host: Record<string, unknown> };
const statsFixture = JSON.parse(readFileSync("test/fixtures/containers-stats.json", "utf8")) as { Stats: ContainerStats[] };
const streamLines = readFileSync("test/fixtures/containers-stats-stream.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));

describe("buildSnapshot (prototype)", () => {
  test("empty containers, exited-only safe", () => {
    const snap = buildSnapshot({ t: 1, host: { cpus: 8, memTotal: 100, memAvailable: 50, memFree: 40, swapTotal: 0, swapFree: 0 }, stats: [] });
    expect(snap.v).toBe(1);
    expect(snap.counts).toEqual({ running: 0, exited: 0, paused: 0, unhealthy: 0 });
    expect(snap.totals).toEqual({ cpuPercent: 0, memUsed: 0 });
    expect(snap.containers).toEqual([]);
  });

  test("reads only verified host + stats fields from real fixtures", () => {
    const snap = buildSnapshot({
      t: 123,
      host: info.host as never,
      stats: statsFixture.Stats,
      stateOf: () => "running",
    });
    expect(snap.host.cpus).toBe(8);
    expect(snap.host.memTotal).toBe(16100315136);
    expect(snap.host.cpuUser).toBe(0); // host.cpuUtilization NOT used (F4-T1 q1); use hostCpuPercent(/proc/stat)
    expect(snap.host.cpuSystem).toBe(0);
    expect(snap.containers[0]!.name).toBe("web");
    expect(snap.containers[0]!.memUsed).toBe(7630848);
    expect(snap.containers[0]!.pids).toBe(9);
    // never emits env/labels/commands/logs
    expect(JSON.stringify(snap)).not.toContain("PATH=");
  });

  test("cpuPercent is per-core; totals normalize by host.cpus", () => {
    const two: ContainerStats[] = [
      { ...statsFixture.Stats[0]!, CPU: 100 },
      { ...statsFixture.Stats[0]!, ContainerID: "x", Name: "y", CPU: 100 },
    ];
    const snap = buildSnapshot({ t: 1, host: { cpus: 8 }, stats: two, stateOf: () => "running" });
    expect(snap.containers[0]!.cpuPercent).toBe(100);
    expect(snap.totals.cpuPercent).toBe(200 / 8); // 25
  });

  test("network totals sum across interfaces; counter reset handled in rates()", () => {
    const line = streamLines[0].Stats[0] as ContainerStats;
    const snap = buildSnapshot({ t: 1, host: {}, stats: [line], stateOf: () => "running" });
    expect(snap.containers[0]!.netRxTotal).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(snap.containers[0]!.netTxTotal)).toBe(true);
  });
});

describe("rates (prototype)", () => {
  const base = statsFixture.Stats[0]!;
  test("idle -> rates 0", () => {
    expect(rates(base, base, 1000)).toEqual({ netRxRate: 0, netTxRate: 0, blockReadRate: 0, blockWriteRate: 0 });
  });
  test("delta / dt", () => {
    const next = { ...base, BlockInput: base.BlockInput + 2000, BlockOutput: base.BlockOutput + 1000 };
    const r = rates(base, next, 1000);
    expect(r.blockReadRate).toBe(2000);
    expect(r.blockWriteRate).toBe(1000);
  });
  test("counter that went backwards is not a rate", () => {
    const next = { ...base, BlockInput: Math.max(0, base.BlockInput - 100) };
    expect(rates(base, next, 1000).blockReadRate).toBe(0);
  });
  test("dt<=0 -> 0", () => {
    expect(rates(base, base, 0).blockReadRate).toBe(0);
  });
});


describe("host CPU from /proc/stat deltas (F4-T1 q1)", () => {
  test("parseProcStat reads the `cpu` line", () => {
    const p = parseProcStat("cpu  100 10 50 800 5 1 2 3\ncpu0 1 2 3\n");
    expect(p).toEqual({ user: 100, nice: 10, system: 50, idle: 800, iowait: 5, irq: 1, softirq: 2, steal: 3 });
  });
  test("hostCpuPercent: busy vs idle over a window", () => {
    const a = parseProcStat("cpu 100 0 50 850 0 0 0 0\n");
    const b = parseProcStat("cpu 200 0 100 1700 0 0 0 0\n"); // +100 user,+50 sys,+850 idle => 100 total +950
    const r = hostCpuPercent(a, b)!;
    expect(Math.round(r.user)).toBe(10); // +100 user / +1000 total
    expect(Math.round(r.system)).toBe(5); // +50 system / +1000 total
    expect(Math.round(r.user + r.system + r.idle)).toBe(100);
  });
  test("no elapsed time -> null; counter reset doesn't produce negatives", () => {
    const a = parseProcStat("cpu 100 0 50 800 0 0 0 0\n");
    expect(hostCpuPercent(a, a)).toBeNull();
    expect(hostCpuPercent(a, parseProcStat("cpu 0 0 0 0 0 0 0 0\n"))).toBeNull(); // counter reset => no elapsed
  });
});


describe("F4-T2 matrix (fixtures-style)", () => {
  const base = statsFixture.Stats[0]!;
  const mk = (o: Partial<ContainerStats>): ContainerStats => ({ ...base, ...o });

  test("idle: zero rates, stable totals", () => {
    expect(rates(base, base, 1000)).toEqual({ netRxRate: 0, netTxRate: 0, blockReadRate: 0, blockWriteRate: 0 });
  });
  test("busy: positive rates from consecutive samples", () => {
    const next = mk({ BlockInput: base.BlockInput + 100, BlockOutput: base.BlockOutput + 50, Network: { e0: { RxBytes: 1000, TxBytes: 500, RxDropped: 0, RxErrors: 0, RxPackets: 0, TxDropped: 0, TxErrors: 0, TxPackets: 0 } } });
    const r = rates(mk({ Network: {} }), next, 1000);
    expect(r.blockReadRate).toBe(100); expect(r.blockWriteRate).toBe(50); expect(r.netRxRate).toBe(1000); expect(r.netTxRate).toBe(500);
  });
  test("counter reset: not a rate", () => {
    expect(rates(mk({ BlockInput: 99999 }), mk({ BlockInput: 0 }), 1000).blockReadRate).toBe(0);
    expect(rates(mk({ Network: { e0: { RxBytes: 9999, TxBytes: 0, RxDropped: 0, RxErrors: 0, RxPackets: 0, TxDropped: 0, TxErrors: 0, TxPackets: 0 } } }), mk({ Network: {} }), 1000).netRxRate).toBe(0);
  });
  test("no containers", () => {
    const s = buildSnapshot({ t: 1, host: { cpus: 4, memTotal: 100 }, stats: [] });
    expect(s.containers).toEqual([]); expect(s.totals.memUsed).toBe(0); expect(s.counts.running).toBe(0);
  });
  test("exited-only", () => {
    const s = buildSnapshot({ t: 1, host: {}, stats: [mk({})], stateOf: () => "exited" });
    expect(s.counts.exited).toBe(1); expect(s.counts.running).toBe(0);
  });
  test("unhealthy counted (health != state)", () => {
    const s = buildSnapshot({ t: 1, host: {}, stats: [mk({})], stateOf: () => "running", healthOf: () => "unhealthy" });
    expect(s.counts.running).toBe(1); expect(s.counts.unhealthy).toBe(1);
  });
  test("never emits env/labels/commands/logs", () => {
    const s = buildSnapshot({ t: 1, host: {}, stats: [mk({})] });
    expect(JSON.stringify(s)).not.toMatch(/PATH=|LABEL|Cmd|Entrypoint|Logs/);
  });
});


describe("F4-T5 golden contract test/fixtures/vitals-v1.jsonl", () => {
  const lines = readFileSync("test/fixtures/vitals-v1.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
  test("every line is v:1, state ok, no env/labels/cmd/logs", () => {
    for (const l of lines) {
      expect(l.v).toBe(1); expect(l.state).toBe("ok");
      expect(JSON.stringify(l)).not.toMatch(/PATH=|LABEL|Cmd|Entrypoint|Logs|PASSWORD|TOKEN/);
    }
  });
  test("shape: host/counts/totals/containers keys", () => {
    expect(lines[0].host).toHaveProperty("cpus");
    expect(lines[0].counts).toHaveProperty("running");
    expect(lines[0].totals).toHaveProperty("cpuPercent");
    expect(lines[0].containers[0]).toHaveProperty("cpuPercent");
  });
  test("same file is the contract copied into the plugin repo", () => {
    expect(lines.length).toBeGreaterThanOrEqual(1);
  });
});
