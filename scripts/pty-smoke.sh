#!/usr/bin/env bash
# F1-T2 PTY smoke test. Runs the BUILT podtui under a real pseudo-terminal
# (scripts/pty-smoke.py, Python `pty`) against a fake Podman server
# (scripts/pty-fake-podman.ts, replays test/fixtures over a unix socket).
# No real Podman; no network. Build first: scripts/build-release.sh.
#
#   scripts/pty-smoke.sh [path-to-podtui]     (default: dist/podtui)
set -euo pipefail

cd "$(dirname "$0")/.."
BIN="${1:-dist/podtui}"
if [[ ! -x "$BIN" ]]; then echo "building $BIN"; bun run build; fi
[[ -x "$BIN" ]] || { echo "no built binary at $BIN; run scripts/build-release.sh first" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "python3 is required" >&2; exit 1; }
command -v bun >/dev/null 2>&1 || { echo "bun is required for the fake Podman server" >&2; exit 1; }

tmp="$(mktemp -d)"
fake_pid=""
cleanup() {
  if [[ -n "$fake_pid" ]]; then kill "$fake_pid" 2>/dev/null || true; wait "$fake_pid" 2>/dev/null || true; fi
  # the fake unlinks on server.stop; belt-and-braces if it was killed hard
  if [[ -s "$sockfile" ]]; then rm -f "$(cat "$sockfile" 2>/dev/null || true)" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT

sockfile="$tmp/sockpath"
bun scripts/pty-fake-podman.ts "$sockfile" &
fake_pid=$!

# Wait for the fake server to publish its socket path.
for _ in $(seq 1 100); do
  [[ -s "$sockfile" ]] && break
  sleep 0.1
done
[[ -s "$sockfile" ]] || { echo "fake Podman did not start" >&2; exit 1; }
sock="$(cat "$sockfile")"

python3 scripts/pty-smoke.py "$BIN" "$sock"
