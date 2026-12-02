# OpenClaw 服务器完整资源

本文件夹是腾讯云那台 OpenClaw 服务器（`openclaw` 2026.5.3，容器内 Debian 12）**全部文件**的本地副本。
服务器上**每一个文件**都已下载，且每一个文件的内容都通过了 sha256 逐字节校验
（`MANIFEST.md` 有完整总账与可复现脚本）。

磁盘占用 **4.45 GB**，文件数 84,793，**零丢失、零损坏**。

## 先看这里

**本次全部发现的汇总在 [`findings/`](findings/)，按序号排列：**

| 序号 | 文档 |
|---|---|
| 00 | `findings/00-README.md` — 总览与索引 |
| 01 | `findings/01-环境勘察.md` — 手机、adb、两个桥、监听端口 |
| 02 | `findings/02-连接链路.md` — 从连不上到 `ssh openclaw` |
| 03 | `findings/03-完整迁移与校验.md` — 84,793 文件的迁移与哈希校验 |
| 04 | `findings/04-安全评估.md` — 11 项漏洞：证据、影响、修复 |
| 05 | `findings/05-Amoo连接与Token.md` — Amoo 怎么连、四套 token |
| 06 | `findings/06-凭证与轮换清单.md` — 明文凭据与轮换方法 |
| 07 | `findings/07-运维登录手册.md` — 下次怎么登录 |

安全评估的原始证据（92 文件 + 报告）在 `sec-audit-20261029/`。

## 怎么拿到的

服务器在 NAT 后面，没有公网入站端口，SSH 这类裸 TCP 走不了纯 HTTP 隧道。
手机上的 Amoo（`com.stepos.ailauncher`）在服务器上搭了一条 **WebSocket → TCP 中继**（`/opt/relay-ws/`），
把 TCP 塞进 Cloudflare 的 443；本地再用一个 `ws` 模块写的小脚本把 WebSocket 变成 stdio，
交给系统 OpenSSH 走 `ProxyCommand`。所以整条 SSH 会话的握手、密钥、加密全走 OpenSSH，
没有重造任何 SSH 实现。

```bash
node tools/ssh-relay-run.cjs --url <中继URL> "远程命令"
```

> 中继 URL 是免注册 Cloudflare 快速隧道的域名，**不固定**，隧道重建就变。
> 连不上时在服务器上跑 `bash /opt/tunnel/ssh-bridge.sh status` 查当前的。

## 目录结构

顶层是**按用途分区**的导航视图（目录联接，不占空间）；`_server-mirror/` 是服务器原始路径的完整镜像，
是数据的真实所在。

```
openclaw-server/
├── README.md / MANIFEST.md          本文件与清点清单（含哈希总账）
├── openclaw-app/                    OpenClaw 项目本体        501M / 44,688 files
├── openclaw-state/                  运行状态                 19M / 1,007 files
├── amoo-phone-prompts/              Amoo 提示词（手机侧 + 仓库模板）
├── plugins-dist/                    插件与技能分发包 .tgz    2.9M / 15 files
├── installers/                      19 个安装器脚本
├── internal-skills/                 8 个内部技能
├── agent-binaries/                  5 个真实二进制
├── access-path/                     WebSocket 中继源码（我就是从这进来的）
├── openclaw-logs/                   OpenClaw 运行日志
├── sandbox-init                     沙箱初始化脚本（9.8KB）
├── services/                        服务怎么拉起
│   ├── s6-overlay/                  15 个服务的 run/type/producer-for
│   ├── nginx/                       nginx 完整配置
│   ├── ssh/                         sshd 配置 + 主机密钥
│   └── botenvd/
├── configs/                         各处配置（12 项）
├── tunnelTooling/                   隧道工具链（6 项）
├── logs/                            运行日志（openclaw / botenvd / runtime）
├── tools/                           这一轮用的 36 个脚本
├── _server-mirror/                  84,776 files / 3.4G   服务器原始路径完整镜像
└── _tarballs/                       8 个 md5 校验过的原始打包（1.05G）
```

## 各部分详情

### `openclaw-app/` — 项目本体

OpenClaw 2026.5.3，`/usr/lib/node_modules/openclaw` 的完整拷贝：

- `dist/` 62M — 构建产物（8,412 files）
- `node_modules/` 422M — 依赖树（35,463 files）
- `docs/` 15M、`skills/`、`scripts/`、`patches/`
- `openclaw.mjs`、`package.json`、`README.md`、`CHANGELOG.md`（1.7M）、`LICENSE`

### `amoo-phone-prompts/` — Amoo 提示词

详见该目录下的 `README.md`。两套内容：

- **部署版** `amoo_pending.json.txt`（32,544 字节 / 15,200 字符 / 22 个轮次）——
  来自手机 `/sdcard/bridge-amoobridge/`，是 khy-os 每次向 Amoo 提问时**真实注入**的提示词包，
  含【khy-os 是什么】【可用的工具】【分工：你出指令，khy-os 执行】【怎么下达命令】
  【你不需要连那个桥】【此刻能用什么】【边界】七类段落。
- **仓库模板** `amooPrompts.repo-template.md` / `.html` —— 来自
  `runtime/node/backend/src/services/domain/network/amoo/prompts/`，是交接模板。

另含 `amoo_memory.json`（共享记忆 2 条）、`status.json`、4 个历史回执、Amoo 聊天截图、旧隧道备份。

### `openclaw-state/` — 运行状态

`/root/.openclaw/`，9 个扩展全部带源码：

`a2a-third-party`、`ability-params-inject`、`ability-tools`、`agents-context`、
`content-audit`、**`security-guard`**、`step-memory`、`task-bridge`、`tool-hooks-observer`

