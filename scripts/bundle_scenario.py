#!/usr/bin/env python3
"""Print the scenario_check `files` payload (JSON) for one scenario, without world.yaml,
so the check compiles it against the stored world.

usage: bundle_scenario.py <scenario_id>
Reads interim/world/scenarios/<id>/scenario.yaml and interim/sealed/<id>/{sealed,rubric}.yaml.
"""
import base64, json, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent / "interim"
sid = sys.argv[1]
paths = [root / "world/scenarios" / sid / "scenario.yaml",
         root / "sealed" / sid / "sealed.yaml", root / "sealed" / sid / "rubric.yaml"]
out = [{"name": p.name, "content_base64": base64.b64encode(p.read_bytes()).decode()} for p in paths]
print(json.dumps(out))
