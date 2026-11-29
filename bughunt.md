# Bug hunt: podtui v0.5.0 (commit 816170b)

Review of `src/`, `scripts/`, `install.sh` and the CI workflows. Eight bugs found. Six were reproduced by running code. Two (BH-5, BH-6) were found by reading the code only, and each has a verification step.

Baseline before any change: `bunx tsc --noEmit`, `bun run lint` and `bun test` all pass (991 pass, 30 skipped integration tests, 0 fail). The existing tests do not cover any of the bugs below.

## Rules for whoever fixes these (from AGENTS.md)

1. Fix **one bug at a time**, in the order of the table. Do not batch, do not refactor anything not named here.
2. For each bug: write the failing test first, watch it fail, then fix, then run `bun run check`. Paste the summary line.
3. Never weaken or delete an existing test. If an existing test breaks because it encoded the buggy behavior, stop and explain why before changing it.
4. Never touch the real Podman. None of these fixes needs a socket. BH-5 has an optional manual check that uses the sandbox only (`scripts/dev-sandbox.sh up`).
5. Commit per bug, message format `fix/BH-N: short description`.
6. Do not tick boxes in `ROADMAP.md`. If a choice is non-obvious, add a dated line to `docs/DECISIONS.md`.
7. Project style: TypeScript `strict`, no `any` without a comment, no `@ts-ignore`, `src/api` and `src/engine` never import React or Ink.

## Summary

| ID | Severity | Bug | How found |
|---|---|---|---|
| BH-1 | High | Log demuxer loops forever on a frame length with the high bit set. The UI freezes | Reproduced (hang) |
| BH-2 | High | Hiding Containers (press `2`) leaves **zero panels** when the other panels are empty | Reproduced |
| BH-3 | Medium | `\n`, `\r`, BEL, BS in Config/Env/Top/label values break the fixed-height frame | Reproduced (35 rows become 37) |
| BH-4 | Medium | Config/Env tab shows the **previous container's** data after changing selection, and its State rows go stale | Reproduced |
| BH-5 | Medium | Logs tab stops following after the container restarts or is started | Code reading |
| BH-6 | Low | A panel whose first fetch fails is treated as "loaded" and auto-hides | Code reading |
| BH-7 | Low | `--socket --all` takes `--all` as the socket path | Reproduced |
| BH-8 | Low | `formatBytes(999_999)` prints `1000.0KB` | Reproduced |

---

## BH-1 (High): demux infinite loop, UI freezes

**Where:** `src/api/demux.ts`, `readRawFrame` (line 55, the `length` computation at line 62), used by `MultiplexedLogDecoder.decode` (line 125).

**Symptom:** If a frame header's length field has its top bit set (bytes 4 to 7 start with 0x80 or higher), `decode()` never returns. The loop is synchronous, so the whole TUI freezes and Ctrl+C is never read. A log source that is not actually multiplexed (raw text with bytes of 0x80 or more at offsets 4 to 7) triggers it.

**Cause:** `(b4 << 24) | ...` is a signed 32-bit result in JavaScript. For `FF FF FF F8` it is `-8`, so `bytesConsumed = 8 + (-8) = 0` and `offset += 0` never advances.

**Repro (hangs, exit code 124 from `timeout`):**
```bash
cat > /tmp/bh1.ts <<'EOF'
import { MultiplexedLogDecoder } from "/workshop/src/api/demux.ts";
const d = new MultiplexedLogDecoder();
d.append(new Uint8Array([1,0,0,0,0xFF,0xFF,0xFF,0xF8, 65,66,67,68]));
console.log("returned", d.decode().length);
EOF
timeout 8 bun /tmp/bh1.ts; echo "exit=$?"
```
A related effect: a huge positive declared length (for example `7F FF FF FF`) makes the decoder wait for about 2 GB and buffer everything meanwhile.

