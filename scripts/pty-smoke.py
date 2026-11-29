#!/usr/bin/env python3
"""
F1-T2 PTY smoke test: run the built podtui under a real pseudo-terminal
against a fake Podman socket and verify the terminal contract.

Assertions (all scenarios): screen contains `podtui` and a container name;
the alternate screen is entered exactly once and left exactly once;
mouse reporting is switched off (CSI ?1006l); the cursor is shown (CSI ?25h);
terminal attributes (termios) are identical before and after.

Scenarios: `q` exits 0; then, on a fresh process each, SIGTERM->143,
SIGHUP->129, SIGINT->130, Ctrl+C restores. (Only SIGTERM=143 is pinned by
the spec; codes recorded are asserted because they are verified behavior.
Ctrl+C in raw mode is delivered as byte 0x03 and podtui/Ink quits cleanly;
external SIGINT is a separate scenario -> 130.)

Usage: scripts/pty-smoke.py <path-to-podtui> <fake-podman.sock>
"""
import os
import pty
import signal
import sys
import termios
import time

ALT_ENTER = b"\x1b[?1049h"
ALT_LEAVE = b"\x1b[?1049l"
MOUSE_OFF = b"\x1b[?1006l"
MOUSE_ON = b"\x1b[?1006h"
CURSOR_SHOW = b"\x1b[?25h"
NEED_NAME = b"web"

failures: list[str] = []


def check(cond: bool, msg: str) -> None:
    if not cond:
        failures.append(msg)
        print(f"FAIL: {msg}", file=sys.stderr)


def drain(master: int, out: bytes) -> bytes:
    os.set_blocking(master, False)
    try:
        while True:
            chunk = os.read(master, 65536)
            if not chunk:
                break
            out += chunk
    except (BlockingIOError, OSError):
        pass
    return out


def run_scenario(binary: str, sock: str, label: str, action, timeout: float = 12.0):
    """Spawn podtui in a pty; return (rc, captured, before, after)."""
    master, slave = pty.openpty()
    before = termios.tcgetattr(slave)
    env = dict(os.environ)
    env["TERM"] = env.get("TERM", "xterm-256color")
    env.pop("CI", None)
    proc = __import__("subprocess").Popen(
        [binary, "--socket", sock, "--all"],
        stdin=slave,
        stdout=slave,
        stderr=slave,
        env=env,
        preexec_fn=os.setsid,
    )
    os.close(slave)
    time.sleep(3.0)
    out = drain(master, b"")
    action(master, proc)
    time.sleep(1.5)
    out = drain(master, out)
    try:
        rc = proc.wait(timeout=timeout)
    except Exception:
        rc = None
        proc.kill()
        proc.wait()
    try:
        after = termios.tcgetattr(master)
    except OSError:
        after = None
    os.close(master)
    return rc, out, before, after


def assert_terminal_contract(label: str, out: bytes, before, after) -> None:
    check(b"podtui" in out, f"[{label}] screen does not contain 'podtui'")
    check(NEED_NAME in out, f"[{label}] screen does not contain container name {NEED_NAME!r}")
    check(out.count(ALT_ENTER) == 1, f"[{label}] alternate screen entered {out.count(ALT_ENTER)}x, expected 1")
    check(out.count(ALT_LEAVE) == 1, f"[{label}] alternate screen left {out.count(ALT_LEAVE)}x, expected 1")
    check(MOUSE_OFF in out, f"[{label}] mouse reporting not switched off (CSI ?1006l missing)")
    check(CURSOR_SHOW in out, f"[{label}] cursor not shown (CSI ?25h missing)")
    check(after is not None and before == after, f"[{label}] terminal attributes differ before/after")


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    binary, sock = sys.argv[1], sys.argv[2]

    # --- scenario 1: q exits 0 ---------------------------------------------
    rc, out, before, after = run_scenario(binary, sock, "q", lambda m, p: os.write(m, b"q"))
    assert_terminal_contract("q", out, before, after)
    check(rc == 0, f"[q] exit {rc}, expected 0")

    # --- scenario 2: SIGTERM -> 143 ----------------------------------------
    rc, out, before, after = run_scenario(binary, sock, "sigterm", lambda m, p: os.kill(p.pid, signal.SIGTERM))
    assert_terminal_contract("sigterm", out, before, after)
    check(rc == 143, f"[sigterm] exit {rc}, expected 143")

    # --- scenario 3: SIGHUP -> 129 -----------------------------------------
    rc, out, before, after = run_scenario(binary, sock, "sighup", lambda m, p: os.kill(p.pid, signal.SIGHUP))
    assert_terminal_contract("sighup", out, before, after)
    check(rc == 129, f"[sighup] exit {rc}, expected 129")

    # --- scenario 4: SIGINT -> 130 -----------------------------------------
    rc, out, before, after = run_scenario(binary, sock, "sigint", lambda m, p: os.kill(p.pid, signal.SIGINT))
    assert_terminal_contract("sigint", out, before, after)
    check(rc == 130, f"[sigint] exit {rc}, expected 130")

    # --- scenario 5: Ctrl+C (byte 0x03 in raw mode) restores; clean quit ---
    rc, out, before, after = run_scenario(binary, sock, "ctrlc", lambda m, p: os.write(m, b"\x03"))
    assert_terminal_contract("ctrlc", out, before, after)
    check(rc in (0, 130), f"[ctrlc] exit {rc}, expected 0 or 130")

    if failures:
        print(f"\nPTY smoke FAILED ({len(failures)} checks)", file=sys.stderr)
        return 1
    print("PTY smoke passed: podtui+name, alt-screen x1/x1, mouse off, cursor shown, termios restored, q=0, SIGTERM=143, SIGHUP=129, SIGINT=130, Ctrl+C restores.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
