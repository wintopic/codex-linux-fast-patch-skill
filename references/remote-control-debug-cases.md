# Phone Remote Control Cases

Use this reference when the user asks to enable or repair Codex Desktop phone remote control on Linux, especially while keeping a third-party/API-key main model provider. Keep the investigation evidence-based: inspect the Linux `app.asar`, ASAR markers, `$HOME/.codex/remote-control-flow.log`, Desktop logs, SQLite state, and the actual post-pairing model request endpoint.

## Core Invariants

- Keep the user's main Codex model provider state intact. Do not switch the global app into ChatGPT login just to enable phone remote control.
- Treat remote-control auth as isolated ChatGPT backend auth. Prefer `$HOME/.codex/remote-control-oauth.json`, then `$HOME/.codex/remote.json`, and never use `$HOME/.codex/auth.json` for remote-control bearer injection.
- The pairing/control transport may legitimately call `https://chatgpt.com/backend-api/wham/remote/control/...`.
- After phone-sent messages reach Desktop, verify the actual model sampling request URL. If it points to the wrong endpoint, treat that as post-pairing provider/config diagnosis.

## Workflow

1. Locate the Linux ASAR:

```bash
ps -eo pid,args | grep -Ei 'codex|electron' | grep -v grep
```

Look for `--app-path=/path/to/resources/app.asar`, or pass the app folder with `--app-path`.

2. Run the normal skill preflight and backup rules before touching `config.toml`, SQLite, or ASAR files.

3. If settings hide the phone setup entry, QR spins forever, setup redirects to ChatGPT login, or the allow dialog fails, use the ASAR remote-control patch option:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/patch-codex-linux-asar.sh" --dry-run --with-remote-control --asar "<path-to-app.asar>"
```

4. After dry-run succeeds, close Codex Desktop if possible and run the real patch:

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/patch-codex-linux-asar.sh" --with-remote-control --asar "<path-to-app.asar>"
```

5. Restart Codex Desktop and verify the live installed files, not only dry-run output.

## ASAR Patch Expectations

The ASAR patcher targets behavior, not fixed filenames. Dry-run and live verification should find relevant markers such as:

- `remote_control_desktop_fetch_override_used`
- `remote_control_appserver_bh_isolated_auth_fallback`
- `remote_control_connection_auth_fallback_used`
- `remote_control_mobile_setup_no_auth_redirect`
- `remote_control_mfa_info_403_nonblocking`
- `remote_control_client_list_partial_failure_nonblocking`
- `remote_control_mobile_setup_authorize_before_enable`
- `remote_control_settings_force_control_this_pc_visible`
- `remote_control_settings_force_remote_control_section_visible`
- `remote_control_qm_start`
- `software_device_key_async_fallback`

The patched mobile setup chunks must not still contain forced global login redirect shapes.

Run `node --check` on changed JavaScript; the bundled Linux ASAR script does this for changed files reported by the patcher.

## Known Failure Modes

### Settings Shows Only SSH

Action:

- Patch both remote connections settings gates and verify `remote_control_settings_force_control_this_pc_visible` plus `remote_control_settings_force_remote_control_section_visible`.
- If `Control this computer` appears but still opens SSH content, the section-level visibility gate is still closed.

### QR Spinner Or ChatGPT Redirect

Action:

- Patch `desktop_fetch` so only `/backend-api/wham/remote/control/*`, `/wham/remote/control/*`, `/backend-api/accounts/mfa_info`, and `/accounts/mfa_info` receive the isolated remote bearer.
- Patch the setup dialog 401 catch so it stays inside remote-control UI instead of calling the global ChatGPT login redirect.

### Device List Login Error

Symptoms:

- `Settings -> Connections -> Control this computer` is visible.
- Device list says to sign in to ChatGPT again.
- `$HOME/.codex/remote-control-flow.log` shows `/backend-api/wham/remote/control/clients` using only the enroll token.

Action:

- For read/list endpoints, prefer isolated `remote.json` before `remote-control-oauth.json`.
- Keep `remote-control-oauth.json` for MFA/step-up/enroll flows and `remote.json` for normal connection/read authorization.
- Verify the normal bearer without modifying files:

```bash
python3 "${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/refresh-remote-control-auth.py" --verify-only
```

- If verify-only reports disabled/expired/401/403, run the same script without `--verify-only` and finish the browser PKCE flow. It must write only `$HOME/.codex/remote.json`, back up the old file under `$HOME/.codex/backups/remote-control-auth`, and not write `auth.json` or `config.toml`.

### Allow Dialog Fails After MFA

Checks:

- Inspect `$HOME/.codex/remote-control-flow.log`.
- Inspect Desktop logs and SQLite logs for remote-control WebSocket errors.
- If the system needs a proxy, confirm `HTTPS_PROXY` or `HTTP_PROXY` is visible to the launched Desktop process.

Action:

- Treat WebSocket networking as separate from OAuth and ASAR UI gates.
- Do not keep repatching ASAR if the logs show network-level WebSocket failures after the UI/auth path succeeds.

### Phone Message Reaches Desktop But Model Request Hits The Wrong API Endpoint

Checks:

- Capture the concrete failed request URL from visible error, Desktop logs, proxy logs, or local wire capture.
- Inspect `$HOME/.codex/config.toml` and identify the active provider id and intended endpoint.
- Inspect affected thread/session metadata only if thread routing or history visibility changed unexpectedly.

Action:

- Do not switch provider ids merely to change a URL; that can hide existing conversation history.
- Fix the intended provider endpoint/config based on evidence, preserving conversation history.

## Live Verification

- `Settings -> Connections` shows the phone/mobile setup path.
- QR appears.
- Phone scan does not report an expired Codex environment.
- `$HOME/.codex/remote-control-flow.log` shows the patched remote-control markers.
- Phone-sent turns reach Desktop. If sampling then hits the wrong endpoint, continue with provider/config diagnosis rather than remote-control pairing.
