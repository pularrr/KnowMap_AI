# 宿主安装与发现

KnowMap 由宿主 LLM 发现和调用；应用内 LLM 不加载本文件，也不扫描本机 Skill。

在 KnowMap 项目根目录执行一次：

```powershell
node scripts/install-host.mjs --host all
```

安装器会验证项目入口，写入 `%USERPROFILE%\\.knowmap\\hosts\\registry.json`，并生成含绝对项目路径的 Skill 副本：

| 宿主 | 安装目标 | 发现机制 |
| --- | --- | --- |
| Codex | `%USERPROFILE%\\.codex\\skills\\knowmap-plugin` | 新会话自动读取 Skill；同时生成本地 Marketplace 插件包。 |
| DSH | `%USERPROFILE%\\.dsh\\skills\\knowmap-plugin` | DSH 的 `dsh-skill-filesystem` 自动扫描，`dsh-tool-skill` 将目录摘要和 `skill` 工具提供给模型。 |

也可仅安装一个宿主：

```powershell
node scripts/install-host.mjs --host codex
node scripts/install-host.mjs --host dsh
```

若项目不在当前目录，用户只需额外提供项目目录：

```powershell
node <任意路径>\\scripts\\install-host.mjs --project D:\\path\\to\\knowmap --host all
```

检查注册、文件和宿主目录：

```powershell
node scripts/host-status.mjs
```

安装后需要启动一个新 Codex 会话或重启 DSH Profile；这是宿主刷新 Skill 目录和模型工具目录的必要边界。模型获得的安装版 Skill 已包含已验证 CLI 绝对路径，并明确禁止搜索 `.user_skills` 或猜测 `SKILL.md`。

Codex 的本地 Marketplace 描述同时写入 `%USERPROFILE%\\.agents\\plugins\\marketplace.json`，插件包位于 `%USERPROFILE%\\.agents\\plugins\\knowmap-plugin`。这使用户可在 Codex 的插件界面查看 KnowMap；直接 Skill 安装已保证新会话可发现能力，不依赖模型自行定位 Marketplace 文件。
