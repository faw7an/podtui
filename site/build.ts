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

// Omarchy palettes -> CSS variables for a client-side switcher (no external assets).
interface Palette { name: string; mode: string; bg: string; fg: string; accent: string; urgent: string }
async function loadPalettes(): Promise<Palette[]> {
  const dir = join(ROOT, "test", "fixtures", "omarchy");
  const { readdirSync } = await import("node:fs");
  const out: Palette[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".colors.toml"))) {
    try {
      const t = Bun.TOML.parse(await readFile(join(dir, f), "utf8")) as Record<string, string>;
      out.push({ name: f.replace(".colors.toml", ""), mode: t["mode"] ?? "dark", bg: t["background"] ?? "#111", fg: t["foreground"] ?? "#eee", accent: t["accent"] ?? "#7aa2f7", urgent: t["red"] ?? t["orange"] ?? "#f00" });
    } catch { /* skip */ }
  }
  return out;
}
const palettes = await loadPalettes();
const cssVars = palettes.map((p) => `[data-theme="${p.name}"]{--bg:${p.bg};--fg:${p.fg};--accent:${p.accent};--urgent:${p.urgent};color-scheme:${p.mode}}`).join("\n");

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
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:54rem;margin:2rem auto;padding:0 1rem;background:var(--bg,#fff);color:var(--fg,#111)}pre{background:#0b0e14;color:#cbd5e1;padding:1rem;overflow:auto;font-size:12px;line-height:1.3}.k{font-family:ui-monospace,monospace;white-space:nowrap}a{color:var(--accent,#0366d6)}select{font:inherit}
${cssVars}</style>
</head><body data-theme="${palettes[0]?.name ?? "tokyo-night"}">
<h1>podtui</h1>
<p><strong>v${esc(pkg.version)}</strong> — keyboard- and mouse-driven terminal UI for Podman (pods, containers, logs, stats, quadlets), Omarchy-native, safe bulk cleanup with confirmations. <strong>Not affiliated with Podman.</strong></p>
<p><label>Omarchy theme <select id="ts" onchange="document.body.dataset.theme=this.value">${palettes.map((p) => `<option value="${p.name}">${p.name}</option>`).join("")}</select></label></p>
<pre>${esc(shot)}</pre>
<h2>Why</h2><p>Omarchy ships lazydocker for Docker; Podman users had no equivalent. podtui is Podman-native (pods, quadlets), keyboard + mouse, follows the Omarchy theme, destructive actions always confirm with exact targets. (<a href="https://github.com/faw7an/podtui">GitHub</a>)</p>
<h2>Features</h2><p>pods &amp; containers, logs with red errors, stats charts, quadlets, safe bulk cleanup, Omarchy theme, mouse.</p>
<h2>Install</h2>
<pre>curl -fsSL https://raw.githubusercontent.com/faw7an/podtui/main/install.sh | sh
# Arch/Omarchy: yay -S podtui-bin   (not yet published)
# then: systemctl --user enable --now podman.socket</pre>
<p><strong>Requirements:</strong> Linux <strong>x86_64 or arm64</strong>, <strong>glibc</strong> (not musl/Alpine; highest glibc symbol version <strong>2.17</strong>, re-checked on the exact Bun the release uses, <strong>Bun 1.4.2</strong>), <strong>Podman 5</strong> with the API socket enabled. Release tarball + checksum + provenance. Build from source: <code>bun install &amp;&amp; bun run build</code> (needs Bun 1.4.2).</p>
<h2>First run</h2><pre>systemctl --user enable --now podman.socket</pre>
<h2>Keys</h2><table><tbody>${keysHtml}</tbody></table>
<p><a href="https://github.com/faw7an/podtui">GitHub</a> · MIT</p>
</body></html>`;

await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "index.html"), html);
console.log(`site -> ${OUT}/index.html (v${pkg.version}, ${KEYMAP.length} keys, screenshot ${shot.startsWith("(") ? "pending" : "generated"})`);
