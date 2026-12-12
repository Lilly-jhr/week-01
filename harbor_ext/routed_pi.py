"""Harbor 0.28.0 agent adapter: Harbor's built-in `pi` agent plus our model pool and router plugin.

One adapter runs all three configurations so they differ only in what the brief says they differ in:
  A    -m google/gemini-3.5-flash-lite (pinned strongest, Pi's default effort; no router)
  B    -m meta/muse-ember-1.1          (pinned cheapest; no router)
  Best -m meta/muse-ember-1.1 --ak router=true [--ak engine=rules|llm-judge]

What it changes relative to harbor.agents.installed.pi.Pi (whose run() it otherwise mirrors):
  * installs Node 22 + Pi 1.8.0 from build/pi-bundle-1.8.0.tar.gz instead of downloading them;
  * writes pi-config/models.json (adds the meta provider; google is built into Pi) as Pi's models.json;
  * passes only the API keys the run needs (see _key_env) from the host environment into the agent;
  * every configuration loads plugin/router/pacer.ts (free-tier per-minute limits; never changes a request);
  * for Best: uploads plugin/router (with its node_modules) and policy/ to /opt/router and adds
    `--extension /opt/router/plugin/router/index.ts`; router traces go to <agent logs>/router/,
    which Harbor copies back into the trial directory.
Usage: harbor run ... -a harbor_ext.routed_pi:RoutedPi --ak version=1.8.0 [--ak router=true]
"""
from __future__ import annotations

import os
import re
import shlex
import uuid
from pathlib import Path, PurePosixPath

from pydantic import Field

from harbor.agents.installed import pi as pi_mod
from harbor.agents.installed.pi import Pi, PiOptions

REPO = Path(__file__).resolve().parents[1]
KEY_VARS = {"modelstudio": "DASHSCOPE_API_KEY", "meta": "META_API_KEY", "google": "GEMINI_API_KEY"}
REMOTE_ROUTER = PurePosixPath("/opt/router")
CONFIG_DIR = pi_mod._REMOTE_PI_CONFIG_DIR
PI_CLI = "/opt/pi/lib/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js"


class RoutedPiOptions(PiOptions):
    router: bool = Field(default=False, description="Load the Copperline router plugin (configuration Best)")
    engine: str = Field(default="rules", description="Router engine: rules | llm-judge")


