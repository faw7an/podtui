/**
 * FR-3 / LAYOUT_SPEC §4: at least one list panel is always drawn.
 *
 * The MIN_VISIBLE check counts the user's `visible` set, which says nothing
 * about what is actually on screen once empty panels are auto-hidden. On a
 * machine that only has containers, hiding Containers used to leave the body
 * completely blank with focus on a hidden panel.
 */

import { describe, expect, test } from "bun:test";
import { initialState, reducer, shownPanels, visibleOrder } from "../src/ui/layout/layoutReducer.ts";
import { computeLayout } from "../src/ui/layout/computeLayout.ts";
import { PANEL_IDS } from "../src/ui/layout/types.ts";

const EVERYTHING_BUT_CONTAINERS = PANEL_IDS.filter((id) => id !== "containers");

function layoutOf(state: ReturnType<typeof initialState>) {
  return computeLayout({
    cols: 120,
    rows: 35,
    visible: shownPanels(state),
    focused: state.focus,
    zoom: state.zoom,
    detailFullscreen: state.detailFullscreen,
  });
}

describe("the last drawn panel cannot be hidden", () => {
  test("hiding the only non-empty panel is refused", () => {
    let s = reducer(initialState(), { type: "setAutoHidden", ids: EVERYTHING_BUT_CONTAINERS });
    s = reducer(s, { type: "focus", id: "containers" });
    const before = s;
    // Pressing `2` while Containers has focus asks to hide it.
    s = reducer(s, { type: "activate", id: "containers" });
    expect(s.visible.has("containers")).toBe(true);
    expect([...shownPanels(s)]).toEqual(["containers"]);
    expect(s).toBe(before);
  });

  test("a refused hide still draws a panel", () => {
    let s = reducer(initialState(), { type: "setAutoHidden", ids: EVERYTHING_BUT_CONTAINERS });
    s = reducer(s, { type: "focus", id: "containers" });
    s = reducer(s, { type: "activate", id: "containers" });
    expect(layoutOf(s).panels.length).toBe(1);
  });

  test("focus never lands on a panel that is not drawn", () => {
    let s = reducer(initialState(), { type: "setAutoHidden", ids: EVERYTHING_BUT_CONTAINERS });
    s = reducer(s, { type: "focus", id: "containers" });
    s = reducer(s, { type: "activate", id: "containers" });
    expect(shownPanels(s).has("containers")).toBe(true);
    expect(s.focus).toBe("containers");
  });
});

describe("every visible panel empty falls back to showing them", () => {
  test("the single visible panel is shown even when auto-hidden", () => {
    let s = initialState(["images"], "images");
    s = reducer(s, { type: "setAutoHidden", ids: ["images"] });
    expect([...shownPanels(s)]).toEqual(["images"]);
    expect(layoutOf(s).panels.length).toBe(1);
  });

  test("the fallback keeps only the user's own visible panels", () => {
    let s = initialState(["images", "volumes"], "images");
    s = reducer(s, { type: "setAutoHidden", ids: [...PANEL_IDS] });
    expect(visibleOrder(s)).toEqual(["images", "volumes"]);
  });

  test("a panel the user hid stays hidden through the fallback", () => {
    let s = initialState(["images", "volumes"], "images");
    s = reducer(s, { type: "toggle", id: "volumes" });
    s = reducer(s, { type: "setAutoHidden", ids: [...PANEL_IDS] });
    expect(visibleOrder(s)).toEqual(["images"]);
  });
});

describe("regression guards: ordinary hiding still works", () => {
  test("hiding a panel while a non-empty one remains", () => {
    let s = reducer(initialState(), { type: "focus", id: "images" });
    s = reducer(s, { type: "activate", id: "images" });
    expect(s.visible.has("images")).toBe(false);
    expect(shownPanels(s).has("containers")).toBe(true);
    expect(s.focus).not.toBe("images");
  });

  test("hiding an empty panel is allowed when a non-empty one remains", () => {
    let s = reducer(initialState(), { type: "setAutoHidden", ids: ["pods"] });
    s = reducer(s, { type: "focus", id: "images" });
    s = reducer(s, { type: "activate", id: "images" });
    expect(s.visible.has("images")).toBe(false);
    expect(shownPanels(s).size).toBeGreaterThan(0);
  });
});
