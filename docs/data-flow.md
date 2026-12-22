# How a request becomes an evaluation

[Home](../README.md) Â· [Configuration](configuration.md) Â· [Scoring](../evals/README.md)

```mermaid
flowchart TD
  Z[Zsh launcher] --> C[Copilot CLI]
  C -->|file mode| F[Local JSONL]
  C -->|OTLP HTTPS| R[Collector receiver]
  R --> T[Trace transform and batch]
  R --> M[Metric batch]
  M --> P[Prometheus scrape endpoint]
  T --> H[Phoenix traces]
  H --> S[Read-only skill report]
  H --> D[Turn dataset]
  D --> E[Phoenix experiment]
  E --> J[Local Ollama judge]
  E --> K[JavaScript tool checks]
  J --> A[Experiment evaluations]
  K --> A
```

## Boundaries and identifiers

A **launch** is one CLI process. A **session** is a conversation identified by gen_ai.conversation.id, typically exposed as session.id. Each top-level **turn** normally has an invoke_agent root, model calls and tool spans linked by trace ID and parent span ID. Plan and nested agent spans may sit between the root and tools. One turn can invoke multiple skills. A **dataset example** links the root through its OpenTelemetry span ID. A Phoenix experiment creates its own runs. Keep the original trace ID in example metadata to investigate an answer.

## Collector walkthrough

[compose.yaml](../collector/compose.yaml) runs one pinned Contrib container. Only ports 4318 and 9464 are published on host loopback. The receiver listens on all interfaces inside the container to accept Docker forwarding. Configuration and certificates use read-only mounts. The CA private key must never be mounted. Docker Desktop resolves host.docker.internal back to the Mac.

[collector.yaml](../collector/collector.yaml) has four functional sections.

1. **Receiver.** OTLP HTTP accepts TLS on 4318. Copilot adds /v1/traces and /v1/metrics to its base endpoint. The local certificate covers 127.0.0.1. There is no gRPC or logs pipeline.
2. **Processors.** transform/copilot runs OTTL on each span. It assigns CHAIN to an otherwise unclassified plan, copies an explicit list of resource attributes and reads the instrumentation scope. A second conditional group fills missing input.value and output.value from string message arrays on invoke_agent only. The MIME type is application/json. These fields can hold entire arrays. Original GenAI fields stay available for Phoenix. error_mode ignore lets a runtime transformation error pass through, so inspect logs and sampled spans for missing fields. Invalid syntax can still prevent startup.
3. **Exporters.** otlphttp/phoenix posts traces to the full traces_endpoint. Set authentication headers in this exporter if needed. prometheus exposes a pull endpoint on 9464. Resource conversion is disabled to avoid adding high-cardinality attributes to every metric series. Some resource metadata can still appear on target_info. Install a separate scraper for retention.
4. **Service.** The traces pipeline runs transform then batch. The metrics pipeline runs batch only. Batch groups work in memory. There is no durable spool. Restarting a container can lose in-flight telemetry.

Phoenix 23.1.0 handles common GenAI field conversions at ingestion. It can infer AGENT, TOOL and LLM kinds, structure supported messages and expose token counts. It preserves explicitly supplied OpenInference values. See the tagged [conversion code](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v23.1.0/src/phoenix/trace/gen_ai/conversion.py) and [decoder](https://github.com/Arize-ai/phoenix/blob/arize-phoenix-v23.1.0/src/phoenix/trace/otel.py). A Collector change affects newly received spans only.

## Example from a trusted test repository

Ask Copilot to read the README and summarize it without edits. Inspect the root in Phoenix, then its child tools. A plausible trace has a read tool and two model calls. Check the parent IDs, eval.cohort and the original GenAI messages. In metadata mode the text should be absent. With content enabled look for the last user request and assistant answer.

The evaluator reads a page of up to 100 AGENT spans at a time, follows cursors, and fetches all spans for each selected trace. It accepts only parentless invoke_agent roots older than one minute. An upstream wrapper span can therefore exclude an entire turn. It uses the last matching role in GenAI messages, a generic value or indexed OpenInference message fields. Normal mode skips missing requests. TRAJECTORY_ONLY=1 skips the text requirement and the judge. Missing answers are counted. Tools across the whole trace, including subagents, are sorted by start time. Parallel actions can make consecutive-call heuristics misleading.

Each upload includes input.request and input.rules. Metadata contains source IDs, start time, model, evaluation tags and recorded answer, status and tools. The expected answer stays empty. The experiment task returns metadata.recorded without rerunning commands. Only the input and recorded output are sent to the local judge. The experiment records the judge model and hashes of rules and rubric. The original spans do not receive annotations from this script.

## Skill report

[skill-report.mjs](../evals/skill-report.mjs) uses getSpans across all kinds, fixes the query end time and follows cursors. It deduplicates spans by trace and span ID and counts every github.copilot.skill.invoked event. Rows group name, plugin, plugin_version and verified launch metadata when available. See [skill matching](skills.md). An unknown version stays unknown. Event count measures recorded invocations. Trace count measures distinct traces per group. Adding trace counts across groups can double-count shared traces. A plugin version cannot establish the exact SKILL.md revision. The script omits prompt and path fields from its output, though the Phoenix response may contain them.

## Interpreting metrics

Use invocation duration for end-to-end latency, inference duration for individual model calls and tool-call counts for operational failures. Prometheus can normalize dots and append unit or counter suffixes. Inspect the actual endpoint before writing queries. For per-turn totals use the root once. Child model token values overlap root totals. Cached input and reasoning output are included in their respective totals. Divide root github.copilot.nano_aiu by 1,000,000,000 for AI units. github.copilot.cost is a multiplier. Neither value is a currency amount.
