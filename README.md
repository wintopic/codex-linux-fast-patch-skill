# Codex Linux Fast Patch Skill

语言：中文 | [English](README.en.md)

这是 `codex-linux-fast-patch` skill，用于让支持 Agent Skills 的智能体修复 Linux 版 Codex Desktop 更新后常见的功能失效问题。

## 主要功能

- 修复 Fast Mode / Priority 模式不显示、不可选或开启后不生效。
- 修复 Codex 重启后界面语言回退。
- 修复插件入口、插件安装按钮、插件市场列表不可用。
- 修复内置浏览器、浏览器面板、Chrome / browser_use 不可用。
- 修复 Goal 入口、部分设置入口、功能按钮在更新后消失或变灰。
- 修复 Linux/Electron Computer Use 相关 UI gate。
- 修复 Desktop `dynamicTools` schema 漂移导致新建对话 / thread start 报 `missing field inputSchema`。
- 可选修复手机远控的 ASAR UI/授权流程 gate。
- 可选安装内置 `model_instructions_file` 提示词资源。
- 每次修复前可尽力从 GitHub 自更新到最新版本。

## 平台支持

当前只支持 Linux，目标是包含 `resources/app.asar` 的 Codex Desktop Electron 安装方式，例如 AppImage 解包目录、tarball、deb/rpm 安装目录或手动放置的 `codex-app` 目录。

Windows/MSIX 请使用原 Windows 版 workflow；macOS 需要单独适配 `.app`、codesign/quarantine 和 macOS 特有远控能力。

## 文件说明

- `SKILL.md`：Agent skill 主说明。
- `agents/openai.yaml`：Agent UI 元数据。
- `scripts/repatch-codex-linux.sh`：Linux 主工作流包装脚本。
- `scripts/patch-codex-linux-asar.sh`：定位、备份、解包、patch、验证、重包 Linux `app.asar`。
- `scripts/patch-codex-gates-asar.cjs`：Fast Mode、locale、插件、Goal、browser_use、Computer Use 等 ASAR gate patcher。
- `scripts/patch-dynamic-tools-schema.cjs`：修复 `dynamicTools` schema 漂移。
- `scripts/patch-remote-control-asar.cjs`：手机远控 ASAR patcher。
- `scripts/refresh-remote-control-auth.py`：手机远控 isolated auth 辅助脚本。
- `scripts/install-model-instructions-file.sh`：可选安装内置 `model_instructions_file`。
- `scripts/update-skill-from-github.sh`：自更新脚本。
- `assets/system-prompt.md`：仅在用户明确要求时使用的可选提示词资源。
- `references/`：按需诊断案例。

## 安装

克隆仓库后，在仓库根目录运行：

```bash
source_dir="$(pwd)"
dest="${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch"
mkdir -p "$dest"
cp -f "$source_dir/SKILL.md" "$dest/"
cp -a "$source_dir/agents" "$source_dir/scripts" "$source_dir/references" "$source_dir/assets" "$dest/"
```

安装后重启 Codex，让它重新加载 skill 元数据。

## 使用

典型 dry-run：

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --dry-run
```

指定 Codex app 目录：

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --dry-run --app-path "$HOME/tools/codex-desktop-linux/codex-app"
```

dry-run 成功后，关闭 Codex Desktop，再运行实际 patch：

```bash
"${CODEX_HOME:-$HOME/.codex}/skills/codex-linux-fast-patch/scripts/repatch-codex-linux.sh" --app-path "$HOME/tools/codex-desktop-linux/codex-app"
```

脚本会在替换前备份原始 `app.asar` 到 `$HOME/.codex/backups/linux-asar/`。

## 预期验证

- dry-run 能找到 `app.asar`、输出 patch target/results JSON，并通过 `node --check`。
- 实际运行会输出 `app.asar backup before overwrite` 和 `replaced app.asar`。
- 重启 Codex Desktop 后，Fast Mode、locale、插件、Goal、browser_use 等目标功能恢复。
- 如果修复的是 `missing field inputSchema`，实际 Desktop 新建对话不再报该错误。

## 致谢

本项目 fork 自 Windows 版 `chen0416ccc-cpu/codex-windows-fast-patch-skill`，Linux 版保留可复用的 ASAR patch 思路，并改为 Linux/Electron `app.asar` 工作流。
