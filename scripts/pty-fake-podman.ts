/**
 * Fake Podman for scripts/pty-smoke.sh: a unix-socket HTTP server replaying
 * test/fixtures. No real Podman; read-only. Reuses test/helpers/unixServer.
 *
 *   bun scripts/pty-fake-podman.ts <sock-path-out-file>
 *
 * Writes the bound socket path to <sock-path-out-file>. Keeps running.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fakeUnixServer } from "../test/helpers/unixServer.ts";

const FIXTURES = path.join(import.meta.dirname, "..", "test", "fixtures");
const read = (f: string): string => {
  try {
    return fs.readFileSync(path.join(FIXTURES, f), "utf8");
  } catch {
    return "[]";
  }
};

const server = fakeUnixServer("pty-smoke", (socket, request) => {
  const target = request.split(" ")[1] ?? "";
  const reply = (body: string, status = 200): void => {
    socket.write(
      `HTTP/1.1 ${status} OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
    );
    socket.end();
  };
  if (target.includes("/_ping")) return reply("OK"); // Podman: /libpod/_ping 200
  if (target.includes("/containers/json")) return reply(read("containers-list.json"));
  if (/\/containers\/[0-9a-f]+\/json/.test(target)) return reply(read("container-inspect.json"));
  if (target.includes("/info")) return reply(JSON.stringify({ host: { security: { rootless: true } } }));
  return reply("[]");
});

const outFile = process.argv[2];
if (outFile) fs.writeFileSync(outFile, server.path);

// Keep the event loop alive.
setInterval(() => undefined, 1 << 30);

for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(sig, () => {
    server.stop();
    process.exit(0);
  });
}
