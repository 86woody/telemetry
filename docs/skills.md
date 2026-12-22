# Skill versions and trajectory evaluations

[Home](../README.md) · [Configuration](configuration.md) · [Example specification](../examples/code-review/skill-spec.yaml)

A trajectory score measures the observed workflow. A separate outcome evaluation asks whether the answer was useful. This distinction comes from [Uber's skill evaluation approach](https://www.uber.com/us/en/blog/optimizing-ubers-agent-skills/).

## Try the example

After updating the checkout, install the new dependencies, reload the shell functions and recreate the Collector so it propagates the four new tags. Use the same checkout for capture and evaluation.

```zsh
cd ~/Workspace/harness-tools/telemetry
(cd evals && npm ci --ignore-scripts && npm test)
source ./otel.zsh
copilot-otel up
node evals/skills.mjs examples/code-review/skill-spec.yaml
```

The last command validates the YAML against the sibling SKILL.md and prints four resource tags. It does not install or invoke a skill. For a real run select an installed skill and a specification that describes it. The bundled example expects a skill called code-review and a task with unstaged changes. Adjust action names to your actual tool spans. Use a trusted test checkout.

```zsh
cd /path/to/test-repository
COPILOT_SKILL_SPEC="$HOME/Workspace/harness-tools/telemetry/examples/code-review/skill-spec.yaml" \
COPILOT_SKILL_FILE="$PWD/.github/skills/code-review/SKILL.md" \
copilot-full
```

Ask Copilot to use the code-review skill for one read-only review. Exit normally and allow at least a minute. Full capture can expose sensitive data in Phoenix. Use copilot-eval instead for tool-name-only specifications. Commands and structured arguments usually need full capture.

```zsh
copilot-evals skills
TRAJECTORY_ONLY=1 copilot-evals preview
TRAJECTORY_ONLY=1 copilot-evals run
```

Preview reports tracked and trajectoryScorable counts. The latter counts numeric overall verdicts, including failures. To restrict evaluation to one conversation add SESSION_ID to the command. To score continuously replace run with watch. To also evaluate completion, efficiency and instruction adherence, run copilot-evals run without TRAJECTORY_ONLY. This requires captured user text and the local judge. Checkpoint keys distinguish the two modes.

## How version tracking works

One specification per instrumented launch sets the expected skill for every turn. Prefer a fresh one-task session. Setting the variables does not force Copilot to use a skill. Untagged launches remain supported.

| Resource and span key | Meaning |
|---|---|
| eval.expected.skill | Name validated against SKILL.md YAML front matter |
| eval.skill.version | Author-supplied version string from the spec |
| eval.skill.hash | SHA-256 of the exact SKILL.md bytes at launch |
| eval.skill.snapshot | SHA-256 identifier of the local snapshot with validated spec, file hash and path digests |

The launcher reads the selected file once before Copilot starts. Supporting scripts and references are outside this digest. Bump the declared version for releases and compare file hashes to detect edits under the same label. The hash records the launch state. It cannot prove the bytes the agent read later.

The evaluator stores snapshots in evals/.skill-snapshots/ with restricted permissions. Keep them with processed.txt and back them up privately for historical analysis. The spec and any literals in its rules are present locally. File contents and raw skill paths are excluded from snapshots. Original Copilot events in Phoenix can still include a raw path. A missing or corrupted snapshot yields insufficient evidence. Restoring a missing snapshot changes the checkpoint key.

The skill report reads github.copilot.skill.invoked events, retaining plugin versions separately. It groups events by observed name, plugin, plugin version, match status, declared version and launch file hash. The displayed hash is shortened to 12 characters. Only launch_path rows show the launch revision. Paths must match the absolute configured file path or its resolved real path. The evaluator never opens a path supplied by a trace.

## Writing a specification

Use the [sample YAML](../examples/code-review/skill-spec.yaml) as a starting point. The [runtime schema](../evals/skills.mjs) rejects unknown fields, missing actions, duplicate entries, contradictory lists, cycles and mismatched front matter. YAML aliases are disabled. Use schema_version 1. Include a skill name, quoted version, owner and a goal. Use simple identifiers for action and tool names.

Each action matches any listed tool by exact name. Optional arguments are top-level scalar equality checks. Optional command_prefix compares the first tokens of a simple command string in the command argument. If both filters exist, both must match. For example

```yaml
actions:
  run_tests:
    tools: [bash, shell]
    command_prefix: [npm, test]
  inspect_issue:
    tools: [issue_read]
    arguments:
      method: get
trajectory:
  required: [inspect_issue, run_tests]
  order:
    - [inspect_issue, run_tests]
```

A prefix matches additional flags. Quotes or compound shell syntax cause the prefix matcher to abstain. It cannot recognize arbitrary wrappers, aliases or side effects. These checks describe observed activity and do not enforce permissions. A new workflow may need its own action aliases. Test both expected and undesired behaviors.

## Phoenix results

The original three evaluators remain active in normal mode. A batch containing tracked rows adds five CODE evaluators. Untracked rows in mixed batches receive labels without numeric trajectory scores. Trajectory-only batches select tracked rows and run just the five checks. They omit prompt text, answers, rule text, raw arguments and results from new examples, while keeping tool names, statuses, selected metadata, event summaries and scores. They still read original telemetry from Phoenix.

| Evaluation | Rule |
|---|---|
| skill_selection | One matching name and launch path passes. One different named skill fails. Missing, repeated or path-ambiguous events abstain. |
| required_actions | Fraction of required actions with a matching non-ERROR tool call. UNSET is treated as no recorded error. |
| forbidden_actions_avoided | Fraction of configured prohibitions respected. A forbidden attempt counts even on ERROR. |
| trajectory_ordering | Fraction of ordered pairs whose first qualifying calls completed in sequence. Overlap or unavailable times abstain. |
| trajectory | Strict pass when all configured checks pass. A known violation fails. Unresolved evidence otherwise abstains. |

Only tool calls starting at or after the single invocation event qualify, including subagent calls in the trace. This turn-level window cannot isolate unrelated work after the invocation. With no such tools the action checks abstain. Missing required actions fail when other calls are observable and arguments suffice. Missing evidence in a category with a known violation yields zero for that category. Optional empty categories are not_applicable. Look at labels, explanations and coverage before comparing scores. Dataset metadata contains skill_events and trajectory_scores. Scoring uses original arguments before any excerpt truncation.

## What remains experimental

The repo does not execute ablations. For a future comparison, freeze representative tasks and expected outcomes, replay with no skill and with two revisions in disposable environments, then compare blinded answers, tool behavior and root AI units. Keep model, tool permissions and starting commit constant. Repeat trials and track uncertainty. A launch tag alone is not evidence of causality.
