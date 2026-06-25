#!/usr/bin/env bash
set -euo pipefail

log_prefix='[codex-linux-asar-patch]'
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

app_path=''
asar_path=''
output_root="${TMPDIR:-/tmp}"
dry_run=0
keep_workdir=0
launch=0
only_bundled_marketplace_copy=0
only_dynamic_tools=0
with_dynamic_tools=0
with_remote_control=0
skip_gates=0

log() {
  printf '%s %s\n' "$log_prefix" "$*"
}

die() {
  printf '%s error: %s\n' "$log_prefix" "$*" >&2
  exit 1
}

usage() {
  cat <<'USAGE'
Usage: patch-codex-linux-asar.sh [options]

Options:
  --app-path <dir>                    Codex Linux app directory containing resources/app.asar.
  --asar <file>                       Direct path to app.asar.
  --output-root <dir>                 Temporary build root. Defaults to TMPDIR or /tmp.
  --dry-run                           Extract, patch, and validate without replacing app.asar.
  --keep-workdir                      Keep temporary extraction files.
  --launch                            Relaunch Codex with start.sh or electron after replacing app.asar.
  --with-dynamic-tools                Also patch app-server-dynamic-tools schema drift.
  --only-dynamic-tools                Patch only app-server-dynamic-tools schema drift.
  --with-remote-control               Also run the ASAR remote-control patcher.
  --only-bundled-marketplace-copy     Patch only the bundled marketplace copy helper.
  --skip-gates                        Skip Fast/locale/plugin/Goal/browser/Computer Use gate patcher.
  -h, --help                          Show this help.
USAGE
}

while (($#)); do
  case "$1" in
    --app-path)
      app_path="${2:-}"
      shift 2
      ;;
    --asar)
      asar_path="${2:-}"
      shift 2
      ;;
    --output-root)
      output_root="${2:-}"
      shift 2
      ;;
    --dry-run)
      dry_run=1
      shift
      ;;
    --keep-workdir)
      keep_workdir=1
      shift
      ;;
    --launch)
      launch=1
      shift
      ;;
    --with-dynamic-tools)
      with_dynamic_tools=1
      shift
      ;;
    --only-dynamic-tools)
      only_dynamic_tools=1
      skip_gates=1
      with_dynamic_tools=1
      shift
      ;;
    --with-remote-control)
      with_remote_control=1
      shift
      ;;
    --only-bundled-marketplace-copy)
      only_bundled_marketplace_copy=1
      shift
      ;;
    --skip-gates)
      skip_gates=1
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

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "required command not found: $1"
}

candidate_asars_from_processes() {
  ps -eo args= 2>/dev/null |
    sed -n 's/.*--app-path=\([^ ]*resources\/app\.asar\).*/\1/p; s/.*\([^ ]*resources\/app\.asar\).*/\1/p' |
    awk '!seen[$0]++'
}

resolve_asar_path() {
  if [[ -n "$asar_path" ]]; then
    [[ -f "$asar_path" ]] || die "app.asar not found: $asar_path"
    realpath "$asar_path"
    return
  fi

  if [[ -n "$app_path" ]]; then
    local candidate="$app_path/resources/app.asar"
    [[ -f "$candidate" ]] || die "resources/app.asar not found under --app-path: $app_path"
    realpath "$candidate"
    return
  fi

  local candidate
  while IFS= read -r candidate; do
    [[ -f "$candidate" ]] || continue
    realpath "$candidate"
    return
  done < <(candidate_asars_from_processes)

  for candidate in \
    "$HOME/tools/codex-desktop-linux/codex-app/resources/app.asar" \
    "$HOME/.local/share/Codex/resources/app.asar" \
    "$HOME/.local/share/codex/resources/app.asar" \
    "/opt/Codex/resources/app.asar" \
    "/opt/codex/resources/app.asar" \
    "/usr/lib/codex/resources/app.asar" \
    "/usr/share/codex/resources/app.asar"; do
    [[ -f "$candidate" ]] || continue
    realpath "$candidate"
    return
  done

  die "could not locate Codex Linux app.asar; pass --asar or --app-path"
}

