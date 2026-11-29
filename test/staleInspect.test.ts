/**
 * The Config/Env tabs must never show another container's inspect.
 *
 * The list is re-polled every few seconds, but inspect is fetched per
 * selection and arrives later. Between moving the cursor from A to B and B's
 * answer, `inspect` still held A, so the detail pane showed A's data under
 * B's state — up to the 10 s request timeout on a busy daemon.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildFrameModel, EMPTY_DATA } from "../src/ui/view/build.ts";
import { PANEL_IDS, type PanelId } from "../src/ui/layout/types.ts";
import type { ContainerInspect, ContainerListItem } from "../src/api/types.ts";

const inspect = JSON.parse(readFileSync("test/fixtures/container-inspect.json", "utf8")) as ContainerInspect;
const list = JSON.parse(readFileSync("test/fixtures/containers-list.json", "utf8")) as ContainerListItem[];

const OTHER_ID = "b".repeat(64);
const emptySelection = Object.fromEntries(PANEL_IDS.map((p) => [p, ""])) as Record<PanelId, string>;

/** The fixture pair describes the same container, which the fix relies on. */
test("the fixtures share one id", () => {
  expect(inspect.Id).toBe(list[0]!.Id);
});

function detailFor(selectedId: string, containers: ContainerListItem[], activeTab = "config") {
  return buildFrameModel({
    data: { ...EMPTY_DATA, containers },
    selected: { ...emptySelection, containers: selectedId },
    focus: "containers",
    now: Date.now(),
    clock: "",
    activeTab: activeTab as never,
    inspect,
    detailPanel: "containers",
  }).detail;
}

const alpha = { ...list[0]!, Id: inspect.Id, Names: ["alpha"], State: "running" } as ContainerListItem;
const beta = { ...list[0]!, Id: OTHER_ID, Names: ["beta"], State: "exited" } as ContainerListItem;

describe("an inspect for a different container is ignored", () => {
  test("the title comes from the selected list row, not the stale inspect", () => {
    expect(detailFor(beta.Id, [alpha, beta]).title).toContain("beta");
    expect(detailFor(beta.Id, [alpha, beta]).title).not.toContain("alpha");
  });

  test("no row carries the other container's id", () => {
    const lines = detailFor(beta.Id, [alpha, beta]).lines;
    expect(lines.some((l) => l.includes(inspect.Id.slice(0, 12)))).toBe(false);
  });

  test("the Env tab shows no environment from the other container", () => {
    const first = inspect.Config.Env?.[0]?.split("=")[0];
    expect(first).toBeTruthy();
    const lines = detailFor(beta.Id, [alpha, beta], "env").lines;
    expect(lines.some((l) => l.startsWith(`${first}`))).toBe(false);
  });

  test("the pane falls back to the list cells rather than going blank", () => {
    const lines = detailFor(beta.Id, [alpha, beta]).lines;
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).toContain("beta");
  });
});

describe("a matching inspect still renders in full", () => {
  test("the Config sections are built from the inspect payload", () => {
    const lines = detailFor(alpha.Id, [alpha, beta]).lines;
    expect(lines.some((l) => l.includes(inspect.Id.slice(0, 12)))).toBe(true);
  });

  test("the title keeps the inspect name with the list's state", () => {
    expect(detailFor(alpha.Id, [alpha, beta]).title).toBe(`${inspect.Name} · running`);
  });

  test("the Env tab lists the container's environment", () => {
    const first = inspect.Config.Env?.[0]?.split("=")[0];
    const lines = detailFor(alpha.Id, [alpha, beta], "env").lines;
    expect(lines.some((l) => l.startsWith(`${first}`))).toBe(true);
  });
});
