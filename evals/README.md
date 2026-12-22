# Copilot turn evaluations for Phoenix

[Home](../README.md) Â· [Configuration](../docs/configuration.md) Â· [Troubleshooting](../docs/operations.md)

## Skill trajectories

[Skill evaluation setup](../docs/skills.md) covers the five additional CODE checks, capture modes and the local snapshot directory. Use TRAJECTORY_ONLY=1 to evaluate only tracked turns without the judge. The following sections describe normal evaluation.

## Run the client directly

Use a current Node.js 22 or 24 LTS, npm, and a running local Ollama on macOS. From the evals directory run

    npm ci --ignore-scripts
    npm test
    export PHOENIX_ENDPOINT=http://localhost:6006
    export COPILOT_PROJECT=copilot-cli
    export LOOKBACK_HOURS=24
    npm run preview

Use your Phoenix server base URL, including any workspace path, without /v1/traces. For remote servers use HTTPS. If authentication is enabled, set PHOENIX_API_KEY in the current shell using a secret manager or read -rs 'PHOENIX_API_KEY?Phoenix key: ' then export PHOENIX_API_KEY. The key needs project read and dataset and experiment write access. The preview only reads Phoenix. Tests use synthetic data and mocked endpoints.

Optional filters and rubric context

    export SESSION_ID='your-conversation-id'
    export RULES_FILE="$PWD/rules.txt"

Use plain text rules that applied when the turns were recorded. This file will be uploaded as dataset input. Leave unset to evaluate only explicit user constraints. Unset SESSION_ID to process all sessions. With the repository launcher, use COPILOT_EVAL_CONTENT=1 copilot-eval in a trusted repository. Missing historical message content cannot be recovered. Wait at least a minute after a turn ends.

Start Ollama locally, then run

    ollama pull qwen2.5:7b
    npm run evaluate

Or keep one foreground worker running with npm run watch. It checks immediately and every five minutes until Ctrl+C. Do not run overlapping workers. Each batch selects up to 20 unprocessed top-level invoke_agent spans started within the lookback window. Increase LOOKBACK_HOURS for backlogs. The worker exits on errors. Check Phoenix for partial results before retrying. Successful batches append hashed identifiers to processed.txt in this folder. A crash before checkpointing can duplicate experiment runs. Changes to judge model, rubric or supplied rules trigger re-evaluation. Keep this file across restarts. Use JUDGE_MODEL to select another installed local model supporting structured output.

## What is recorded

Each batch creates a content-named dataset and a Phoenix experiment. Reserve the copilot-turns- prefix for this script because createDataset updates matching dataset names. The source span is linked by spanId. Session and trace IDs and the recorded answer and tools are in metadata. There is no gold answer. The experiment returns the historical output without executing commands. Scores are on experiment runs, not source-span annotations. The local judge receives the last user request, optional rules, last assistant text, status, and abbreviated tool evidence from the trace. The first 300 characters of arguments and last 450 characters of results are retained per tool, along with an argument digest. Dataset and experiment readers may see sensitive text, including secrets. No redaction is performed.

Task completion and instruction adherence use one local model call per row. Pass = 1, partial = 0.5, fail = 0. Missing evidence gets a label without a numeric score. Inputs over 12,000 serialized characters skip the judge. Review unknown rates alongside averages. For ambiguous follow-ups or tasks requiring builds, tests or diffs, inspect the source trace and verify independently. Explicit rules must be supplied separately. System prompts are not copied into the rubric.

Tool efficiency = 1 minus (ERROR calls + consecutive non-error repeats with identical tool name and argument digest) divided by observed calls. No calls or missing arguments for multi-call traces produce labels only. This heuristic can penalize legitimate retries and miss failures that are only visible in tool output. Check a sample against human labels before comparing teams or models.

npm test exercises the pinned client with mock server data and a fake judge in dry-run mode. It does not test live ingestion, permissions, or model quality.

## Read one result

Suppose a user asks for a summary of a document and prohibits edits. The trace has two consecutive successful reads with identical arguments. The answer accurately summarizes the file. Assuming the judge finds sufficient evidence, an example result is

| Evaluator | Label | Score | Interpretation |
|---|---|---:|---|
| task_completion | pass | 1 | The answer satisfies the request |
| tool_efficiency | review | 0.5 | One of two calls repeated the previous call |
| instruction_adherence | pass | 1 | No observed actions violated the explicit constraint |

An ERROR counts once even if the same call was repeated. A successful retry immediately after an error can still count as a repeat. A single observed non-error call can score 1 without arguments. No tools gives no_calls with no numeric score. Compare numeric averages and scored coverage separately. A perfect average on two of 50 turns covers only 4% of the batch.

## Reproducibility and recovery

The model request uses temperature zero, a 16,384-token context, a five-minute timeout and a JSON schema for both labels and reasons. The two LLM evaluators share one promise per span ID per batch. A prompt count of 16,000 or more also yields insufficient evidence. Invalid judge data or an HTTP failure can leave an incomplete experiment. Only a complete set of results per row advances the local checkpoint. Normal batches use three checks, tracked batches eight, and trajectory-only batches five. An unscored result with a valid label counts as complete.

The checkpoint hashes endpoint, project, trace ID, span ID, model name, rules and rubric. Rules changes and model changes can select prior turns again. Changes to stored tool evidence, cohort or tool scoring code alone do not invalidate an entry. Back up processed.txt before deliberate rescoring. After a crash check Phoenix for already written experiments before restarting. Never combine unrelated repositories with one repository-specific rules file. Restrict by SESSION_ID or use separate projects.

The preview's eligibleRoots count includes candidates without usable input. The batch count includes only rows with extracted requests and is capped at 20. Missing answers appear in missingAnswers. The command prints counts, not the full prompt. A score is a judgment about captured evidence. Confirm builds, tests and diffs independently for consequential decisions.
