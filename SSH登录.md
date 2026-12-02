# SSH 登录 OpenClaw 服务器 — 速查

> 最后验证可用：2026-10-29 09:34（`ssh openclaw` 实测通过）
> 详细说明见 `findings/02-连接链路.md` 与 `findings/07-运维登录手册.md`

---

## 登录

```bash
ssh openclaw
```

就这一条。进去后是 root shell。

---

## 登录凭据

> ⚠️ 本节含明文凭据。此文件不要放进同步盘 / 备份 / git。
> 值核对时间：2026-10-29 09:36，全部从源头重新读取。

### ① SSH 别名配置（换电脑时可直接复制重建）

`C:\Users\25789\.ssh\config` 的完整内容：

```
Host openclaw
    HostName relay
    User root
    IdentityFile C:\Users\25789\.ssh\openclaw_tx
    StrictHostKeyChecking accept-new
    UserKnownHostsFile D:\Portable\openclaw-server\tools\known_hosts
    ProxyCommand node D:\Portable\openclaw-server\tools\ssh-relay.js --url wss://orchestra-mariah-committees-labor.trycloudflare.com
```

重建命令（改完 RELAY 常量后跑）：

```bash
node D:\Portable\khy-os\works\data\khy\amoo-drive\setup-ssh-config.cjs
```

### ② 凭据表

| 用途 | 值 |
|---|---|
| SSH 私钥 | `C:\Users\25789\.ssh\openclaw_tx`（399 字节，ed25519） |
| 公钥注释 | `openclaw-tx`（已写入服务器 `authorized_keys`） |
| 中继地址（WebSocket） | `wss://orchestra-mariah-committees-labor.trycloudflare.com` |
| 中继地址（HTTPS） | `https://orchestra-mariah-committees-labor.trycloudflare.com` |
| 登录用户 @ 主机 | `root@9bd00b9d` |
| amoon 操作员 token | `khy_SiT9ENOyfNr_M5GZhJO959pePahlAaRRVkq2K8gV6c8` |
| amoon daemon 端口 | `127.0.0.1:18765` |
| 手机桥 token | `2965c42b0ece2586348b05cab26dab8b` |
| 手机桥端口 | `127.0.0.1:8896` |
| OpenClaw 网关 token | `584a6d0631faee0d7ab6bfd83aac9a18418916a7ba864246` |

### ③ 备用通道：chisel（中继整个失效时用）

服务器上跑着 `chisel server --port 8081 --reverse`，口令：

```
cc:jf4ec775E830ZGWH
```

配了第二条 Cloudflare 隧道（域名与主中继不同，需现查）。
**需要 chisel 客户端**，而官方二进制被本机 Defender 当病毒杀，要从 WSL/Linux 跑：

```bash
chisel client --auth cc:jf4ec775E830ZGWH https://<chisel域名> 2222:127.0.0.1:22
ssh -p 2222 -i C:\Users\25789\.ssh\openclaw_tx root@127.0.0.1
```

⚠️ 这个口令同时暴露在服务器进程列表里（`/proc` 无 hidepid），
任何本地用户都能读到。建议轮换 —— 方法见 `findings/06-凭证与轮换清单.md`。

### ④ 经手机的通道（主中继和 chisel 都失效时）

```bash
set ADB=C:\Users\25789\AppData\Local\Android\Sdk\platform-tools\adb.exe
set SER=adb-ZYPZ261A01M6870010L-R9QdlL._adb-tls-connect._tcp

:: 手机桥（PC → 手机，8896）
"%ADB%" connect <ip>:<port>
"%ADB%" -s %SER% shell cat /sdcard/bridge-amoobridge/token.txt
::   → 2965c42b0ece2586348b05cab26dab8b

:: amoon 桥（手机 → PC，18765），token 文件不存在，只能调
::   ping / bridge_status / mailbox_status
"%ADB%" -s %SER% shell cat /sdcard/khy-amoon-bridge/config.json
```

经 Amoo 问服务器地址：

```bash
cd /d D:\Portable\khy-os
node works\data\khy\amoo-drive\drive.cjs ask works\data\khy\amoo-drive\p\relay-url.txt
node works\data\khy\amoo-drive\drive.cjs result --wait 400000
```

