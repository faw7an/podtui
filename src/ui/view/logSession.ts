import type { ContainerEngine } from "../../engine/ContainerEngine.ts";
import type { Systemd } from "../../engine/systemd.ts";
import type { LogBuffer, LogInput } from "../../util/logBuffer.ts";

/**
 * One follow-mode log stream feeding a `LogBuffer` (P3-T2, P3-T9).
 *
 * No React here, so the lifecycle (open, throttle, abort, end, error) is
 * testable with a fake engine. Frames go into the buffer as they arrive; the
 * UI is told about them at most once per `throttleMs`, which caps redraws
 * (≤ 20 fps at the default 50 ms) however fast the container logs.
 */

export type LogStreamStatus =
  | { kind: "idle" }
  | { kind: "connecting" }
  | { kind: "live" }
  /** The server closed the stream: the container stopped or exited. */
  | { kind: "ended" }
  | { kind: "error"; message: string };

/** Lines requested on open. The buffer holds more as they stream in. */
export const LOG_TAIL = 1000;
export const LOG_THROTTLE_MS = 50;

export interface LogSessionOptions {
  buffer: LogBuffer;
  /** New lines are in the buffer; called at most once per `throttleMs`. */
  onLines: () => void;
  onStatus: (status: LogStreamStatus) => void;
  tail?: number;
  throttleMs?: number;
}

/** A source of log lines: container logs, or a unit's journal (P6). */
export type LineSource = (signal: AbortSignal, tail: number) => AsyncIterable<LogInput>;

/** Container logs as a line source (follow, timestamps). */
export function containerLogSource(
  engine: Pick<ContainerEngine, "containerLogs">,
  socketPath: string,
  containerId: string,
): LineSource {
  return (signal, tail) => engine.containerLogs(socketPath, containerId, { follow: true, tail, timestamps: true, signal });
}

/**
 * Stream identity for a container's logs: the container AND the run.
 *
 * Podman closes a `follow=true` stream when the container exits (verified on
 * 6.1.4: restarting the sandbox's `chatty` ended the stream after 16 frames),
 * so a key of just the id meant a restart reconnected nothing and the tab
 * stayed on "stream ended". `StartedAt` is unix SECONDS, so a restart within
 * the same second still reuses the stream — rare enough to accept, and the
 * next poll cannot fix it either.
 */
export function logStreamKey(containerId: string, startedAt: number | undefined): string {
  return `${containerId}@${startedAt ?? 0}`;
}

/** Start streaming container logs; returns `stop`. */
export function startLogSession(
  engine: Pick<ContainerEngine, "containerLogs">,
  socketPath: string,
  containerId: string,
  opts: LogSessionOptions,
): () => void {
  return startLineSession(containerLogSource(engine, socketPath, containerId), opts);
}

/** Start streaming any line source; returns `stop`, which aborts it and timers. */
export function startLineSession(source: LineSource, opts: LogSessionOptions): () => void {
  const controller = new AbortController();
  const throttleMs = opts.throttleMs ?? LOG_THROTTLE_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const flush = (): void => {
    timer = undefined;
    if (!stopped) opts.onLines();
  };

  const schedule = (): void => {
    if (timer === undefined && !stopped) timer = setTimeout(flush, throttleMs);
  };

  opts.onStatus({ kind: "connecting" });

  void (async () => {
    let live = false;
    try {
      for await (const frame of source(controller.signal, opts.tail ?? LOG_TAIL)) {
        if (stopped) return;
        if (!live) {
          live = true;
          opts.onStatus({ kind: "live" });
        }
        opts.buffer.push(frame);
        schedule();
      }
      if (stopped) return;
      if (timer !== undefined) clearTimeout(timer);
      flush();
      opts.onStatus({ kind: "ended" });
    } catch (e) {
      // Our own abort is the normal way out, not an error.
      if (stopped || controller.signal.aborted) return;
      if (timer !== undefined) clearTimeout(timer);
      flush();
      opts.onStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  })();

  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    controller.abort();
  };
}

/**
 * A unit's journal as a line source (P6-T3). journald's PRIORITY sets the
 * level: 0-3 error, 4 warning (syslog levels); the text can still raise it.
 */
export function journalSource(systemd: Pick<Systemd, "journal">, unit: string): LineSource {
  return async function* (signal) {
    for await (const e of systemd.journal(unit, signal)) {
      yield {
        stream: "stdout",
        timestamp: e.timestamp,
        message: `${e.message}\n`,
        ...(e.priority <= 3 ? { level: "error" as const } : e.priority === 4 ? { level: "warn" as const } : {}),
      };
    }
  };
}