**Fix steps:**
1. In `src/api/demux.ts` add a constant near the top: `const MAX_FRAME_BYTES = 16 * 1024 * 1024;`
2. In `readRawFrame`, make the length unsigned, then reject absurd values before computing `frameEnd`:
   ```ts
   const length = ((b4 << 24) | (b5 << 16) | (b6 << 8) | b7) >>> 0;
   if (length > MAX_FRAME_BYTES) {
     throw new Error(`Corrupt log stream: frame length ${length} is larger than ${MAX_FRAME_BYTES} bytes`);
   }
   ```
   Put this right after the `offset + 8 > buffer.length` check and before `frameStart`/`frameEnd`.
3. Do not catch the error in `demux.ts`. `containerLogs` in `src/engine/podman.ts` already lets it propagate, and `startLineSession` in `src/ui/view/logSession.ts` turns it into the `error` status ("Logs unavailable: …"). Check that path by reading, no change needed.
4. Add tests to `test/demux.test.ts`:
   - `MultiplexedLogDecoder`: appending the repro bytes makes `decode()` throw an error matching `/Corrupt log stream/`.
   - `decodeMultiplexedFrame` with the same bytes throws the same error.
   - A normal frame of length 5 still decodes (regression guard).
   - Run this file with `timeout 20 bun test test/demux.test.ts`. A synchronous infinite loop cannot be stopped by Bun's own test timeout, so the shell `timeout` is the failure signal before the fix.

**Done when:** the repro prints an error instead of hanging, the new tests pass, `bun run check` passes.

---

## BH-2 (High): a UI with no panels at all

**Where:** `src/ui/layout/layoutReducer.ts`: `toggle` (line 149, `MIN_VISIBLE` check at line 152), `visibleOrder` (line 123), `shownPanels` (line 128), `setAutoHidden` (line 256). The auto-hide itself is computed in `src/ui/App.tsx` (`emptyPanels`, line 252).

**Symptom:** On a machine that only has containers, Pods, Images, Volumes, Networks and Quadlets are all auto-hidden. With focus on Containers, pressing `2` toggles Containers off. The `MIN_VISIBLE` check counts the user's `visible` set (5 entries), not what is actually drawn, so it allows the hide. Result: nothing drawn, focus on a hidden panel. FR-3 ("at least one panel must remain visible") is violated. The same happens later if the only shown panel becomes empty (for example the last image is removed while Containers is hidden).

**Repro:**
```bash
cat > /tmp/bh2.ts <<'EOF'
import { initialState, reducer, shownPanels } from "/workshop/src/ui/layout/layoutReducer.ts";
import { computeLayout } from "/workshop/src/ui/layout/computeLayout.ts";
let s = initialState();
s = reducer(s, { type: "setAutoHidden", ids: ["pods","images","volumes","networks","quadlets"] });
s = reducer(s, { type: "activate", id: "containers" }); // user presses 2 while focused on Containers
console.log("shown:", [...shownPanels(s)], "focus:", s.focus);
const l = computeLayout({ cols: 120, rows: 35, visible: shownPanels(s), focused: s.focus, zoom: s.zoom, detailFullscreen: s.detailFullscreen });
console.log("panels drawn:", l.panels.length);
EOF
bun /tmp/bh2.ts   # prints: shown: []  focus: containers  panels drawn: 0
```

**Fix steps:** two layers, both small.
1. In `visibleOrder` add a fallback so something is always shown. The reducer and the layout both go through it:
   ```ts
   export function visibleOrder(state: LayoutState): PanelId[] {
     const shown = PANEL_IDS.filter((id) => state.visible.has(id) && !state.autoHidden.has(id));
     // Never draw nothing: if every visible panel is empty, show them anyway.
     return shown.length > 0 ? shown : PANEL_IDS.filter((id) => state.visible.has(id));
   }
   ```
2. In the `toggle` case, when hiding (the `next.delete(action.id)` branch), refuse if no remaining panel would be drawn:
   ```ts
   next.delete(action.id);
   if (![...next].some((id) => !state.autoHidden.has(id))) return state;
   ```
   This keeps the user's click a no-op instead of blanking the screen.
