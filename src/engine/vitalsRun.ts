/**
 * F4 `podtui vitals`. Read-only. NDJSON (`v:1`) or Waybar-style `bar`.
 * Names/states/numbers only; never env, labels, commands or logs.
 * Disconnected: emit `{"v":1,"state":"disconnected","reason":"..."}` and
 * retry with backoff (1s up to 30s); never crash. No start/stop/remove.
 * `podtui vitals --protocol` prints `1`. Uses `src/engine/vitals.ts`.
 */
import { buildSnapshot, hostCpuPercent, parseProcStat, type ProcStat } from "./vitals.ts";
import type { ContainerStats } from "../api/types.ts";

export const VITALS_PROTOCOL = 1;

async function get(socketPath: string, path: string): Promise<unknown> {
  const r = await fetch(`http://d/v5.0.0/libpod${path}`, { unix: socketPath } as never);
  if (!r.ok) throw new Error(`podman ${r.status}`);
  return r.json();
}

async function readProcStat(): Promise<ProcStat | null> {
  try {
    return parseProcStat(await Bun.file("/proc/stat").text());
  } catch {
    return null;
  }
}

function stateOf(list: Map<string, { state?: string; health?: string }>, id: string): string {
  return list.get(id)?.state ?? "unknown";
}

export interface TickOutcome { line: string }

/** One read-only tick. Returns an NDJSON line; on failure a `disconnected` line. */
export async function vitalsTick(
  socketPath: string,
  format: "json" | "bar",
  prevStat: ProcStat | null,
): Promise<{ line: string; stat: ProcStat | null; ok: boolean }> {
  const nowStat = await readProcStat();
  try {
    const [info, containers, statsRaw, pods, images, volumes, networks] = await Promise.all([
      get(socketPath, "/info"),
      get(socketPath, "/containers/json?all=true").catch(() => []),
      get(socketPath, "/containers/stats?stream=false").catch(() => ({ Stats: [] })),
      get(socketPath, "/pods/json").catch(() => []),
      get(socketPath, "/images/json").catch(() => []),
      get(socketPath, "/volumes/json").catch(() => []),
      get(socketPath, "/networks/json").catch(() => []),
    ]);
    const host = ((info as { host?: Record<string, unknown> }).host ?? {}) as Record<string, unknown>;
    const stats: ContainerStats[] = Array.isArray((statsRaw as { Stats?: ContainerStats[] }).Stats)
      ? (statsRaw as { Stats: ContainerStats[] }).Stats
      : [];
    const listArr = Array.isArray(containers) ? (containers as Record<string, unknown>[]) : [];
    const meta = new Map<string, { state?: string; health?: string }>();
    for (const c of listArr) {
      const id = String(c["Id"] ?? "");
      const status = String(c["Status"] ?? "");
      meta.set(id, { state: String(c["State"] ?? ""), health: /unhealthy/i.test(status) ? "unhealthy" : /healthy/i.test(status) ? "healthy" : undefined });
    }
    const hostCpu = prevStat && nowStat ? hostCpuPercent(prevStat, nowStat) : null;
    const snap = buildSnapshot({
      t: Date.now(),
      host: {
        cpus: Number(host["cpus"] ?? 1) || 1,
        memTotal: Number(host["memTotal"] ?? 0) || 0,
        memAvailable: Number(host["memAvailable"] ?? 0) || 0,
        memFree: Number(host["memFree"] ?? 0) || 0,
        swapTotal: Number(host["swapTotal"] ?? 0) || 0,
        swapFree: Number(host["swapFree"] ?? 0) || 0,
      },
      stats,
      hostCpu: hostCpu ? { user: hostCpu.user, system: hostCpu.system } : undefined,
      stateOf: (id) => stateOf(meta, id),
      healthOf: (id) => meta.get(id)?.health,
    });
    const podCount = Array.isArray(pods) ? pods.length : 0;
    const imageCount = Array.isArray(images) ? images.length : 0;
    const volumeCount = Array.isArray(volumes) ? volumes.length : 0;
    const networkCount = Array.isArray(networks) ? networks.length : 0;
    const full = { ...snap, counts: { ...snap.counts, pods: podCount, images: imageCount, volumes: volumeCount, networks: networkCount } };
    if (format === "bar") {
      // Waybar-style. `text` always carries a word/glyph, never colour-only.
      const pct = Math.round(snap.totals.cpuPercent);
      // classes: ok | warn | critical | disconnected (F4-T4)
      const klass =
        snap.counts.unhealthy > 0 || pct >= 90 ? "critical"
        : pct >= 70 || snap.counts.exited > 0 ? "warn"
        : snap.counts.running > 0 ? "ok"
        : "disconnected";
      const word = klass === "critical" ? "!" : klass === "warn" ? "⚠" : klass === "ok" ? "" : "·";
      const text = `${snap.counts.running} ${word}`.trim() || `${snap.counts.running}`;
      const tooltip = `podtui vitals: ${snap.counts.running} running, ${snap.counts.exited} exited, ${snap.counts.unhealthy} unhealthy, CPU ${pct}%`;
      return { line: JSON.stringify({ text, tooltip, class: klass, percentage: pct }), stat: nowStat, ok: true };
    }
    return { line: JSON.stringify(full), stat: nowStat, ok: true };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (format === "bar") return { line: JSON.stringify({ text: "!", tooltip: `podtui vitals: ${reason}`, class: "disconnected", percentage: 0 }), stat: nowStat, ok: false };
    return { line: JSON.stringify({ v: 1, t: Date.now(), state: "disconnected", reason }), stat: nowStat, ok: false };
  }
}

/** Stream ticks with disconnected backoff (1s→30s). Returns a stop function. */
export function runVitalsStream(
  socketPath: string,
  format: "json" | "bar",
  intervalS: number,
  out: (line: string) => void,
): () => void {
  let stopped = false;
  let prevStat: ProcStat | null = null;
  let backoffMs = 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const loop = async (): Promise<void> => {
    if (stopped) return;
    const r = await vitalsTick(socketPath, format, prevStat);
    prevStat = r.stat;
    out(r.line);
    const delay = r.ok ? intervalS * 1000 : backoffMs;
    if (!r.ok) backoffMs = Math.min(30000, backoffMs * 2);
    else backoffMs = 1000;
    timer = setTimeout(() => void loop(), delay);
  };
  void loop();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
