# podtui — feature gaps to gain an edge / level ground with market replacements

Status: **proposal/backlog, nothing built.** Current project name in repo/PRD: **`podtui`** (PRD calls it a *working name*).
**`sealtui`: added only as an unapproved placeholder candidate name. NOT applied; no rename done; user has NOT approved it.**
Keep `podtui` until you pick. Repo output: `feature-gaps.md`; `features.md` has a placeholder link/status for `sealtui`.

Competitor facts below were verified in-session from live GitHub/README/search (2026); feature lists are competitors' own claims, not my audit; not exhaustive; Podman/Docker not runnable here. Repo rules (AGENTS.md): one phase+task at a time, failing-test-first, `bun run check`, sandbox-only Podman, no unverified API/flag/field (mark ⚠ VERIFY), pure tested code, no new dep unchecked, no `any`, streams cancellable/cleaned up, destructive=confirm naming targets + never-force + sandbox guard. Per PRD, a feature must be moved into PRD.md/ROADMAP.md as a new phase before coding. **`features.md` (F1–F6) already exists** — don't duplicate; this list captures *additional* gaps + what's already scheduled.

Legend: **✅ have** · **🗓 scheduled** (ROADMAP P8/Phase 9 or `features.md` F#, or `bughunt.md` BH#) · **⬜ missing-not-scheduled** · **❓ maybe** · **🚫 rejected/not-for-us**.

---

## 0. Fix first (not features, but gates)

- 🗓 **BH-1 (High)** log-demuxer infinite loop on high-bit frame length → UI freeze. `bughunt.md` BH-1; `features.md` step 0. Failing-test-first.
- 🗓 **BH-2 (High)** hiding Containers can leave **zero panels**. BH-2. Enforce "≥1 visible panel".
- 🗓 **BH-3 (Medium)** bare control chars (`\n \r BEL BS`) in Config/Env/Top/labels break fixed-height frame. BH-3. Sanitize.
- ⬜ **Other bughunt items** in `bughunt.md` (e.g. `formatBytes` unit chosen before rounding → `1000.0KB`/`1000.0MB`; see file). Triage; not named release blockers but shouldn't ship.
- Rule: **fix BH-1..3 before any rename/publish** (`features.md` step 0 → 0b).

---

## A. Release pipeline, packaging, distribution (mostly scheduled)

- ✅ **F1 already partly real:** `.github/workflows/ci.yml` (check + build-release x64/arm64 + smoke, `.env` ignored), `release.yml` (stable/tag, version match, `SHA256SUMS`, pre-release, attest path scaffold per `features.md`), `scripts/build-release.sh`, `install.sh` (checksum-verified, test-run, `~/.local/bin`, `PODTUI_VERSION`,`PODTUI_DOWNLOAD_BASE`,`PODTUI_API_URL`,`PODTUI_INSTALL_DIR`, musl/glibc checks, **tested** `test/install-script.test.ts`), MIT, P8-T7 CI, P8-T8 scaffold. AGENTS documents release flow. **Not yet verify-complete.**
- 🗓 **F1 (features.md F1-T0..T9, new phase):** F1-T0 `.tar.xz` + keep `podtui-<ver>-linux-{x64,arm64}.tar.gz`+`SHA256SUMS`, `install.sh` prefer xz fallback; integration `PODTUI_INTEGRATION=1` in CI (30 skipped today; install known Podman 5.x; image mirror/cache; sandbox; pin it); **PTY smoke** real binary + fake Podman over unix socket, alt-screen once, mouse off `?1006l`, cursor, terminal attrs restored, `q`→0, SIGTERM→143/SIGHUP/SIGINT/Ctrl+C, **closes UNKNOWNS #11**; **install-e2e** `install.sh` vs built artifacts clean container + tampered-checksum fails; **packaging-check** `makepkg`+`namcap` Arch container + `pacman -U` + `--version`; **cheap lint** `shellcheck`+`actionlint`; **arm64 native unit tests**; **provenance** `actions/attest-build-provenance` + `post-release-verify` `gh attestation verify`; **version-consistency gate** (package.json, tag, binary `--version`, CHANGELOG, AUR `pkgver`); **AUR job** env `aur` manual approval `AUR_SSH_PRIVATE_KEY` host-key pinned `.SRCINFO`, `namcap`, skip-unchanged; repo settings (F1-T9, by human); CHANGELOG.md.
- 🗓 **P8-T8/P8-T9:** packaging `podtui-bin`, checksums, README/CONTRIBUTING/COC/SECURITY/templates, GIF/screenshots. **P8-T10 name check + rename.** 
- 🗓 **F2 AUR `podtui-bin`→`sealtui-bin` if renamed:** prebuilt `-bin`, x86_64+aarch64, `!strip`, `provides`/`conflicts` no `replaces`, `depends=('glibc' 'podman')` (**decided hard podman dep**; remote `--socket` still works; revisit optdepends), `options=('!strip')`, `.SRCINFO`, `.install` (`systemctl --user enable --now podman.socket`, plugin hint), 0BSD packaging LICENSE, MIT app; **final-versions-only `X.Y.Z` incl 0.x, skip hyphen `-rc/-beta`, key on version string NOT GitHub prerelease flag, AUR needs `pkgver` no hyphen; RCs via install.sh `PODTUI_VERSION=…`/tarball; manual-approval job**. Hand-publish then auto-bump. `podtui-bin`/`podtui` AUR free; if renamed check `sealtui-bin`. (no `makepkg` here; unbuilt draft.) 
- 🗓 **F3 website (separate from app):** static HTML/CSS one Bun script `site/`, <100KB no fonts/trackers; **screenshots generated from real `renderFrame`+fixtures→HTML**, **Omarchy palette switcher** (5 themes); single source version/keys/install from package.json/install.sh/KEYMAP; GitHub Pages deploy after publish; sections hero/why(not affiliated, vs lazydocker+podman-tui, no k8s)/features/install/first-run podman.socket/keys/Omarchy/FAQ/glibc+CPU baseline+Podman5/Linux x86_64+arm64/not musl/not affiliated; lychee link check, Lighthouse≥95, a11y, reduced-motion. **⚠ VERIFY Bun x64 baseline vs AVX2** (Podman-tui independent); **glibc number recheck**; **x86_64-only vs aarch64**; **Podman version floor**; **no `pacman -F`**. 
- ⬜ **GitHub owner `faw7an`** confirm; custom domain vs free `*.github.io`. 
- 🗓 **P8-T1 CLI:** `--help`,`--version`,`--socket`,`--debug` (log file; no stack traces unless `--debug`). **PRD says `--debug` pending; `--version/-v`,`--help/-h`,`--socket` done.** 
- 🗓 **P8-T3 first-run socket guide** full-screen exact `systemctl --user enable --now podman.socket` + retry; FR-1 already detailed rejected-candidates + enable command; first-run UX not finished.
- ⬜ **CLI `vitals` subcommand** (see I; `features.md` F4). 
- ⬜ **macOS `podman machine` socket discovery + darwin binary** (Phase 9; **⚠ VERIFY**; mine currently Linux-only x86_64/arm64 glibc; musl not supported; "not affiliated"). **Windows** not planned (podman-tui has it; not a gap for stated Omarchy/Linux target unless wanted). 
- ⬜ **CI arm64 + integration + PTY** (in F1). 
- ⬜ **Config file** (see C/D; P8-T4). 

---

## B. Naming (placeholder `sealtui`, NOT approved)

- Current: **`podtui`.** PRD "working name." 
- **Placeholder candidate `sealtui`** (user asked to "add it as a placeholder"; **not approved**; nothing renamed): coined `seal`+`TUI`; **not an acronym, stands for nothing official**; seal = Podman seal mascot ("Podman Selkie"; verified Podman seal mascot); `seal`≠`Selkie`; avoids claiming "Podman" in name; but **doesn't say Podman/container**; conceptual space owned by official `podman-tui`. 
- Verified-at-suggestion `sealtui`: AUR `sealtui` free; Arch repos free; `sealtui.dev`+`.sh` RDAP-404; GitHub one exact `Suspicious-Seal/sealtui` (abandoned 2024 Python UI lib, 1★, unrelated). **Re-verify at registrar + `pacman -F` + GitHub org + current date before locking.** 
- **Why `podtui` may be better:** says what it is; but verified `podtui` NOT free on GitHub (`mikefreno/podtui` podcast client+Homebrew, `maazghani/podtui` Rust podman viewer, `faw7an/podtui` you), `podtui.com` taken (`.dev/.sh` free; `podtui-bin` AUR free), **proximity to official `podman-tui`**, homebrew `podtui`. AUR itself free. 
- **Rejected recorded:** `skerry`(AUR SSH), `lazypod`,`lazypodman`(+`BentoBox`,`ClaraVnk`,`guillheu`,`lil5` lazypodman forks; quadlets in ClaraVnk), `podmantui`, `berth`(**rluders/berth** + T-Crypt + berthd-bin + domains), `bosun`,`stevedore`,`wharf`,`quay`,`pinniped`,`rookery`, `podium`,`bilge`,`dockside`,`dry`,`oxker`,`dockly`,`ctop`,`dive`,`dockmate`,`selkie`,`skerry`,`cetus`(not rejected recorded but weak), `podmantui`. (`berth` name itself is a same-space container TUI.) 
- **Other verified-available-but-weaker:** `haulout`, `quadtui`, `harbour-seal`, `cetus`, `sealtui`. 
- **Trademark:** Podman name/logo/seal/"Selkie" are trademarks; no confusion; no affiliation; don't use Podman seal artwork; keep `podman` in description/topics for discoverability; `PODTUI_*`→`SEALTUI_*` alias one release; `io.github.<owner>.podtui`→`.sealtui`, `podtui-omarchy`→`sealtui-omarchy`, `podtui-bin`→`sealtui-bin`, asset `podtui-…`→`sealtui-…`, `/tmp/podtui-*`→`/tmp/sealtui-*`, `~/.config/podtui`→`sealtui`, **`AGENTS.md` sandbox guard + `engine.isSandboxSocket` + `test/helpers/sandboxGuard.ts` + `scripts/dev-sandbox.sh` atomic test-first "prefix match only" fails closed**, `install.sh`, `PODTUI_VERSION/DOWNLOAD_BASE/API_URL/INSTALL_DIR/…`, docs, PRD, README, F5. 
- 🗓 **P8-T10 + `features.md` step 0b rename** before F1-T0/F2/F3/F5. **Not approved; keep `podtui`.** 
- **Mascot itself not proposed;** no artwork. 

---

## C. Safety & destructive-action robustness (mine already strong; these extend it)

- ✅ Have: FR-6/FR-7 + AGENTS: confirm **names exactly what removed (count+names)**, default Cancel; no force-remove images/volumes/networks; bulk `x` preview; verified prune contract vs real Podman (and `dryRun` hazard fixed/noted in `features.md`/AUDIT); no Docker; sandbox-only dev + destructive-test guard `/tmp/podtui-*`; terminal restore FR-10 all exits incl crashes; `--no-mouse`; no crash stacks unless `--debug`; streams cancellable/cleaned; readable errors FR-8. 
- ⬜ **Multi-select for bulk delete** (Phase 9; dry/lazypodman; currently per-item + "all/prune" presets only). 
- ⬜ **Richer confirmation detail** (what counts as "exactly", image in-use/anonymous-volume cascades, pod infra member removal, quadlet unit vs container file, generated unit, journal unaffected, `--all` volumes anonymous note; keep no-force). 
- ⬜ **Explicit `--dry-run` user-facing for prune/remove?** (have verified dry-run preview; expose safe preview; careful **dryRun can be destructive on real Podman** finding — see features/AUDIT; **⚠ VERIFY** before exposing). 
- ⬜ **Undo/restore?** out of scope; nothing safe to promise. 
- ⬜ **Audit log of destructive actions?** not in AGENTS (don't tamper logs); app-level optional; **⚠**. 
- ✅ Have stronger than competitors; keep. 

---

## D. Podman-native feature completeness — **level ground** with podman-tui/lazypodman/etc (honest; not all worth)

Current: pods+containers+images+volumes+networks+quadlets; Logs/Stats/Env/Config/Top; per-resource tabs; pod member + infra; image history/users; volume users; network subnets+members; container start/stop/restart/kill/remove; pod-level; image/volume/network remove (no force); bulk prune; safe previews; masked secrets-in-env; no secrets panel; no kube export; no system screen; no sort; no command palette; no custom keymap; no compose; remote SSH out-of-scope; no create/run/build/pull. 

- **vs official `containers/podman-tui` (Go Apache-2.0 ~1.3k★):**
  - ⬜ **Secrets panel** (it has F8; you don't; you only mask secret-looking Env values until `v`). Podman secrets API; **⚠ VERIFY** endpoints/fields; safe (don't print secret values; podman-tui shows secrets metadata? verify; don't copy leaking). 
  - ⬜ **System screen** (F2; podman machine info, version, sockets, rootless/rootful, storage, disk usage; you have parts inside quadlets/config; no dedicated). 
  - ⬜ **SSH remote podman machine** (official + verified podman-tui; **Phase 9 remote machines**; **you currently only remote *socket* `--socket`, no SSH; mine never auto-Docker**; out-of-scope v1; not a "podman-tui doesn't have" — it does). 
  - ⬜ **Sort menu / sortable columns** (podman-tui `s`; you have `/` filter but no sort; lazydocker/dry/oxker/DockMate/berth sort). 
  - ⬜ **Richer per-resource command menu** (podman-tui `m`, ~20 actions incl checkpoint/commit; you have fewer; adding any must keep safe confirm + verified API; **⚠ VERIFY**; many competitor actions you intentionally don't support). 
  - ✅ **Windows/macOS** podman-tui has; you don't (Linux-only; mac Phase 9 ⚠; not claiming edge). 
  - **You add what it lacks:** quadlets, Omarchy theme, safe-confirm guarantee, TypeScript/Bun, no-secret-printing, no-Docker, podman-only. 
- **vs `lazypodman` (`BentoBox` simple; `ClaraVnk` hard-fork native+Docker fallback+kube+quadlets; others):**
  - **ClaraVnk also pods+quadlets**; it has **kube export `podman generate kube`** ⬜, **Docker fallback** 🚫 (you Podman-only; not edge), **compose-ish?** not in its README snippet (don't claim), **CGO-free Go** (n/a). 
  - **BentoBox `podman-compose`** ⬜ vs your no-compose. 
  - `kube export` from pod (k8s YAML) to match; safe. 
- **vs `DockMate` (Docker+Podman Go ~340★):** 
  - ⬜ **Compose projects** (it does; you don't), **exec shell** (podman-tui `x`; lazydocker; you don't expose `podman exec` in-app currently; Phase not scheduled; **⚠**; read-only safe alternative), **runtime switch Docker/Podman** 🚫 (you Podman-only), **`dockmate update`** (n/a; your AUR/installer update path F2), **custom keybindings** ⬜, **column visibility** ⬜, **built-in update** ⬜, **mouse** ✅ you have, **keyboard-only mode** ✅ `--no-mouse`. 
- **vs `berth` (Docker+Podman Go k9s-like):** 
  - ⬜ **compose grouping**, **system usage view**, **prune shortcuts** (you have prune; berth "basic cleanup"), `k9s`-style; **name taken**; not claiming edge. 
- **vs `lazydocker` (Docker Go; Podman via Docker-compat socket not native; mouse+keyboard; ANSI graphs; exec; compose):** 
  - muscle-memory keys (lazydocker-like target PRD; your keys similar but not guaranteed identical), **custom commands** (lazydocker; you have none; not scheduled; safe shell-out? **⚠** + violates no-shell? careful + safe), **custom graphs** (you have stats sparkline; not arbitrary metric graphs; F4 vitals numeric; F6 optional braille), **compose**, **Podman-native + pods+quadlets + safe + Omarchy + no-Docker** = your angle. 
- **vs `dry`/`oxker`/`ctop`/`dockly`/`dive`/etc Docker:** mostly **not same target**; `dry`/`oxker`/`ctop` features (Swarm, SSH Docker, `pprof`, `docker-compose`, `exec`, `save logs`, image-layer `dive`, `layerx`, `lazyjournal`, etc.) are Docker-first; **level ground only if you choose**; **you're already differentiated Podman-only**. 
- **`Podman Desktop`/`Pods`/`Seabird`/`Davit` GUI** not TUI; not competitors for terminal; no need. 
- **k9s-style k8s** not in scope. 

**Honest summary:** mine already **beats** podman-tui on quadlets+Omarchy+safe+no-Docker+TS/Bun; **trails** on secrets/system/SSH/sort/menu-breadth/Windows/mac/compose. "Same thing" competitors exist; aim "safer+Omarchy+podman-native," not "nobody does this."

---

## E. Podman-specific extras to add (mostly ⬜; verify; safe)

- ⬜ **Secrets** panel + create/inspect/remove? (**match podman-tui F8; never print secret value**; safe; **⚠ VERIFY** libpod secrets endpoints; removing secrets confirm + no-force analog; don't leak; honest). 
- ⬜ **System / machine** screen (rootless/rootful, podman version, socket, storage, disk, `podman info`, events tail; **no secrets**; verify `/libpod/info` fields from fixtures; my FR-1 socket already). 
- ⬜ **Kube export** `podman generate kube` for pod/container (read-only; verified podman-tui/lazypodman; **⚠ VERIFY** podman API or CLI; currently no podman CLI use in-app? PRD says API; quadlet `.kube` exists; no generation). 
- ⬜ **Podman machine / remote** (Phase 9; SSH; **⚠ VERIFY**; not Docker; v1 out-of-scope; note currently remote *socket* works). 
- ⬜ **Pause/unpause**, **checkpoint/restore**, **commit**, **kill** (kill have), **rename**, **update**, **healthcheck**, **exec** shell (not scheduled; **⚠**; safe; official podman-tui has checkpoint/commit; PRD out-of-scope only lists creation/build/compose; no claim currently; not part of "no Docker" issue), **image prune variants**, **volume prune anonymous note**, **network prune**, **podman system prune** safe variant (already prune; no `--all` system reset ever; AGENTS forbids in repo dev; app safe previews). 
- ⬜ **`systemd` quadlet enhancements:** quadlet **create/remove**? (currently start/stop/restart/reload + view; PRD quadlet removal manual test; removing quadlet file + reload safe-confirm; currently `.container/.pod/.volume/.network/.kube`, `systemctl --user`, journal; **no create/edit** (editing out-of-scope; no form); safe. 
- ⬜ **Events view** (`podman events` tail; FR-2 uses event stream; no dedicated panel; safe read-only; verified event backend in sandbox; no secrets). 
- 🚫 **No `podman system reset`, no `podman system prune --all`, no force-remove, no unsafe `rm -rf`** (AGENTS; app safe model + repo). 

---

## F. UI/UX improvements (level ground; some scheduled)

- 🗓 **P8-T2 help overlay** generated from single KEYMAP source tested; currently `?`, footer, already large responsive 2-col; not fully generated. 
- 🗓 **P8-T6 accessibility/readability:** never color-alone (state words); contrast; light+dark; no-color env? (`NO_COLOR` UNKNOWN #14 not fully verified); UNKNOWN #15 zero-size; not complete. 
- ⬜ **Sort** (podman-tui `s`, dry F1, oxker keys, DockMate; not in PRD). 
- ⬜ **Command palette** (`:` dry; not in PRD). 
- ⬜ **Custom keybindings** (oxker/dry/DockMate; P8-T4 config has no keymap yet; not scheduled). 
- ⬜ **Command menu `m` breadth** (podman-tui; safe subset). 
- ⬜ **Multi-select** (Phase 9). 
- ⬜ **Compose grouping** (Phase 9; not currently). 
- ✅ **Mouse** SGR, hit-test, `--no-mouse`, cleanup; P7. 
- ✅ **Omarchy theme** live `T`, 5 palettes, FR-9 no hard-coded, 256, light/dark; P7. 
- 🗓 **P8-T4 config file** `~/.config/podtui/config.toml|json` (refresh, log buffer, log-level rules, default tab; **format ⚠ DECISIONS**; + keymap if added; rename path if sealtui). 
- ⬜ **Export logs to file** (Phase 9; oxker; safe; not scheduled; no unsafe writes). 
- ⬜ **Save layout/filters** (dry has S; not currently). 
- ⬜ **Registry search/pull + run-container form + image build + compose editing** (PRD out-of-scope v1/Phase 9; **not currently edge**; would be level-ground with lazydocker/DockMate/dry/official; keep safe confirms + no silent network?). 
- ⬜ **`docui`-style create/configure** explicitly rejected for you (out-of-scope; not needed). 
- ✅ **Responsive** 40×10, no flicker stable selection, focus independent size, detail always, restore; mostly done + bugs BH. 
- 🗓 **P8-T3 first-run.** 

---

## G. Logs & stats quality (mostly have; extend)

- ✅ **Logs:** live follow, pause/resume, scrollback 5k cap configurable eventually, `/` search, `n/N`, errors-only `e`, timestamps `t`, wrap `w`, errors red warnings yellow unit-tested, ANSI safe strip/preserve (decided; record), **demuxed safe (BH-1)**, control-char sanitized (BH-3), reconnect disconnected, secrets not in vitals. 
- ⬜ **Export logs** (Phase 9), **follow toggle saved**, **download**, **copy**, **regex search** (currently literal case-insensitive; lazydocker has search; dry regex; not scheduled), **log level filters configurable** (P8-T4 log-level rules), **scrollback size configurable** (P8-T4). 
- ✅ **Stats:** CPU one-core semantics + host division, sparkline, mem, net, block, PIDs, live 2s Top; counter reset; no flicker; **flood 1000/s 5k cap PRD**. 
- 🗓 **P8-T5 performance pass** (200 containers + log flood; **F6 says leave size/perf; still run P8-T5**; render already 0.44ms measured; remaining risk terminal write + Podman calls; idle CPU podman.socket socket activation not measured here **⚠**). 
- 🗓 **F4 `podtui vitals`** shared numeric NDJSON for Omarchy plugin/Waybar (not same as TUI; read-only; no secrets; backoff; `v:1`; `--protocol`; bar; **⚠ VERIFY** fields/four questions; measure socket activation; no new dep). 
- 🗓 **F6 optional stretch** braille chart + TUI vitals overview after F5; not now. 

---

## H. Quadlets (strong; extend carefully)

- ✅ Sixth panel; `.container .pod .volume .network .kube` + others listed PRD; systemd `--user` state; generated unit; journal; start/stop/restart; reload; shows systemd-managed. 
- ✅ You match `podman-tui` *lack* of quadlets + match ClaraVnk lazypodman quadlets. 
- ⬜ **Quadlet create/edit/remove?** not creation/editing; safe removal with confirm + reload + journal unaffected; **⚠**; not scheduled. 
- ⬜ **Kube `.kube` semantics** detail; `podman generate kube` interplay; not deep. 
- ⬜ **Quadlet + podman-tui F3 pod container drill-down** already pod members. 
- Keep safe; no unsafe systemd. 

---

## I. Omarchy / post-v1 (scheduled in `features.md`, not built)

- 🗓 **F4 `podtui vitals`** (rename path if approved) separate read-only producer; no env/labels/commands/log secrets; `podtui vitals [--once] [--interval] [--format json|bar] [--socket] [--protocol]`; NDJSON v1; disconnected+backoff; rates from consecutive samples; CPU one-core + `host.cpus`; **⚠ VERIFY** `host.cpuUtilization`, `containers/stats?stream=true`, socket activation cost, calls/tick; **measure podman.socket**; no Podman here. 
- 🗓 **F5 separate Omarchy plugin repo** (`podtui-omarchy`; **user decision 1 separate repo yes**; id `io.github.<owner>.podtui`; rename together; not shipping fixtures/sources; `manifest.json`; bar-widget; Tier 0 command module `podtui vitals…`, Tier 1 QML, Tier 2 notification **⚠**; reference counted shared model; `omarchy plugin validate`,`qmllint`; no install hook/sudo; no sandbox; unsandboxed declare no network/no files/no secrets; fixed args no shell; `omarchy-launch-or-focus-tui`; `podtui vitals --protocol` gate; two-command install incl `yay -S podtui-bin`; marketplace submission; `podtui --select` optional F4-T7 **⚠**; F4-T6 optional; **not building F5 now**). 
- ✅ **Omarchy theming** current P7; F3 site uses palettes. 
- 🗓 **P8-T4 config** + Omarchy. 
- **Not a market-edge claim vs podman-tui** (it has no Omarchy but terminal theme); your wedge. 
- **PRD Phase 9 Omarchy plugin** + `features.md` F5. 

---

## J. Performance & size (honest: NOT edge needed; `features.md` F6 says leave as-is)

- 🗓 **F6 Leave it as it is.** Performance already >> needed; size from **Bun runtime**, not podtui. `bun build --compile` = copy Bun+JSC + appended JS; **no machine-code AOT**. Verified ~**111 MB** binary, app ~3.7MB, bare Bun ~107MB, **startup ~46ms compiled/~65ms source** (<1s by 20×), **frame 200×200x50 0.44ms**, log 0.04ms, ingest ~1.8M lines/s, **idle ~24MB RSS**, `tar.gz`51.6/`xz`38.2MB, **glibc ≤2.17** (recheck), libc/libpthread/libdl/libm only. 
- 🗓 **F1-T0 `.tar.xz`.** 
- 🚫 **`--minify`** (1%+worse traces; skip). 
- 🚫 **`--bytecode`** (fails Bun 1.4.5 Ink+yoga; no size gain). 
- 🚫 **`strip`/`makepkg` strip** (**breaks** Bun binary; `!strip`; never). 
- 🚫 **UPX** (untested; payload clash; AV; don't). 
- ❓ **JS-only Bun bundle** 0.86MB/43ms optional later extra asset/AUR `bun` variant; not now. 
- ❓ **Perry** native TS AOT **not** used; would rewrite Ink/React; replace Bun APIs; **unverified**; **time-boxed 2-day spike only after v1.0** go/no-go (pure layers compile+tests, unix-socket HTTP, `Intl.Segmenter`, TOML, targets, startup); **Bun stays primary; not blocking v1**. 
- 🚫 **Go/Rust rewrite** out of scope. 
- 🗓 **P8-T5** still run. 
- **Recommendation user asked-style:** **let performance and size be as-is**; accept ~111MB+24MB; add `.tar.xz` + `!strip` + keep render fast; don't optimize prematurely. 
- **Do NOT call "Perry" currently used.** Bun AOT current. 

---

## K. Quality, safety-of-code, project hygiene (not user features but edge/level ground)

- ✅ strict TS no `any` (commented only; no `@ts-ignore`), Bun, `ContainerEngine`, `src/api`/`engine` no React/Ink, `src/ui` no direct fetch, pure formatting tested, `bun test`, ink-testing-library, `bun run check`, sandbox Podman + throwaway `/tmp/podtui-test`, no unverified API (UNKNOWNS), fixtures real Podman 5.8.4, DECISIONS, PRD/ROADMAP, **no new dep unchecked (need/b/c license vs MIT/needs `bun build --compile`)**. 
- 🗓 **P8-T9 docs** CONTRIBUTING (sandbox + AGENTS AI-PR note), COC, SECURITY, templates, screenshot/GIF. 
- ⬜ **Podman version floor explicit runtime check** (Podman 5; podman-tui has matrix; mine targets `/v5.0.0`, verified 5.8.4; **⚠** clear message; hard `podman` dep doesn't imply version). 
- ⬜ **`--debug`** (PRD pending; P8-T1). 
- ⬜ **UNKNOWNS clearing** (NO_COLOR #14, TTY #11 F1-T2, zero-size #15, etc; `features.md` ⚠ list). 

---

## L. Explicitly NOT to chase (honest; not edge for stated project)

- 🚫 **Docker adapter** (Phase 9 only; you're Podman-only; competitors' Docker isn't your gap; no Docker socket). 
- 🚫 **Compose management** unless targeting it (Phase 9; not current; you're Podman-native; don't claim edge). 
- 🚫 **Kubernetes/k9s** (not Podman TUI; no). 
- 🚫 **Windows** (Linux target; podman-tui has it; no claim); **musl** unsupported; **mac** Phase9 ⚠ not claim. 
- 🚫 **GUI/Podman Desktop replacement** (you're TUI). 
- 🚫 **Creating/running new containers from a form, building images, registry pull UI, compose editing** v1 out-of-scope; level-ground optional later not edge. 
- 🚫 **Secret value printing** no. 
- 🚫 **`podman system reset`, `podman system prune --all`, force-remove, unsafe `rm -rf`, unverified API** no. 
- 🚫 **`--minify`/`--bytecode`/`strip`/UPX/Perry-now/Go-rewrite** no. 
- 🚫 **Rename `sealtui` without approval** no (placeholder only; keep `podtui`). 
- 🚫 **Trademark misuse / claiming affiliation with Podman or podman-tui** no. 

---

## M. Short "what would actually create an edge" shortlist (honest, buildable, safe)

Mostly you're **level ground**, not "nobody does this." Best *edge* levers, safe + verified:

1. **Safe-by-default UX** beyond parity: stronger naming confirmation + multi-select + verified dry-run preview + no-force + safe logs + never-print-secrets + sandbox guarantee. (Mostly have; extend.)
2. **Podman-only completeness without sacrificing safety:** **secrets panel (no value leak)**, **system screen**, **safe kube export**, **quadlet safe removal**, **events view**, **sort**, **command palette**, **multi-select**, **exec shell safe**, **pause/unpause** — *only* with `features.md` phase + **⚠ VERIFY** + no-force + confirm. 
3. **Omarchy-native depth:** F4 `vitals` + F5 separate plugin + theme; you already lead here. 
4. **Release quality:** F1 gates + AUR `podtui-bin`(+`podman`) + F3 site + `.tar.xz` + `!strip` + attestations; competitors vary. 
5. **Engineering rigor:** no-unverified + fixtures + recorded decisions + strong tests; honest, not marketing. 

## N. Suggested `features.md`/`ROADMAP` additions (apply later in impl agent)

- Keep `features.md` F1–F6; add **M** items as new post-v1 phases; add **`sealtui` placeholder** in name table as unapproved; add **not-affiliated**; **don't** remove collision note. 
- Add **F7 Secrets panel**, **F8 System/machine screen**, **F9 Sort + command palette + custom keymap + multi-select + export logs + compose grouping + exec + kube export + remote**, as separate verified phases **not** started; mark **Podman-only safe**; **⚠ VERIFY**. 
- Keep **`sealtui` not approved; name=podtui until P8-T10/0b**. 

## O. Honesty / verification notes

- Implemented artifacts now: `feature-gaps.md` (this file) + `features.md` `sealtui` placeholder status; no feature implemented; no rename.

- No new external facts invented; competitor details = verified-read + their own claims; not a full audit; not exhaustive; no Podman/Docker run. 
- Podman API fields endpoints for any new feature must be **⚠ VERIFY** against real Podman + fixtures before coding per AGENTS; `features.md` lists known `libpod` names but new ones not assumed. 
- `features.md` already has many ⚠ VERIFY; repeat not duplicating. 
- `sealtui` facts verified at suggestion; re-check. 
- **Nothing applied; Plan mode; switch to implementation agent.**

---

## Source anchors in your repo

`README.md`, `PRD.md`, `ROADMAP.md` (Phase 8 P8-T1..T10, Phase 9, master checklist), `AGENTS.md` (safety, testing, no-unverified, no-new-dep, sandbox, `bun run check`, `features.md` workflow), `features.md` (F1–F6, order, name, decisions, verified table, F6, F4/F5), `bughunt.md` (BH-1..3 + others), `docs/UNKNOWNS.md`, `docs/DECISIONS.md`, `docs/PROJECT_GUIDE.md`, `test/`, `src/api`, `src/engine`, `src/ui`. Competitors verified live 2026: `containers/podman-tui`, `BentoBox-Project/lazypodman`, `ClaraVnk/lazypodman`, `guillheu/lazypodman`, `lil5/lazypodman`, `jesseduffield/lazydocker`, `shubh-io/DockMate`, `rluders/berth`, `moncho/dry`, `mrjackwills/oxker`, `bcicen/ctop`, `lirantal/dockly`, `wagoodman/dive`, others; Podman seal/"Selkie". 