3. Tests (new file `test/lastPanel.test.ts`, same style as `test/autoHide.test.ts`):
   - After `setAutoHidden` of all panels except containers, `activate containers` (focused) leaves `visible` unchanged and `shownPanels(state)` still contains `containers`.
   - With `visible = {images}` and `setAutoHidden ["images"]`, `shownPanels` is `{images}` (fallback), and `computeLayout` yields one panel.
   - Hiding a panel while a non-empty one remains still works (regression guard).
4. If an existing test in `test/autoHide.test.ts` or `test/layout.test.ts` fails, read it first. Only adjust it if it asserted the empty-screen behavior, and say so in the commit message.

**Done when:** the repro prints `shown: [ "containers" ]`, new tests pass, `bun run check` passes.

---

## BH-3 (Medium): control characters in detail values break the frame

**Where:** `src/ui/render/detailLines.ts`, `renderDetail` (line 240; the lines are mapped at line 286 onward). Sources of the raw values: `src/ui/view/detail.ts` (`Cmd`, `Entrypoint`, Env values, mounts), `src/ui/view/resourceDetail.ts` (`labels()`, image/pod/volume/network rows), `src/ui/view/topView.ts` (process COMMAND). Footer and dialog text have the same exposure: `src/ui/render/chrome.ts` `buildFooter` and `src/ui/render/confirmDialog.ts` `dialogBody`.

**Symptom:** Log lines are sanitized (`sanitizeLogText`), but Config, Env, Top and label values are not. `fit()` treats `\n` and `\r` as zero width, so they survive into the frame:
- A `\n` in a value (very common: a compose `command: sh -c |` script gives a multi-line `Cmd`, and some env vars hold multi-line text) makes one frame line two physical rows. The frame becomes taller than the terminal (35 rows expected, 37 produced). Ink does not clip, so the header scrolls off and the layout corrupts.
- `\r` and BS move the cursor inside the row and overwrite the border or earlier cells. BEL rings the terminal bell.

Checked and **not** a problem: Ink 7.1.1 already strips cursor/clear CSI sequences and OSC sequences (title, clipboard) from `<Text>`. Verified with a real Ink render to a fake TTY. Only bare control characters get through (`\r`, `\b`, BEL, NUL, DEL passed through unchanged in that test).

**Repro (shows the extra physical rows):**
```bash
cat > /tmp/bh3.ts <<'EOF'
import { buildFrameModel, EMPTY_DATA } from "/workshop/src/ui/view/build.ts";
import { computeLayout } from "/workshop/src/ui/layout/computeLayout.ts";
import { renderFrame } from "/workshop/src/ui/render/frame.ts";
import { initialState, shownPanels } from "/workshop/src/ui/layout/layoutReducer.ts";
import { defaultTheme } from "/workshop/src/theme/theme.ts";
const raw = JSON.parse(await Bun.file("/workshop/test/fixtures/container-inspect.json").text());
const insp = Array.isArray(raw) ? raw[0] : raw;
const list = JSON.parse(await Bun.file("/workshop/test/fixtures/containers-list.json").text());
const c = { ...list[0], Id: insp.Id };
insp.Config.Cmd = ["sh", "-c", "echo a\necho b\necho c"];
const s = initialState();
const model = buildFrameModel({ data: { ...EMPTY_DATA, containers: [c] }, selected: { ...s.selected, containers: insp.Id }, focus: "containers", now: Date.now(), clock: "", activeTab: "config", inspect: insp, detailPanel: "containers" });
const layout = computeLayout({ cols: 120, rows: 35, visible: shownPanels(s), focused: "containers", zoom: null, detailFullscreen: false });
const lines = renderFrame(layout, model, { theme: defaultTheme, color: false });
console.log("expected rows:", layout.rows, "physical rows:", lines.join("\n").split("\n").length);
EOF
bun /tmp/bh3.ts   # expected rows: 35 physical rows: 37
```

