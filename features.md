# features.md: proposed features for podtui after v1

Status: proposal for the maintainer to approve. Nothing here is built yet.
Based on podtui v0.5.0 (commit 816170b). External facts (Omarchy, AUR, Perry, runner images) were read from the live sources listed at the end and can change.

This file is the "new PRD section" that ROADMAP Phase 9 asks for. When you approve a feature, move its requirements into `PRD.md` and its tasks into `ROADMAP.md` as new phases. Until then it is a plan only.

All rules in `AGENTS.md` apply to anything built from this file: one phase and one task at a time, failing test first, `bun run check` before "done", sandbox-only Podman, and no use of an API, flag or field that was not verified. Items marked **⚠ VERIFY** have not been verified. Items marked **Verified** were run or fetched while writing this file.

Before starting: fix BH-1, BH-2 and BH-3 from `bughunt.md`. They are release blockers (a UI freeze, a blank screen, a broken frame) and every feature below ships to users who would hit them.

## 1. What is proposed

| ID | Feature | Why | Size | Depends on |
|---|---|---|---|---|
| F1 | Release pipeline with real test gates | Today the tests that matter most (real Podman prune contract, terminal restore) never run in CI | M | none |
| F2 | AUR package `podtui-bin` | `yay -S podtui-bin` is the normal install path on Arch/Omarchy | S | F1 (stable asset names, packaging dry run) |
| F3 | Website | Explain the project and the install steps in one place | M | F2 (install methods final) |
| F4 | `podtui vitals` (shared vitals data source) | One tested producer of CPU/memory/health data for the plugin, Waybar and the TUI | M | none |
| F5 | Omarchy plugin (Quattro) with charts, plus a Waybar fallback | Vitals in the desktop bar, click to open podtui | L | F4, F2 |
| F6 | Size and performance decision | Answers "bun AOT, Perry, or leave it" with numbers | S | none |

Suggested order: F1, then F2, then F3, then F4, then F5. F6 is a decision record that needs no work now, except the small `.tar.xz` item inside F1.

## 2. What was checked while writing this

| Fact | How | Result |
|---|---|---|
| Binary size | Built the compiled binary with the repo's flags | 111,126,704 bytes. The bare Bun runtime on this machine is 107,394,952 bytes, so podtui itself adds about 3.7 MB |
| `--minify` | Built it | 110,065,840 bytes. Saves 1.06 MB (1%) |
| `--bytecode` | Built it on a temp copy of the repo | Fails to build with Bun 1.4.5 (parse errors inside `node_modules/ink` and `yoga-layout`). Not usable now |
| `strip` | Ran `strip` on the compiled binary and executed it | **Breaks it.** It prints `1.4.5` (the bare Bun runtime) instead of `podtui 0.5.0`. Packages must never strip it |
| Startup | `--version` x10, and a full start to the first socket error x5 | About 46 ms compiled, 65 ms from source. The PRD goal is under 1 s |
| Render cost | 200 containers, 200x50 frame, 200 runs | 0.44 ms per frame (model build plus render, no terminal write). A 5,000-line log window is 0.04 ms, ingest is about 1.8M lines/s |
| Idle process memory | Compiled Bun process polling a unix socket | About 24 MB resident. Treat as the floor for any Bun daemon |
| Release tarball | `tar -czf` (what `build-release.sh` does) vs `xz -9` | 51.6 MB vs 38.2 MB. xz is 26% smaller |
| JS-only bundle | `bun build --target=bun --minify` | 859 KB (274 KB gzipped), runs with `bun`, startup about 43 ms |
| Runtime libraries | `ldd`, `objdump -T` | Needs only libc, libpthread, libdl, libm. Highest glibc symbol version needed is 2.17 (checked on the Bun 1.4.5 build) |
| Arch `bun` package | archlinux.org JSON | `extra/bun` 1.4.5 exists, depends on `glibc` and `icu`, 29.7 MB download |
| Name clashes | AUR RPC, archlinux.org search, GitHub search API, Homebrew tap listing | `podtui` and `podtui-bin` are free on the AUR and in the Arch repos, **but the name is already used on GitHub by two other projects**: `mikefreno/podtui` (a podcast client, compiled binary, MIT, shipped through a Homebrew formula named `podtui`) and `maazghani/podtui` (a Rust `podman ps` viewer). Close competitors also exist: `containers/podman-tui` (Go), `BentoBox-Project/lazypodman` (9 stars). See section 4 for the naming decision |
| Podman on this machine | `command -v podman` | Not installed. Podman-dependent items below could not be run here |
| `pacman`/`makepkg` here | `command -v` | Not available. The PKGBUILD below is a draft that has not been built |
| Omarchy 4 "Quattro" | Release notes and docs | Waybar, Walker and Mako are gone. One Quickshell process (`omarchy-shell`) hosts everything as plugins |

Omarchy plugin contract (Verified from the Omarchy manual, the shell docs and the plugin development guide, see Sources):

- A plugin is a git repository with `manifest.json` at its root. Install: `omarchy plugin add <git-url> [--enable]`. It only clones, validates the manifest and flips a flag. It never runs an install hook and never uses sudo.
- Manifest keys: `schemaVersion: 1`, `id`, `name`, `version`, `kinds`, `entryPoints`. Kinds: `bar-widget`, `panel`, `overlay`, `menu`, `service`, `bar`. A bar widget also has a `barWidget` block (`displayName`, `category`, `allowMultiple`, `defaultSection`, optional `defaults` and `schema`).
- `omarchy plugin validate <dir>` and `qmllint -I "$OMARCHY_PATH/shell" <files>` check a plugin. Third-party ids cannot start with `omarchy.`, and plugin folders cannot contain symlinks.
- Plugins run unsandboxed with the user's permissions inside the shell process.
- A bar widget can also be a plain command module in `~/.config/omarchy/shell.json` (`type: "command"`, `exec`, `interval`, `tooltip`, `onClick`) whose output is plain text or Waybar-style JSON. No QML needed.
- Widgets receive theme values from the bar: `bar.foreground`, `bar.background`, `bar.urgent`, `bar.fontFamily`, `bar.position`, `bar.vertical`, `bar.barSize`. Widgets must work on all four bar edges.
- Listing on `plugins.omarchy.org` is a GitHub issue form. A maintainer approves it after automated validation of the repo.
- A published third-party plugin (`gelzinn/ai-status`) spawns its backend with a QML `Process` and reads one JSON object per line with `SplitParser`. Because the bar exists once per monitor, it keeps one shared model with a reference count so only one backend runs. This design copies that pattern.

