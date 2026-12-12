# Routed Harness: a cache-aware model router for the Pi coding agent

Copperline's router for [Pi](https://pi.dev). It runs as a Pi extension and picks the model and thinking level:
- before every LLM call;
- for every sub-task handed to a fresh context.

It prices each switch against the warm prompt cache. It explains itself with `/route`, a receipt and JSONL
decision traces, and one command switches it off. It is evaluated on SWE-rebench through Harbor.

| Document | What it holds |
|---|---|
| [POLICY.md](POLICY.md) + [policy/policy.yaml](policy/policy.yaml) | The rules, in plain words and as the file the router reads |
| [DESIGN.md](DESIGN.md) | Engines, levels, switch-cost model, context integrity, how Req. 9 was tested |
| [RESULTS.md](RESULTS.md) | A, B and Best on the held-out ids ([HELDOUT.md](HELDOUT.md)) |
| [FAILURES.md](FAILURES.md), [PREDICTIONS.md](PREDICTIONS.md) | What went wrong, scored against the interim predictions |
| [CLAIMS.md](CLAIMS.md), [KNOWN_GAPS.md](KNOWN_GAPS.md) | What we claim, how sure we are, and what we know is missing |
| [MEMO.md](MEMO.md) | One page for Copperline's VP of Engineering |
| [experiments/](experiments/) | E0–E11: observations of the providers and of Pi, a sub-task run, the second engine, the key guard, and a check of two held-out tasks with the reference solution |
| [interim/](interim/) | The Sim Hours world and scenarios (interim submission) and the feedback on them |

## Versions

