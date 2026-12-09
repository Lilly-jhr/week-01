#!/usr/bin/env python3
"""Print the scenario_check `files` payload (JSON) for a scenario directory.

usage: sim_bundle.py <world.yaml> <scenario_dir>
The scenario dir holds scenario.yaml, sealed.yaml, rubric.yaml.
"""
import base64, json, pathlib, sys

world, sdir = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
paths = [world] + [sdir / n for n in ("scenario.yaml", "sealed.yaml", "rubric.yaml")]
out = [{"name": p.name, "content_base64": base64.b64encode(p.read_bytes()).decode()} for p in paths if p.exists()]
s = json.dumps(out)
print(s)
print(f"bytes={len(s)}", file=sys.stderr)
