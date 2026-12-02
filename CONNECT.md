# 如何登录这台 OpenClaw 服务器

> 本文是操作手册。架构原理在 `README.md`，这里只讲**怎么连**和**连不上怎么办**。
> 最后更新：2026-10-29，`ssh openclaw` / `scp` 均已实测可用。

## 一句话版本

```bash
ssh openclaw "你要执行的命令"
```

`~/.ssh/config` 已经配好了，就这一句。看到 `exit=0` 和命令输出就是连上了。

不想用别名，完整形式是：

```bash
ssh -i C:\Users\25789\.ssh\openclaw_tx ^
    -o StrictHostKeyChecking=accept-new ^
    -o "ProxyCommand=node D:\Portable\openclaw-server\tools\ssh-relay.js --url wss://orchestra-mariah-committees-labor.trycloudflare.com" ^
    root@relay "命令"
```

---

## 一、这条连接是怎么搭起来的

服务器在 NAT 后面，**没有公网入站端口**，所以不能直接 `ssh root@IP`。
现在的通路是四段：

```
你的电脑 (Windows)
  │
  │ ① node ssh-relay.js  ← WebSocket 客户端（ws 模块已随 tools/ 附带）
  ▼
wss://orchestra-mariah-committees-labor.trycloudflare.com
  │                                              ← Cloudflare 边缘
  │ ② cloudflared 隧道（服务器上跑着）
  ▼
服务器 127.0.0.1:8082
  │                                              ← python3 relay.py
  │ ③ WebSocket → TCP 中继
  ▼
服务器 127.0.0.1:22
  │                                              ← sshd
  ▼
root@9bd00b9d
```

关键点：**SSH 握手、密钥、加密全部由系统自带 OpenSSH 完成**，
`ssh-relay.js` 只负责把 WebSocket 变成一根双向管子。没有重造任何 SSH 实现。

`~/.ssh/config` 里的配置（`node works\data\khy\amoo-drive\setup-ssh-config.cjs` 生成，
**中继地址变了之后重跑它即可**）：

```
Host openclaw
    HostName relay
    User root
    IdentityFile C:\Users\25789\.ssh\openclaw_tx
    StrictHostKeyChecking accept-new
    UserKnownHostsFile D:\Portable\openclaw-server\tools\known_hosts
    ProxyCommand node D:\Portable\openclaw-server\tools\ssh-relay.js --url wss://<中继域名>
```

> **路径不要加引号** —— OpenSSH on Windows 处理不好带引号的 ProxyCommand，
> 会报 `CreateProcessW failed error:2`。这是实测踩过的坑。

---

## 二、下次登录怎么做

### 情况 A：中继地址还有效（先试这个）

```bash
ssh openclaw "hostname; uptime"
```

**成功了就完事**，下面不用看。

### 情况 B：地址失效了（隧道重建过）

中继地址是 Cloudflare **免注册快速隧道**的域名，**不固定**。
服务器重启、隧道重建、watchdog 重连失败，都可能换新域名。
症状是连接超时或 `502`。

**第一步：先确认是不是真换了**，直接问服务器（如果你还有任意一条能连的路径）：

```bash
ssh openclaw "cat /opt/relay-ws/url.txt"
```

**第二步：拿不到就问 Amoo。** 手机上的 Amoo 和服务器是同一条链路，它知道当前地址。

```bash
:: 1. 手机连回来（无线调试端口每轮会变，先探测）
"C:\Users\25789\AppData\Local\Android\Sdk\platform-tools\adb.exe" mdns services
::    找到 adb-ZYPZ261A01M6870010L-xxxx._adb-tls-connect._tcp  <ip>:<port>
"C:\Users\25789\AppData\Local\Android\Sdk\platform-tools\adb.exe" connect <ip>:<port>

:: 2. 确认 Amoo 在前台（否则 amoo_ask 会拒绝）
cd /d D:\Portable\khy-os
node works\data\khy\amoo-drive\amoo-step.js state

:: 3. 问地址
node works\data\khy\amoo-drive\drive.cjs ask works\data\khy\amoo-drive\p\relay-url.txt
node works\data\khy\amoo-drive\drive.cjs result --wait 400000
```

Amoo 会用纯文本回复新地址。

**第三步：更新配置**（改一行，以后照常用别名）

```bash
cd /d D:\Portable\khy-os
:: 把新地址写进 setup-ssh-config.cjs 的 RELAY 常量，或直接编辑 ~/.ssh/config
node works\data\khy\amoo-drive\setup-ssh-config.cjs
```

> 如果 `amoo-step.js state` 显示 Amoo 不在前台，先跑
> `node works\data\khy\amoo-drive\drive.cjs focus`

### 情况 C：手机也连不上

无线调试监听每十几分钟会掉一次（这台手机的老毛病）。
表现：`adb devices` 显示 `offline`，或 TCP 连接被拒但 ping 得通。

**只能在手机上操作**：开发者选项 → 无线调试 → **关掉再打开**，并让屏幕保持常亮。
然后用 `adb mdns services` 重新拿端口。

