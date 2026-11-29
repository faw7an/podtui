/**
 * Control characters from a container must never reach the frame.
 *
 * Log lines go through `sanitizeLogText`, but Config/Env/Top values and
 * labels did not. A `\n` in a value (a compose `command: sh -c |` script, a
 * multi-line env var) turned one frame line into two physical rows, so the
 * frame grew taller than the terminal and Ink pushed the header off screen.
 * `\r` and BS moved the cursor inside a row and overwrote the border.
 */

import { describe, expect, test } from "bun:test";
import { buildFrameModel, EMPTY_DATA } from "../src/ui/view/build.ts";
import { computeLayout } from "../src/ui/layout/computeLayout.ts";
import { renderFrame } from "../src/ui/render/frame.ts";
import { renderDetail } from "../src/ui/render/detailLines.ts";
import { buildFooter } from "../src/ui/render/chrome.ts";
import { initialState, shownPanels } from "../src/ui/layout/layoutReducer.ts";
import { defaultTheme } from "../src/theme/theme.ts";
import { sanitizeCell } from "../src/util/logText.ts";
import { topTable } from "../src/ui/view/topView.ts";
import type { ContainerInspect, ContainerListItem } from "../src/api/types.ts";
import type { DetailTabId } from "../src/ui/view/detail.ts";
import type { DetailModel } from "../src/ui/view/model.ts";

const ROWS = 35;
const COLS = 120;

async function fixtures(): Promise<{ inspect: ContainerInspect; item: ContainerListItem }> {
  const raw = JSON.parse(await Bun.file("./test/fixtures/container-inspect.json").text());
  const inspect = (Array.isArray(raw) ? raw[0] : raw) as ContainerInspect;
  const list = JSON.parse(await Bun.file("./test/fixtures/containers-list.json").text());
  return { inspect, item: { ...list[0], Id: inspect.Id } as ContainerListItem };
}

function frameFor(
  inspect: ContainerInspect,
  item: ContainerListItem,
  activeTab: DetailTabId,
  revealSecrets = false,
): string[] {
  const s = initialState();
  const model = buildFrameModel({
    data: { ...EMPTY_DATA, containers: [item] },
    selected: { ...s.selected, containers: item.Id },
    focus: "containers",
    now: Date.now(),
    clock: "",
    activeTab,
    inspect,
    detailPanel: "containers",
    revealSecrets,
  });
  const layout = computeLayout({
    cols: COLS,
    rows: ROWS,
    visible: shownPanels(s),
    focused: "containers",
    zoom: null,
    detailFullscreen: false,
  });
  return renderFrame(layout, model, { theme: defaultTheme, color: false });
}

describe("sanitizeCell", () => {
  test("a newline becomes a visible two-character escape", () => {
    expect(sanitizeCell("a\nb")).toBe("a\\nb");
  });

  test("CRLF collapses to one escape", () => {
    expect(sanitizeCell("a\r\nb")).toBe("a\\nb");
  });

  test("cursor-moving and bell characters are dropped", () => {
    expect(sanitizeCell("x\ry\u0007z")).toBe("xyz");
    expect(sanitizeCell("a\bb\u0000c\u007fd")).toBe("abcd");
  });

  test("ordinary text is untouched", () => {
    expect(sanitizeCell("nginx:alpine")).toBe("nginx:alpine");
  });

  test("tabs still expand to 8-column stops", () => {
    expect(sanitizeCell("a\tb")).toBe("a       b");
  });
});

describe("the frame keeps its exact height", () => {
  test("a multi-line Cmd on the Config tab", async () => {
    const { inspect, item } = await fixtures();
    inspect.Config.Cmd = ["sh", "-c", "echo a\necho b\necho c"];
    const lines = frameFor(inspect, item, "config");
    expect(lines.join("\n").split("\n").length).toBe(ROWS);
    expect(lines.length).toBe(ROWS);
  });

  test("a multi-line env value on the Env tab", async () => {
    const { inspect, item } = await fixtures();
    inspect.Config.Env = ["MOTD=line1\nline2\nline3", "PATH=/usr/bin"];
    const lines = frameFor(inspect, item, "env", true);
    expect(lines.length).toBe(ROWS);
    for (const line of lines) {
      expect(line).not.toContain("\n");
      expect(line).not.toContain("\r");
    }
  });

  test("no row carries a bare control character", async () => {
    const { inspect, item } = await fixtures();
    inspect.Config.Cmd = ["sh", "-c", "a\rb\u0007c\bd"];
    // Scanned by code point rather than a regex: a control-character class
    // is exactly what `no-control-regex` exists to catch.
    const isControl = (ch: string): boolean => {
      const code = ch.codePointAt(0) ?? 0;
      return code < 0x20 || code === 0x7f;
    };
    for (const line of frameFor(inspect, item, "config")) {
      expect([...line].filter(isControl)).toEqual([]);
    }
  });
});

describe("renderDetail sanitizes table rows", () => {
  const rect = { x: 0, y: 0, w: 60, h: 10 };

  function detailWith(lines: string[], extra: Partial<DetailModel> = {}): DetailModel {
    return { title: "t", tabs: ["Top"], activeTab: 0, lines, ...extra };
  }

  test("a Top COMMAND holding a newline produces no extra row", () => {
    const table = topTable({ Titles: ["PID", "COMMAND"], Processes: [["1", "a\nb"]] } as never);
    const out = renderDetail(rect, detailWith(table.lines, { table: true }), {
      theme: defaultTheme,
      color: false,
    });
    expect(out.length).toBe(rect.h);
    for (const line of out) expect(line).not.toContain("\n");
  });

  test("a newline in the table header is escaped too", () => {
    const out = renderDetail(rect, detailWith(["PID\nCMD", "1 sh"], { table: true }), {
      theme: defaultTheme,
      color: false,
    });
    expect(out.length).toBe(rect.h);
    for (const line of out) expect(line).not.toContain("\n");
  });

  test("a table with no lines does not gain a blank header row", () => {
    const withTable = renderDetail(rect, detailWith([], { table: true }), {
      theme: defaultTheme,
      color: false,
    });
    const withoutTable = renderDetail(rect, detailWith([]), { theme: defaultTheme, color: false });
    expect(withTable).toEqual(withoutTable);
  });
});

describe("footer", () => {
  test("a notice containing a newline stays one line", () => {
    const s = initialState();
    const layout = computeLayout({
      cols: COLS,
      rows: ROWS,
      visible: shownPanels(s),
      focused: "containers",
      zoom: null,
      detailFullscreen: false,
    });
    const model = buildFrameModel({
      data: EMPTY_DATA,
      selected: s.selected,
      focus: "containers",
      now: Date.now(),
      clock: "",
      error: "podman says:\nline two\nline three",
    });
    const footer = buildFooter(layout, model, { theme: defaultTheme, color: false });
    expect(footer).not.toContain("\n");
    expect(footer).not.toContain("\r");
  });
});