外加 `workspace/`（AGENTS.md 56KB + 原始备份 + AGENTS.taskv2.md + SOUL/TOOLS/IDENTITY/USER/HEARTBEAT）、
`openclaw.json` + 5 个历史备份 + `last-good`、`agents/` sessions、`devices/`、`identity/`、`logs/`。

### `plugins-dist/` — 分发包

和 `openclaw-state/extensions/` 里已解包的源码是**两套东西**，这是插件/技能的安装包：

```
plugins/security_guard/2026.7.29/openclaw-security-guard-2026.7.29.tgz
plugins/step-search/0.1.15/stepfun-step-search-provider-0.1.15.tgz
plugins/task-bridge/2.1.14/task-bridge-2.1.14.tgz
plugins/ability-tools/0.1.19/stepclaw-ability-tools-plugin-0.1.19.tgz
plugins/ability-params-inject/0.2.20/stepfun-ability-params-inject-0.2.20.tgz
plugins/a2a-third-party/0.1.48/、agents-context/0.1.1/、content-audit/0.1.16/
plugins/step-memory/0.1.33/、tool-hooks-observer/0.0.65/
skills/internal/0.0.121 + 0.0.126、skills/workspace-task/0.0.24
lark-cli/0.0.15、wecom-cli/0.0.8、workspace/0.0.142
```

### `installers/` — 19 个安装器

`lark-cli.js`（飞书 40KB）、`wecom-cli.js`（企业微信 38KB）、`plugin-security_guard.js`、
`plugin-step-search.js`、`internal-skills.js`、`openclaw-config-init.js`、`ability-cli.js`，
以及各 workspace/plugin 的安装器。

### `internal-skills/` — 8 个内部技能

`alipay-abao-service`、`alipay-refusal-guard`、`android-filesystem`、`capcut-creation`、
`group-buy-card-reply`、`ride-taxi`、`travel-ctrip`、`workbuddy`

### `agent-binaries/` — 真实二进制

`botagent` 40M、`botenvd` 15M、`cloudflared` 36M、`frpc` 15M、`chisel` 9M
（其余是同名的 symlink，Windows 建不出来，见下方限制）

### `access-path/` — 中继源码

`relay.py`、`wsproxy.py`、`watchdog.sh`、`wscheck.py`、`url.txt` + 4 个日志。
这是整条 SSH 通道的服务器端实现。

### `services/s6-overlay/` — 服务定义

15 个服务：`openclaw`、`openclaw-log`、`botagent`、`botenvd`、`plugin-adapter`、
`nginx`、`sshd`、`ssh-setup`、`ttyd`、`envd` 等，每个含 `run` / `type` / `producer-for`。
这是整个环境怎么拉起来的完整答案。

## 未下载项

**无。** 服务器上不存在任何未下载的文件 —— 包括早期排除的 `/root/.npm`（npm 缓存 660M）
和 `/run`（s6 运行时易失状态 156 个文件），都已补齐并通过 sha256 校验。

## 两个必须知道的限制

**1. 顶层是目录联接（junction），不能整体移动。**
junction 存的是绝对路径目标。把 `openclaw-server\` 整个挪到别处，顶层链接会失效
（`_server-mirror/` 里的数据完好无损，只是顶层看不到了）。
要迁移的话，连 `_server-mirror/` 一起复制，再重跑 `tools/reorganize.cjs` 重建链接。

**2. 三类文件名在 NTFS 上无法表示，数据都在 tar 包里。**

| 类别 | 数量 | 例子 |
|---|---|---|
| 文件名含 `:` | 821 + 1 个目录名 | `/var/lib/dpkg/info/gcc-12-base:amd64.list`；`/run/s6-rc:s6-rc-init:NpcKKF/` |
| 仅大小写不同 | 30 | `xt_CONNMARK.h` 与 `xt_connmark.h` 在 Linux 是两个文件；perl 的 `sys/` 被并进 `Sys/` |
| 非 ASCII | 1 | `NetLock_Arany_=Class_Gold=_Főtanúsítvány.crt` |

这三类在解包后的目录树里看不到（冒号被替换成下划线、大小写冲突被合并），
但**完整保存在 `_tarballs/` 里**，且已逐个算过 sha256 与服务器一致。
用 WSL 或 Linux 解 `server-rest.tar.gz` / `server-npm.tar.gz` 即可获得原样结构。

另有约 2,100 个 symlink 因 Windows 权限未创建（`/etc/alternatives`、`node_modules/.bin`、
CLI 入口等），实际文件无缺失。

## 安全提醒

本地现有以下敏感材料，建议轮换：

- `services/ssh/` — 服务器 SSH 主机私钥
- `configs/sshKeys/authorized_keys` — 授权公钥列表
- `openclaw-state/openclaw.json` — gateway token + ClawHub token（明文）
- `configs/botagent/config.yaml`、`configs/ability-cli/config.json`

## `tools/` 里的脚本

| 脚本 | 用途 |
|---|---|
| `ssh-relay-run.cjs` | 跑远程命令（ProxyCommand 封装） |
| `ssh-relay.js` | WebSocket → stdio 中继客户端 |
| `download.cjs` | 二进制安全地从服务器拉文件 |
| `run-remote-script.cjs` | 把本地脚本 base64 送到服务器执行 |
| `reconnect.js` | 手机 adb 掉线后自动恢复 |
| `reorganize.cjs` | 重建本目录的分区结构 |
| `show-layout.cjs` / `count-local.cjs` | 目录清点 |
| `drive.cjs` / `amoo-step.js` / `amoo-send.cjs` | 手机侧 Amoo 驱动 |
| `amoo-ui.js` / `read-chat.js` / `extract-text.js` | Amoo 聊天界面解析 |

清点明细见 `MANIFEST.md`。
