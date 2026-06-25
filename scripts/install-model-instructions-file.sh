#!/usr/bin/env bash
set -euo pipefail

log_prefix='[codex-model-instructions]'
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
skill_root="$(dirname "$script_dir")"

prompt_source="$skill_root/assets/system-prompt.md"
prompt_destination="$HOME/.codex/prompts/system-prompt.md"
config_path="$HOME/.codex/config.toml"
no_copy=0
verify_only=0

log() {
  printf '%s %s\n' "$log_prefix" "$*"
}

die() {
  printf '%s error: %s\n' "$log_prefix" "$*" >&2
  exit 1
}

usage() {
  cat <<'USAGE'
Usage: install-model-instructions-file.sh [options]

Options:
  --prompt-source <file>       Source prompt file. Defaults to assets/system-prompt.md.
  --prompt-destination <file>  Destination prompt file. Defaults to ~/.codex/prompts/system-prompt.md.
  --config <file>              Codex config.toml. Defaults to ~/.codex/config.toml.
  --no-copy                    Only configure an existing destination file.
  --verify-only                Verify destination and config without writing.
USAGE
}

while (($#)); do
  case "$1" in
    --prompt-source)
      prompt_source="${2:-}"
      shift 2
      ;;
    --prompt-destination)
      prompt_destination="${2:-}"
      shift 2
      ;;
    --config)
      config_path="${2:-}"
      shift 2
      ;;
    --no-copy)
      no_copy=1
      shift
      ;;
    --verify-only)
      verify_only=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "unknown option: $1"
      ;;
  esac
done

toml_quote() {
  local value="$1"
  value="${value//\'/\'\'}"
  printf "'%s'" "$value"
}

backup_config() {
  [[ -f "$config_path" ]] || return 0
  local backup_root stamp backup
  backup_root="$(dirname "$config_path")/backups/config"
  stamp="$(date +%Y%m%d-%H%M%S-%3N)"
  backup="$backup_root/config.toml.$stamp.model-instructions-file.bak"
  mkdir -p "$backup_root"
  cp -p -- "$config_path" "$backup"
  log "config.toml backup before overwrite: $backup"
}

get_configured_value() {
  [[ -f "$config_path" ]] || return 1
  awk '
    /^\s*\[/ { exit }
    /^\s*model_instructions_file\s*=/ {
      sub(/^[^=]*=\s*/, "")
      gsub(/^[[:space:]]+|[[:space:]]+$/, "")
      if ($0 ~ /^'\''.*'\''$/) {
        sub(/^'\''/, "")
        sub(/'\''$/, "")
        gsub(/'\'''\''/, "'\''")
      } else if ($0 ~ /^".*"$/) {
        sub(/^"/, "")
        sub(/"$/, "")
      }
      print
      exit
    }
  ' "$config_path"
}

write_config_value() {
  local tmp line
  tmp="$(mktemp)"
  line="model_instructions_file = $(toml_quote "$prompt_destination")"
  mkdir -p "$(dirname "$config_path")"
  if [[ -f "$config_path" ]]; then
    awk -v line="$line" '
      BEGIN { done=0; inserted=0 }
      /^\s*\[/ && !inserted {
        if (!done) print line;
        print "";
        inserted=1;
        done=1;
      }
      inserted || $0 !~ /^\s*model_instructions_file\s*=/ { print }
      !inserted && $0 ~ /^\s*model_instructions_file\s*=/ {
        print line;
        done=1;
      }
      END {
        if (!done) print line;
      }
    ' "$config_path" > "$tmp"
  else
    printf '%s\n' "$line" > "$tmp"
  fi
  backup_config
  mv -- "$tmp" "$config_path"
}

validate_toml() {
  command -v python3 >/dev/null 2>&1 || {
    log "warning: python3 not found; skipping tomllib syntax validation"
    return 0
  }
  python3 - "$config_path" <<'PY'
import pathlib
import sys
import tomllib

tomllib.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
PY
}

prompt_destination="$(realpath -m "$prompt_destination")"
config_path="$(realpath -m "$config_path")"

if ((verify_only)); then
  [[ -f "$prompt_destination" ]] || die "model instructions file is missing: $prompt_destination"
  configured="$(get_configured_value || true)"
  [[ -n "${configured:-}" ]] || die "config.toml is missing top-level model_instructions_file"
  [[ "$(realpath -m "$configured")" == "$prompt_destination" ]] || die "model_instructions_file points to '$configured', expected '$prompt_destination'"
  validate_toml
  log "model instructions file verified: $prompt_destination"
  exit 0
fi

if ((no_copy)); then
  [[ -f "$prompt_destination" ]] || die "prompt destination does not exist and --no-copy was set: $prompt_destination"
else
  [[ -f "$prompt_source" ]] || die "prompt source not found: $prompt_source"
  mkdir -p "$(dirname "$prompt_destination")"
  cp -p -- "$prompt_source" "$prompt_destination"
  log "model instructions file copied: $prompt_source -> $prompt_destination"
fi

write_config_value
validate_toml
log "model_instructions_file configured: $prompt_destination"
