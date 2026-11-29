#!/usr/bin/env bash
# F1-T3 Install end to end. Build a real release, serve dist/release with a
# throwaway static server, run install.sh against it via PODTUI_API_URL +
# PODTUI_DOWNLOAD_BASE, verify `podtui --version`, and prove a tampered
# checksum fails and installs nothing.
#
#   scripts/install-e2e.sh [version]            (default 0.0.0-e2e)
#   CONTAINER=1 scripts/install-e2e.sh          also run inside a clean
#                                               debian:stable-slim (no Bun)
#
# Nothing is published; no real release URL is touched. No real Podman.
set -euo pipefail

cd "$(dirname "$0")/.."
VERSION="${1:-$(bun -e 'console.log(require("./package.json").version)')}"
ARCH=x64
NAME="podtui-${VERSION}-linux-${ARCH}"
ROOT="$PWD"

command -v bun >/dev/null 2>&1 || { echo "bun is required" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "python3 is required for the static server" >&2; exit 1; }

tmp="$(mktemp -d)"
server_pid=""
cleanup() {
  if [[ -n "$server_pid" ]]; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT

echo "==> Building release $NAME"
scripts/build-release.sh "$ARCH" "$VERSION"

# Serve exactly what release.yml would publish: assets + SHA256SUMS under vX/.
serve="$tmp/serve"
mkdir -p "$serve/v${VERSION}"
cp dist/release/*.tar.gz dist/release/*.tar.xz "$serve/v${VERSION}/"
( cd "$serve/v${VERSION}"
  sha256sum -- *.tar.gz *.tar.xz > SHA256SUMS )
# also a releases API shape, in case the version is not pinned
printf '[{"tag_name":"v%s","prerelease":false}]\n' "$VERSION" > "$serve/api-releases.json"

PORT=18731
while :; do
  if ! (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then break; fi
  PORT=$((PORT + 1))
done

python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$serve" >/dev/null 2>&1 &
server_pid=$!
sleep 1

BASE="http://127.0.0.1:${PORT}"
export PODTUI_API_URL="${BASE}/api-releases.json"
export PODTUI_DOWNLOAD_BASE="$BASE"
export PODTUI_VERSION="$VERSION"

run_install() {
  # $1 = PODTUI_DOWNLOAD_BASE, $2 = install dir
  env PODTUI_API_URL="$PODTUI_API_URL" PODTUI_DOWNLOAD_BASE="$1" PODTUI_VERSION="$PODTUI_VERSION" \
      PODTUI_INSTALL_DIR="$2" sh "$ROOT/install.sh"
}

echo "==> [1] install.sh against just-built artifacts (host)"
install_dir="$tmp/install"
run_install "$PODTUI_DOWNLOAD_BASE" "$install_dir"
ver="$("$install_dir/podtui" --version)"
echo "    podtui --version -> $ver"
[[ "$ver" == "podtui $VERSION" ]] || { echo "FAIL: --version '$ver', expected 'podtui $VERSION'" >&2; exit 1; }

echo "==> [2] tampered checksum installs nothing"
tampered="$tmp/tampered"
cp -r "$serve" "$tampered"
# flip one byte inside a served tarball; SHA256SUMS is left untouched
printf 'X' | dd of="$tampered/v${VERSION}/${NAME}.tar.gz" bs=1 seek=100 conv=notrunc 2>/dev/null
printf 'X' | dd of="$tampered/v${VERSION}/${NAME}.tar.xz" bs=1 seek=100 conv=notrunc 2>/dev/null
tampered_port=$((PORT + 1000))
python3 -m http.server "$tampered_port" --bind 127.0.0.1 --directory "$tampered" >/dev/null 2>&1 &
tampered_pid=$!
sleep 1
bad_dir="$tmp/bad-install"
set +e
bad_out=$(run_install "http://127.0.0.1:${tampered_port}" "$bad_dir" 2>&1)
bad_rc=$?
set -e
kill "$tampered_pid" 2>/dev/null || true; wait "$tampered_pid" 2>/dev/null || true
echo "$bad_out" | grep -iE 'checksum|nothing was installed' || true
if [[ $bad_rc -eq 0 ]]; then echo "FAIL: tampered checksum installed successfully" >&2; exit 1; fi
if [[ -e "$bad_dir/podtui" || -e "$bad_dir/.podtui.new" ]]; then echo "FAIL: tampered install left a binary" >&2; exit 1; fi
echo "    tampered checksum -> rejected, nothing installed"

echo "==> [3] optional: clean debian:stable-slim container (no Bun)"
if [[ "${CONTAINER:-0}" == "1" ]]; then
  engine=$(command -v podman || command -v docker || true)
  [[ -n "$engine" ]] || { echo "CONTAINER=1 but no podman/docker" >&2; exit 1; }
  # shellcheck disable=SC2086
  "$engine" run --rm --network=host \
    -v "$ROOT/install.sh:/opt/install.sh:ro,Z" \
    -e PODTUI_API_URL="$PODTUI_API_URL" -e PODTUI_DOWNLOAD_BASE="$PODTUI_DOWNLOAD_BASE" \
    -e PODTUI_VERSION="$PODTUI_VERSION" -e PODTUI_INSTALL_DIR=/tmp/podtui-inst \
    docker.io/library/debian:stable-slim \
    sh -c 'apt-get update -qq && apt-get install -y -qq curl xz-utils ca-certificates >/dev/null 2>&1; sh /opt/install.sh && /tmp/podtui-inst/podtui --version' \
    || { echo "FAIL: clean-container install.sh e2e" >&2; exit 1; }
  echo "    clean container install + --version ok"
else
  echo "    skipped (set CONTAINER=1)"
fi

echo "install-e2e PASSED"
