import { describe, expect, test } from "bun:test";
import { parseArgs } from "../src/cli.ts";
import { VITALS_PROTOCOL, vitalsTick } from "../src/engine/vitalsRun.ts";

describe("podtui vitals argument parsing", () => {
  test("vitals subcommand; read-only; no effect on main args", () => {
    const r = parseArgs(["vitals"]);
    expect(r.ok && r.args.command).toBe("vitals");
  });
  test("--once", () => { const r = parseArgs(["vitals", "--once"]); expect(r.ok && r.args.vitalsOnce).toBe(true); });
  test("--interval seconds", () => { const r = parseArgs(["vitals", "--interval", "5"]); expect(r.ok && r.args.vitalsInterval).toBe(5); });
  test("--interval rejects non-numbers", () => { expect(parseArgs(["vitals", "--interval", "x"]).ok).toBe(false); });
  test("--format json|bar", () => {
    expect(parseArgs(["vitals", "--format", "bar"]).ok).toBe(true);
    expect(parseArgs(["vitals", "--format", "json"]).ok).toBe(true);
    expect(parseArgs(["vitals", "--format", "nope"]).ok).toBe(false);
  });
  test("--protocol", () => { const r = parseArgs(["vitals", "--protocol"]); expect(r.ok && r.args.vitalsProtocol).toBe(true); });
  test("--socket works under vitals", () => { const r = parseArgs(["vitals", "--socket", "/x.sock"]); expect(r.ok && r.args.socket).toBe("/x.sock"); });
  test("plain podtui unaffected", () => { const r = parseArgs(["--all"]); expect(r.ok && r.args.command).toBeUndefined(); expect(r.ok && r.args.all).toBe(true); });
});

describe("vitalsTick disconnected + protocol", () => {
  test("protocol number is 1", () => { expect(VITALS_PROTOCOL).toBe(1); });
  test("a missing socket => v:1 state disconnected, no crash", async () => {
    const r = await vitalsTick("/nonexistent/podtui-test-nope.sock", "json", null);
    expect(r.ok).toBe(false);
    const j = JSON.parse(r.line);
    expect(j.v).toBe(1); expect(j.state).toBe("disconnected"); expect(typeof j.reason).toBe("string");
  });
  test("bar format disconnected => Waybar-style", async () => {
    const r = await vitalsTick("/nonexistent/podtui-test-nope.sock", "bar", null);
    expect(r.ok).toBe(false); const j = JSON.parse(r.line); expect(j.class).toBe("disconnected");
  });
});


describe("bar output (F4-T4)", () => {
  test("Waybar fields + classes; meaning not colour-only", async () => {
    // disconnected class on no socket; carries glyph + tooltip + percentage
    const r = await vitalsTick("/nonexistent/podtui-test-nope.sock", "bar", null);
    const j = JSON.parse(r.line);
    expect(j).toHaveProperty("text"); expect(j).toHaveProperty("tooltip"); expect(j.class).toBe("disconnected"); expect(j).toHaveProperty("percentage");
    expect(["ok","warn","critical","disconnected"]).toContain(j.class);
  });
});
