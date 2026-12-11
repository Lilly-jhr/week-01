#!/usr/bin/env python3
"""Brier score (Brier 1950) of PREDICTIONS.md against the outcomes in results/prediction_checks.json.

Usage: python3 scripts/brier.py
Probabilities are read from the PREDICTIONS.md table as committed at the interim (rows "| S<n> · ... | **p** |").
Outcomes (1 = happened, 0 = did not) come from compute_results.py, which applies each prediction's
operational definition to the Best runs; FAILURES.md cites the same evidence.
Brier = mean over scenarios of (p - outcome)^2. 0 is perfect; always answering 0.5 scores 0.25.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
probs = {m.group(1): float(m.group(2)) for m in re.finditer(r"^\| (S\d) ·.*?\| \*\*([0-9.]+)\*\* \|", (ROOT / "PREDICTIONS.md").read_text(), re.M)}
checks = json.loads((ROOT / "results" / "prediction_checks.json").read_text())
rows = [(s, p, checks[s]["happened"]) for s, p in sorted(probs.items())]
for s, p, o in rows:
    print(f"{s}: p={p:.2f} outcome={o} (p-o)^2={(p - o) ** 2:.4f}")
print(f"Brier score over {len(rows)} predictions: {sum((p - o) ** 2 for _, p, o in rows) / len(rows):.4f}")
