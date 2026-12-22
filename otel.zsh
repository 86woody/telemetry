#!/bin/zsh
# Source from ~/.zshrc. No services start and no telemetry is enabled on load.
# Defaults match the earlier Collector Compose and phoenix-client 7.18.2 projects.
: "${COPILOT_OTEL_DIR:=${${(%):-%x}:A:h}/collector}"
: "${COPILOT_EVAL_DIR:=${${(%):-%x}:A:h}/evals}"
: "${COPILOT_PROJECT:=copilot-cli}"
: "${COPILOT_PHOENIX_URL:=${PHOENIX_ENDPOINT:-http://localhost:6006}}"
: "${COPILOT_EVAL_CONTENT:=0}"
: "${COPILOT_COHORT:=baseline}"
: "${LOOKBACK_HOURS:=24}"
: "${JUDGE_MODEL:=qwen2.5:7b}"
# Optional settings. Use short labels, not credentials.
# COPILOT_SUITE=software-engineering
# COPILOT_TASK_TYPE=refactoring
# COPILOT_INSTRUCTIONS_VERSION=v1
# COPILOT_AGENT_VERSION=v1
# COPILOT_MCP_CONFIG=standard
# COPILOT_DATASET_VERSION=v1
# RULES_FILE="$HOME/Projects/my-app/AGENTS.md"
# SESSION_ID="one-conversation-id"
# COPILOT_GIT_TAGS=1   # adds repo name, branch and commit to resource data
# COPILOT_KEYCHAIN_SERVICE=phoenix-api-key  # account must match $USER

# Call only inside a subshell. Never put an API key in this file.
_copilot_phoenix_env() {
  emulate -L zsh
  export PHOENIX_ENDPOINT="${COPILOT_PHOENIX_URL%/}"
  case "$PHOENIX_ENDPOINT" in
    http://localhost:6006|http://127.0.0.1:6006)
      export PHOENIX_TRACES_URL="${PHOENIX_TRACES_URL:-http://host.docker.internal:6006/v1/traces}" ;;
    https://*)
      export PHOENIX_TRACES_URL="${PHOENIX_TRACES_URL:-$PHOENIX_ENDPOINT/v1/traces}" ;;
    *) print -u2 'Use a Phoenix HTTPS base URL or http://localhost:6006'; return 1 ;;
  esac
  if [[ -n $COPILOT_KEYCHAIN_SERVICE && -z $PHOENIX_API_KEY ]]; then
    PHOENIX_API_KEY=$(security find-generic-password -a "$USER" -s "$COPILOT_KEYCHAIN_SERVICE" -w) || return 1
  fi
  if [[ -n $PHOENIX_API_KEY ]]; then
    case "$PHOENIX_TRACES_URL" in
      https://*|http://host.docker.internal:6006/v1/traces) ;;
      *) print -u2 'Check the Collector trace URL before using credentials.'; return 1 ;;
    esac
    export PHOENIX_API_KEY
  fi
}

# Usage: copilot-otel up | down | logs | status | metrics
copilot-otel() (
  emulate -L zsh
  cd -- "$COPILOT_OTEL_DIR" || return 1
  export LOCAL_UID="$(id -u)" LOCAL_GID="$(id -g)"
  case "$1" in
    up)
      _copilot_phoenix_env || return 1
      [[ -r ca.pem && -r certs/localhost.pem && -r certs/localhost-key.pem ]] ||
        { print -u2 'Missing ca.pem or local TLS certificate/key in certs/'; return 1; }
      if [[ -n $PHOENIX_API_KEY ]] && ! grep -Eq '^[[:space:]]+authorization:' collector.yaml; then
        print -u2 'Enable headers and authorization under otlphttp/phoenix in collector.yaml first.'
        return 1
      fi
      docker compose up -d --force-recreate collector ;;
    down) docker compose down ;;
    logs) docker compose logs -f collector ;;
    status) docker compose ps ;;
    metrics) curl -fsS http://127.0.0.1:9464/metrics ;;
    *) print -u2 'Usage: copilot-otel up|down|logs|status|metrics'; return 2 ;;
  esac
)

