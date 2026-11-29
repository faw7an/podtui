#!/usr/bin/env bash
# F1-T8 version consistency gate. Fail unless ALL agree:
#   1. package.json "version"
#   2. the tag (arg, or $1; strip leading v)  [release passes needs.verify.outputs.tag]
#   3. `podtui --version` of the BUILT binary (builds dist/podtui if needed;
#      also independently smoke-checked in scripts/build-release.sh)
#   4. the newest CHANGELOG.md entry (Keep a Changelog; [Unreleased] skipped)
#   5. `pkgver` in the AUR PKGBUILD
#
#   scripts/version-consistency.sh [tag]   (default tag = v<package.json version>)
#
# PKGBUILD path: packaging/aur/podtui (features.md says podtui-bin; this repo's
# package is `podtui`, nothing published). Recorded.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "version-consistency FAILED: $*" >&2; exit 1; }

# 1. package.json
pkg="$(bun -e 'console.log(require("./package.json").version)')"
[[ -n "$pkg" ]] || fail "package.json version empty"

# 2. tag
tag="${1:-v$pkg}"
tag="${tag#v}"
[[ "$tag" == "$pkg" ]] || fail "tag '$tag' != package.json version '$pkg'"

# 3. built binary `podtui --version`
if [[ ! -x dist/podtui ]]; then bun run build >/dev/null; fi
bin_out="$(dist/podtui --version)"
[[ "$bin_out" == "podtui $pkg" ]] || fail "built binary says '$bin_out', expected 'podtui $pkg'"

# 4. newest CHANGELOG.md entry (Keep a Changelog). Skip [Unreleased].
[[ -f CHANGELOG.md ]] || fail "CHANGELOG.md missing"
changelog_ver="$(grep -E '^## \[' CHANGELOG.md | grep -v '\[Unreleased\]' | head -n1 | sed -E 's/^## \[([^]]+)\].*/\1/')"
[[ -n "$changelog_ver" ]] || fail "no versioned CHANGELOG.md entry found"
[[ "$changelog_ver" == "$pkg" ]] || fail "newest CHANGELOG entry '$changelog_ver' != package.json '$pkg'"

# 5. PKGBUILD pkgver
pkgbuild="packaging/aur/podtui/PKGBUILD"
[[ -f "$pkgbuild" ]] || pkgbuild="packaging/aur/podtui-bin/PKGBUILD"
[[ -f "$pkgbuild" ]] || fail "no AUR PKGBUILD found"
pkgver="$(sed -nE 's/^pkgver=//p' "$pkgbuild" | head -n1)"
[[ -n "$pkgver" ]] || fail "PKGBUILD pkgver empty"
[[ "$pkgver" == "$pkg" ]] || fail "PKGBUILD pkgver '$pkgver' != package.json '$pkg'"

echo "version-consistency OK: package.json=$pkg tag=v$pkg binary=podtui $pkg changelog=$changelog_ver pkgver=$pkgver"
