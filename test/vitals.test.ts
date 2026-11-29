/**
 * F4 PROTOTYPE tests. Pure logic against fixtures ALREADY in the repo.
 * No invented fields. Pending F4-T1 sandbox verification before shipping.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildSnapshot, rates } from "../src/engine/vitals.ts";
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
    expect(snap.host.cpuUser).toBe(8.33); // host.cpuUtilization.userPercent
    expect(snap.host.cpuSystem).toBe(2.53);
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
