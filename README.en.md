# Codex Linux Fast Patch Skill

Language: [中文](README.md) | English

This is the public `codex-linux-fast-patch` skill. It helps Agent-Skills-capable agents repair common Linux Codex Desktop features that break after Desktop updates.

## Features

- Repair Fast Mode / Priority Mode when it is hidden, disabled, or does not take effect.
- Repair UI locale resets after restart.
- Repair plugin entries, install buttons, and marketplace lists.
- Repair in-app browser, browser pane, Chrome, and browser_use availability.
- Repair Goal entries, settings entries, and feature buttons hidden or disabled after updates.
- Repair Linux/Electron Computer Use UI gates.
- Repair Desktop `dynamicTools` schema drift that causes `missing field inputSchema` on new chat/thread start.
- Optionally patch phone remote-control ASAR UI/auth flow gates.
- Optionally install the bundled `model_instructions_file` prompt asset.
- Best-effort self-update from GitHub before repair runs.

## Platform Support

This skill supports Linux only. It targets Codex Desktop Electron installs that expose `resources/app.asar`, including extracted AppImage folders, tarballs, deb/rpm layouts, and manually managed `codex-app` folders.

Use the original Windows/MSIX workflow for Windows. macOS needs a separate `.app`, codesign/quarantine, and macOS remote-control adaptation.

## Files

- `SKILL.md`: Agent skill entrypoint.
- `agents/openai.yaml`: Agent metadata.
- `scripts/repatch-codex-linux.sh`: Main Linux workflow wrapper.
- `scripts/patch-codex-linux-asar.sh`: Locate, back up, extract, patch, validate, and repack Linux `app.asar`.
- `scripts/patch-codex-gates-asar.cjs`: Fast Mode, locale, plugin, Goal, browser_use, and Computer Use ASAR gate patcher.
- `scripts/patch-dynamic-tools-schema.cjs`: Dynamic tools schema drift patcher.
- `scripts/patch-remote-control-asar.cjs`: Phone remote-control ASAR patcher.
- `scripts/refresh-remote-control-auth.py`: Remote-control isolated auth helper.
- `scripts/install-model-instructions-file.sh`: Optional `model_instructions_file` installer.
- `scripts/update-skill-from-github.sh`: Self-update helper.
- `assets/system-prompt.md`: Optional prompt asset used only when requested.
- `references/`: On-demand diagnostic cases.

## Install

Clone this repository, then run from the repository root:

```bash
source_dir="$(pwd)"
dest="${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch"
mkdir -p "$dest"
cp -f "$source_dir/SKILL.md" "$dest/"
cp -a "$source_dir/agents" "$source_dir/scripts" "$source_dir/references" "$source_dir/assets" "$dest/"
```

Restart Codex after installing so it reloads skill metadata.

## Usage

Typical dry run:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --dry-run
```

Explicit app directory:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --dry-run --app-path "$HOME/tools/codex-desktop-linux/codex-app"
```

After a successful dry run, close Codex Desktop and run the real patch:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --app-path "$HOME/tools/codex-desktop-linux/codex-app"
```

The script backs up the original `app.asar` under `$HOME/.codex/backups/linux-asar/` before replacing it.

## Expected Verification

- Dry run finds `app.asar`, prints patch target/results JSON, and passes `node --check`.
- A real run prints `app.asar backup before overwrite` and `replaced app.asar`.
- After restarting Codex Desktop, the targeted Fast Mode, locale, plugin, Goal, browser_use, or Computer Use behavior is restored.
- If repairing `missing field inputSchema`, actual Desktop new-chat/thread creation no longer reports that error.

## Acknowledgements

This project is forked from `chen0416ccc-cpu/codex-windows-fast-patch-skill`. The Linux version keeps reusable ASAR patch ideas and replaces the Windows/MSIX layer with a Linux/Electron `app.asar` workflow.
