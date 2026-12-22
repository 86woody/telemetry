# Telemetry

Capture GitHub Copilot CLI traces in Phoenix, expose metrics to Prometheus, and evaluate recorded turns. This repo targets macOS and Zsh with Phoenix 23.1.0, @arizeai/phoenix-client 7.18.2 and Collector Contrib 0.140.0.

## Documentation

| Goal | Guide |
|---|---|
| Configure shell variables, authentication, Git tags and Phoenix endpoints | [Configuration reference](docs/configuration.md) |
| Understand traces, skill events, metrics and dataset fields | [Data flow](docs/data-flow.md) |
| Score recorded turns and interpret results | [Evaluation guide](evals/README.md) |
| Verify a deployment, resolve errors or roll back | [Operations](docs/operations.md) |
| Find a source file, run checks or add an evaluator | [Development](docs/development.md) |
| Track versions, write specifications and score tool trajectories | [Skill evaluations](docs/skills.md) |

## Get the code

The default branch is `master`. On a new Mac, use one of the following commands in an empty destination. A Git bundle includes the commit history. After cloning a bundle, point origin at the GitHub repository.

```zsh
mkdir -p ~/Workspace/harness-tools
cd ~/Workspace/harness-tools
git clone ~/Downloads/telemetry.bundle telemetry
git -C telemetry remote set-url origin https://github.com/86woody/telemetry.git
```

Once the remote contains the code, you can instead run `git clone --branch master https://github.com/86woody/telemetry.git ~/Workspace/harness-tools/telemetry`.

## First run

Install GitHub Copilot CLI, Docker Desktop, Node.js 22 or 24 LTS with npm, and mkcert. Start Docker Desktop. Use an existing Phoenix server. Install Ollama for LLM scoring only.

```zsh
cd ~/Workspace/harness-tools/telemetry
zsh setup.zsh
source ./otel.zsh
copilot-otel up
copilot-otel status
copilot-eval
```

Setup runs npm ci and synthetic tests, then generates local TLS files if missing. It does not add a system trust anchor. To reuse existing certs, copy your matching ca.pem and certs directory into collector/ first. For persistence replace the old launcher source line in ~/.zshrc with

```zsh
source "$HOME/Workspace/harness-tools/telemetry/otel.zsh"
```

Defaults assume Phoenix at http://localhost:6006 on the Mac. The container connects via host.docker.internal. For a hosted server set COPILOT_PHOENIX_URL to the HTTPS base URL, including any workspace path, without /v1/traces. For authentication uncomment the two header lines under otlphttp/phoenix in collector/collector.yaml. Set COPILOT_KEYCHAIN_SERVICE to the name of a Keychain generic password with account $USER, or supply PHOENIX_API_KEY in your environment. The Collector receives the key via Compose. Keep secrets out of tracked files. Recreate the Collector with copilot-otel up after changes.

## Track a skill

See the [skill evaluation guide](docs/skills.md) and [code review example](examples/code-review/skill-spec.yaml). Point the launcher at a trusted specification and its installed SKILL.md. Use a single-skill session. To evaluate without Ollama, run the following after installing dependencies and starting the Collector.

```zsh
COPILOT_SKILL_SPEC=/path/to/skill-spec.yaml COPILOT_SKILL_FILE=/path/to/SKILL.md copilot-eval
# After the session ends and the spans are at least one minute old
TRAJECTORY_ONLY=1 copilot-evals preview
TRAJECTORY_ONLY=1 copilot-evals run
```

Tool-name checks work with metadata. Matching on command arguments may require full capture. The new launcher records an expected version. The evaluator checks actual invocation events before attributing actions.

## Record and evaluate

Run Copilot from your target repository. Metadata mode is the default. Full capture can store prompts, source, file contents and credentials in Phoenix. The pipeline does not redact secrets. Use a trusted test project and restrict access to datasets and experiments.

```zsh
copilot-eval                         # metadata
COPILOT_EXPORT=file copilot-eval    # local JSONL only
COPILOT_COHORT=baseline COPILOT_GIT_TAGS=1 COPILOT_RUN_TAG=1 copilot-full
copilot-otel metrics
LOOKBACK_HOURS=168 copilot-evals skills
copilot-evals preview
```

Allow at least a minute after a turn ends. Start Ollama and pull the local model before running evaluations.

```zsh
ollama pull qwen2.5:7b
copilot-evals run
# Alternatively run one foreground worker every five minutes
copilot-evals watch
```

Use copilot-otel logs for troubleshooting and copilot-otel down to stop the local Collector. The metrics endpoint at http://127.0.0.1:9464/metrics needs a separate scraper for history. The Collector sends traces to Phoenix and promotes selected resource attributes onto spans. Configure optional metadata using the variables at the top of otel.zsh. Labels describe experiments but do not change the skills themselves.

## Evaluation scope

[Evaluation guide](evals/README.md) covers filters, scoring and checkpoint behavior. npm test in evals/ uses mock data. The skill report counts recorded invocation events across all spans in the project window. It does not read SESSION_ID or report prompt content. Plugin versions can differ from skill revisions. Zero events can mean missing instrumentation.

The evaluator creates a dataset per batch and scores task completion, tool efficiency and instruction adherence on historical requests. It does not rerun the agent. Existing checkpoint hashes can be copied from a previous install into evals/processed.txt to avoid duplicate evaluations.

[Skill evaluations](docs/skills.md) covers the implemented trajectory scores and proposed controlled experiments.

## References

- [GitHub Copilot telemetry](https://docs.github.com/en/copilot/reference/enterprise-administrators/opentelemetry-reference)
- [Phoenix GenAI conversion](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v23.1.0/src/phoenix/trace/gen_ai/conversion.py)
- [Phoenix experiments](https://arize.com/docs/phoenix/get-started/get-started-experiments)
