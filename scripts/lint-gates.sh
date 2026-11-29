#!/usr/bin/env bash
# F1-T5 cheap lint gates. shellcheck on install.sh + scripts/*.sh;
# actionlint on .github/workflows/*.yml. Fast; any finding fails the build.
#
# ShellCheck can run via `bunx shellcheck` (downloads a binary) or a system shellcheck on PATH.
# actionlint: a standalone binary on PATH or `bunx` fallback (e.g. `mise use -g actionlint`).
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

overall=0

# --- shellcheck --------------------------------------------------------------
shell_files=(install.sh scripts/*.sh)
if command -v shellcheck >/dev/null 2>&1; then
  shellcheck "${shell_files[@]}" || overall=$?
elif command -v bunx >/dev/null 2>&1; then
  bunx shellcheck "${shell_files[@]}" || overall=$?
else
  echo "shellcheck not available (install it or have bunx); skipping" >&2
fi

# --- actionlint --------------------------------------------------------------
# actionlint is a standalone binary, NOT an npm package: `bunx actionlint`
# cannot find an executable on a clean machine. Require it on PATH.
if command -v actionlint >/dev/null 2>&1; then
  actionlint .github/workflows/*.yml || overall=$?
else
  echo "actionlint not on PATH; skipping actionlint (install it, e.g. 'mise use -g actionlint')" >&2
fi

if [[ "$overall" -ne 0 ]]; then
  echo "lint-gates FAILED" >&2
fi
exit "$overall"
