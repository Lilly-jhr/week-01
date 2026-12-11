#!/usr/bin/env python3
"""Zip one scenario for Sim Hours "Upload package (zip)" (the layout of the skill's pack.py):
scenario.yaml, sealed.yaml, rubric.yaml at the top level. The world is not included: the
scenario names the stored world (software/copperline-routed-pi-9d683a@0.1.0).

usage: pack_scenario.py <scenario_id>   ->  interim/upload/<scenario_id>.zip
The zip holds the SEALED half: upload it only to Sim Hours, never commit or share it.
"""
import pathlib, sys, zipfile

root = pathlib.Path(__file__).resolve().parent.parent / "interim"
sid = sys.argv[1]
files = {"scenario.yaml": root / "world/scenarios" / sid / "scenario.yaml",
         "sealed.yaml": root / "sealed" / sid / "sealed.yaml",
         "rubric.yaml": root / "sealed" / sid / "rubric.yaml"}
out = root / "upload" / f"{sid}.zip"
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for name, path in files.items():
        z.write(path, arcname=name)
print(out)