---

## 三、连上之后常用操作

### 交互式 shell

```bash
ssh openclaw
```

### 传文件

```bash
scp 本地文件 openclaw:/root/
scp openclaw:/root/xxx.tar.gz .
```

### 跑单条命令（不进入 shell）

```bash
ssh openclaw "systemctl status nginx"     # 注意：这台没 systemd，用 s6 命令
ssh openclaw "ls /root/.openclaw/extensions/"
```

> 这台机器**没有 systemd**（`systemctl` 不存在），服务由 s6-overlay 管。
> 看服务状态用 `s6-svstat /run/service/nginx`，日志在 `/var/log/<服务名>/`。

---

## 四、关键信息速查

| 项 | 值 |
|---|---|
| SSH 别名 | `openclaw`（已配置） |
| 服务器主机名 | `9bd00b9d` |
| 中继地址 | `https://orchestra-mariah-committees-labor.trycloudflare.com`（**会变**） |
| 本机私钥 | `C:\Users\25789\.ssh\openclaw_tx` |
| 公钥注释 | `openclaw-tx`（已在服务器 `authorized_keys` 里） |
| 中继客户端 | `D:\Portable\openclaw-server\tools\ssh-relay.js` |
| `ws` 模块 | 已随 `tools\node_modules\ws` 附带，**不依赖 khy-os 仓库** |
| 服务器上中继源码 | `/opt/relay-ws/`（`relay.py` + `watchdog.sh` + `url.txt`） |
| adb 路径 | `C:\Users\25789\AppData\Local\Android\Sdk\platform-tools\adb.exe`（**不在 PATH**） |
| 手机串 | `adb-ZYPZ261A01M6870010L-R9QdlL._adb-tls-connect._tcp`（或用 `ip:port` 形式） |

---

## 五、故障对照表

| 症状 | 原因 | 处理 |
|---|---|---|
| `Connection timed out during banner exchange` | 中继地址失效 / 隧道断了 | 走情况 B 换新地址 |
| `Connection closed by UNKNOWN port 65535` | 中继客户端没启动（脚本报错被吞了） | 先单独跑 `node ssh-relay.js --url ... --verbose` 看真实报错 |
| `CreateProcessW failed error:2` | ProxyCommand 里脚本路径带了引号 | 去掉引号 |
| `WS_ERROR ... closed before the connection was established` | WebSocket 没连上就退出 | 检查地址是不是把 https 当成 wss 用了 |
| `Cannot find module 'ws'` | `tools\node_modules\ws` 丢了 | 从 khy-os 仓库拷一份过去 |
| `Permission denied (publickey)` | 私钥不对或没装上 | 确认用 `openclaw_tx` 那把；服务器上 `cat /root/.ssh/authorized_keys` |
| `no adb device attached` | 手机无线调试掉了 | 手机上重开无线调试，`adb mdns services` 拿新端口 |
| `more than one device/emulator` | adb 看到多个 transport | 加 `-s <serial>` 指定 |
| `adb: device 'xxx' not found` | 手机换了 IP/端口，旧串失效 | 重新 `adb mdns services` + `adb connect` |

---

## 六、几条建议

1. **中继地址会变，拿到新的就跑一次 `setup-ssh-config.cjs`**，别名自动更新。
2. **`ssh-relay.js` 的 `--verbose` 是你的朋友**。连接出问题时先加它，能看到 WebSocket 有没有开、数据有没有流。
3. **别在脚本路径外加引号**（OpenSSH on Windows 的坑，见故障表）。
4. **chisel 那条备用路也还在**：服务器上跑着 `chisel server --port 8081 --reverse --auth cc:***`，
   配了第二条 Cloudflare 隧道。但需要 chisel 客户端，而官方二进制被本机 Defender 当病毒杀了，
   所以主用中继这条路。真要走得从 WSL/Linux 跑 chisel。
5. **每次会话结束后**，服务器上的 `/tmp/` 会累积我产生的打包文件和清单。不影响运行，
   想清理可以 `rm -f /tmp/server-*.tar.gz /tmp/manifest-*.txt /tmp/init.tar.gz`。

---

## 七、这套东西的完整家当

```
D:\Portable\openclaw-server\
├── CONNECT.md              ← 本文
├── README.md               架构与目录说明
├── MANIFEST.md             完整性哈希总账
├── tools\                  36 个脚本（连接、下载、校验）+ ws 模块
│   ├── ssh-relay.js        WebSocket→stdio 中继客户端
│   ├── ssh-relay-run.cjs   跑远程命令的 wrapper
│   ├── setup-ssh-config.cjs 重配 ~/.ssh/config 别名
│   ├── download.cjs        二进制安全拉文件
│   └── ...
├── openclaw-app\           OpenClaw 项目本体 501M
├── openclaw-state\         运行状态 + 9 个扩展源码
├── amoo-phone-prompts\     Amoo 提示词
├── services\ configs\ tunnelTooling\ logs\ ...
└── _server-mirror\         服务器完整镜像 84,776 文件
```
