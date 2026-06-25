---
name: codex-linux-fast-patch
description: Reapply and repair Linux Codex Desktop after app updates, including Fast Mode request/UI gates, locale i18n, plugin UI gates, Chrome/browser_use gates, Goal command gates, Linux/Electron Computer Use availability gates, Desktop dynamicTools/inputSchema thread-start schema drift, phone remote-control ASAR flow gates, local conversation visibility recovery guidance after model_provider switches, app.asar backup/repack workflows, local plugin marketplace registration checks, and optional custom model_instructions_file setup. Use for Linux AppImage, extracted AppImage, tarball, deb/rpm, or manually unpacked Electron Codex Desktop installs.
---

# Codex Linux Fast Patch

Use this skill when the user says Codex Desktop was upgraded on Linux and Fast Mode, plugins, Goal, browser_use, Chrome, locale, Computer Use, dynamicTools/new-chat, or phone remote-control UI gates stopped working. Also use it when the user asks to patch a Linux Codex Desktop `app.asar`, asks to verify whether a Linux ASAR patch can apply, or asks to configure the bundled optional `model_instructions_file` prompt asset.

## Platform Compatibility

This skill is Linux-only. It targets Electron Codex Desktop installs that expose `resources/app.asar`, including extracted AppImage builds, tarball-style app folders, deb/rpm package layouts, and custom launch folders such as `~/tools/codex-desktop-linux/codex-app`.

Do not run this skill on Windows. The Windows/MSIX workflow requires PowerShell, Appx package discovery, MSIX signing, and Windows-specific Computer Use helpers. Do not run it on macOS; macOS needs `.app` bundle handling, codesign/quarantine considerations, and macOS-specific remote-control device-key behavior.

## Self-Update Preflight

Before doing substantive work with this skill, run the bundled self-update helper once, then reload this `SKILL.md` if it reports an update:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/update-skill-from-github.sh"
```

The helper checks `wintopic/codex-linux-fast-patch-skill` on GitHub and synchronizes only the skill allowlist: `SKILL.md`, `agents`, `scripts`, `references`, and `assets`. If the update fails, continue with the installed version and mention the failed update in the result.

If a normal workflow does not explain a restriction, plugin gate, Computer Use failure, browser_use failure, or Fast Mode failure, read `references/restriction-debug-cases.md` before editing scripts or repatching. If the task is phone remote control, QR pairing, mobile setup, isolated remote OAuth, or post-pairing endpoint diagnosis, read `references/remote-control-debug-cases.md` before patching.

## Config Backup Rule

Before any action that can modify, regenerate, or overwrite `$HOME/.codex/config.toml`, create one timestamped backup of the current file for the task. The bundled `install-model-instructions-file.sh` backs up `config.toml` before writing. If not using that script, do the backup explicitly:

```bash
config="$HOME/.codex/config.toml"
if [ -f "$config" ]; then
  backup_dir="$HOME/.codex/backups/config"
  mkdir -p "$backup_dir"
  backup="$backup_dir/config.toml.$(date +%Y%m%d-%H%M%S-%3N).manual.bak"
  cp -p -- "$config" "$backup"
  echo "config.toml backup before overwrite: $backup"
fi
```

Do not proceed with a config write if backing up an existing config fails. After writing, validate TOML syntax with Python `tomllib` when Python 3.11+ is available.

## Workflow Selection

- Use the full Linux ASAR patch workflow for Fast Mode request/UI gates, locale, plugin UI gates, browser_use/Desktop feature gates, Goal gates, Linux Computer Use UI gates, bundled marketplace copy helper drift, and optional phone remote-control ASAR gates.
- Use the Dynamic Tools workflow when Desktop new-chat/thread start fails with `missing field inputSchema`, CLI smoke tests can still start a thread, and the extracted `webview/assets/app-server-dynamic-tools-*.js` returns namespace-wrapped dynamic tools instead of flat `DynamicToolSpec[]`.
- Use config/local-state repair only for `config.toml`, local marketplace manifests, model instructions, or conversation metadata symptoms. These do not require replacing `app.asar`.
- Use the phone remote-control ASAR option only when the user asked for phone remote control or evidence points to mobile setup/QR/authorization UI gates. Native app-server binary replacement is not part of the default Linux ASAR workflow.
- If evidence is mixed, start with `--dry-run`, inspect targets and patcher output, then patch only the symptom class needed.

## Default Workflow

1. Inspect the running Linux Codex Desktop path:

```bash
ps -eo pid,args | grep -Ei 'codex|electron' | grep -v grep
```

Look for `--app-path=/path/to/resources/app.asar` or an app folder containing `resources/app.asar`.

2. Run a dry run. The script auto-detects a running Codex `app.asar`, or you can pass `--asar` / `--app-path` explicitly:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --dry-run
```