| Part | Version |
|---|---|
| Pi | `@earendil-works/pi-coding-agent` **1.8.0** (each router trace's `session_start` record logs the version found at run time) |
| Harbor | **0.28.0**, environment `podman` |
| Agent adapter | Harbor's built-in `pi` agent, subclassed in [`harbor_ext/routed_pi.py`](harbor_ext/routed_pi.py) (`RoutedPi`). It adds our model pool, installs Pi 1.8.0 from a local bundle and, for Best, loads the plugin. All three configurations use this same adapter |
| Dataset | `swe-rebench/swe-rebench-leaderboard` (Harbor registry) |
| Models | Policy 1.1.0 pool ([`policy/policy.yaml`](policy/policy.yaml)): `meta/muse-ember-1.1` (Meta Model API, defined in [`pi-config/models.json`](pi-config/models.json)), `google/gemini-3.5-flash-lite` (Pi's built-in Google provider). Two providers: Meta and Google. Actual spend is $0 (free tiers); costs in our files are reference costs at list prices |
| Node | ≥ 22.19 (Pi's requirement). Tests use Node's built-in type stripping |

## Install the plugin into Pi (one command)

```bash
npm install -g --ignore-scripts @earendil-works/pi-coding-agent@1.8.0 && (cd plugin/router && npm ci --ignore-scripts) && pi install ./plugin/router
```

- `pi install` registers the package's `pi.extensions` entry (`plugin/router/index.ts`).
- To load it for one run only: `pi -e plugin/router/index.ts`.
- Pi has no permission prompts, so run it in a container. [`scripts/pi_local.sh`](scripts/pi_local.sh) runs Pi 1.8.0 in a podman sandbox (`container/Containerfile`) with only the provider key inside.
- The model pool: copy `pi-config/models.json` to Pi's agent directory and set `META_API_KEY` and `GEMINI_API_KEY`.

## Run a configuration through Harbor (one command)

```bash
scripts/run_config.sh A|B|Best <ids-file> [jobs-dir] [n-concurrent]     # e.g. scripts/run_config.sh Best HELDOUT.md
```

| Config | Model | Plugin |
|---|---|---|
| A | `google/gemini-3.5-flash-lite` pinned, Pi's default thinking (medium) | no |
| B | `meta/muse-ember-1.1` pinned | no |
| Best | starts on `meta/muse-ember-1.1`, engine `rules` | yes |

- One-time setup, before the first run:
  - `scripts/prep_pi_bundle.sh` builds `build/pi-bundle-1.8.0.tar.gz`, Node 22 and Pi 1.8.0 taken from the pinned sandbox image (`podman build -t localhost/trp-pi:1.8.0 container/`). The adapter copies this bundle into each task container. Harbor's default install downloads nvm, Node and Pi there instead, which failed or hung in two of our smoke trials.
  - Run `(cd plugin/router && npm ci --ignore-scripts)` so the plugin's `node_modules` are uploaded with it.
- It reads the keys from `.env` (see `.env.example`). Only the keys of the providers a run uses enter the task container: `GEMINI_API_KEY` for A, `META_API_KEY` for B, both for Best.
- It runs `harbor run -d swe-rebench/swe-rebench-leaderboard -e podman -a harbor_ext.routed_pi:RoutedPi --ak version=1.8.0 …`.
- `Best-judge` runs the second engine. It is not part of RESULTS.md.
- `scripts/rerun_tasks.sh <config> <task-id>…` repeats tasks whose attempt was cut short by infrastructure, with the agent time limit doubled (RESULTS.md, "Rerun rule").
- Every configuration loads the **pacer** (`plugin/router/pacer.ts`, limits in `pi-config/rate-limits.json`). It waits before a call that would break a free tier's per-minute limit, and never changes a request. It is needed for free tiers only.
- After the runs:
  - `python3 scripts/collect_runs.py` copies run files to `runs/` and decision records to `traces/`, and removes any key value found in `.env`;
  - `python3 scripts/compute_results.py --write` writes the RESULTS.md table;
  - `python3 scripts/check_estimates.py --write` compares the router's estimates with reported usage;
  - `python3 scripts/brier.py` scores the predictions.

## Keeping keys safe

Two guards, both added after the held-out runs (why: FAILURES.md, "Failures around the plugin"):

- **While the agent runs:** [`plugin/router/guard.ts`](plugin/router/guard.ts) loads with the plugin, in every configuration and in sub-tasks.
  - Shell commands run without any variable whose name looks like a key, token, secret or password. Pi keeps them for its own API calls.
  - Reading `.env`, private keys or a process's environment is blocked, and the agent is told why.
  - A key that still appears in a tool's output is replaced with `[REDACTED name]` before the session or a model sees it.
- **Before a commit or push:** `git config core.hooksPath .githooks` (once per clone) turns on [`scripts/check_secrets.py`](scripts/check_secrets.py). It refuses a commit or push that contains a value from `.env`, text shaped like a real key, or a private file. `python3 scripts/check_secrets.py` checks the whole repository.

## Using it

- **`/route [N]`** explains the last N decisions in plain words: model, rule, and the stay vs switch estimate.
- **`/route off`** pins `google/gemini-3.5-flash-lite` (configuration A's model) until **`/route on`**. You can also start with `--route-off` or `ROUTER_OFF=1`.
- **Receipt:** at the end of each task, a notice and `receipt-*.txt` show the model mix, cost, cache hit rate, switches and the pinned-to-A **estimate**.
- **Traces:** one JSONL record per decision in `$ROUTER_TRACE_DIR` (default `~/.pi/router-traces`).
- **Engine:** `ROUTER_ENGINE=rules` (default) or `llm-judge`. The policy file does not change.

## Tests

```bash
cd plugin/router && npm test
```

The tests cover:
- the loader failing closed;
- the brief's 60k-token switch example;
- floors holding against injected text;
- engines swapping with the policy file unchanged;
- the kill switch;
- step-up, step-down and gate rules;
- the signals;
- the second engine failing safely on an unusable answer;
- the key guard: what it hides, blocks and leaves alone.

## Credits and what is ours

| Part | Origin |
|---|---|
| `plugin/router/src/subtask.ts` | The spawn-and-parse pattern (`pi --mode json -p --no-session`, summing `message_end` usage) follows Pi's `examples/extensions/subagent/index.ts` (MIT, Pi 1.8.0). The spec format, floor inheritance, the one-at-a-time gate and folding child usage into the parent with `pi.appendUsage` are **ours** |
| `harbor_ext/routed_pi.py` | Subclasses Harbor's `harbor.agents.installed.pi.Pi` (Apache-2.0). `run()` mirrors the parent's command line (the log filter is imported from it). The pool config, plugin upload and router environment are **ours** |
| `plugin/probe/` | **Ours**: the observation probe used for E0–E6 |
| Everything else in `plugin/router/`, `policy/`, `scripts/`, `experiments/` | **Ours** |
| `yaml` npm package 2.9.1 (ISC) | Dependency of the policy loader. 2.8.x has advisory GHSA-48c2-rrv3-qjmp, so we pinned the fixed version |

We read but did not copy pi-jev-router or any other router.
