# Maintaining the repository

[Home](../README.md) Â· [Data flow](data-flow.md) Â· [Skill evaluations](skills.md)

## Source map

| File | Responsibility |
|---|---|
| setup.zsh | Check local prerequisites, install dependencies, run tests and create missing TLS material |
| otel.zsh | Public shell commands and command-scoped environment. _copilot_phoenix_env resolves endpoints and credentials. _copilot_attr encodes resource values. |
| collector/compose.yaml | Container image, host bindings, UID/GID, mounts and environment |
| collector/collector.yaml | TLS receiver, span transforms, batching and separate metrics and traces exporters |
| evals/package.json | npm commands and pinned direct client version |
| evals/package-lock.json | Resolved dependency versions and integrity values used by npm ci |
| evals/evaluate.mjs | Parse messages, build examples, score tool usage, call the judge, run batches and checkpoint |
| evals/skills.mjs | Validate YAML, hash files, persist and verify snapshots, normalize skill events |
| evals/trajectory.mjs | Match observed actions and calculate five trajectory checks |
| evals/trajectory.test.mjs | Test schema, integrity, scoring, privacy and ambiguous evidence |
| examples/code-review/ | Example SKILL.md and matching specification for read-only reviews |
| evals/skill-report.mjs | Scan span events with cursor pagination, group by skill and report coverage |
| evals/test.mjs | Exercise the pinned SDK with mock Phoenix requests and a fake judge |
| evals/skill-report.test.mjs | Check pagination, overlapping pages, missing names, event counts and path exclusion |
| .gitignore | Keep secrets, local data and dependencies out of routine Git staging |
| .gitattributes | Normalize text to LF so shell scripts work across platforms |

## Verify changes

From the repository root run the following. The mocked tests do not require a Phoenix server, Ollama or real traces.

```zsh
zsh -fn otel.zsh
zsh -fn setup.zsh
(cd evals && npm ci --ignore-scripts && npm test)
docker compose -f collector/compose.yaml config --quiet
git diff --check
```

To validate OTTL, use Collector Contrib matching the image in compose.yaml. With the local TLS files present, the following uses a temporary container and publishes no ports.

```zsh
LOCAL_UID="$(id -u)" LOCAL_GID="$(id -g)" \
  docker compose -f collector/compose.yaml run --rm --no-deps \
  collector validate --config=/etc/otelcol/config.yaml
```

Compose validation checks the container configuration only. Collector validation checks the pipeline. Follow both with the [end-to-end checklist](operations.md) against a disposable test project. Verify upload permissions and scoring separately. The mock tests do not measure judge accuracy.

## Extend the system

**Add an evaluation tag.** Encode the new resource value in copilot-eval. In transform/copilot copy it only when present and the span key is absent. Add the same key to evaluationKeys in evaluate.mjs and the mock tags in test.mjs. Verify a value containing spaces and commas, an absent tag, a false value and a span override. Do not put secrets or raw user prompts into tags.

**Add an evaluator.** Define the unit of evaluation and required evidence. Register an asExperimentEvaluator with a stable name and kind in evaluators(). Return a label and explanation without score when evidence is inadequate. The result count is derived from the selected evaluator list. Update tests for each mode. Extend test.mjs and version the scoring logic. Changing JavaScript efficiency logic alone does not invalidate old checkpoints. Use a separate evaluation checkout or intentionally migrate the checkpoint key before rescoring.

**Change the judge.** Choose a local model supporting structured outputs and update JUDGE_MODEL. To change the response shape, update item, format, rubric and result validation together. Compare with human labels on a held-out set. Record model revision externally if you reuse a mutable tag.

**Upgrade dependencies.** Pin the new direct package with npm install --save-exact from evals/, review the lockfile and check server compatibility. Validate the API version lookup, span filters, dataset upload behavior, experiment result count and pagination. For a Collector change review the pinned image and [transform processor documentation](https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/v0.140.0/processor/transformprocessor/README.md).

## Sharing changes

The primary branch is master. Before sharing, run git status --short and git diff --cached. Keep credentials, certificates, user transcripts, private repository names and production trace dumps out of commits. Use synthetic test data. Document any new environment settings and changes to scoring or stored fields.