Explicit path example:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --dry-run --app-path "$HOME/tools/codex-desktop-linux/codex-app"
```

3. If dry-run succeeds, close Codex Desktop if possible, then run the patch:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --app-path "$HOME/tools/codex-desktop-linux/codex-app"
```

The script extracts `app.asar`, runs the Linux gate patcher, validates changed JavaScript with `node --check`, repacks the ASAR, creates a timestamped backup under `$HOME/.codex/backups/linux-asar/`, and replaces the original ASAR.

4. Restart Codex Desktop. If the app folder has `start.sh`, you may pass `--launch` after patching.

## Targeted Workflows

Dynamic tools schema:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/patch-codex-linux-asar.sh" --dry-run --only-dynamic-tools --asar "<path-to-app.asar>"
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/patch-codex-linux-asar.sh" --only-dynamic-tools --asar "<path-to-app.asar>"
```

Full gates plus dynamicTools:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --dry-run --with-dynamic-tools --asar "<path-to-app.asar>"
```

Phone remote-control ASAR gates:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/patch-codex-linux-asar.sh" --dry-run --with-remote-control --asar "<path-to-app.asar>"
```

Bundled marketplace copy helper only:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/patch-codex-linux-asar.sh" --dry-run --only-bundled-marketplace-copy --asar "<path-to-app.asar>"
```

Optional model instructions file:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/install-model-instructions-file.sh"
```

This copies `assets/system-prompt.md` to `$HOME/.codex/prompts/system-prompt.md`, writes top-level `model_instructions_file` in `$HOME/.codex/config.toml`, and backs up the previous config first.

## Important Guardrails

- Always run `--dry-run` first after every Codex Desktop upgrade.
- Do not patch from inside a session that will be interrupted if the Desktop app restarts, unless the user accepts that risk. Prefer a terminal, a separate Codex CLI session, or another IDE-hosted agent.
- Do not edit generated files inside the extracted ASAR by hand unless a bundled patcher target is clearly stale and you have first saved the failed dry-run output.
- Do not replace `app.asar` without a backup. The bundled script handles this for normal runs.
- Do not run the phone remote-control ASAR patch as a default side effect.
- Do not assume `missing field inputSchema` is an MCP problem. Confirm whether the Desktop dynamicTools asset has namespace-wrapped tools before disabling MCP servers.
- Do not enable the bundled custom `model_instructions_file` prompt unless the user explicitly asks for it. Treat `assets/system-prompt.md` as an opaque asset unless the user asks to review the prompt.
- If `npx --yes asar` cannot run because the network is unavailable, install or provide an `asar` CLI locally and re-run. Do not partially replace `app.asar`.
- If the app fails to launch after a patch, restore the newest backup from `$HOME/.codex/backups/linux-asar/` and rerun with `--keep-workdir` for inspection.

## Useful Options

- `--dry-run`: extract, patch, and validate without replacing `app.asar`.
- `--app-path <dir>`: app directory containing `resources/app.asar`.
- `--asar <file>`: direct path to `app.asar`.
- `--output-root <dir>`: temp build root; useful when `/tmp` is small.
- `--keep-workdir`: keep extracted files for debugging.
- `--launch`: try to relaunch via `start.sh` or `electron` after replacing ASAR.
- `--with-dynamic-tools`: include the dynamicTools schema patch in a full run.
- `--only-dynamic-tools`: patch only dynamicTools schema drift.
- `--with-remote-control`: include remote-control ASAR gates.
- `--only-bundled-marketplace-copy`: patch only the marketplace copy helper.
- `--skip-gates`: skip the Fast/locale/plugin/Goal/browser/Computer Use gate patcher.
- `--install-model-instructions-file`: run optional model instructions setup before the ASAR patch.

## Success Criteria

- Dry-run logs the detected `app.asar` path, extracts successfully, prints patch target/results JSON, and validates changed JS files with `node --check`.
- A real run logs `app.asar backup before overwrite` under `$HOME/.codex/backups/linux-asar/` and then `replaced app.asar`.
- Fast Mode appears in settings and wire verification, when performed, captures `service_tier=priority`.
- Browser-related logs show `browser_use_availability_resolved` with `available=true` and `reason=local-patched` when browser use is in scope.
- Goal command/search, plugin install/auth gates, locale persistence, and relevant Computer Use UI gates behave as expected after Desktop restart.
- For Dynamic Tools Schema repair, the patched ASAR has `webview/assets/app-server-dynamic-tools-*.js` returning flat entries containing `namespace`, `name`, `description`, and `inputSchema`; actual Desktop new-chat/thread creation no longer logs `missing field inputSchema`.
- For phone remote-control ASAR repair, the patched ASAR contains the expected `remote_control_*` marker strings and the mobile setup/QR flow moves past the previous UI gate. If phone-sent turns then hit the wrong model API endpoint, handle that as a post-pairing provider/config diagnosis.