# Percent-encode resource values, including branch names and commas.
_copilot_attr() {
  emulate -L zsh
  local LC_ALL=C value="$1" char
  local -i i
  for ((i=1; i<=${#value}; i++)); do
    char=$value[i]
    if [[ $char == [a-zA-Z0-9._~-] ]]; then
      print -rn -- "$char"
    else
      printf '%%%02X' "'$char"
    fi
  done
}

# Run from the repository. All exports disappear when Copilot exits.
copilot-eval() (
  emulate -L zsh
  unset PHOENIX_API_KEY PHOENIX_CLIENT_HEADERS OTEL_EXPORTER_OTLP_HEADERS \
    OTEL_EXPORTER_OTLP_TRACES_HEADERS OTEL_EXPORTER_OTLP_METRICS_HEADERS \
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT OTEL_EXPORTER_OTLP_METRICS_ENDPOINT \
    OTEL_EXPORTER_OTLP_TRACES_PROTOCOL OTEL_EXPORTER_OTLP_METRICS_PROTOCOL \
    OTEL_EXPORTER_OTLP_TRACES_CERTIFICATE OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE \
    COPILOT_OTEL_FILE_EXPORTER_PATH OTEL_EXPORTER_OTLP_ENDPOINT
  export COPILOT_OTEL_ENABLED=true
  export OTEL_SERVICE_NAME=github-copilot-cli COPILOT_OTEL_SOURCE_NAME=github.copilot
  export OTEL_LOG_LEVEL="${COPILOT_OTEL_LOG_LEVEL:-INFO}"
  local run_id root item val
  run_id=$(uuidgen) || return 1
  local -a attrs
  attrs=("openinference.project.name=$(_copilot_attr "$COPILOT_PROJECT")"
         service.namespace=ai-engineering deployment.environment.name=development
         eval.enabled=true "eval.cohort=$(_copilot_attr "$COPILOT_COHORT")")
  for item in "eval.suite=$COPILOT_SUITE" "eval.task.type=$COPILOT_TASK_TYPE" \
    "eval.instructions.version=$COPILOT_INSTRUCTIONS_VERSION" \
    "eval.agent.version=$COPILOT_AGENT_VERSION" "eval.mcp.config=$COPILOT_MCP_CONFIG" \
    "eval.dataset.version=$COPILOT_DATASET_VERSION"; do
    val=${item#*=}
    if [[ -n $val ]]; then attrs+=("${item%%=*}=$(_copilot_attr "$val")"); fi
  done
  if [[ $COPILOT_GIT_TAGS == 1 ]] && root=$(git rev-parse --show-toplevel 2>/dev/null); then
    attrs+=("eval.repository=$(_copilot_attr "${root:t}")")
    val=$(git branch --show-current 2>/dev/null)
    [[ -n $val ]] && attrs+=("eval.git.branch=$(_copilot_attr "$val")")
    val=$(git rev-parse --verify HEAD 2>/dev/null)
    [[ -n $val ]] && attrs+=("eval.git.commit=$val")
  fi
  # Keep high-cardinality run IDs optional. Phoenix session.id comes from Copilot.
  if [[ -n $COPILOT_SKILL_SPEC ]]; then
    local skill_tags
    skill_tags=$(node "$COPILOT_EVAL_DIR/skills.mjs" "$COPILOT_SKILL_SPEC" "$COPILOT_SKILL_FILE") || return 1
    attrs+=("$skill_tags")
  fi
  [[ $COPILOT_RUN_TAG == 1 ]] && attrs+=("eval.run.id=$run_id")
  export OTEL_RESOURCE_ATTRIBUTES="${(j:,:)attrs}"
  export OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=NO_CONTENT
  export OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=false
  if [[ $COPILOT_EVAL_CONTENT == 1 ]]; then
    print -u2 'Full content enabled. Prompts, code, tool arguments and results may contain secrets.'
    export OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT=SPAN_AND_EVENT
    export OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=true
  fi
  case "${COPILOT_EXPORT:-collector}" in
    collector)
      export COPILOT_OTEL_EXPORTER_TYPE=otlp-http
      export OTEL_EXPORTER_OTLP_ENDPOINT=https://127.0.0.1:4318
      export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
      export OTEL_EXPORTER_OTLP_CERTIFICATE="$COPILOT_OTEL_DIR/ca.pem"
      [[ -r $OTEL_EXPORTER_OTLP_CERTIFICATE ]] ||
        { print -u2 "Missing $OTEL_EXPORTER_OTLP_CERTIFICATE"; return 1; } ;;
    file)
      umask 077
      local dir="$HOME/.local/share/copilot-telemetry"
      mkdir -p "$dir" || return 1
      export COPILOT_OTEL_EXPORTER_TYPE=file
      export COPILOT_OTEL_FILE_EXPORTER_PATH="$dir/$run_id.jsonl"
      export COPILOT_OTEL_FILE_EXPORTER_MAX_BYTES=104857600
      print -u2 "Local only: $COPILOT_OTEL_FILE_EXPORTER_PATH" ;;
    *) print -u2 'COPILOT_EXPORT must be collector or file'; return 2 ;;
  esac
  command copilot "$@"
)

# Explicit shortcut for trusted sessions only.
copilot-full() ( COPILOT_EVAL_CONTENT=1 copilot-eval "$@" )

# Usage: copilot-evals preview | run | watch | skills | test
copilot-evals() (
  emulate -L zsh
  local mode="${1:-preview}"
  if [[ -n $RULES_FILE ]]; then
    [[ -r $RULES_FILE ]] || { print -u2 'Cannot read RULES_FILE'; return 1; }
    export RULES_FILE="${RULES_FILE:A}"
  fi
  cd -- "$COPILOT_EVAL_DIR" || return 1
  if [[ $mode == test ]]; then npm test; return $?; fi
  case "$mode" in preview|run|watch|skills) ;; *) print -u2 'Usage: copilot-evals preview|run|watch|skills|test'; return 2 ;; esac
  _copilot_phoenix_env || return 1
  export COPILOT_PROJECT LOOKBACK_HOURS JUDGE_MODEL
  export TRAJECTORY_ONLY="${TRAJECTORY_ONLY:-0}"
  if [[ $mode == skills ]]; then node skill-report.mjs; return $?; fi
  [[ -n $SESSION_ID ]] && export SESSION_ID
  node evaluate.mjs "$mode"
)