**Fix steps:**
1. In `src/util/logText.ts` add and export a helper next to `sanitizeLogText`:
   ```ts
   /** One-line, control-free text for any value that comes from a container or the API. */
   export function sanitizeCell(raw: string): string {
     return sanitizeLogText(raw.replace(/\r?\n/g, "\\n"));
   }
   ```
   (It shows a newline as the two characters `\n`, then reuses the existing control-character stripping and tab expansion.)
2. In `renderDetail` (`src/ui/render/detailLines.ts`), sanitize every raw line **before** painting. Change the table header and the body so each `line` goes through `sanitizeCell` first. Concretely: compute `const header = detail.table ? sanitizeCell(detail.lines[0] ?? "") : undefined;` and `const body = (header !== undefined ? detail.lines.slice(1) : detail.lines).map(sanitizeCell);`. Do this before `paintContent`/`paintEnvRow`/`paintIniRow` so the painted escape codes (added afterwards by the renderer) are not stripped. Do not apply it to the `stats` or `log` branches, they already have their own handling.
3. Safety net for text that is not in detail lines: in `buildFooter` (`src/ui/render/chrome.ts`) wrap the notice/error text with `sanitizeCell(...)` where `error` is built. In `dialogBody` (`src/ui/render/confirmDialog.ts`) split each content line on `/\r?\n/` first, then `wrapText(sanitizeLogText(part), ...)`, so a multi-line Podman error becomes several dialog rows instead of breaking the box. (Podman error text is raw in `serverMessage` in `src/api/client.ts`.)
4. Tests (new file `test/controlChars.test.ts`):
   - `sanitizeCell("a\nb")` is `a\nb` as literal backslash-n; `sanitizeCell("x\ry\u0007z")` is `xyz`.
   - Use the repro setup above as a test: for Config with a multi-line `Cmd`, and for Env with `MOTD=line1\nline2` (pass `revealSecrets: true`, `activeTab: "env"`), assert `lines.length === layout.rows` and that no returned line contains `\n` or `\r`.
   - A Top table whose COMMAND contains `\n` (build with `topTable({ Titles: ["PID","COMMAND"], Processes: [["1", "a\nb"]] } as never)` then pass `lines` with `table: true` to `renderDetail`) produces no `\n` in any row.
   - `buildFooter` with a notice text containing `\n` returns a string without `\n`.

**Done when:** the repro prints `physical rows: 35`, tests pass, `bun run check` passes, and the existing snapshot tests (`test/__snapshots__`) are unchanged.

---

## BH-4 (Medium): stale container inspect shown for the wrong container

**Where:** `src/ui/App.tsx` (the inspect effect, lines 463 to 480; `setInspect(null)` only when nothing is selected or on a failed fetch) and `src/ui/view/build.ts` (`const inspect = args.inspect ?? null;` at line 302, the title override at line 355).

**Symptom:**
- (a) After moving the selection from container A to container B, `inspect` still holds A until B's request returns. During that time the Config and Env tabs show A's data, and the detail title is built from A's `Name` combined with B's list state. On a slow or busy daemon this lasts up to the 10 s request timeout.
- (b) Inspect is fetched once per selection and never refreshed. After a restart, stop or start, the Config tab body (`Status`, `Running`, `ExitCode`, `StartedAt` rows) keeps the old values while the title (which comes from the list) shows the new state.