backup_asar() {
  local source="$1"
  local backup_root="$HOME/.codex/backups/linux-asar"
  local stamp
  stamp="$(date +%Y%m%d-%H%M%S-%3N)"
  mkdir -p "$backup_root"
  local backup="$backup_root/app.asar.$stamp.bak"
  cp -p -- "$source" "$backup"
  log "app.asar backup before overwrite: $backup"
}

validate_js() {
  local extract_dir="$1"
  local list_file="$2"
  if [[ ! -s "$list_file" ]]; then
    log "node --check skipped: no changed JS files reported"
    return
  fi
  while IFS= read -r file; do
    [[ -f "$file" && "$file" == "$extract_dir"/* && "$file" == *.js ]] || continue
    node --check "$file" >/dev/null
  done < "$list_file"
  log "node --check passed for changed JS files"
}

run_gate_patcher() {
  local extract_dir="$1"
  local changed_list="$2"
  local args=()
  if ((only_bundled_marketplace_copy)); then
    args+=(--only-bundled-marketplace-copy)
  fi
  local output
  output="$(node "$script_dir/patch-codex-gates-asar.cjs" "$extract_dir" "${args[@]}")"
  printf '%s\n' "$output"
  node -e '
const fs = require("node:fs");
const data = JSON.parse(fs.readFileSync(0, "utf8"));
for (const file of data.changedFiles || []) console.log(file);
' <<<"$output" > "$changed_list"
}

run_dynamic_tools_patcher() {
  local extract_dir="$1"
  local changed_list="$2"
  local before
  before="$(mktemp)"
  find "$extract_dir/webview/assets" -maxdepth 1 -type f -name 'app-server-dynamic-tools-*.js' -print | sort > "$before"
  node "$script_dir/patch-dynamic-tools-schema.cjs" "$extract_dir"
  cat "$before" >> "$changed_list"
  rm -f "$before"
}

run_remote_control_patcher() {
  local extract_dir="$1"
  local changed_list="$2"
  local before
  before="$(mktemp)"
  find "$extract_dir" -type f -name '*.js' -print | sort > "$before"
  node "$script_dir/patch-remote-control-asar.cjs" "$extract_dir"
  cat "$before" >> "$changed_list"
  rm -f "$before"
}

require_cmd node
require_cmd npx
require_cmd realpath

asar_path="$(resolve_asar_path)"
app_path="$(dirname "$(dirname "$asar_path")")"
mkdir -p "$output_root"
workdir="$(mktemp -d "$output_root/codex-linux-asar-patch.XXXXXX")"
extract_dir="$workdir/asar-extracted"
new_asar="$workdir/app.asar"
changed_list="$workdir/changed-js.txt"
: > "$changed_list"

cleanup() {
  if ((keep_workdir)); then
    log "kept workdir: $workdir"
  else
    rm -rf -- "$workdir"
  fi
}
trap cleanup EXIT

log "app path: $app_path"
log "app.asar: $asar_path"
log "workdir: $workdir"

log "extracting app.asar"
npx --yes asar extract "$asar_path" "$extract_dir"

if ((skip_gates == 0)); then
  log "patching Linux Desktop gates"
  run_gate_patcher "$extract_dir" "$changed_list"
fi

if ((with_dynamic_tools)); then
  log "patching dynamicTools schema"
  run_dynamic_tools_patcher "$extract_dir" "$changed_list"
fi

if ((with_remote_control)); then
  log "patching remote-control ASAR flow"
  run_remote_control_patcher "$extract_dir" "$changed_list"
fi

sort -u "$changed_list" -o "$changed_list"
validate_js "$extract_dir" "$changed_list"

if ((dry_run)); then
  log "dry run complete; app.asar was not replaced"
  exit 0
fi

log "repacking app.asar"
npx --yes asar pack "$extract_dir" "$new_asar"
backup_asar "$asar_path"
cp -p -- "$new_asar" "$asar_path"
log "replaced app.asar"

if ((launch)); then
  start_script="$app_path/start.sh"
  electron_bin="$app_path/electron"
  if [[ -x "$start_script" ]]; then
    log "launching via $start_script"
    nohup "$start_script" >/tmp/codex-linux-asar-patch-launch.log 2>&1 &
  elif [[ -x "$electron_bin" ]]; then
    log "launching via $electron_bin"
    nohup "$electron_bin" >/tmp/codex-linux-asar-patch-launch.log 2>&1 &
  else
    log "warning: no launch helper found; start Codex manually"
  fi
fi
