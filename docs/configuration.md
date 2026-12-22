# Configuration reference

[Home](../README.md) Â· [Operations](operations.md) Â· [Data flow](data-flow.md)

## Where to edit

Put personal defaults in ~/.zshrc before sourcing [otel.zsh](../otel.zsh). The launcher reads defaults when sourced. To change the server later, set COPILOT_PHOENIX_URL directly. Set variables before a command for one run. Ordinary shell variables suffice for the wrappers. Direct Node commands require exported variables. Restart a running worker to pick up changes.

```zsh
COPILOT_PROJECT=copilot-cli
COPILOT_PHOENIX_URL=http://localhost:6006
COPILOT_COHORT=baseline
LOOKBACK_HOURS=48
source "$HOME/Workspace/harness-tools/telemetry/otel.zsh"
```

Each public function runs in a subshell. The launcher passes arguments through to the Copilot executable. Bare `copilot` still uses its inherited environment. Remove old global OTEL exports if you want ordinary sessions to stay uninstrumented. The launcher replaces OTEL_RESOURCE_ATTRIBUTES for its child.

## Connections and local paths

| Setting | Default and behavior |
|---|---|
| COPILOT_OTEL_DIR | collector/ beside otel.zsh. Contains both YAML files, ca.pem and certs/. |
| COPILOT_EVAL_DIR | evals/ beside otel.zsh. Contains scripts, dependencies and processed.txt. |
| COPILOT_PHOENIX_URL | PHOENIX_ENDPOINT at source time, otherwise http://localhost:6006. The wrapper removes a trailing slash. |
| PHOENIX_ENDPOINT | Base URL used by the Node client. The wrapper sets it from COPILOT_PHOENIX_URL. Never append /v1/traces here. |
| PHOENIX_TRACES_URL | Full Collector destination. Defaults to http://host.docker.internal:6006/v1/traces for local Phoenix or the HTTPS base plus /v1/traces. An explicit value wins. Check the host before sending data. |
| PHOENIX_API_KEY | Optional bearer credential. The wrapper checks it first. The Collector needs the commented headers enabled in collector.yaml. |
| COPILOT_KEYCHAIN_SERVICE | Optional Keychain generic password service. The account must equal $USER. Only read when a key is absent. |
| LOCAL_UID, LOCAL_GID | Set by copilot-otel from id -u and id -g so the container can read the restricted private key. Compose defaults both to 1000 when invoked directly. |

For Phoenix Cloud use the HTTPS workspace base URL, for example `https://app.phoenix.arize.com/s/YOUR_SPACE`. When changing destinations, clear any earlier PHOENIX_TRACES_URL override and verify the credential belongs to the new server. The wrapper accepts HTTP only for localhost or 127.0.0.1 on port 6006 as the base URL.

## Skill settings

| Variable | Purpose |
|---|---|
| COPILOT_SKILL_SPEC | Opt into tracking with a trusted skill-spec.yaml for this launch. |
| COPILOT_SKILL_FILE | Installed SKILL.md. Defaults to the file beside the specification. |
| TRAJECTORY_ONLY | Set to 1 on preview, run or watch for tracked turns only, without Ollama. |

See [skill evaluation](skills.md) for snapshot retention, schema and scoring.

## Capture controls

| Setting | Effect |
|---|---|
| COPILOT_EXPORT | collector by default. file writes a separate local JSONL recording with no Phoenix delivery. |
| COPILOT_EVAL_CONTENT | 0 selects NO_CONTENT and legacy false. 1 selects SPAN_AND_EVENT and legacy true for tool definitions. copilot-full sets 1 for a single command. |
| COPILOT_OTEL_LOG_LEVEL | INFO by default. Use DEBUG temporarily when diagnosing export. Review logs for sensitive material before sharing. |
| LOOKBACK_HOURS | 24. Positive duration for both the worker and the skill report. |
| JUDGE_MODEL | qwen2.5:7b. Pull the same name in Ollama before scoring. |
| RULES_FILE | Optional readable text file. The wrapper resolves relative paths from your current directory. Its trimmed contents are uploaded to every selected example. |
| SESSION_ID | Optional exact conversation ID for evaluation batches. The skill report scans the project window. |

The launcher sets COPILOT_OTEL_ENABLED=true. For collector mode it selects COPILOT_OTEL_EXPORTER_TYPE=otlp-http, OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf, OTEL_EXPORTER_OTLP_ENDPOINT=https://127.0.0.1:4318 and OTEL_EXPORTER_OTLP_CERTIFICATE pointing to ca.pem. The local connection carries no Phoenix key. Conflicting trace/metric endpoint, header, protocol and CA overrides are cleared. File mode sets COPILOT_OTEL_FILE_EXPORTER_PATH under ~/.local/share/copilot-telemetry and COPILOT_OTEL_FILE_EXPORTER_MAX_BYTES to 104857600. Rotation does not delete old files.

## Resource and scope fields

Each row below is copied to the same key in dataset metadata when present. Values from OTEL_RESOURCE_ATTRIBUTES normally arrive as strings. The Zsh helper _copilot_attr percent-encodes special characters, including commas. Existing span values take precedence.

| Source | Span attribute | Meaning |
|---|---|---|
| COPILOT_PROJECT | openinference.project.name | Phoenix routing and read project, default copilot-cli |
| OTEL_SERVICE_NAME | service.name | github-copilot-cli |
| Fixed resource | service.namespace | ai-engineering |
| Fixed resource | deployment.environment.name | development |
| COPILOT_OTEL_SOURCE_NAME | otel.scope.name | Instrumentation scope, normally github.copilot |
| Fixed resource | eval.enabled | true, informational only |
| COPILOT_COHORT | eval.cohort | baseline or experiment group |
| COPILOT_SUITE | eval.suite | Optional task family |
| COPILOT_TASK_TYPE | eval.task.type | Optional task category |
| COPILOT_INSTRUCTIONS_VERSION | eval.instructions.version | Optional instruction revision label |
| COPILOT_AGENT_VERSION | eval.agent.version | Optional agent revision label |
| COPILOT_MCP_CONFIG | eval.mcp.config | Optional tool configuration label |
| COPILOT_DATASET_VERSION | eval.dataset.version | Optional source dataset label, separate from Phoenix version ID |
| COPILOT_GIT_TAGS=1 | eval.repository | Directory name of Git root |
| COPILOT_GIT_TAGS=1 | eval.git.branch | Current branch, omitted in detached HEAD |
| COPILOT_GIT_TAGS=1 | eval.git.commit | Starting HEAD if available. Uncommitted changes are excluded. |
| Spec name | eval.expected.skill | Intended skill for this launch |
| Spec version | eval.skill.version | Declared revision |
| SKILL.md | eval.skill.hash | SHA-256 of file bytes |
| Snapshot | eval.skill.snapshot | Local specification snapshot ID |
| COPILOT_RUN_TAG=1 | eval.run.id | Random UUID for one CLI process, independent of conversation ID |

For example, run `COPILOT_COHORT=v2 COPILOT_GIT_TAGS=1 COPILOT_RUN_TAG=1 copilot-full` from a trusted project. These labels describe the run. Change the actual skill or instructions separately. Git metadata and unique identifiers are opt-in. The evaluator does not filter by cohort or eval.enabled.
