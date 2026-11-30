/**
 * CLI flag parsing for the entry point (`src/index.tsx`).
 *
 * `--socket`, `--version` and `--help` from P8-T1. `--version` reads the version
 * bundled into the binary at build time (src/version.ts). `--debug` needs
 * log-file plumbing that does not exist yet, so it stays future work rather
 * than a half-implemented flag.
 *
 * `parseArgs` takes an already-sliced argv — no node/bun prefix, no script
 * name — so it is a pure function and unit-testable without spawning anything.
 */

export interface CliArgs {
  /** Explicit `--socket` value, if given. Otherwise `resolveSocket()` decides. */
  socket?: string;
  help: boolean;
  version: boolean;
  /** `--no-mouse`: never turn on terminal mouse reporting (P7-T9). */
  noMouse: boolean;
  /** `--all`: also show toolbox/distrobox environments (system-level). */
  all: boolean;
  /** `podtui --select <name>`: start with this container selected (F4-T7, for F5). */
  select?: string;
  /** `podtui vitals` subcommand (F4): read-only NDJSON/bar data source. */
  command?: "vitals";
  vitalsOnce?: boolean;
  /** seconds between ticks in stream mode */
  vitalsInterval?: number;
  vitalsFormat?: "json" | "bar";
  vitalsProtocol?: boolean;
}

export type ParseResult = { ok: true; args: CliArgs } | { ok: false; error: string };

export const USAGE = `podtui - terminal UI for Podman

Usage:
  podtui [--all] [--socket <path>] [--no-mouse]
  podtui --version | --help

Options:
  --socket <path>  Podman socket to use (a path or a unix:// URI).
                   Without it podtui uses PODTUI_SOCKET, else the first
                   working Podman socket among: CONTAINER_HOST,
                   DOCKER_HOST (podman-docker sets it), the rootless
                   ($XDG_RUNTIME_DIR/podman/podman.sock) and rootful
                   (/run/podman/podman.sock) sockets, and podman-docker's
                   docker.sock links. A Docker daemon is never used.
  --all, -a        Also show system-level containers: toolbox and distrobox
                   environments. Without it, podtui shows your containers
                   (podman run, podman compose) from any folder.
  --select <name> Start with this container selected (for the Omarchy plugin; read-only).
  --no-mouse       Do not use the mouse (keyboard only; the terminal's own
                   text selection keeps working).
  --version, -v    Print the version and exit.
  --help, -h       Print this message and exit.
`;

export function parseArgs(argv: string[]): ParseResult {
  const args: CliArgs = { help: false, version: false, noMouse: false, all: false };

  // `podtui vitals [--once] [--interval <s>] [--format json|bar] [--socket <p>]`
  // `podtui vitals --protocol`  prints protocol number (1) and exits.
  let start = 0;
  if (argv[0] === "vitals") {
    args.command = "vitals";
    start = 1;
  }

  for (let i = start; i < argv.length; i++) {
    const token = argv[i]!;

    if (args.command === "vitals") {
      if (token === "--once") { args.vitalsOnce = true; continue; }
      if (token === "--protocol") { args.vitalsProtocol = true; continue; }
      if (token === "--interval") {
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("-")) return { ok: false, error: "--interval needs seconds" };
        const n = Number(v); if (!Number.isFinite(n) || n <= 0) return { ok: false, error: `--interval: invalid seconds '${v}'` };
        (args as { vitalsInterval: number }).vitalsInterval = n; i++; continue;
      }
      if (token.startsWith("--interval=")) { const n = Number(token.slice(11)); if (!Number.isFinite(n) || n <= 0) return { ok: false, error: "--interval: invalid seconds" }; (args as { vitalsInterval: number }).vitalsInterval = n; continue; }
      if (token === "--format") { const v = argv[i + 1]; if (v !== "json" && v !== "bar") return { ok: false, error: "--format must be json|bar" }; (args as { vitalsFormat: "json" | "bar" }).vitalsFormat = v; i++; continue; }
      if (token.startsWith("--format=")) { const v = token.slice(9); if (v !== "json" && v !== "bar") return { ok: false, error: "--format must be json|bar" }; (args as { vitalsFormat: "json" | "bar" }).vitalsFormat = v; continue; }
    }

    if (token === "--help" || token === "-h") {
      args.help = true;
      continue;
    }

    if (token === "--version" || token === "-v") {
      args.version = true;
      continue;
    }

    if (token === "--all" || token === "-a") {
      args.all = true;
      continue;
    }
    if (token === "--no-mouse") {
      args.noMouse = true;
      continue;
    }
    if (token === "--socket") {
      const value = argv[i + 1];
      // A following flag means the path was left out: taking it would set the
      // socket to "--all" and then fail with "No Podman at --all". Use
      // `--socket=-weird` for the rare path that really starts with a dash.
      if (value === undefined || value === "" || value.startsWith("-")) {
        return { ok: false, error: "--socket needs a path (got nothing after it)" };
      }
      args.socket = value;
      i++;
      continue;
    }

    if (token.startsWith("--socket=")) {
      const value = token.slice("--socket=".length);
      if (value === "") {
        return { ok: false, error: "--socket needs a path (got an empty --socket=)" };
      }
      args.socket = value;
      continue;
    }

    if (token === "--select") {
      const v = argv[i + 1];
      if (v === undefined || v === "" || v.startsWith("-")) return { ok: false, error: "--select needs a container name" };
      args.select = v; i++; continue;
    }
    if (token.startsWith("--select=")) { const v = token.slice(9); if (v === "") return { ok: false, error: "--select needs a container name" }; args.select = v; continue; }

    if (token.startsWith("-")) {
      return { ok: false, error: `Unknown flag: ${token} (see --help)` };
    }

    return { ok: false, error: `Unexpected argument: ${token} (see --help)` };
  }

  return { ok: true, args };
}