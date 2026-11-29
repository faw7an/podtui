#!/usr/bin/env bash
# F1-T4 Packaging check. Run podtui's PKGBUILD in a clean `archlinux` container
# (podman/docker), makepkg, namcap, `pacman -U`, `podtui --version`.
# Points source_* at a LOCAL build (dist/release), nothing published.
#
#   scripts/packaging-check.sh [path-to-podtui-PKGBUILD-dir]   (default packaging/aur/podtui)
set -euo pipefail

cd "$(dirname "$0")/.."
PKGDIR="${1:-packaging/aur/podtui}"
PKGDIR_ABS="$PWD/$PKGDIR"
ROOT="$PWD"
engine=$(command -v podman || command -v docker || true)
[[ -n "$engine" ]] || { echo "no podman/docker" >&2; exit 1; }

# Build a real release tarball to source from (F1-T0), if not already built.
if [[ ! -e dist/release/podtui-0.5.0-linux-x64.tar.gz ]]; then
  scripts/build-release.sh x64
fi

echo "==> Packaging check in clean archlinux ($PKGDIR)"
# shellcheck disable=SC2016  # inner bash -c is intentionally single-quoted; \$ are for the inner shell
"$engine" run --rm \
  -v "$PKGDIR_ABS:/pkg:ro,Z" \
  -v "$ROOT/dist/release:/release:ro,Z" \
  docker.io/library/archlinux:base-devel \
  bash -c '
    set -euo pipefail
    pacman -Syu --noconfirm >/dev/null 2>&1 || true
    pacman -S --noconfirm namcap podman >/dev/null 2>&1
    useradd -m builder 2>/dev/null || true
    work=$(mktemp -d); chmod 777 "$work"
    cp -r /pkg/. "$work/pkg/"; chmod -R a+rwX "$work/pkg"
    # source from local release, nothing downloaded
    cd "$work/pkg"
    sed -i "s|::.*||" PKGBUILD || true
    # rewrite source lines to local file:// release artifacts
    sed -i -E "s#source_x86_64=\(.*#source_x86_64=(\"podtui-\$pkgver-linux-x64.tar.gz::file:///release/podtui-\$pkgver-linux-x64.tar.gz\")#" PKGBUILD
    sed -i -E "s#source_aarch64=\(.*#source_aarch64=(\"podtui-\$pkgver-linux-arm64.tar.gz::file:///release/podtui-\$pkgver-linux-arm64.tar.gz\")#" PKGBUILD
    # local test source is not checksum-pinned; committed PKGBUILD keeps
    # REPLACED_BY_CI_FROM_SHA256SUMS / SKIP, filled by F2-T3 from SHA256SUMS.
    sed -i -E "s#sha256sums_x86_64=\(.*#sha256sums_x86_64=(SKIP)#" PKGBUILD
    sed -i -E "s#sha256sums_aarch64=\(.*#sha256sums_aarch64=(SKIP)#" PKGBUILD
    su builder -c "cd \"$work/pkg\" && makepkg -f --noconfirm --nodeps"
    pkg=$(ls "$work/pkg"/*.pkg.tar.* | head -n1)
    echo "built: $pkg"
    namcap "$pkg" PKGBUILD || { echo "namcap reported issues" >&2; exit 1; }
    pacman -U --noconfirm "$pkg"
    podtui --version
  ' || { echo "packaging-check FAILED" >&2; exit 1; }

echo "packaging-check PASSED"