**Repro (a):**
```bash
cat > /tmp/bh4.ts <<'EOF'
import { buildFrameModel, EMPTY_DATA } from "/workshop/src/ui/view/build.ts";
import { initialState } from "/workshop/src/ui/layout/layoutReducer.ts";
const raw = JSON.parse(await Bun.file("/workshop/test/fixtures/container-inspect.json").text());
const insp = Array.isArray(raw) ? raw[0] : raw;
const list = JSON.parse(await Bun.file("/workshop/test/fixtures/containers-list.json").text());
const A = { ...list[0], Id: insp.Id, Names: ["alpha"], State: "running" };
const B = { ...list[0], Id: "b".repeat(64), Names: ["beta"], State: "exited" };
const s = initialState();
const m = buildFrameModel({ data: { ...EMPTY_DATA, containers: [A, B] }, selected: { ...s.selected, containers: B.Id }, focus: "containers", now: Date.now(), clock: "", activeTab: "config", inspect: insp, detailPanel: "containers" });
console.log("selected beta, title says:", m.detail.title, "| Id row:", m.detail.lines.find((l) => l.startsWith("Id")));
EOF
bun /tmp/bh4.ts   # title "web · exited" and Id 44749aa2dcbd, but beta (bbbbbbbbbbbb) is selected
```

**Fix steps:**
1. In `src/ui/view/build.ts` replace line 302 so an inspect for a different container is ignored:
   ```ts
   const inspect = args.inspect && item && args.inspect.Id === item.id ? args.inspect : null;
   ```
   Check that `item` is declared above this line (it is, `const item = panel?.items[panel.selected];`). For non-container panels the App already passes `null`, so nothing changes there.
2. In `src/ui/App.tsx`, make the inspect effect refresh with the list: add `lastRefresh` to the dependency array of the effect at line 463 (the same way the resource effect that ends at line 531 already does). Keep `setInspect(null)` in the `catch` (a removed container should clear). Add a comment saying the Config State rows would otherwise go stale after an action.
3. Tests:
   - In `test/detail.test.ts` (or a new `test/staleInspect.test.ts`): `buildFrameModel` with an `inspect` whose `Id` differs from the selected item must produce the list-cells fallback (no `Id` row from the other container, title taken from the list row), and with a matching `Id` must still render the Config sections.
   - If existing tests pass an inspect fixture for a list item with a different `Id`, change the **test data** so the ids match (the fixtures `containers-list.json` and `container-inspect.json` use the same id format). Do not change the production check.
4. Optional App-level test following the pattern in `test/actions-app.test.tsx`: change selection with `j`, delay the fake `inspectContainer`, and assert the old name is never shown.

**Done when:** the repro title shows `beta`, new tests pass, `bun run check` passes.

---

## BH-5 (Medium): Logs tab does not follow a restarted or started container

**Found by reading, not yet run live.** Verify it in step 1 before fixing.

**Where:** `src/ui/App.tsx` lines 348 to 365 (`logContainerId`, `streamKey`, `lineSource`) and `src/ui/hooks/useLogStream.ts` (the effect depends only on `[key, source, capacity]`).

**Symptom:** The log stream is keyed by container id only. Podman closes a `follow=true` log stream when the container exits, and the session ends with status `ended` (`src/ui/view/logSession.ts` line 90). When the container is then started or restarted (key `r` or `s`, or from the CLI), the id does not change, so no new stream opens. The tab keeps saying "stream ended" and shows no new output until the user selects another container and comes back.

**Verify (sandbox only):**
1. `scripts/dev-sandbox.sh up`, then `bun run dev`.
2. Select `chatty` in Containers, open the Logs tab, press `r`. Expected before the fix: the new run's lines never appear, the hint stays `stream ended`.
3. `scripts/dev-sandbox.sh down` when done.

**Fix steps:**
1. In `src/api/types.ts` the list item already has `StartedAt: number` (line 32, unix seconds), and `Restarts`. Use `StartedAt` as part of the stream key, so every new run opens a new stream.
2. In `src/ui/App.tsx`, `selectedContainer` is defined at line 371, after `logContainerId` (line 348) and `streamKey` (line 356). Move the `selectedContainer` definition above the `logContainerId` block (it only depends on `focusId`, `data` and `selectedItemId`), then build the key from both:
   ```ts
   const logRunKey = logContainerId ? `${logContainerId}@${selectedContainer?.StartedAt ?? 0}` : null;
   const streamKey = logRunKey ?? (journalUnit ? `journal:${journalUnit}` : null);
   ```
   `containerLogSource(engine, socketPath, logContainerId)` keeps using the plain id. Nothing else reads `streamKey` as a container id (it is only compared to `null` and used as an effect dependency); confirm with a search before editing.
