/**
 * F4-T6 braille chart. Unicode Braille cells (U+2800..U+28FF): 2 dots wide ×
 * 4 dots high per cell, so 4× the vertical resolution of the box-drawing
 * `lineChart`. Pure: `brailleChart(values, width, height)` -> rows. `values`
 * resampled to `width*2` subcolumns; scaled 0..max; `width`/`height` in CELLS.
 *
 * Not used by the TUI yet (F4-T6 "after F5 ships"). `chartRows`/`lineChart`
 * remain; callers fall back to them when braille is unavailable.
 */

// Braille dot positions -> bit. Cell has dots (x 0..1, y 0..3):
// (0,0)=1 (1,0)=8; (0,1)=2 (1,1)=16; (0,2)=4 (1,2)=32; (0,3)=64 (1,3)=128.
const BRAILLE_BITS = [
  [0x1, 0x8],
  [0x2, 0x10],
  [0x4, 0x20],
  [0x40, 0x80],
];
const BRAILLE_BASE = 0x2800;

function clampInt(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}

/** Pure braille renderer. `width`/`height` are in cells. Returns `height` rows. */
export function brailleChart(values: readonly number[], width: number, height: number): string[] {
  const w = clampInt(width, 0, 10000);
  const h = clampInt(height, 0, 10000);
  if (w === 0 || h === 0) return [];
  const rows: string[] = [];
  // dot grid: (w*2) wide, (h*4) high
  const dots: boolean[][] = Array.from({ length: h * 4 }, () => new Array<boolean>(w * 2).fill(false));
  const vals = values.filter((v) => Number.isFinite(v));
  if (vals.length > 0) {
    // resample to w*2 subcolumns, newest on the right
    const cols = w * 2;
    const series = vals.length >= cols ? vals.slice(vals.length - cols) : Array.from({ length: cols }, (_, x) => vals[Math.floor((x * vals.length) / cols)] ?? 0);
    const max = Math.max(1, ...series.map((v) => Math.abs(v)));
    const subH = h * 4;
    for (let x = 0; x < cols; x++) {
      const v = Math.max(0, series[x] ?? 0);
      const level = clampInt((v / max) * subH, 0, subH); // number of dots from bottom
      for (let i = 0; i < level; i++) {
        const y = subH - 1 - i;
        dots[y]![x] = true;
      }
    }
  }
  for (let cy = 0; cy < h; cy++) {
    let line = "";
    for (let cx = 0; cx < w; cx++) {
      let bits = 0;
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          if (dots[cy * 4 + dy]![cx * 2 + dx]) bits |= BRAILLE_BITS[dy]![dx]!;
        }
      }
      line += String.fromCodePoint(BRAILLE_BASE + bits);
    }
    rows.push(line);
  }
  return rows;
}

/** Whether braille output is usable; caller falls back to `chartRows`/`lineChart`. */
export function brailleAvailable(): boolean {
  return true; // capability is the terminal's; this renderer always produces U+2800..U+28FF
}