class RoutedPi(Pi):
    options_model = RoutedPiOptions
    options: RoutedPiOptions

    @property
    def _router(self) -> bool:
        return bool(self.options.router)

    @property
    def _engine(self) -> str:
        return self.options.engine

    @staticmethod
    def name() -> str:
        return "pi"  # same agent as Harbor's; the plugin is the only difference

    async def install(self, environment) -> None:
        """Install Node 22 + Pi 1.8.0 from a host-built bundle (scripts/prep_pi_bundle.sh).

        Harbor's default install downloads nvm, Node and Pi inside every task container. In our
        smoke trials that failed once (exit 1) and hung past an 18-minute limit once. The bundle is
        built from the pinned image localhost/trp-pi:1.8.0, so every configuration runs the same
        Pi 1.8.0 and no trial depends on the network for setup. Applied identically to A, B, Best.
        """
        bundle = REPO / "build" / "pi-bundle-1.8.0.tar.gz"
        if not bundle.exists():
            raise FileNotFoundError(f"{bundle} missing: run scripts/prep_pi_bundle.sh")
        await environment.upload_file(bundle, "/tmp/pi-bundle.tar.gz")
        await self.exec_as_root(
            environment,
            command=(
                "set -e; mkdir -p /opt/pi && tar xzf /tmp/pi-bundle.tar.gz -C /opt/pi && rm -f /tmp/pi-bundle.tar.gz && "
                "ln -sf /opt/pi/bin/node /usr/local/bin/node && "
                f"ln -sf {PI_CLI} /usr/local/bin/pi && chmod -R a+rX /opt/pi && node --version && pi --version"
            ),
        )

    def get_version_command(self) -> str | None:
        return "pi --version"

    @classmethod
    def check_model_credentials(cls, connection, *, kwargs, env, explicit_env=None):
        # Keys are checked per run in run(): which ones are needed depends on the model and router.
        return None

    def _key_env(self, provider: str) -> dict[str, str]:
        """Only the API keys the run needs enter the container: the pinned model's provider, plus
        every provider in the policy's tiers when the router is on. Keys come from the host env."""
        providers = {provider}
        if self._router:
            policy = (REPO / "policy" / "policy.yaml").read_text()
            providers |= set(re.findall(r"^\s+model:\s*([a-z0-9-]+)/", policy, re.M))
        env = {}
        for prov in sorted(providers):
            var = KEY_VARS.get(prov)
            if var is None:
                raise ValueError(f"no API key variable known for provider {prov!r}")
            if not os.environ.get(var):
                raise ValueError(f"{var} is not set in the environment running harbor (provider {prov})")
            env[var] = os.environ[var]
        return env

    async def run(self, instruction, environment, context) -> None:
        if not self.model_name or "/" not in self.model_name:
            raise ValueError("model must be provider/model, e.g. meta/muse-ember-1.1")
        provider, model_id = self.model_name.split("/", 1)
        env = self._key_env(provider)

        await self._ensure_config_dir(environment)
        await self._upload_config_text(
            environment,
            content=(REPO / "pi-config" / "models.json").read_text(),
            remote_path=(CONFIG_DIR / "models.json").as_posix(),
            filename="models.json",
        )

        # Every configuration loads the guard first (plugin/router/guard.ts): it keeps the keys out of the
        # agent's shell and out of tool output. It was added after the held-out runs.
        # Every configuration also loads the pacer (plugin/router/pacer.ts): it keeps Pi inside the free
        # tier's per-minute limits and never changes a request. Only Best also loads the router.
        await self.exec_as_root(environment, command=f"mkdir -p {REMOTE_ROUTER}/plugin {REMOTE_ROUTER}/pi-config")
        await environment.upload_dir(REPO / "plugin" / "router", (REMOTE_ROUTER / "plugin" / "router").as_posix())
        await environment.upload_file(REPO / "pi-config" / "rate-limits.json", (REMOTE_ROUTER / "pi-config" / "rate-limits.json").as_posix())
        env["PACER_LIMITS"] = (REMOTE_ROUTER / "pi-config" / "rate-limits.json").as_posix()
        env["PACER_TRACE_DIR"] = (self.environment_logs_dir / "pacer").as_posix()
        env["PACER_RESUME"] = "0" if self._router else "1"  # in Best the router's R-FAILOVER resumes
        env["GUARD_TRACE_DIR"] = (self.environment_logs_dir / "guard").as_posix()
        extension_args = "".join(f"--extension {shlex.quote((REMOTE_ROUTER / 'plugin/router' / f).as_posix())} " for f in ("guard.ts", "pacer.ts"))
        if self._router:
            await environment.upload_dir(REPO / "policy", (REMOTE_ROUTER / "policy").as_posix())
            extension_args += f"--extension {shlex.quote((REMOTE_ROUTER / 'plugin/router/index.ts').as_posix())} "
            env["ROUTER_ENGINE"] = self._engine
            env["ROUTER_TRACE_DIR"] = (self.environment_logs_dir / "router").as_posix()
            if os.environ.get("ROUTER_OFF"):
                env["ROUTER_OFF"] = os.environ["ROUTER_OFF"]

        await self.exec_as_root(environment, command=f"chmod -R a+rX {REMOTE_ROUTER}")
        cli_flags = self.build_cli_flags()
        if cli_flags:
            cli_flags += " "
        output_path = self.environment_logs_dir / self._OUTPUT_FILENAME
        session_dir = self.environment_logs_dir / self._SESSIONS_DIRECTORY
        self._session_usage_start = {}

        shell_var = f"pi_instruction_{uuid.uuid4().hex}"
        env_var = shell_var.upper()
        env[env_var] = instruction
        log_path = shlex.quote(str(output_path))
        await self.exec_as_agent(
            environment,
            command=(
                f'{shell_var}="${env_var}"; unset {env_var}; '
                "export PATH=/usr/local/bin:$PATH; "
                f"mkdir -p {shlex.quote(str(session_dir))} && "
                "{ status=$(exec 3>&1; { "
                f'printf "%s" "${shell_var}" | '
                f"PI_CODING_AGENT_DIR={shlex.quote(CONFIG_DIR.as_posix())} pi --print --mode json "
                f"--session-dir {shlex.quote(str(session_dir))} "
                f"--provider {shlex.quote(provider)} --model {shlex.quote(model_id)} "
                f"{extension_args}{cli_flags}"
                '3>&- 2>&1; echo "$?" >&3; } | '
                f"node -e {shlex.quote(pi_mod._PI_LOG_FILTER)} 3>&- > {log_path}"
                ") || status=$?; "
                'if [ "$status" != 0 ]; then '
                f"tail -c 8192 {log_path} >&2; "
                'exit "${status:-1}"; fi; }'
            ),
            env=env,
        )
