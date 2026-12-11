#!/usr/bin/env bash
# Build build/pi-bundle-1.8.0.tar.gz: Node 22 + Pi 1.8.0 taken from the pinned sandbox image
# (container/Containerfile -> localhost/trp-pi:1.8.0). harbor_ext/routed_pi.py copies it into each
# task container instead of downloading nvm/Node/Pi there (downloads failed or hung in smoke trials).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/build"
podman run --rm --entrypoint sh localhost/trp-pi:1.8.0 -c '
  set -e; mkdir -p /tmp/b/bin /tmp/b/lib/node_modules/@earendil-works
  cp /usr/local/bin/node /tmp/b/bin/node
  cp -a /usr/local/lib/node_modules/@earendil-works/pi-coding-agent /tmp/b/lib/node_modules/@earendil-works/
  /tmp/b/bin/node /tmp/b/lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js --version >&2
  tar czf - -C /tmp/b .' > "$ROOT/build/pi-bundle-1.8.0.tar.gz"
ls -la "$ROOT/build/pi-bundle-1.8.0.tar.gz"