3. A key change gives a fresh `LogBuffer` and reconnects with `tail=1000`, and the existing effect at the "A new container or leaving the tab" comment resets the view to follow. That is the wanted behavior.
4. Tests: add a pure helper if you prefer (`logStreamKey(id, startedAt)` in `src/ui/view/logSession.ts`) and unit test it. Also add an App-level test (pattern from `test/actions-app.test.tsx` or `test/log-stream.test.ts`) with a fake engine where the list's `StartedAt` changes between two refreshes: assert `containerLogs` is called twice and the first call's `AbortSignal` is aborted.
5. Poll interval is 5 s, but `perform()` bumps `refreshKey`, so an action started from podtui shows the new stream almost at once.

**Done when:** the second run's lines appear without reselecting, the old stream is aborted (assert in the test), `bun run check` passes.

---

## BH-6 (Low): a failed first fetch hides the panel

**Found by reading.** **Where:** `src/ui/App.tsx` line 189 (`setLoaded`) and `src/ui/view/refresh.ts` (`createVisibleFetcher`, `errors.push` at line 117).

**Symptom:** `loaded` gets every visible panel after each refresh, even those whose fetch threw. A panel that has never loaded successfully has empty data, so it is auto-hidden as "empty" (for example Pods when `/pods/json` returns an error). The user sees the panel vanish and only a footer error.

**Fix steps:**
1. In `src/ui/view/refresh.ts` add `failedPanels?: PanelId[]` to `RefreshOutcome`. In the `catch` inside `createVisibleFetcher`, push `panel` onto a local `failed` array, and return it (`{ data, error, failedPanels }`). Leave `fetchQuadlets` as is (it reports through `quadletNote`, never throws).
2. In `src/ui/App.tsx`, where `const { data, error } = await fetchVisible(...)` is destructured, also take `failedPanels`, and add to `loaded` only the visible panels not in `failedPanels`.
3. Tests in `test/refresh.test.ts`: a fake engine whose `listPods` rejects makes `fetchVisible` return `failedPanels: ["pods"]` and still return the other panels' data. In `test/autoHide-app.test.tsx` style: with `listPods` rejecting, the Pods panel is not auto-hidden.

**Done when:** tests pass, `bun run check` passes.

---

## BH-7 (Low): `--socket --all` swallows the next flag

**Where:** `src/cli.ts`, `--socket` branch (line 73).

**Symptom:** `podtui --socket --all` sets the socket path to the string `--all` and then fails with "No Podman at --all". The same happens for any flag placed after `--socket` without a value. The error message does not say the value was missing.

**Repro:** `bun -e 'import {parseArgs} from "/workshop/src/cli.ts"; console.log(JSON.stringify(parseArgs(["--socket","--all"])))'` returns `ok:true` with `socket:"--all"`.

**Fix steps:**
1. In the `--socket` branch, treat a following token that starts with `-` as missing:
   ```ts
   if (value === undefined || value === "" || value.startsWith("-")) {
     return { ok: false, error: "--socket needs a path (got nothing after it)" };
   }
   ```
2. Tests in `test/cli.test.ts`: `["--socket", "--all"]` is `ok:false`; `["--socket", "/run/x.sock", "--all"]` still parses; `["--socket=/run/x.sock"]` still parses.

---

## BH-8 (Low): `formatBytes` prints `1000.0KB` instead of `1.0MB`

**Where:** `src/util/format.ts`, `formatBytes` (line 2).

**Symptom:** The unit is chosen from `log10` before rounding. `formatBytes(999_999)` returns `1000.0KB` and `formatBytes(999_950_000)` returns `1000.0MB`. This shows in image sizes, prune results and Stats.

