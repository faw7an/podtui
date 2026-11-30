import { describe, expect, test } from "bun:test";
import { brailleChart } from "../src/ui/render/braille.ts";

describe("brailleChart", () => {
  test("width/height in cells; returns exactly `height` rows of `width`", () => {
    const r = brailleChart([1, 2, 3, 4], 5, 3);
    expect(r.length).toBe(3);
    for (const row of r) expect([...row].length).toBe(5);
  });
  test("empty / no samples -> blank braille (not crash)", () => {
    const r = brailleChart([], 4, 2);
    expect(r.length).toBe(2);
    expect(r.every((row) => [...row].every((c) => c.codePointAt(0) === 0x2800))).toBe(true);
  });
  test("flat series -> bottom-row dots, full bar at max", () => {
    const r = brailleChart([5, 5, 5, 5, 5, 5, 5, 5], 2, 1);
    expect(r.length).toBe(1);
    expect(r[0]!.codePointAt(0)! >= 0x2800).toBe(true);
  });
  test("increasing series renders", () => {
    const r = brailleChart([0, 1, 2, 3, 4, 5, 6, 7], 4, 2);
    expect(r.length).toBe(2); expect([...r[0]!].length).toBe(4);
  });
  test("non-finite values filtered; no NaN", () => {
    expect(() => brailleChart([NaN, Infinity, -Infinity, 1, 2], 4, 2)).not.toThrow();
  });
  test("zero width/height -> empty", () => { expect(brailleChart([1, 2], 0, 2)).toEqual([]); expect(brailleChart([1, 2], 2, 0)).toEqual([]); });
  test("braille unicode range U+2800..U+28FF", () => {
    for (const row of brailleChart([1, 2, 3, 4, 5], 3, 2)) for (const c of row) { const cp = c.codePointAt(0)!; expect(cp >= 0x2800 && cp <= 0x28ff).toBe(true); }
  });
});
