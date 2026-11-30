# Installing podtui

Linux **x86_64 or arm64**, **glibc** (not musl; highest symbol **GLIBC_2.17**, re-checked on the release Bun **1.4.2**), **Podman 5** with the API socket
(`systemctl --user enable --now podman.socket`). podtui is **not** affiliated
with Podman. Prebuilt binaries are **not stripped**. Nothing below requires
building. (Project name `podtui`; nothing renamed.)

## Methods (order of value)

| # | Method | Command | Status |
|---|---|---|---|
| 1 | **AUR `podtui-bin`** (Arch/Omarchy) | `yay -S podtui-bin` | Package scaffolded (`packaging/aur/podtui-bin`); **not yet published**; `podman` dep; `!strip` |
| 2 | **`install.sh`** (curl, checksum-verified) | `curl -fsSL https://raw.githubusercontent.com/faw7an/podtui/main/install.sh \| sh` | Works; verified; prefers `.tar.xz`, falls back `.tar.gz`; `SHA256SUMS`; `PODTUI_VERSION`, `PODTUI_INSTALL_DIR`, `PODTUI_DOWNLOAD_BASE`, `PODTUI_API_URL` |
| 3 | **Release tarball** + `SHA256SUMS` + attestation | download `podtui-<v>-linux-<x64\|arm64>.tar.gz` / `.tar.xz`, `sha256sum -c`, `gh attestation verify` | `.tar.gz` + `.tar.xz` + `SHA256SUMS`; **provenance** (F1-T7) on releases built after it |
| 4 | **mise** | `mise use -g github:faw7an/podtui` (`@0.5.0`) | **Verified**; Omarchy ships mise; GitHub backend matches asset names; or `mise use -g podtui@...` |
| 5 | **Build from source** | `bun install && bun run build` → `dist/podtui` | Needs **Bun 1.4.2**; `bun run check` |
| 6 | **Omarchy plugin** | `omarchy plugin add …` | F5 `podtui-omarchy`, **not published**; needs `podtui` installed |

## From source release tag
`scripts/build-release.sh <x64\|arm64>`; `scripts/install-e2e.sh`; `scripts/packaging-check.sh`. No `strip`/`!strip`. `PODTUI_SOCKET`, `--socket`, `PODTUI_*`.

## Not proposed
Nix, Homebrew-on-Linux, Flatpak (Podman socket sandboxing), source AUR `podtui`, Docker adapter, Windows/macOS.