---

## F1. Release pipeline with real test gates

### Today (Verified by reading `.github/workflows/`)

- `ci.yml` (push to `main` and `development`, and PRs): `bun run check` on x64, then `scripts/build-release.sh` on x64 and arm64 runners with a smoke test (`--help`, `--version`, missing-socket error, `.env` ignored, and a clean Debian container).
- `release.yml` (push to `stable`, or a `v*` tag): checks the tag against `package.json`, runs `bun run check`, builds and smoke-tests both architectures, writes `SHA256SUMS`, creates the GitHub release.
- Gaps:
  1. The 30 integration tests (`PODTUI_INTEGRATION=1`) never run in CI. They include the prune contract test, which is the only proof that the previews match what a real prune removes.
  2. No test starts the real binary in a terminal. Restoring the terminal on exit is still only tested by hand (UNKNOWNS #11).
  3. `install.sh` is unit tested, but nothing tests it against the artifacts a release just built.
  4. Unit tests run on x64 only.
  5. No provenance for the binaries, and nothing checks the published files after upload.
  6. No lint for the shell scripts or workflows.

### Target job graph

```text
release.yml, on push to stable (or tag)

verify ──► integration ──┐
   │                     │
   ├──► build (x64, arm64, each also runs unit tests natively)
   │         │
   │         ├──► pty-smoke        (real binary, fake Podman server, pseudo-terminal)
   │         ├──► install-e2e      (install.sh against the just-built files, clean container)
   │         └──► packaging-check  (makepkg + namcap of the PKGBUILD in an Arch container)
   │
   └─ all of the above ──► publish (attest provenance, create release)
                              │
                              ├──► post-release-verify  (download the published files, check sums and attestation)
                              ├──► aur   (environment "aur", needs manual approval)
                              └──► site  (deploy website)
```

Nothing is published unless every gate before `publish` is green.

### Tasks

**F1-T0. Fix asset names before anything else uses them.** Keep `podtui-<version>-linux-<x64|arm64>.tar.gz` and `SHA256SUMS` exactly as they are (the installer and the AUR file depend on them). Add `podtui-<version>-linux-<arch>.tar.xz` next to each. In `install.sh`, prefer `.tar.xz` when `xz` is installed and fall back to `.tar.gz`. Acceptance: `test/install-script.test.ts` covers both paths and a missing `xz`; `SHA256SUMS` lists all four files.

**F1-T1. Integration job.**
- Run `PODTUI_INTEGRATION=1 bun test` against `scripts/dev-sandbox.sh up`.
- The project targets the `/v5.0.0/libpod/` API and was verified on Podman 5.8.4. The Ubuntu 24.04 runner image preinstalls Podman 4.9, and an open runner-images issue says the preinstalled version will be downgraded. So the job must install a known Podman 5.x. Candidates: the `ubuntu-26.04` runner, or `redhat-actions/podman-install`. **⚠ VERIFY** which one gives Podman 5.x, then pin it and record the choice in `docs/DECISIONS.md`.
- The seed script pulls `docker.io/library/nginx:alpine` and `alpine:latest`. Anonymous Docker Hub pulls are rate limited on shared runners. **⚠ VERIFY** a mirror or a cached `podman save` archive.
- Never point it at a real user socket. The existing sandbox guard stays.
- Acceptance: the 30 skipped tests run and pass on CI, and the job fails if the number of skipped tests is above zero.

**F1-T2. PTY smoke test.**
- A small script (Python's `pty` module is enough, or `script -qec`) runs the built binary under a pseudo-terminal against a fake Podman server that replays `test/fixtures/` over a unix socket. The repo already has `test/helpers/unixServer.ts`.
- Assertions: the screen contains `podtui` and a container name; `q` exits with code 0; the alternate screen is entered once and left once; mouse reporting is switched off (`?1006l`); the cursor is shown; terminal attributes are the same before and after.
- Repeat for SIGTERM (expect 143), SIGHUP, SIGINT and Ctrl+C. The uncaught-exception path stays a manual test.
- This closes UNKNOWNS #11 except the crash path.

**F1-T3. Install end to end.** Serve the just-built `dist/release/*` with a throwaway static server and run `install.sh` against it using the existing hooks `PODTUI_DOWNLOAD_BASE` and `PODTUI_API_URL`. Run it inside the clean `debian:stable-slim` container used today, then `podtui --version`. Acceptance: the tampered-checksum case fails and installs nothing.

**F1-T4. Packaging check.** Runs F2's PKGBUILD in an `archlinux` container with `makepkg`, then `namcap`, then `pacman -U` and `podtui --version`. Runs on pull requests that touch `packaging/aur/**`, and as a gate in `release.yml`.

**F1-T5. Cheap lint gates.** `shellcheck` on `install.sh` and `scripts/*.sh`; `actionlint` on `.github/workflows/*.yml`. Both fast, both failing the build.

**F1-T6. Unit tests on arm64.** Run `bun test` in the arm64 build job (the runner is native, so it costs about a minute).

**F1-T7. Provenance and post-release verification.**
- In `publish`, attest the tarballs with `actions/attest-build-provenance` (Verified to exist; it signs with Sigstore. Confirm the exact permissions it needs from its README when implementing, and grant them on that job only).
- Add `post-release-verify`: download the published assets from the release, compare with `SHA256SUMS`, run `gh attestation verify`, run `--version`. This catches a corrupted upload.
- Resolve the action's commit SHA with `gh api` at implementation time. The repo pins every action to a full SHA, so do not guess one.

**F1-T8. Version consistency gate.** Fail when any of these disagree: `package.json` version, the tag, `podtui --version` of the built binary (already checked), the newest `CHANGELOG.md` entry (new file, Keep a Changelog format), and the `pkgver` in `packaging/aur/podtui-bin/PKGBUILD`.

**F1-T9. Repository settings (manual, by you).**
- Protect `stable`: require the CI checks, no force pushes.
- Create environments `release` and `aur` with a required reviewer. Secrets live only in the environment that needs them.
- Add `.github/dependabot.yml` for the `github-actions` ecosystem so pinned SHAs get update pull requests. **⚠ VERIFY** whether Dependabot's Bun support covers `bun.lock` (v2) before enabling the npm side.

**Non-goals:** benchmarking in CI, publishing to registries other than GitHub Releases and the AUR.

### Manual tests for the human (gate)
1. Push a version bump to `development`: CI runs, nothing is released.
2. Push to `stable` with a deliberately failing integration test: nothing is published.
3. Push a good release candidate (`0.6.0-rc.1`): a GitHub pre-release appears with `.tar.gz`, `.tar.xz`, `SHA256SUMS` and attestations; `gh attestation verify` passes on a download.
4. Run `install.sh` from the release on a clean machine.

---

## F2. AUR package

### Rules that apply (Verified from the Arch Wiki "AUR submission guidelines")
- Prebuilt deliverables must use the `-bin` suffix. Source builds of a fixed version use no suffix. So the first package is `podtui-bin`.
- The package must support x86_64. aarch64 can be added.
- Do not use `replaces`. Use `conflicts` and `provides`.
- Regenerate `.SRCINFO` on every change, push only to the `master` branch, and put maintainer comments at the top of the PKGBUILD.
- Add a `LICENSE` or `REUSE.toml` to the AUR repository. The wiki encourages 0BSD for the packaging.
- The wiki warns that automated updates are at the maintainer's own risk and cannot replace manual review.

### Package: `podtui-bin`
Draft (not built: `makepkg` is not available on this machine, so F1-T4 must build it):

```bash
# Maintainer: Your Name <you at example dot com>
pkgname=podtui-bin
_name=podtui
pkgver=0.5.0
pkgrel=1
pkgdesc='Keyboard- and mouse-driven terminal UI for Podman (pods, containers, logs, stats, quadlets)'
arch=('x86_64' 'aarch64')
url='https://github.com/faw7an/podtui'
license=('MIT')
depends=('glibc' 'podman')
provides=("$_name")
conflicts=("$_name")
# strip removes the app payload appended to the Bun executable: the result prints
# the Bun version instead of podtui. Verified. Do not remove this line.
options=('!strip')
install="$_name.install"
source_x86_64=("$_name-$pkgver-x86_64.tar.gz::$url/releases/download/v$pkgver/$_name-$pkgver-linux-x64.tar.gz")
source_aarch64=("$_name-$pkgver-aarch64.tar.gz::$url/releases/download/v$pkgver/$_name-$pkgver-linux-arm64.tar.gz")
sha256sums_x86_64=('REPLACED_BY_CI_FROM_SHA256SUMS')
sha256sums_aarch64=('REPLACED_BY_CI_FROM_SHA256SUMS')

package() {
  local _dir="$_name-$pkgver-linux-$([[ $CARCH == x86_64 ]] && echo x64 || echo arm64)"
  install -Dm755 "$srcdir/$_dir/podtui" "$pkgdir/usr/bin/podtui"
  install -Dm644 "$srcdir/$_dir/LICENSE" "$pkgdir/usr/share/licenses/$pkgname/LICENSE"
}
```

`podtui.install` prints, after install: `systemctl --user enable --now podman.socket`, and for Omarchy users the plugin command from F5.

Decisions:
- **Decided: `podman` is a hard dependency** (`depends`). The tool does nothing without a Podman API socket, and the `podman.socket` unit it tells users to enable ships in that package. Remote sockets still work with `--socket`; if users with remote-only setups complain, move it to `optdepends` later.
- **Recommended, awaiting approval: the AUR follows final versions only.** Publish `X.Y.Z` (including `0.x`) and skip any tag with a hyphen suffix (`-rc.1`, `-beta.2`). Key the rule on the version string, **not** on GitHub's "pre-release" flag, because `release.yml` flags every `0.*` release as a pre-release and nothing would reach the AUR until 1.0. This also avoids the hyphen-to-underscore `pkgver` mapping (`pkgver` cannot contain a hyphen). Testers of release candidates use `PODTUI_VERSION=0.6.0-rc.1 install.sh` or the tarball.
- `x86_64` baseline CPUs: Bun's default x64 target may need AVX2. **⚠ VERIFY** in the Bun docs and, if so, decide whether to also ship a `baseline` build. Mention it in the website FAQ either way.

A source package `podtui` (build with Bun) is deliberately **not** proposed now. A clean AUR build must not download dependencies during `build()`, and a Bun project needs `bun install`. It would need a vendored dependency tarball. Revisit only if Arch users ask.

### Tasks
- **F2-T1.** Create `packaging/aur/podtui-bin/` with the PKGBUILD, `podtui.install`, a `LICENSE` (0BSD), and a `README.md` for maintainers. Acceptance: F1-T4 builds it and `namcap` has no errors.
- **F2-T2. First publish by hand (you).** Create an AUR account, add a new SSH key, `git -c init.defaultBranch=master clone ssh://aur@aur.archlinux.org/podtui-bin.git`, copy the files, `makepkg --printsrcinfo > .SRCINFO`, commit, push. Check the page, then install it from a clean Arch or Omarchy VM.
- **F2-T3. Automated bump after that.** A job in `release.yml` with `environment: aur` (manual approval): fetch `SHA256SUMS` from the release, write the two hashes and `pkgver`, regenerate `.SRCINFO` in an `archlinux:base-devel` container, run `namcap`, push to the AUR with a dedicated deploy key (secret `AUR_SSH_PRIVATE_KEY`, host key pinned). Use plain `git` and `ssh` in the job, not a third-party action, because this job holds a credential. Skip the push when nothing changed. Never commit the key.
- **F2-T4. Other install methods** (table, in order of value):

| Method | Status | Action |
|---|---|---|
| AUR `podtui-bin` | new | F2-T1 to T3 |
| `install.sh` (curl, checksum verified) | exists | add xz (F1-T0) |
| Release tarball + `SHA256SUMS` + `gh attestation verify` | exists | document on the site |
| Build from source (`bun install && bun run build`) | works, needs Bun 1.4.2 | document |
| `mise use -g github:faw7an/podtui` | **Verified 2026-11-29**: Omarchy ships mise; `mise use -g github:faw7an/podtui@0.5.0` downloads `podtui-0.5.0-linux-x64.tar.gz` (F1-T0 names) → `podtui 0.5.0`. `.tar.xz` not needed | add to docs |
| Nix, Homebrew on Linux, Flatpak | not proposed | Flatpak sandboxing makes reaching the Podman socket awkward |

### Manual tests for the human (gate)
1. `yay -S podtui-bin` on a clean Arch or Omarchy install, then `podtui --version`.
2. Upgrade path: install 0.5.0, publish 0.5.1, `yay -Syu` updates it.
3. `pacman -Ql podtui-bin` shows `/usr/bin/podtui` and the license file only.

---

## F3. Website

### Goal
One fast static page that says what podtui is, shows it, and gets someone installed in under a minute.

### Design decisions
- **Stack:** plain HTML and CSS built by one small Bun script in `site/`. No framework, target under 100 KB total, no external fonts, no trackers. If docs grow later, move to Astro Starlight. Hosting: GitHub Pages (`actions/upload-pages-artifact` and `actions/deploy-pages`). A custom domain is optional and can be added later.
- **Screenshots generated by the app itself.** `renderFrame` (`src/ui/render/frame.ts`) is a pure function that returns ANSI lines and imports no Ink. The build script renders the real frame from `test/fixtures/` (and `scripts/capture-layout.tsx` already does something similar into `docs/screenshots/`) and converts the ANSI to HTML spans. Result: crisp selectable text, always in sync with the code, no stale images.
- **Theme switcher built from real Omarchy palettes.** The repo already holds five (`test/fixtures/omarchy/*.colors.toml`: catppuccin-latte, gruvbox, matte-black, tokyo-night, white). Render the hero once per palette and switch with CSS variables. It shows the Omarchy theming feature directly.
- **Single source of truth.** The version, install commands and key table come from `package.json`, `install.sh` and `KEYMAP` in `src/ui/view/help.ts` at build time, so the site cannot drift from the app.
- **Deploy:** on release (after `publish`), so the page always names the latest version. Pull requests build the site and upload it as an artifact only.

### Sections
1. Hero: name, one-line description, the generated screenshot, the install one-liner with a copy button.
2. Why: the gap versus lazydocker and `podman-tui`, stated factually with links. Add "not affiliated with `podman-tui` or the Podman project".
3. Features: pods and containers, logs with red errors, stats charts, quadlets, safe bulk cleanup with confirmations, Omarchy theme, mouse.
4. Install: tabs for Arch (AUR), script, tarball with checksum and attestation verify, from source.
5. First run: `systemctl --user enable --now podman.socket`, and what the "no socket" message means.
6. Keys: generated table.
7. Omarchy plugin (after F5): screenshots, `omarchy plugin add` command.
8. FAQ: rootless vs rootful, Docker (not supported), glibc and CPU requirements, safety model (nothing destructive runs without a confirmation naming the targets).
9. Footer: license, releases, issues.

### Quality bar
Lighthouse 95 or higher on all four scores, keyboard navigable, `prefers-reduced-motion` and `prefers-color-scheme` respected, link check (`lychee`) in CI, contrast checked in every palette.

### Tasks
- **F3-T1.** `site/` skeleton and `site/build.ts` (reads version and keymap, renders frames, writes `site/dist/`). Unit test: the build output contains the current version and every `KEYMAP` key.
- **F3-T2.** Content and styling, with the theme switcher.
- **F3-T3.** CI: build and link check on pull requests; deploy job after `publish`.
- **F3-T4.** Requirements note on the install page: Linux x86_64 or arm64, glibc (the compiled binary needs symbol version 2.17 or lower, checked on the 1.4.5 build), Podman 5 with the API socket enabled. Re-check the glibc number on the exact Bun the release uses.

### Manual tests for the human (gate)
Open the site on desktop and phone, switch all five themes, copy each install command into a clean VM, and ask someone else to install from the page alone.

---

## F4. `podtui vitals`: one data source for CPU and health

### Why
The plugin, the Waybar module and a possible TUI overview all need the same numbers. Computing them once, in tested TypeScript, avoids three divergent copies. It also reuses code that already exists (`src/api/client.ts`, `mapContainerStats`, the rate calculation in `statsView.ts`).

### Interface
```text
podtui vitals [--once] [--interval <s>] [--format json|bar] [--socket <path>]
podtui vitals --protocol        prints the protocol number (1) and exits
```
- `--format json` (default): one JSON object per line (NDJSON). Starts with `"v":1`. New fields may be added in a version; removing or changing one bumps `v`.
- `--format bar`: Waybar-style JSON for one tick (`text`, `tooltip`, `class`, `percentage`). Works as a Quattro command module and as a Waybar module.
- In stream mode, a missing socket is not a crash: emit `{"v":1,"state":"disconnected","reason":"..."}` and retry with backoff (1 s up to 30 s).
- It never prints environment variables, labels, commands or log text. Only names, states and numbers.
- Read only. No start/stop/remove through this command.

Example line (field names are from recorded fixtures; **⚠ VERIFY** the new ones against a real sandbox):
```json
{"v":1,"t":1790946425000,"state":"ok",
 "host":{"cpus":8,"cpuUser":8.33,"cpuSystem":2.53,"memTotal":16100315136,"memAvailable":9000000000,"swapTotal":32199680000,"swapFree":31444299776},
 "counts":{"running":4,"exited":2,"paused":0,"unhealthy":1,"pods":1,"images":9,"volumes":3,"networks":2},
 "totals":{"cpuPercent":37.2,"memUsed":812646400,"netRxRate":1204,"netTxRate":880},
 "containers":[{"id":"44749aa2dcbd","name":"web","state":"running","health":"healthy","cpuPercent":21.4,"memUsed":52428800,"memLimit":0,"memPercent":0.33,"netRxRate":900,"netTxRate":600,"pids":5}]}
```

Data sources already seen in fixtures: `GET /libpod/info` has `host.cpus`, `host.cpuUtilization`, `host.memTotal`, `host.memFree`, `host.memAvailable`, `host.swapTotal`, `host.swapFree`; `GET /libpod/containers/stats` has `CPU`, `AvgCPU`, `MemUsage`, `MemLimit`, `MemPerc`, `Network`, `BlockInput`, `BlockOutput`, `PIDs`, `UpTime`; the container list has `State` and `Status` (`healthy` or `unhealthy`).

Rules from the existing code that must be kept: container CPU is a percentage of **one core** (123% is normal), so the aggregate needs a second number divided by `host.cpus`; network and block counters are running totals, so rates are computed from consecutive samples (as `statsView.rate` does), and a counter that went backwards is not a rate.

### Open questions (add to `docs/UNKNOWNS.md`, resolve in the sandbox before coding)
1. Is `host.cpuUtilization` an instantaneous value or an average since boot? If it is an average, compute host CPU from `/proc/stat` deltas instead.
2. Does `GET /libpod/containers/stats?stream=true` without a `containers` parameter return all running containers in one stream? If not, use one stream per container or poll the non-streaming form.
3. **Socket activation cost.** `podman.socket` starts `podman system service` on demand and it exits when idle. A poller keeps it alive and awake. Measure the CPU and memory of that service with the poller at 2 s, 5 s and 15 s intervals, and decide the default (proposed: 3 s with the panel open, 15 s otherwise, and back off further when nothing is running). This cannot be measured on the current machine because Podman is not installed.
4. How many API calls per tick are needed for the counts (list calls) and can they run on every 5th tick?

### Tasks
- **F4-T1.** Resolve the four questions above with a sandbox script, record the real responses as fixtures, log answers in `UNKNOWNS.md`.
- **F4-T2.** `src/engine/vitals.ts`: pure `buildSnapshot(inputs)` and `rates(prev, next)`, unit tested with fixtures (idle, busy, counter reset, no containers, exited-only, unhealthy).
- **F4-T3.** `src/cli.ts` and entry point: the `vitals` subcommand, `--once`, `--interval`, `--format`, `--protocol`. Tests for argument parsing and for the disconnected/backoff behaviour with a fake server.
- **F4-T4.** `--format bar`: text such as ` 4 ▂▃▅` with classes `ok`, `warn`, `critical`, `disconnected`. Meaning must not rely on colour alone (state word or glyph in the text).
- **F4-T5.** Golden contract file `test/fixtures/vitals-v1.jsonl`, the same file copied into the plugin repo (F5) so both sides test the same lines.
- **F4-T7 (optional). `podtui --select <container-name>`** so the plugin's panel can open the TUI with that container selected. Needs a task in the CLI parser and App start state, with tests.
- **F4-T6 (stretch). TUI overview and braille charts.** A Vitals overview in the TUI (host gauges, per-container bars) and a braille chart renderer (2x4 dots per cell gives four times the vertical resolution of the current box-drawing chart, so lines look smooth). Pure function `brailleChart(values, width, height)`, fall back to the existing chart when braille is not available. Only after F5 ships.

### Manual tests for the human (gate)
Run `podtui vitals --interval 2` against the sandbox with the seeded containers and the busy-loop container: numbers match `podman stats`; stopping the sandbox emits `disconnected` and recovers when it returns; memory of the process stays flat over 30 minutes.

---

## F5. Omarchy plugin

### Targets
Omarchy 4 (Quattro, Quickshell) is the main target. Omarchy 3 and anyone on Waybar get the same data through the `--format bar` output (Tier 0). Because Quattro also accepts command modules, Tier 0 works on both, with no QML.

| Tier | What | Needs | Where it works |
|---|---|---|---|
| 0 | Command module: `podtui vitals --once --format bar` | F4 only | Quattro (`shell.json` command module) and Waybar (custom module) |
| 1 | QML plugin: bar widget with live graph and a details panel | F4, F2 | Quattro |
| 2 (later) | Headless `service` that raises a notification when a container turns unhealthy | **⚠ VERIFY** the notification interface for third-party plugins | Quattro |

Tier 0 example for Quattro (shape verified from the bar docs):
```json
{ "id": "podtui", "type": "command", "exec": "podtui vitals --once --format bar",
  "interval": 5, "tooltip": "podtui", "onClick": "omarchy-launch-or-focus-tui podtui" }
```

### Repository and install
- A **separate repository** `podtui-omarchy` (id `io.github.faw7an.podtui`). `omarchy plugin add` clones the whole repo into the user's config folder, and the marketplace expects `manifest.json` at the repo root. Keeping the plugin apart avoids shipping test fixtures and the TUI sources into every user's config directory, and it gives the plugin its own version and listing.
- The plugin cannot install the binary (the installer never runs hooks or sudo). So the install is two commands, shown together in the README, on the website and in the AUR `.install` message:
  ```bash
  yay -S podtui-bin
  omarchy plugin add https://github.com/faw7an/podtui-omarchy.git --enable
  ```
- At startup the plugin runs `podtui vitals --protocol`. If `podtui` is missing it shows a clear "install podtui" state. If the protocol number is too old or too new it shows "update podtui" or "update the plugin".

### Manifest (draft, shape verified against the published example)
```json
{
  "schemaVersion": 1,
  "id": "io.github.faw7an.podtui",
  "name": "podtui Vitals",
  "version": "0.1.0",
  "author": "faw7an",
  "license": "MIT",
  "description": "Podman CPU, memory and container health in the Omarchy bar, with a details panel.",
  "kinds": ["bar-widget"],
  "entryPoints": { "barWidget": "BarWidget.qml" },
  "barWidget": {
    "displayName": "podtui Vitals",
    "category": "System",
    "allowMultiple": false,
    "defaultSection": "right"
  }
}
```
Settings (`barWidget.defaults` and `schema`): show sparkline, show CPU, show memory, warn and critical thresholds. **⚠ VERIFY** which `schema` field types exist (only `string` appears in the docs seen) before designing the settings.

### Files
```text
manifest.json
BarWidget.qml     bar item: icon, running count, tiny graph; owns the panel via a Loader
Panel.qml         the details panel
Model.qml         singleton (qmldir): one `podtui vitals` process for all monitors, reference counted
Model.js          pure logic (history ring, thresholds, formatting), unit tested with bun
components/       AreaChart.qml, Sparkline.qml, Gauge.qml, ContainerRow.qml
test/             Model.js tests and the shared vitals-v1.jsonl contract fixture
README.md, LICENSE, preview.png
```

### Bar widget
- Content: a container glyph, the running count, and a small CPU sparkline. On a vertical bar (28 px wide) it falls back to icon plus count only.
- States, each with a glyph and a word in the tooltip (never colour alone): ok, degraded (any unhealthy container, or CPU above the warn threshold), critical (above critical), disconnected (socket gone), not installed.
- Interactions, following the first-party convention: left click toggles the panel; right click opens podtui in a floating terminal with `omarchy-launch-or-focus-tui podtui` (the command named in the bar docs; third-party plugins start processes with a QML `Process`, as the published plugin does); middle click cycles the shown metric (CPU, memory, network); scroll cycles the highlighted container.
- Read only. Starting, stopping and removing stay in the TUI, where the confirmation dialogs live (AGENTS.md safety rules).

### Panel (the "beautiful graphics" part)
Layout, top to bottom:
1. Status row: running / total, unhealthy count, pods, engine version, rootless or rootful.
2. Two gauges: host CPU and host memory, with swap as a thin third bar. Animated needle or arc using `Behavior on` for smooth changes.
3. Charts, 60 samples each: aggregate container CPU (area chart with a gradient fill), memory, and network in/out as two lines. Axis labels show the current value and the peak, like the TUI stats tab.
4. Top containers by CPU: name, health glyph, an inline bar for CPU and memory, rates. Up and Down select, Enter opens podtui on that container (needs a small `podtui --select <name>` option, **⚠ propose** it as F4-T7 if wanted).
5. Footer: `Refresh`, `Open podtui`, last update time.

Rendering approach:
- Use `QtQuick.Shapes` (`Shape`, `ShapePath`, `PathPolyline` or cubic segments, `LinearGradient` fill) for charts. They are drawn by the GPU and scale to any bar edge and font scale. Avoid per-frame `Canvas` redraws. **⚠ VERIFY** in the plugin spike that `QtQuick.Shapes` imports inside the shell on a real Quattro install.
- Colours come only from what the bar exposes: `bar.foreground`, `bar.background`, `bar.urgent`. Derive the rest (fill gradient, warn colour) with `Qt.alpha` and blends of those values, so every Omarchy theme works without hard-coded colours. This is the same rule as FR-9 in the PRD.
- Animate only while the panel is open. History keeps filling while closed, but nothing is redrawn.
- Respect the shell's font scale and spacing helpers (`Style.space()`), as the official clock example does.

### Security notes for the README (the marketplace asks for them)
The plugin runs unsandboxed. Declare: it starts one process (`podtui vitals`) with a fixed argument list (no shell strings), reads only that process's JSON, opens no network connections, writes no files, and the data it handles never contains environment variables, labels or commands.

### Tasks
- **F5-T1.** Spike on a real Quattro install: a minimal bar widget that spawns `podtui vitals` with a `Process` and a `SplitParser`, shows the running count, and renders one `Shapes` chart. Answers the open QML questions (Shapes import, `schema` types, stdin support for changing the interval later). Time-box: one day. Stop and report if it does not work.
- **F5-T2.** Repository skeleton, manifest, `omarchy plugin validate` and `qmllint` passing.
- **F5-T3.** `Model.qml` singleton with reference count (one process for all monitors), reconnect with backoff, protocol check, states.
- **F5-T4.** `Model.js` pure logic with `bun test`, using the shared `vitals-v1.jsonl` fixture.
- **F5-T5.** Bar widget and all four bar edges.
- **F5-T6.** Panel: gauges, charts, container list, keyboard (Esc closes, Tab switches panel) and mouse.
- **F5-T7.** Tier 0 documentation and examples for Quattro and Waybar.
- **F5-T8.** Plugin CI: `omarchy plugin validate` and `qmllint` against a pinned Omarchy tag in an Arch container, plus the `bun test` logic tests. Manual theme check below.
- **F5-T9.** Submit to `plugins.omarchy.org` (GitHub issue form) once the manual tests pass.

### Manual tests for the human (gate)
1. Fresh Quattro VM: the two install commands work; the widget appears.
2. Check on at least three Omarchy themes (one light): text and graphs readable, no hard-coded colours.
3. Bar on top, bottom, left, right; two monitors (one backend process only: `pgrep -c -f "podtui vitals"`).
4. Stop and start `podman.socket`: widget shows disconnected and recovers.
5. Disable, enable, remove the plugin; `omarchy-restart-shell`; no leftover process.
6. Leave it running for 30 minutes: memory flat, and `podman.service` behaviour matches the measurement from F4-T1.

---

## F6. Size and performance decision

### Short answer
Leave it as it is. Performance is already far better than needed, and the size comes from the Bun runtime, not from podtui. No option below is worth doing now except shipping an `.tar.xz` (in F1-T0).

### What "bun AOT" means
Bun has no ahead-of-time compiler to machine code. `bun build --compile` copies the Bun runtime (with the JavaScriptCore engine) into the executable and appends your bundled code. So a compiled app can never be much smaller than the runtime (107 MB here).

### Numbers (Verified, section 2)
- Binary 111 MB of which the app is about 3.7 MB. Startup 46 ms. A full frame with 200 containers renders in 0.44 ms. Log ingest is about 1.8M lines/s. The PRD target (start in under 1 s) is met by a factor of twenty.
- The Phase 8 performance pass (P8-T5) is still worth running, but the render and log paths measure well under a millisecond, so the remaining risk is the terminal write and the Podman calls, not the code.

### Options
| Option | Result here | Verdict |
|---|---|---|
| `--minify` | saves 1.06 MB (1%), worse stack traces | skip |
| `--bytecode` | does not build on Bun 1.4.5 with Ink and yoga | skip. Startup is already fast, and bytecode does not shrink the file |
| `strip`, and makepkg's default stripping | **breaks the binary** | never. Use `options=('!strip')` |
| UPX or similar packers | not tested | do not use. Likely to clash with the appended payload, and packers cause antivirus false positives |
| `.tar.xz` release asset | 38.2 MB vs 51.6 MB (-26% download) | **do** (F1-T0) |
| JS bundle for users who already have Bun | 0.86 MB, runs under `bun`, 43 ms | possible later as an extra release asset or an AUR variant that depends on `bun` (29.7 MB package). Not now: two variants double the support surface |
| Perry (native TypeScript compiler, SWC and LLVM) | not installed or run here | see below |

### Perry in more detail
What it is (from its documentation and repository): an ahead-of-time compiler from TypeScript or JavaScript to native executables, a hello world of about 34 KB, no JavaScript engine, about 95% Node compatibility claimed, and its own terminal UI library `perry/tui` with Ink-shaped hooks. The speed numbers on its page are the project's own.

Why it does not fit now:
1. **It does not run Ink.** podtui uses real Ink and React. Perry offers its own TUI API. Ink and React are imported in 10 files, 1,305 of 11,224 lines (12%), mainly `src/ui/App.tsx`. That layer would be rewritten.
2. **Bun-only APIs.** Counts from `grep` on `src/`: `Bun.stringWidth` 10 uses, `Bun.spawn` 4, `Bun.file` 1, `Bun.TOML` 1, `fetch(..., { unix })` 9 sites for the Podman socket. Each needs a Perry-compatible replacement.
3. **Unverified:** whether Perry supports `Intl.Segmenter` (used by `src/util/fit.ts` for every drawn line), HTTP over a unix socket, and TOML parsing. Its docs list neither Intl nor unix-socket fetch among supported features.
4. Speed gains do not matter here: the hot paths are already sub-millisecond. The only real gain would be size and memory.

What would justify it: a binary under about 15 MB and a resident size under about 15 MB (today 111 MB and about 24 MB or more).

**Proposal:** a time-boxed spike (two days) only after v1.0, on a branch, with these go/no-go checks: (a) the pure layers (`src/api`, `src/engine`, `src/ui/layout`, `src/ui/render`, `src/ui/view`, `src/util`) compile unchanged and their unit tests pass; (b) HTTP over the Podman unix socket works; (c) `Intl.Segmenter` works or has a drop-in replacement; (d) the binary and memory targets above are met; (e) startup is no slower than today. If any check fails, stop and record why in `DECISIONS.md`. Bun stays the primary build in every case. Do not let the spike block v1.

### If size ever matters more
Ranked by effort: ship xz (done in F1-T0), offer the Bun-bundle variant, then evaluate Perry. Rewriting in Go or Rust would be the other route to a small binary, and is out of scope.

---

## 3. Order of work and gates

| Step | Work | Gate before the next step |
|---|---|---|
| 0 | BH-1 to BH-3 from `bughunt.md` | tests pass, you confirm |
| 0b | Rename | **SKIPPED — name deferred to before publishing (section 4); `podtui` unchanged** |
| 1 | F1-T0 to F1-T8 | manual tests of F1 |
| 2 | F1-T9 (settings, by you), then F2 | `yay -S podtui-bin` works on a clean machine |
| 3 | F3 | someone installs from the site alone |
| 4 | F4 | numbers match `podman stats`, UNKNOWNS answered · **F4-T1 order resolved by maintainer: prototype first, then F4-T1 hard gate before shipping** |
| 5 | F5 | manual tests of F5, marketplace submission |
| 6 | F4-T6 braille/TUI overview, F6 Perry spike | optional, after v1.0 |

## 4. Decisions

| # | Question | Status |
|---|---|---|
| 1 | Plugin in a separate repository | **Decided: yes** |
| 2 | `podman` a hard dependency of the AUR package | **Decided: yes** |
| 3 | AUR follows pre-releases | Recommended: final versions only (see F2). Awaiting approval |
| 4 | Project name, settled before anything is published | **Open; nothing renamed.** Current name `podtui`. **`sealtui` placeholder (not approved)**; evidence below; separate rename step not started |
| 5 | GitHub owner for ids and URLs | Assumed `faw7an` (from `install.sh` and the README badge). Confirm |
| 6 | Custom domain, or `faw7an.github.io/<name>` for now | Open. Start with the free GitHub Pages address |

### Name (decision 4)

**`sealtui` placeholder (not approved).** Nothing is renamed; current name remains `podtui`. The placeholder is recorded for evaluation only; no AUR/package/bin/env/plugin changes are made. See also `feature-gaps.md`.

Why not keep `podtui`: another published project already uses it, with the same shape as ours (a compiled TUI binary that has its own Homebrew formula named `podtui`). Search results, the AUR name `podtui-bin`, a `podtui` command on someone's PATH, and any future listing would collide. The plugin id and the AUR package are not published yet and the repo has 0 stars, so renaming now is as cheap as it will ever be.

Rename cost, measured: 650 mentions in 109 files (45 in `src/`, 256 in tests, 267 in docs). Most is mechanical. Three parts need care and a test first:
- The sandbox paths `/tmp/podtui-dev` and `/tmp/podtui-test` (about 120 mentions) are part of the destructive-test guard in `AGENTS.md`, `engine.isSandboxSocket` and `test/helpers/sandboxGuard.ts`. Change the guard, the script and the tests together and keep the "prefix match only" rule. A mismatch fails closed (tests refuse to run), which is safe but must be fixed before any integration run.
- The user-facing environment variables `PODTUI_SOCKET`, `PODTUI_POLL_MS`, `PODTUI_COLOR`, `PODTUI_VERSION`, `PODTUI_INSTALL_DIR`. Accept the old names as aliases for one release.
- The binary name, the release asset names, `install.sh`, and the AUR package name. Do the rename before F2, F3 and F5 so they never ship the old name.

Candidates, all checked against the AUR, the Arch repos, GitHub exact repo names, and domains (RDAP):

| Name | AUR | Arch repos | GitHub repos with exactly that name | Domains | Notes |
|---|---|---|---|---|---|
| `podtui` (current) | free | free | 3 (two are other `podtui` projects, one is ours) | `.com` taken, `.dev` and `.sh` free | collides, see above |
| **`sealtui`** (placeholder; not approved) | free | free | 1 (an abandoned 2024 Python UI library, 1 star, unrelated) | `.dev` and `.sh` free | Podman's logo features seals, so the name hints at Podman without using its name. Says "TUI", so it is findable; nothing renamed |
| `haulout` | free | free | 7, all 0 stars and unrelated (a seal ecology study, a userscript, an app) | `.sh` free, `.dev` taken | Distinctive. Seals "haul out" of the water to rest and look around. Says nothing about TUI or containers, so the description must carry that |
| `skerry` | **taken** (an SSH client) | free | many | not checked | rejected |
| `lazypod` and `lazypodman` | free / free | free | `lazypodman` exists (9 stars, a Podman TUI) | not checked | rejected: a direct competitor with that name |
| `podmantui` | free | free | 0 | not checked | rejected: too close to `podman-tui`, and it puts "Podman" in a product name, which invites confusion with the project |
| `berth`, `bosun`, `stevedore`, `wharf`, `quay`, `pinniped`, `rookery` | each has an AUR package or a well-known GitHub project | | | | rejected: crowded or taken |

**Placeholder (not approved): `sealtui`, binary `sealtui`.** Current name remains `podtui`; nothing renamed. If you want something shorter to type every day, `haulout` is the cleanest unclaimed alternative, but a name that says what the tool is helps people find it. You can also ship a short alias (`seal`) later as a symlink in the package, without changing the project name.

Trademark note: "Podman" is another project's name. Keep it out of the project name, keep "not affiliated with Podman" on the site, and keep "podman tui" in the description and repository topics so search still finds it.

If you approve `sealtui` (or another name), the work order is: a rename task (new phase, one task for the guard and sandbox paths, one for env aliases, one for the binary and docs) before F1-T0. Until then, `sealtui` is only a placeholder and `podtui` is unchanged.

## 5. Out of scope
Docker adapter, Windows and macOS builds, Flatpak, a source AUR package, actions from the bar (start/stop/remove), publishing to package registries other than GitHub Releases and the AUR.

## Sources
- Omarchy manual, Shell Plugins: https://omarchy.org/manual/shell-plugins/
- Omarchy plugin development guide: https://plugins.omarchy.org/develop.html and publishing: https://plugins.omarchy.org/publish.html
- Omarchy shell reference: https://github.com/omacom/omarchy/blob/quattro/docs/omarchy-shell.md
- Omarchy bar README (command and QML modules, theme values): https://github.com/omacom/omarchy/blob/quattro/shell/plugins/bar/README.md
- Omarchy 4.0 release notes: https://github.com/omacom/omarchy/releases/tag/v4.0.0
- Published third-party plugin used as a pattern (manifest, `Process`, shared model): https://github.com/gelzinn/ai-status
- Arch Wiki, AUR submission guidelines: https://wiki.archlinux.org/title/AUR_submission_guidelines
- Arch package search (bun): https://archlinux.org/packages/search/json/?name=bun
- AUR RPC search (podtui): https://aur.archlinux.org/rpc/v5/search/podtui
- Perry documentation: https://docs.perryts.com/ , limitations: https://docs.perryts.com/language/limitations.html , repository: https://github.com/PerryTS/perry
- GitHub artifact attestations: https://docs.github.com/actions/security-guides/using-artifact-attestations-to-establish-provenance-for-builds
- Ubuntu runner Podman versions: https://github.com/actions/runner-images/issues/14642
- Content from these sources was paraphrased for compliance with licensing restrictions.
