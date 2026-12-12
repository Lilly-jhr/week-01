#!/usr/bin/env python3
"""Refuse to commit or push secrets. Never prints a secret value.

Usage: python3 scripts/check_secrets.py            every tracked file, plus new files git does not ignore
       python3 scripts/check_secrets.py --staged   what the next commit would add (.githooks/pre-commit)
       python3 scripts/check_secrets.py --push     the commits being pushed, read from stdin (.githooks/pre-push)

Turn the hooks on once per clone: git config core.hooksPath .githooks

It looks for (1) the values in .env, also base64-encoded; (2) text shaped like a real key; (3) files that
must stay private, by name. Exit code 1 means something was found.
"""
import base64
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SHAPES = {"private key": rb"-----BEGIN [A-Z ]*PRIVATE KEY-----", "Google key": rb"\bAIza[0-9A-Za-z_-]{35}|\bAQ\.[A-Za-z0-9_-]{35,}",
          "GitHub token": rb"\bgh[pousr]_[A-Za-z0-9]{36,}", "AWS key id": rb"\bAKIA[0-9A-Z]{16}\b", "Anthropic key": rb"\bsk-ant-[A-Za-z0-9_-]{40,}"}
PRIVATE = re.compile(r"(^|/)\.env(\.(?!example$)[^/]+)?$|(^|/)id_(rsa|ed25519|ecdsa)$|\.pem$|^jobs/|^notes/|^interim/sealed/")
ZERO = re.compile(r"^0+$")


def git(*args, data=None) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, input=data, capture_output=True, check=True).stdout


def env_values() -> list[tuple[str, bytes]]:
    env, out = ROOT / ".env", []
    for k, v in re.findall(r"^\s*([A-Z0-9_]+)\s*=\s*([^\s#]+)", env.read_text(), re.M) if env.exists() else []:
        v = v.strip("\"'").encode()
        if len(v) > 12:
            out += [(k, v), (k, base64.b64encode(v).rstrip(b"=")[:-1])]
    return out


def problems(path: str, data: bytes, values) -> list[str]:
    found = {f"the value of {k}" for k, v in values if v in data}
    found |= {f"a {what}" for what, rx in SHAPES.items() if re.search(rx, data)}
    if PRIVATE.search(path):
        found.add("a file that must stay private")
    return sorted(found)


def blobs(mode: str):
    """(path, content) of everything to check."""
    if mode == "--push":
        seen = set()
        for line in sys.stdin.read().splitlines():
            local_sha, remote_sha = line.split()[1], line.split()[3]
            if ZERO.match(local_sha):  # deleting a branch
                continue
            known = ["--not", "--remotes"] if ZERO.match(remote_sha) else [f"^{remote_sha}"]
            for obj in git("rev-list", "--objects", local_sha, *known).decode().splitlines():
                sha, _, path = obj.partition(" ")
                if path and sha not in seen:
                    seen.add(sha)
                    if git("cat-file", "-t", sha).strip() == b"blob":
                        yield path, git("cat-file", "blob", sha)
    elif mode == "--staged":
        for p in git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z").decode().split("\0"):
            if p:
                yield p, git("show", f":{p}")
    else:
        for p in git("ls-files", "-co", "--exclude-standard", "-z").decode().split("\0"):
            if p and (ROOT / p).is_file():
                yield p, (ROOT / p).read_bytes()


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "--all"
    values, n, bad = env_values(), 0, 0
    for path, data in blobs(mode):
        n += 1
        for what in problems(path, data, values):
            bad += 1
            print(f"SECRET: {path} contains {what}" if "file that" not in what else f"SECRET: {path} is {what}", file=sys.stderr)
    print(f"check_secrets {mode}: {n} files checked, {bad} problem(s)", file=sys.stderr)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
