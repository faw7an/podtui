/**
 * BH-5: the Logs tab must follow a container across a restart.
 *
 * Verified against real Podman 6.1.4 on the sandbox: a `follow=true` log
 * stream ENDS when the container restarts (the session reaches status
 * `ended`) and `StartedAt` changes with the new run — 1795953683 → 1795953712
 * for the seeded `chatty`. Keyed by container id alone, the effect saw no
 * change, so no new stream opened and the tab kept saying "stream ended"
 * until the user selected another container and came back.
 *
 * The fake socket here reproduces exactly that: /containers/json reports a
 * new StartedAt after the "restart", and the log stream for a run is closed
 * when its run ends.
 */

import { afterEach, describe, expect, test } from "bun:test";
import React from "react";
import * as fs from "node:fs";
import { render } from "ink";
import { App } from "../src/ui/App.tsx";
import { FakeStdin, FakeStdout, waitFor } from "./helpers/inkApp.ts";

const CONTAINERS = JSON.parse(fs.readFileSync("test/fixtures/containers-list.json", "utf8")) as {
  Id: string;
  Names: string[];
  State: string;
  StartedAt: number;
}[];
const INSPECT = JSON.parse(fs.readFileSync("test/fixtures/container-inspect.json", "utf8")) as Record<string, unknown>;

const WEB = CONTAINERS.find((c) => c.Names[0] === "web")!;

/** One multiplexed stdout frame, the shape `containerLogs` decodes. */
function logFrame(text: string): Buffer {
  const payload = Buffer.from(`2026-11-29T12:00:00.000000000Z ${text}\n`, "utf8");
  const header = Buffer.alloc(8);
  header[0] = 1;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

function fakePodman() {
  fs.mkdirSync("/tmp/podtui-test", { recursive: true });
  const path = `/tmp/podtui-test/log-restart-${process.pid}.sock`;
  fs.rmSync(path, { force: true });

  /** Bumped to simulate a restart: a new run with a new StartedAt. */
  let run = 1;
  const opened: number[] = [];
  /** Runs whose log stream the CLIENT closed (i.e. the session was aborted). */
  const aborted: number[] = [];
  const runOf = new WeakMap<object, number>();
  const endedByServer = new WeakSet<object>();
  let liveSocket: { write(data: Buffer | string): number; end(): void } | null = null;

  const server = Bun.listen<undefined>({
    unix: path,
    socket: {
      close(socket) {
        const which = runOf.get(socket);
        if (which !== undefined && !endedByServer.has(socket)) aborted.push(which);
      },
      data(socket, data) {
        const text = data.toString();
        const target = text.split(" ")[1] ?? "";
        const reply = (body: string): void => {
          socket.write(
            `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
          );
          socket.end();
        };

        if (/\/containers\/[0-9a-f]+\/logs/.test(target)) {
          // A log stream belongs to the run that was current when it opened.
          const myRun = run;
          opened.push(myRun);
          runOf.set(socket, myRun);
          socket.write("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\n\r\n");
          socket.write(logFrame(`line from run ${myRun}`));
          liveSocket = socket;
          return;
        }
        if (target.includes("/containers/json")) {
          // web reports the current run's start time; the rest stay as they are.
          const list = CONTAINERS.map((c) =>
            c.Id === WEB.Id ? { ...c, StartedAt: WEB.StartedAt + run * 100 } : c,
          );
          return reply(JSON.stringify(list));
        }
        const inspectMatch = /\/containers\/([0-9a-f]+)\/json/.exec(target);
        if (inspectMatch) return reply(JSON.stringify({ ...INSPECT, Id: inspectMatch[1] }));
        return reply("[]");
      },
    },
  });

  return {
    path,
    /** Which run each opened log stream belonged to. */
    opened,
    aborted,
    /**
     * Start a new run. `closeStream` mirrors what Podman really does (it ends
     * a follow stream when the container exits); leaving it open instead
     * checks that podtui closes the stale stream itself.
     */
    restart: (closeStream = true) => {
      run += 1;
      if (closeStream && liveSocket) {
        endedByServer.add(liveSocket);
        liveSocket.end();
        liveSocket = null;
      }
    },
    stop: () => {
      server.stop(true);
      fs.rmSync(path, { force: true });
    },
  };
}

const realExit = process.exit;
afterEach(() => {
  process.exit = realExit;
});

describe("the Logs tab across a restart", () => {
  async function openLogsOnWeb(api: ReturnType<typeof fakePodman>) {
    process.exit = (() => undefined) as never;
    const stdout = new FakeStdout(120, 35);
    const stdin = new FakeStdin();
    const inst = render(React.createElement(App, { socketPath: api.path }), {
      stdout: stdout as unknown as NodeJS.WriteStream,
      stdin: stdin as unknown as NodeJS.ReadStream,
      patchConsole: false,
      exitOnCtrlC: false,
      interactive: true,
    });
    await waitFor(() => stdout.frame().includes("chatty"), "container list");
    stdin.type("j"); // settle on web
    await waitFor(() => stdout.frame().includes("web · running"), "web selected");
    // The Logs tab streams whenever the detail pane is on screen; it does not
    // need focus. config → top → logs with two presses of `]`.
    stdin.type("]");
    stdin.type("]");
    await waitFor(() => stdout.frame().includes("line from run 1"), "first run's logs", 15000);
    return { stdout, stdin, inst };
  }

  test("a new run opens a new stream without reselecting", async () => {
    const api = fakePodman();
    const ui = await openLogsOnWeb(api);
    try {
      expect(api.opened).toEqual([1]);

      // The container restarts: Podman closes the stream, StartedAt changes.
      api.restart();

      // Without reselecting, the second run's lines must appear.
      await waitFor(() => ui.stdout.frame().includes("line from run 2"), "second run's logs", 20000);
      expect(api.opened).toContain(2);
    } finally {
      ui.inst.unmount();
      api.stop();
    }
  }, 40000);

  test("the stale stream is aborted, so only one runs at a time", async () => {
    const api = fakePodman();
    const ui = await openLogsOnWeb(api);
    try {
      // A new run while the old stream is still open: podtui must close it.
      api.restart(false);
      await waitFor(() => ui.stdout.frame().includes("line from run 2"), "second run's logs", 20000);
      await waitFor(() => api.aborted.includes(1), "run 1's stream aborted by podtui", 10000);
    } finally {
      ui.inst.unmount();
      api.stop();
    }
  }, 40000);
});
