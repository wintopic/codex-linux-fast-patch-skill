# Restriction Debug Cases

Use this reference only when the main `SKILL.md` workflow does not explain the current Linux Codex Desktop restriction, plugin gate, Computer Use failure, browser_use failure, or Fast Mode failure. Keep the investigation evidence-based: prefer process command lines, `app.asar` paths, config, plugin list output, Desktop logs, and captured requests over assumptions.

## Fast Mode Is Visible But Not Actually Fast

Checks:

- Capture the actual `/v1/responses` request made by Codex Desktop and verify `service_tier=priority` on the wire.
- If the upstream is CPA or another proxy, inspect proxy-side override rules. Local capture only proves Codex sent the parameter.
- Inspect the extracted ASAR for `webview/assets/read-service-tier-for-request-*.js`. A shape like `return authMethod===\`chatgpt\` ? featureRequirements?.fast_mode !== false : false` means API-key/local requests are still forced out of Fast Mode.

Action:

- Patch with `scripts/patch-codex-linux-asar.sh --dry-run`, then run the real patch after dry-run succeeds.
- Treat proxy configuration as part of Fast Mode validation.

## UI Gate Is Still Blocking A Feature

Checks:

- Search extracted ASAR webview assets by stable code behavior instead of fixed filenames.
- For Computer Use, relevant patterns include `featureName:\`computer_use\``, Statsig gate `1506311413`, `installPlugin:async`, `openPluginInstall`, and `showComputerUseSetup`.
- For plugin auth gates, inspect `webview/assets/plugins-page-*.js` for `openPluginInstall`, `authMethod:`, and an auth-blocked assignment.
- For browser use, inspect `featureName:\`browser_use_external\``, `featureName:\`browser_use\``, `browser-sidebar-availability-*.js`, `browser_use_availability_resolved`, and `.vite/build/main-*.js`.

Action:

- Re-run the Linux ASAR patcher with `--dry-run --keep-workdir`.
- If a target is missing because Codex changed minified bundle shape, update `scripts/patch-codex-gates-asar.cjs` target discovery before doing a real run.

## New Chat Fails With Missing inputSchema

Checks:

- Find the newest Linux Codex Desktop logs. Common locations include `$HOME/.config/Codex/logs`, `$HOME/.config/Codex/Logs`, and SQLite log stores under `$HOME/.codex/sqlite`.
- Confirm the newest log contains `method=thread/start` and `missing field inputSchema`.
- Check whether CLI/app-server smoke tests exercise the same path. If CLI succeeds because it sends `dynamicTools:null`, it does not prove the Desktop UI path is healthy.
- Extract ASAR and inspect `webview/assets/app-server-dynamic-tools-*.js`. If it returns `[{type:\`namespace\`, name, description, tools:[...]}]`, Desktop is sending the old namespace wrapper shape.
- Search the extracted asset for `namespace:yr,name:e.name,description:e.description,inputSchema:e.inputSchema`. If present, the dynamicTools schema patch is already applied and the root cause is elsewhere.
- Run `codex mcp list` and identify recently added MCP servers before changing config.

Action:

- For Desktop dynamicTools schema drift, run:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/patch-codex-linux-asar.sh" --dry-run --only-dynamic-tools --asar "<path-to-app.asar>"
```

- For an MCP-specific branch, back up `$HOME/.codex/config.toml`, isolate one suspect MCP server at a time, validate TOML with Python `tomllib`, and test with `codex exec --skip-git-repo-check --ephemeral --json "只输出 OK"`.
- Do not run phone remote control or Computer Use repair for this symptom unless separate evidence points there.

## Browser Use Or Chrome Still Shows Unavailable

Checks:

- Confirm the patch script logged browser-use results as `patched` or `already-patched`.
- Inspect Desktop logs for `browser_use_availability_resolved`.
- If the log says `reason=local-patched`, the Desktop gate is open; continue by checking Chrome extension, native messaging host, and plugin cache.
- If the log still says `statsig-disabled`, re-extract ASAR and inspect the browser-use targets listed above.
- Check `codex plugin list` for `chrome@openai-bundled` and `browser@openai-bundled`.

Action:

- Reapply the Linux ASAR patch when Desktop logs still show a closed gate.
- Repair Chrome/native-host/plugin cache when logs are `local-patched` but real browser smoke tests fail.
- Validate with a real browser smoke test, not only plugin-list output.

## Computer Use Is Visible But Still Fails

Checks:

- Distinguish UI gate failures from local plugin/runtime failures.
- UI gate failures usually involve settings/feature availability remaining hidden or disabled after config changes.
- Local plugin/runtime failures mention missing plugin files, `@oai/sky`, native pipe, helper path, or plugin cache drift.
- Inspect `$HOME/.codex/plugins/cache/openai-bundled`, `$HOME/.codex/.tmp/bundled-marketplaces/openai-bundled`, and `codex plugin list`.

Action:

- Use the ASAR patcher only for Desktop UI gates.
- For local plugin/runtime problems, repair the local marketplace/cache/plugin state first. This Linux fork does not yet ship a full Linux Computer Use runtime repair script.
- If the Desktop gate is proven closed, patch ASAR and restart Desktop.

## Self-Update Fails

Action:

- Do not block the repair.
- Continue with the installed local skill.
- Mention that self-update was skipped, then rely on local scripts and local evidence.

## ASAR Extraction Or Repack Fails

Checks:

- Ensure `node`, `npx`, and an `asar` CLI are available.
- If network is unavailable, `npx --yes asar` may fail. Install `asar` locally or provide a cached CLI.
- Ensure the temp build root has enough free space.
- If the target ASAR is under a root-owned package directory, run from a context with permission or copy the app into a writable location first.

Action:

- Re-run with `--output-root <large-local-dir> --keep-workdir`.
- Do not replace `app.asar` unless extraction, patching, `node --check`, and repack all succeed.
