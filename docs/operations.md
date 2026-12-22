# Operations and troubleshooting

[Home](../README.md) Â· [Configuration](configuration.md) Â· [Data flow](data-flow.md)

## First-use checklist

Start Docker Desktop and your Phoenix server. For a local judge install Ollama and start the app or use `ollama serve` in another terminal. A cloud Phoenix deployment still receives captured data. The local judge does not prevent that upload.

```zsh
cd ~/Workspace/harness-tools/telemetry
command -v git copilot docker node npm mkcert
docker compose version
docker info >/dev/null
zsh setup.zsh
source ./otel.zsh
copilot-evals test
copilot-otel up
copilot-otel status
```

The setup script reinstalls locked dependencies using npm ci. It runs the test suites, then creates a leaf certificate and key with mkcert. The root public certificate is copied to collector/ca.pem. Existing complete TLS files are reused without verifying their expiration. Partial files stop setup. The script does not edit your shell profile, start services or install a system-wide certificate.

### Verify the whole path

1. Open a trusted test repository. Run `copilot-eval`, ask a harmless question and exit normally. Check the copilot-cli project in Phoenix. Confirm session.id, eval.cohort and span kinds. Inspect `copilot-otel logs` if spans are absent. Ctrl+C stops log following.
2. Run `copilot-otel metrics | grep -E 'gen_ai|github_copilot'` after an interaction. A working endpoint can be empty until metrics arrive. The endpoint has no built-in historical dashboard.
3. Run `copilot-full` and request a README summary without changing files. If possible explicitly invoke a known installed skill. Wait over a minute after completion. Confirm the captured root messages, then run `copilot-evals skills` and `copilot-evals preview`.
4. Pull the model with `ollama pull qwen2.5:7b`. Check `ollama list`. Use `SESSION_ID='your-conversation-id' copilot-evals run` to restrict the first write. Open the printed dataset and experiment in Phoenix and inspect the three evaluation labels, evidence and original span link.
5. For unattended batches while your terminal remains open, run `copilot-evals watch`. It processes one batch immediately, waits five minutes after completion, then repeats. Ctrl+C stops it. No background job or reboot persistence is installed.

## Command reference

| Command | Effect |
|---|---|
| copilot-eval [arguments] | Launch the actual Copilot executable in the current directory with scoped telemetry |
| copilot-full [arguments] | Same, forcing full content capture |
| COPILOT_EXPORT=file copilot-full | Full content to a private local JSONL file only |
| copilot-otel up | Check TLS files and force-recreate the Collector using current settings |
| copilot-otel status / logs / metrics | Run one subcommand to inspect container state, stream logs or print the scrape response |
| copilot-otel down | Stop and remove the Compose stack for this directory |
| copilot-evals preview | Count eligible roots, included examples, tools and missing answers without writing Phoenix data |
| copilot-evals skills | Read-only project-wide skill report |
| copilot-evals run / watch | Write a batch once or poll periodically |
| copilot-evals test | Run the mocked SDK, skill report and trajectory suites. |

## Diagnose by symptom

| Symptom | Check and next action |
|---|---|
| Unknown function | Source the repo's otel.zsh in Zsh. Run type copilot-otel. Remove duplicate legacy source lines. |
| Permission denied reading key | Check ownership and id -u and id -g. Use the wrapper to pass those IDs to Compose. Keep key permissions restricted. |
| Certificate error | Compare collector/ca.pem with the issuer of certs/localhost.pem. Run openssl verify -CAfile collector/ca.pem collector/certs/localhost.pem from the repo. Check the clock and expiration. Back up the matching three files securely outside Git before regenerating them together. |
| Container exits or ports unavailable | Inspect copilot-otel logs and docker compose -f collector/compose.yaml config --quiet. Check port owners using lsof -i :4318 and lsof -i :9464. |
| No traces | Confirm COPILOT_EXPORT, project spelling, TLS trust, the destination path and local Phoenix reachability from Docker. The browser and container use different hostnames. Check the Copilot process log as well as the Collector log. |
| 401 or 403 | Verify the workspace, key and project permissions. Enable both YAML header lines and rerun copilot-otel up. Restart any watch worker after rotating credentials. |
| Version check fails | Confirm the Phoenix base URL and proxy routing to /arize_phoenix_version. The client also checks the x-phoenix-server-version header. |
| Preview shows eligible roots but batch is empty | Check for missing user text. Content capture must have been enabled at recording time. Root eligibility precedes message extraction. |
| No eligible roots | Check LOOKBACK_HOURS, SESSION_ID, one-minute delay, already processed keys and parent IDs. Lookback uses start time. A long task may start outside it. |
| Zero skill events | Inspect a known skill invocation on both chat and agent spans. Check CLI version, event retention and the time window. Generic tool calls do not prove skill activation. |
| Judge error or timeout | Check local port 11434, installed model, memory and structured output support. Each judge call has a five-minute timeout. Inspect partial experiment results before retrying. |
| Many unscored rows | Inspect missing instructions, tool arguments, evidence length and context-dependent follow-ups. Report coverage alongside averages. |
| Repeated experiments | Stop overlapping workers. Check whether processed.txt was moved or rules, model, rubric or endpoint changed. Checkpoints are local to each checkout. |

## Protect the data

Use metadata mode for routine development. The full capture setting can retain prompts, source, tool results and secrets. No redaction processor is installed. Git ignores local certificates, .env files, JSONL, local rules and processed.txt. Ignore rules cannot protect files already tracked or embedded secrets. Avoid sharing full Compose environment dumps or raw traces. Local users with Docker access may inspect container credentials.

Agree on retention for Phoenix traces, datasets, experiments, Prometheus and JSONL separately. Deleting a source span may leave its dataset copy. File rotation has no deletion policy. Stop capture and rotate exposed credentials if sensitive data appears. Review copies with the system owner.

## Upgrade or roll back

Stop watch and finish active sessions first. Save the current commit with git rev-parse HEAD. Back up certificate files, local settings, evals/.skill-snapshots/ and evals/processed.txt securely. After switching versions, run setup, source otel.zsh in a fresh shell, recreate the Collector and repeat the smoke test. For rollback use a clean checkout of the saved commit with matching local configuration. Switching Git revisions does not reverse Phoenix writes. To disable the launcher, stop the worker, run copilot-otel down and remove the source line from ~/.zshrc before opening a new terminal.
