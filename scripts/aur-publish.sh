#!/usr/bin/env bash
# F2-T3 automated podtui-bin bump on the AUR. Called by release.yml `aur`
# (environment: aur, secret AUR_SSH_PRIVATE_KEY, manual approval).
#
#   scripts/aur-publish.sh <tag> <version>
#
# Fetches SHA256SUMS from the published release, writes pkgver + the two
# sha256sums into packaging/aur/podtui-bin/PKGBUILD, regenerates .SRCINFO in
# an `archlinux:base-devel` container (makepkg + namcap), then `git push` to
# ssh://aur@aur.archlinux.org/podtui-bin.git using a dedicated deploy key
# (AUR_SSH_PRIVATE_KEY; host key pinned; key never committed; plain git+ssh,
# no third-party action). Skips push when nothing changed. NOTHING renames.
set -euo pipefail
cd "$(dirname "$0")/.."

TAG="${1:?tag}"
VERSION="${2:?version}"
PKGDIR="packaging/aur/podtui-bin"
AUR_REMOTE="ssh://aur@aur.archlinux.org/podtui-bin.git"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

[[ -n "${AUR_SSH_PRIVATE_KEY:-}" ]] || { echo "AUR_SSH_PRIVATE_KEY not set" >&2; exit 1; }

# --- checksums from the published release -----------------------------------
gh release download "$TAG" --repo "$GITHUB_REPOSITORY" --pattern SHA256SUMS --dir "$WORK" --clobber
sums="$WORK/SHA256SUMS"
NAME="podtui-${VERSION}-linux"
sum_x64=$(grep " ${NAME}-x64.tar.gz\$" "$sums" | cut -d ' ' -f 1)
sum_arm=$(grep " ${NAME}-arm64.tar.gz\$" "$sums" | cut -d ' ' -f 1)
[[ -n "$sum_x64" && -n "$sum_arm" ]] || { echo "SHA256SUMS missing x64/arm64 tarball hashes" >&2; exit 1; }

# --- bump PKGBUILD ----------------------------------------------------------
cp -r "$PKGDIR" "$WORK/pkg"
pkg="$WORK/pkg/PKGBUILD"
sed -i -E "s/^pkgver=.*/pkgver=${VERSION}/; s/^pkgrel=.*/pkgrel=1/" "$pkg"
sed -i -E "s#^sha256sums_x86_64=.*#sha256sums_x86_64=('${sum_x64}')#" "$pkg"
sed -i -E "s#^sha256sums_aarch64=.*#sha256sums_aarch64=('${sum_arm}')#" "$pkg"

# --- regenerate .SRCINFO + namcap in archlinux:base-devel -------------------
engine=$(command -v podman || command -v docker || true)
[[ -n "$engine" ]] || { echo "no podman/docker for namcap/.SRCINFO" >&2; exit 1; }
"$engine" run --rm -v "$WORK/pkg:/pkg:Z" docker.io/library/archlinux:base-devel bash -c '
  set -euo pipefail
  pacman -Syu --noconfirm >/dev/null 2>&1 || true
  pacman -S --noconfirm namcap >/dev/null 2>&1
  cd /pkg
  makepkg --printsrcinfo > .SRCINFO
  namcap .SRCINFO PKGBUILD
'

# --- push to the AUR (plain git + ssh; host key pinned; key never committed)
key="$WORK/aur_key"
printf '%s\n' "$AUR_SSH_PRIVATE_KEY" > "$key"
chmod 600 "$key"
export GIT_SSH_COMMAND="ssh -i $key -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$WORK/known_hosts"
ssh-keyscan -t ed25519,rsa aur.archlinux.org > "$WORK/known_hosts" 2>/dev/null || { echo "could not fetch AUR host key" >&2; exit 1; }

git -C "$WORK/pkg" init -q -b master
cp packaging/aur/podtui-bin/LICENSE packaging/aur/podtui-bin/README.md "$WORK/pkg/" 2>/dev/null || true
git -C "$WORK/pkg" add PKGBUILD .SRCINFO podtui.install LICENSE README.md 2>/dev/null || git -C "$WORK/pkg" add .
if ! git -C "$WORK/pkg" diff --cached --quiet; then
  git -C "$WORK/pkg" -c user.name="podtui-ci" -c user.email="ci@localhost" commit -q -m "podtui-bin $VERSION"
fi

if git ls-remote "$AUR_REMOTE" >/dev/null 2>&1; then
  git -C "$WORK/pkg" remote add aur "$AUR_REMOTE"
  git -C "$WORK/pkg" fetch -q aur master || true
  if git -C "$WORK/pkg" diff --quiet aur/master 2>/dev/null; then
    echo "nothing changed; skipping AUR push"
    exit 0
  fi
fi

git -C "$WORK/pkg" push aur master
echo "AUR podtui-bin bumped to $VERSION"
