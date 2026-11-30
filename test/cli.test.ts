import { describe, expect, test } from "bun:test";
import { USAGE, parseArgs, type CliArgs } from "../src/cli.ts";

/**
 * Socket discovery wiring: the entry point parses `--socket` and hands the
 * value to `resolveSocket()` instead of `App` hardcoding the
 * sandbox path. `parseArgs` takes an already-sliced argv (no node/bun prefix,
 * no script name) so it stays a pure function.
 *
 * Deliberately narrow: `--socket` and `--help` only. `--version` would need to
 * read package.json at runtime, which breaks under `bun build --compile`, and
 * `--debug` needs log-file plumbing that does not exist yet — both stay in
 * P8-T1.
 */

function ok(argv: string[]): CliArgs {
  const result = parseArgs(argv);
  if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
  return result.args;
}

function err(argv: string[]): string {
  const result = parseArgs(argv);
  if (result.ok) throw new Error("expected an error");
  return result.error;
}

describe("parseArgs", () => {
  test("no flags is valid and selects nothing", () => {
    expect(ok([])).toEqual({ help: false, version: false, noMouse: false, all: false });
  });

  test("--socket takes the next token", () => {
    expect(ok(["--socket", "/run/podman/podman.sock"])).toEqual({
      socket: "/run/podman/podman.sock",
      help: false,
      version: false,
    noMouse: false,
      all: false,
  });
  });

  test("--socket= takes an inline value", () => {
    expect(ok(["--socket=/tmp/custom.sock"])).toEqual({
      socket: "/tmp/custom.sock",
      help: false,
      version: false,
    noMouse: false,
      all: false,
  });
  });

  test("--help sets the flag and ignores nothing else", () => {
    expect(ok(["--help"])).toEqual({ help: true, version: false, noMouse: false, all: false });
    expect(ok(["-h"])).toEqual({ help: true, version: false, noMouse: false, all: false });
  });

  test("--version and -v set the version flag", () => {
    expect(ok(["--version"])).toEqual({ help: false, version: true, noMouse: false, all: false });
    expect(ok(["-v"])).toEqual({ help: false, version: true, noMouse: false, all: false });
  });

  test("a missing --socket value is an error, not an empty string", () => {
    expect(err(["--socket"])).toContain("--socket");
    expect(err(["--socket="])).toContain("--socket");
  });

  test("a flag after --socket is a missing value, not the path", () => {
    // `podtui --socket --all` used to set the socket path to "--all" and then
    // fail with "No Podman at --all", which blames the wrong thing.
    expect(err(["--socket", "--all"])).toContain("--socket");
    expect(err(["--socket", "-a"])).toContain("--socket");
    expect(err(["--socket", "--help"])).toContain("--socket");
  });

  test("an unknown flag names itself and points at --help", () => {
    expect(err(["--bogus"])).toContain("--bogus");
    expect(err(["--bogus"])).toContain("--help");
  });

  test("a positional argument is an error, not silently ignored", () => {
    expect(err(["extra"])).toContain("extra");
  });

  test("a real path after --socket still parses, with later flags", () => {
    expect(ok(["--socket", "/run/x.sock", "--all"])).toEqual({
      socket: "/run/x.sock",
      help: false,
      version: false,
      noMouse: false,
      all: true,
    });
    expect(ok(["--socket=/run/x.sock"]).socket).toBe("/run/x.sock");
  });

  test("a repeated --socket keeps the last value", () => {
    expect(ok(["--socket", "/a.sock", "--socket=/b.sock"]).socket).toBe("/b.sock");
  });
});

describe("USAGE", () => {
  test("documents the flags this parser accepts and the fallback order", () => {
    expect(USAGE).toContain("--socket");
    expect(USAGE).toContain("--help");
    expect(USAGE).toContain("--version");
    expect(USAGE).toContain("PODTUI_SOCKET");
  });
});
describe("--no-mouse (P7-T9)", () => {
  test("parses, and is documented in --help", () => {
    const r = parseArgs(["--no-mouse"]);
    expect(r.ok && r.args.noMouse).toBe(true);
    expect(USAGE).toContain("--no-mouse");
  });
});


describe("--select (F4-T7)", () => {
  test("--select name", () => { const r = parseArgs(["--select", "web"]); expect(r.ok && r.args.select).toBe("web"); });
  test("--select=name", () => { const r = parseArgs(["--select=web"]); expect(r.ok && r.args.select).toBe("web"); });
  test("--select needs a name", () => { expect(parseArgs(["--select"]).ok).toBe(false); });
  test("plain podtui unaffected", () => { const r = parseArgs(["--all"]); expect(r.ok && r.args.select).toBeUndefined(); });
});
