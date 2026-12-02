#!/usr/bin/env python3
"""Cross-platform local supervisor for LeapMotor Mate (CN mode), mirroring Docker /run.sh."""
from __future__ import annotations

import os
import pathlib
import signal
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
RELAUNCH_CODE = 42


def _setup_env() -> dict[str, str]:
    data_dir = ROOT / "data"
    cert_dir = data_dir / "certs"
    tmp_dir = data_dir / "tmp"
    data_dir.mkdir(parents=True, exist_ok=True)
    cert_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)

    env = os.environ.copy()
    env.setdefault("DB_PATH", str(data_dir / "leapmotor_mate.db"))
    env.setdefault("CERT_DIR", str(cert_dir))
    env.setdefault("DATA_CERT_DIR", env["CERT_DIR"])
    env.setdefault("TMPDIR", str(tmp_dir))
    env.setdefault("TMP", str(tmp_dir))
    env.setdefault("TEMP", str(tmp_dir))
    env.setdefault("TZ", "Asia/Shanghai")
    env.setdefault("MATE_REGION", "CN")
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONUTF8"] = "1"
    return env


def _prepare_installation(env: dict[str, str]) -> None:
    web_dir = str(ROOT / "web")
    if web_dir not in sys.path:
        sys.path.insert(0, web_dir)
    old_env = os.environ.copy()
    try:
        os.environ.update(env)
        import mate_api  # noqa: F401
        from runtime_paths import prepare_installation

        prepare_installation()
    except Exception as exc:  # noqa: BLE001
        print(f"[LeapMotor Mate] Installation not prepared before start — services will retry ({exc})")
    finally:
        os.environ.clear()
        os.environ.update(old_env)


def _terminate_all(procs: list[subprocess.Popen]) -> None:
    for p in procs:
        if p.poll() is None:
            try:
                p.terminate()
            except OSError:
                pass
    deadline = time.monotonic() + 5.0
    for p in procs:
        if p.poll() is None:
            remaining = max(0.1, deadline - time.monotonic())
            try:
                p.wait(timeout=remaining)
            except subprocess.TimeoutExpired:
                try:
                    p.kill()
                except OSError:
                    pass


def main() -> int:
    stopping = False

    def _on_signal(signum, _frame):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGINT, _on_signal)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _on_signal)

    while not stopping:
        env = _setup_env()
        db_path = pathlib.Path(env["DB_PATH"])
        demo_flag = db_path.parent / "demo.flag"
        mate_demo = env.get("MATE_DEMO", "").lower()
        demo_active = (mate_demo not in ("", "0", "false")) or demo_flag.is_file()

        procs: list[subprocess.Popen] = []
        try:
            if demo_active:
                demo_db = str(db_path.parent / "demo.db")
                print(f"[LeapMotor Mate] DEMO MODE — generating sample data at {demo_db}")
                demo_env = env.copy()
                demo_env["MATE_DEMO"] = "1"
                demo_env["DB_PATH"] = demo_db
                demo_env["PYTHONPATH"] = str(ROOT / "poller")
                subprocess.run(
                    [sys.executable, str(ROOT / "poller" / "seed_demo.py")],
                    cwd=str(ROOT / "poller"),
                    env=demo_env,
                    check=True,
                )
                web_env = demo_env.copy()
                web_env["PYTHONPATH"] = str(ROOT / "web")
                print("[LeapMotor Mate] DEMO MODE — starting web only")
                procs.append(
                    subprocess.Popen(
                        [sys.executable, str(ROOT / "web" / "main.py")],
                        cwd=str(ROOT / "web"),
                        env=web_env,
                    )
                )
            else:
                print("[LeapMotor Mate] Starting (REGION=" + env["MATE_REGION"] + ", TZ=" + env["TZ"] + ")...")
                print(f"[LeapMotor Mate] DB: {env['DB_PATH']}")
                _prepare_installation(env)

                poller_env = env.copy()
                poller_env["PYTHONPATH"] = str(ROOT / "poller")
                web_env = env.copy()
                web_env["PYTHONPATH"] = str(ROOT / "web")

                poller_p = subprocess.Popen(
                    [sys.executable, str(ROOT / "poller" / "main.py")],
                    cwd=str(ROOT / "poller"),
                    env=poller_env,
                )
                print(f"[LeapMotor Mate] Poller PID: {poller_p.pid}")
                web_p = subprocess.Popen(
                    [sys.executable, str(ROOT / "web" / "main.py")],
                    cwd=str(ROOT / "web"),
                    env=web_env,
                )
                print(f"[LeapMotor Mate] Web PID: {web_p.pid}")
                procs.extend([poller_p, web_p])

            exit_code = 0
            while not stopping:
                exited = [p.poll() for p in procs]
                if any(rc is not None for rc in exited):
                    exit_code = next(rc for rc in exited if rc is not None)
                    break
                time.sleep(0.5)
        finally:
            _terminate_all(procs)

        if stopping:
            return 0
        if exit_code == RELAUNCH_CODE:
            print("[LeapMotor Mate] Relaunch requested (demo/account toggle) — restarting in-process")
            continue
        return exit_code

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