### ⑤ 服务器 Web UI

```
http://127.0.0.1:18789/        OpenClaw 控制台（只在服务器本机）
```

从外部访问要走反代：服务器 `http://127.0.0.1:8080/` → nginx → 18789。
认证用上面的「OpenClaw 网关 token」。

---

## 常用

```bash
ssh openclaw                       # 交互式 shell
ssh openclaw "命令"                 # 跑单条命令，不进 shell
scp 本地文件 openclaw:/root/        # 上传
scp openclaw:/root/x.tar.gz .       # 下载到当前目录
```

例：
```bash
ssh openclaw "ls /root/.openclaw/extensions/"
scp backup.tar.gz openclaw:/root/
```

---

## 连不上时，按顺序试

### ① 中继地址失效了（最常见）

症状：`Connection timed out during banner exchange`，或等很久后 502。

中继地址是 Cloudflare 免注册快速隧道的域名，**隧道重建就会变**。
先问服务器现在用什么地址：

```bash
ssh openclaw "cat /opt/relay-ws/url.txt"
```

这条能跑就说明没变，问题在别处；跑不动才需要换地址 ↓

### ② 换新地址（问手机上的 Amoo）

```bash
:: 手机连回来（端口每轮会变）
"C:\Users\25789\AppData\Local\Android\Sdk\platform-tools\adb.exe" mdns services
:: 找到 adb-ZYPZ261A01M6870010L-xxxx._adb-tls-connect._tcp 后面的 <ip>:<port>
"C:\Users\25789\AppData\Local\Android\Sdk\platform-tools\adb.exe" connect <ip>:<port>

:: 确认 Amoo 在前台
cd /d D:\Portable\khy-os
node works\data\khy\amoo-drive\amoo-step.js state

:: 问地址
node works\data\khy\amoo-drive\drive.cjs ask works\data\khy\amoo-drive\p\relay-url.txt
node works\data\khy\amoo-drive\drive.cjs result --wait 400000
```

Amoo 会用纯文本回复新地址。然后更新配置：

```bash
:: 把新地址填进 setup-ssh-config.cjs 顶部的 RELAY 常量
node works\data\khy\amoo-drive\setup-ssh-config.cjs
```

之后照常 `ssh openclaw`。

### ③ 手机也连不上

无线调试监听每十几分钟掉一次。**只能在手机上操作**：

> 开发者选项 → 无线调试 → **关掉再打开**，屏幕保持常亮

然后重做 ② 的第一步。

### ④ 想看真实报错

```bash
node "D:\Portable\openclaw-server\tools\ssh-relay.js" ^
  --url wss://<中继域名> --verbose
```

`--verbose` 会打印 WebSocket 有没有开、数据有没有流。

---

## 关键信息

| 项 | 值 |
|---|---|
| SSH 别名 | `openclaw`（已写在 `C:\Users\25789\.ssh\config`） |
| 服务器 | `9bd00b9d` · OpenClaw 2026.5.3 · Debian 12 |
| 登录用户 | `root` |
| 本机私钥 | `C:\Users\25789\.ssh\openclaw_tx` |
| 中继地址 | `https://orchestra-mariah-committees-labor.trycloudflare.com` ← **会变** |
| 中继脚本 | `D:\Portable\openclaw-server\tools\ssh-relay.js` |
| 手机上继 | `adb-ZYPZ261A01M6870010L-R9QdlL._adb-tls-connect._tcp` |

## 三个坑（别重踩）

| 坑 | 症状 | 避免 |
|---|---|---|
| ProxyCommand 路径加引号 | `CreateProcessW failed error:2` | 路径没空格就别加引号 |
| `--url` 用 https:// | `WS_ERROR ... closed before...` | 手写时用 **wss://** |
| `tools\node_modules\ws` 丢了 | `Cannot find module 'ws'` | 别删那个目录；可从 khy-os 仓库的 `node_modules\ws` 拷回 |

## 注意：这台机器没有 systemd

`systemctl` 不存在，服务由 s6-overlay 管：

```bash
s6-svstat /run/service/nginx          # 看服务状态
ls /var/log/openclaw/                 # 看日志
```
