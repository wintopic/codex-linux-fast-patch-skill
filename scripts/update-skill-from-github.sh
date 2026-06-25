#!/usr/bin/env bash
set -euo pipefail

log_prefix='[codex-skill-self-update]'
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

owner='wintopic'
repo='codex-linux-fast-patch-skill'
branch='codex/linux-version'
skill_dir="$(dirname "$script_dir")"
check_only=0
force=0

log() {
  printf '%s %s\n' "$log_prefix" "$*"
}

usage() {
  cat <<'USAGE'
Usage: update-skill-from-github.sh [options]

Options:
  --owner <owner>       GitHub owner. Defaults to wintopic.
  --repo <repo>         GitHub repo. Defaults to codex-linux-fast-patch-skill.
  --branch <branch>     Branch. Defaults to codex/linux-version.
  --skill-dir <dir>     Installed skill directory. Defaults to this script's parent.
  --check-only          Report whether an update is available without changing files.
  --force               Sync even when local version appears current.
USAGE
}

while (($#)); do
  case "$1" in
    --owner)
      owner="${2:-}"
      shift 2
      ;;
    --repo)
      repo="${2:-}"
      shift 2
      ;;
    --branch)
      branch="${2:-}"
      shift 2
      ;;
    --skill-dir)
      skill_dir="${2:-}"
      shift 2
      ;;
    --check-only)
      check_only=1
      shift
      ;;
    --force)
      force=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      log "warning: unknown option ignored: $1"
      shift
      ;;
  esac
done

remote_head() {
  if command -v curl >/dev/null 2>&1; then
    local sha
    sha="$(curl -fsSL -H 'User-Agent: codex-skill-self-update' "https://api.github.com/repos/$owner/$repo/commits/$branch" |
      sed -n 's/^[[:space:]]*"sha":[[:space:]]*"\([0-9a-fA-F]\{40\}\)".*/\1/p' |
      head -n 1 || true)"
    if [[ -n "$sha" ]]; then
      printf '%s\n' "$sha"
      return 0
    fi
  fi
  if command -v git >/dev/null 2>&1; then
    git ls-remote "https://github.com/$owner/$repo.git" "refs/heads/$branch" 2>/dev/null | awk 'NR==1 { print $1 }'
    return 0
  fi
  return 1
}

sync_dir() {
  local source="$1"
  local dest="$2"
  [[ -d "$source" ]] || return 0
  rm -rf -- "$dest"
  mkdir -p "$(dirname "$dest")"
  cp -a -- "$source" "$dest"
}

main() {
  skill_dir="$(realpath -m "$skill_dir")"
  mkdir -p "$skill_dir"
  version_path="$skill_dir/.skill-version"
  remote_sha="$(remote_head || true)"
  [[ -n "${remote_sha:-}" ]] || {
    log "warning: self-update skipped: could not resolve remote head for $owner/$repo@$branch"
    exit 0
  }

  local_sha=''
  if [[ -f "$version_path" ]]; then
    local_sha="$(tr -d '[:space:]' < "$version_path")"
  elif [[ -d "$skill_dir/.git" ]] && command -v git >/dev/null 2>&1; then
    local_sha="$(git -C "$skill_dir" rev-parse HEAD 2>/dev/null || true)"
  fi

  if ((force == 0)) && [[ "$local_sha" == "$remote_sha" ]]; then
    log "already up to date: $remote_sha"
    exit 0
  fi

  if ((check_only)); then
    log "update available: local=${local_sha:-<unknown>} remote=$remote_sha"
    exit 0
  fi

  temp_root="$(mktemp -d "${TMPDIR:-/tmp}/codex-skill-update.XXXXXX")"
  trap 'rm -rf -- "$temp_root"' EXIT
  archive="$temp_root/source.zip"
  log "downloading latest skill: $owner/$repo@$branch"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -H 'User-Agent: codex-skill-self-update' "https://codeload.github.com/$owner/$repo/zip/refs/heads/$branch" -o "$archive"
  elif command -v wget >/dev/null 2>&1; then
    wget -q "https://codeload.github.com/$owner/$repo/zip/refs/heads/$branch" -O "$archive"
  else
    log "warning: self-update skipped: curl/wget not found"
    exit 0
  fi
  command -v unzip >/dev/null 2>&1 || {
    log "warning: self-update skipped: unzip not found"
    exit 0
  }
  unzip -q "$archive" -d "$temp_root"
  source_root="$(find "$temp_root" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [[ -f "$source_root/SKILL.md" ]] || {
    log "warning: self-update skipped: downloaded archive is missing SKILL.md"
    exit 0
  }

  cp -f -- "$source_root/SKILL.md" "$skill_dir/SKILL.md"
  for dir in agents scripts references assets; do
    sync_dir "$source_root/$dir" "$skill_dir/$dir"
  done
  printf '%s\n' "$remote_sha" > "$version_path"
  log "updated skill from GitHub: $remote_sha"
  log "reload SKILL.md before continuing"
}

main "$@" || {
  log "warning: self-update skipped"
  exit 0
}
