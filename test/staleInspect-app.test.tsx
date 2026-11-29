/**
 * BH-4 through the real App: the Config tab must never show the container
 * that was selected a moment ago, and its State rows must not go stale.
 *
 * Same fake-socket approach as `test/actions-app.test.tsx`. Inspect answers
 * are delayed on purpose, which is what made the bug visible: between moving
 * the cursor and the new answer arriving, the pane kept the old payload.
 */

import { afterEach, describe, expect, test } from "bun:test";
import React from "react";
import * as fs from "node:fs";
import { render } from "ink";
import { App } from "../src/ui/App.tsx";
import { FakeStdin, FakeStdout, waitFor } from "./helpers/inkApp.ts";

const fixture = (f: string): string => fs.readFileSync(`test/fixtures/${f}`, "utf8");
const CONTAINERS = JSON.parse(fixture("containers-list.json")) as { Id: string; Names: string[] }[];
const INSPECT = JSON.parse(fixture("container-inspect.json")) as Record<string, unknown>;

const WEB = CONTAINERS.find((c) => c.Names[0] === "web")!;
const CHATTY = CONTAINERS.find((c) => c.Names[0] === "chatty")!;

/**
 * Serves the container list plus a per-id inspect built from the fixture, so
 * each container reports its own Id and Name. `inspectDelayMs` holds answers
 * back; `inspectIds` records who was asked about.
 */
function fakePodman(opts: { inspectDelayMs?: number } = {}) {
  fs.mkdirSync("/tmp/podtui-test", { recursive: true });
  const path = `/tmp/podtui-test/stale-inspect-${process.pid}.sock`;
  try {
    fs.unlinkSync(path);
  } catch {
    // did not exist
  }
  const inspectIds: string[] = [];
  const server = Bun.listen<undefined>({
    unix: path,
    socket: {
      data(socket, data) {
        const [method = "", target = ""] = data.toString().split(" ");
        const reply = (status: number, body: string): void => {
          socket.write(
            `HTTP/1.1 ${status} OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
          );
          socket.end();
        };
        if (method !== "GET") {
          socket.write("HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n");
          socket.end();
          return;
        }
        if (target.includes("/containers/json")) return reply(200, JSON.stringify(CONTAINERS));
        const inspectMatch = /\/containers\/([0-9a-f]+)\/json/.exec(target);
        if (inspectMatch) {
          const id = inspectMatch[1]!;
          inspectIds.push(id);
          const found = CONTAINERS.find((c) => c.Id === id);
          const body = JSON.stringify({
            ...INSPECT,
            Id: id,
            Name: found?.Names[0] ?? "unknown",
          });
          if (opts.inspectDelayMs) {
            setTimeout(() => reply(200, body), opts.inspectDelayMs);
            return;
          }
          return reply(200, body);
        }
        if (target.includes("/pods/json")) return reply(200, fixture("pods-list.json"));
        return reply(200, "[]");
      },
    },
  });
  return {
    path,
    inspectIds,
    stop: () => {
      server.stop(true);
      try {
        fs.unlinkSync(path);
      } catch {
        // already gone
      }
    },
  };
}

const realExit = process.exit;
afterEach(() => {
  process.exit = realExit;
});

async function launch(opts: { inspectDelayMs?: number } = {}) {
  const api = fakePodman(opts);
  process.exit = (() => undefined) as never;
  const stdout = new FakeStdout(120, 30);
  const stdin = new FakeStdin();
  const instance = render(React.createElement(App, { socketPath: api.path }), {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    patchConsole: false,
    exitOnCtrlC: false,
    interactive: true,
  });
  await waitFor(() => stdout.frame().includes("chatty"), "container list");
  // The first `j` settles the cursor on the first row (`web`), as in
  // test/actions-app.test.tsx; moving to the next container takes one more.
  stdin.type("j");
  await waitFor(() => stdout.frame().includes("web · running"), "web selected");
  return {
    api,
    stdout,
    stdin,
    stop: () => {
      instance.unmount();
      api.stop();
    },
  };
}

describe("the Config tab follows the selection", () => {
  test("the previous container's data is dropped the moment the cursor moves", async () => {
    // Long enough that "web's data is gone" cannot be explained by chatty's
    // own answer having arrived: with the bug, web's rows stay for ~2.5 s.
    const h = await launch({ inspectDelayMs: 2500 });
    try {
      await waitFor(() => h.stdout.frame().includes(WEB.Id.slice(0, 12)), "web inspect shown");
      expect(h.stdout.frame()).toContain("web · running");

      h.stdin.type("j"); // move to chatty, whose inspect is still in flight

      // The pane must fall back to chatty's list cells at once, not keep
      // showing web's id and name under chatty's state.
      await waitFor(
        () => !h.stdout.frame().includes(WEB.Id.slice(0, 12)),
        "web's inspect dropped as soon as the selection moved",
        1200,
      );
      expect(h.stdout.frame()).not.toContain("web · running");
      expect(h.stdout.frame()).toContain("chatty");

      // Then chatty's own data arrives and fills the tab.
      await waitFor(() => h.stdout.frame().includes(CHATTY.Id.slice(0, 12)), "chatty inspect shown");
    } finally {
      h.stop();
    }
  }, 30000);

  test("inspect is refetched with the list, so State rows cannot go stale", async () => {
    const h = await launch();
    try {
      await waitFor(() => h.stdout.frame().includes(WEB.Id.slice(0, 12)), "web inspect shown");
      const first = h.api.inspectIds.filter((id) => id === WEB.Id).length;
      expect(first).toBeGreaterThanOrEqual(1);
      // The poll loop runs every 5 s; a second inspect for the same, unchanged
      // selection is what keeps Status/Running/ExitCode current.
      await waitFor(
        () => h.api.inspectIds.filter((id) => id === WEB.Id).length > first,
        "inspect refetched on a later refresh",
        15000,
      );
    } finally {
      h.stop();
    }
  }, 25000);
});
