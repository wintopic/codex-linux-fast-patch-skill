#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
log_prefix='[codex-linux-fast-patch]'

dry_run=0
skip_self_update=0
install_model_instructions=0
model_args=()
patch_args=()

log() {
  printf '%s %s\n' "$log_prefix" "$*"
}

usage() {
  cat <<'USAGE'
Usage: repatch-codex-linux.sh [options]

Common options:
  --dry-run                         Verify patch targets without replacing app.asar.
  --skip-self-update                Do not run the best-effort skill self-update helper.
  --install-model-instructions-file Install assets/system-prompt.md and set model_instructions_file.

Patch options passed through to patch-codex-linux-asar.sh:
  --app-path <dir>
  --asar <file>
  --output-root <dir>
  --keep-workdir
  --launch
  --with-dynamic-tools
  --only-dynamic-tools
  --with-remote-control
  --only-bundled-marketplace-copy
  --skip-gates

Model instructions options:
  --model-instructions-source <file>
  --model-instructions-destination <file>
USAGE
}

while (($#)); do
  case "$1" in
    --dry-run)
      dry_run=1
      patch_args+=(--dry-run)
      shift
      ;;
    --skip-self-update)
      skip_self_update=1
      shift
      ;;
    --install-model-instructions-file)
      install_model_instructions=1
      shift
      ;;
    --model-instructions-source)
      model_args+=(--prompt-source "${2:-}")
      shift 2
      ;;
    --model-instructions-destination)
      model_args+=(--prompt-destination "${2:-}")
      shift 2
      ;;
    --app-path|--asar|--output-root)
      patch_args+=("$1" "${2:-}")
      shift 2
      ;;
    --keep-workdir|--launch|--with-dynamic-tools|--only-dynamic-tools|--with-remote-control|--only-bundled-marketplace-copy|--skip-gates)
      patch_args+=("$1")
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf '%s error: unknown option: %s\n' "$log_prefix" "$1" >&2
      exit 1
      ;;
  esac
done

if ((skip_self_update == 0)); then
  log "running best-effort self-update"
  "$script_dir/update-skill-from-github.sh" || true
fi

if ((install_model_instructions)); then
  if ((dry_run)); then
    log "dry run: verifying optional model instructions config only"
    "$script_dir/install-model-instructions-file.sh" --verify-only "${model_args[@]}"
  else
    "$script_dir/install-model-instructions-file.sh" "${model_args[@]}"
  fi
fi

"$script_dir/patch-codex-linux-asar.sh" "${patch_args[@]}"