**Fix steps:**
1. After computing `value`, if `i > 0` and `value.toFixed(1)` equals `"1000.0"` and `i < units.length - 1`, move up one unit: `i += 1` and recompute `value = bytes / 1000 ** i`. (Make `i` a `let`.) Keep the byte case (`i === 0`) as it is.
2. Tests in `test/format.test.ts`: `formatBytes(999_999)` is `1.0MB`; `formatBytes(999_949)` is `999.9KB`; `formatBytes(999)` is `999B`; `formatBytes(1000)` is `1.0KB`; existing expectations still pass.

---

## Not bugs (checked, no action)

- Escape-sequence injection: Ink strips CSI (cursor, clear) and OSC from `<Text>` before writing. Only bare control characters pass, which BH-3 covers.
- `install.sh`, `build-release.sh`, `release.yml`, `ci.yml`, `dev-sandbox.sh`: no defects found. The version string is validated before it enters a URL, the checksum is verified before install, the new binary is test-run before replacing the old one, and the release job only publishes when the version tag is new.

## Observations for the maintainer (no fix requested, decide first)

1. **Quadlet empty-state text is now unreachable.** P6-T6 added explanations (`QUADLETS_EMPTY`, "no quadlet API", "systemd did not answer"), but the later auto-hide change (commit 615ec6e) hides the Quadlets panel whenever it has no items, so those notes are never shown. Decide whether a non-empty `quadletNote` should keep the panel visible.
2. **Bulk "stop all" and "remove all" run every request at once** (`eachTarget` in `src/ui/bulk/commands.ts`, line 98, uses `Promise.allSettled` over all targets). With 200 containers this may cause spurious client timeouts. Relates to roadmap P8-T5; measure before changing.
3. **`streamEvents` in `src/engine/podman.ts` (line 581) is unused and unverified.** It sends filters as repeated query parameters, while the Podman events endpoint expects a JSON `filters` value. AGENTS.md section 0 says verify against the sandbox (`scripts/api-get.ts <path> --duration 2000`) before using it. This is roadmap P2-T6, still unchecked; the app only polls.
4. **Confirm dialogs can cut off text on very short terminals.** `renderConfirmDialog` and `renderBulk` replace overflow with "… N more lines", which could hide the target list or the "type delete" prompt (FR-6 wants exact targets named). Not reachable at 80x24 with the 10-name preview cap; reachable below about 16 rows.
5. **One stale frame when switching containers on the Logs tab.** `useLineStream` swaps its buffer inside an effect, so the first render after a key change still shows the previous container's lines for one frame. Cosmetic.
6. **Log search highlight can shift for text where `toLowerCase()` changes the string length** (for example `İ`). `matchRanges` in `src/ui/view/logSearch.ts` indexes the lower-cased copy. Cosmetic and rare.
7. **`/tmp/podtui-dev` is a predictable path in a shared directory.** `scripts/dev-sandbox.sh` does not check the directory owner, so on a multi-user machine another user could pre-create it. Development-only.
8. **`install.sh` is not wrapped in a function.** When piped to `sh`, a truncated download runs a partial script. Current lines are safe to truncate, but wrapping the body in `main() { ...; }; main "$@"` is the usual hardening.
9. **Documentation drift to report (AGENTS.md section 6, do not silently fix):**
   - `docs/UNKNOWNS.md` has two rows numbered 17 (phase 2 and phase 6) and row 8 (Omarchy theme location) is still `open`, although Phase 7 loaded real theme files.
   - `ROADMAP.md` P8-T1 is unchecked, but `--help`, `--version` and `--socket` exist (`src/cli.ts`). Only `--debug` is missing.
   - `resources/*.md` differ from the root docs. They look like the original seed copies; no action unless they are meant to stay in sync.
   - The machine has Bun 1.4.5 while `package.json` pins 1.4.2. `scripts/check.sh` warns about it; the checks passed anyway.
