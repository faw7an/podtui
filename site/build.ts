#!/usr/bin/env bun
/**
 * F3 website build (site/build.ts). Plain static output, no framework, no
 * external fonts, no trackers, no external network. Single source of truth:
 * `package.json` version + `KEYMAP` from the app; screenshots generated from
 * the real `renderFrame` on recorded fixtures.
 *
 *   bun site/build.ts        -> site/dist/
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { KEYMAP } from "../src/ui/view/help.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(ROOT, "site", "dist");

const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as { version: string };

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const keysHtml = KEYMAP.map(
  (k) => `<tr><td class="k">${esc(k.key)}</td><td>${esc(k.desc)}</td></tr>`,
).join("\n");

// Screenshot: render a real frame from fixtures, no Ink, ANSI stripped.
// (F3-T1 scaffold; full F3 converts ANSI to styled spans, all palettes.)
async function makeShot(): Promise<string> {
  try {
    const { renderFrame } = await import("../src/ui/render/frame.ts");
    const { computeLayout } = await import("../src/ui/layout/computeLayout.ts");
    const { buildFrameModel, EMPTY_DATA } = await import("../src/ui/view/build.ts");
    const { initialState, shownPanels } = await import("../src/ui/layout/layoutReducer.ts");
    const { defaultTheme } = await import("../src/theme/theme.ts");
    const { stripAnsi } = await import("../src/util/logLevel.ts");
    const containers = JSON.parse(await readFile(join(ROOT, "test", "fixtures", "containers-list.json"), "utf8"));
    const s = initialState();
    const model = buildFrameModel({ data: { ...EMPTY_DATA, containers }, selected: s.selected, focus: "containers", now: Date.now(), clock: "", activeTab: "config" });
    const layout = computeLayout({ cols: 100, rows: 28, visible: shownPanels(s), focused: "containers", zoom: null, detailFullscreen: false });
    return renderFrame(layout, model, { theme: defaultTheme, color: false }).map(stripAnsi).join("\n");
  } catch (e) {
    return `(screenshot generation pending: ${e instanceof Error ? e.message : String(e)})`;
  }
}
const shot = await makeShot();

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>podtui — terminal UI for Podman</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:50rem;margin:2rem auto;padding:0 1rem;color:#111}pre{background:#0b0e14;color:#cbd5e1;padding:1rem;overflow:auto;font-size:12px;line-height:1.3}.k{font-family:ui-monospace,monospace;white-space:nowrap}a{color:#0366d6}</style>
</head><body>
<h1>podtui</h1>
<p><strong>v${esc(pkg.version)}</strong> — keyboard- and mouse-driven terminal UI for Podman (pods, containers, logs, stats, quadlets), Omarchy-native, safe bulk cleanup with confirmations. Not affiliated with Podman.</p>
<pre>${esc(shot)}</pre>
<h2>Install</h2>
<pre>curl -fsSL https://raw.githubusercontent.com/faw7an/podtui/main/install.sh | sh
# or Arch/Omarchy: yay -S podtui-bin   (not yet published)
# then: systemctl --user enable --now podman.socket</pre>
<h2>Keys</h2><table><tbody>${keysHtml}</tbody></table>
<p><a href="https://github.com/faw7an/podtui">GitHub</a></p>
</body></html>`;

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "index.html"), html);
console.log(`site -> ${OUT}/index.html (v${pkg.version}, ${KEYMAP.length} keys, screenshot ${shot.startsWith("(") ? "pending" : "generated"})`);
