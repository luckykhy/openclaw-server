# khy-bridge — ZCode → 手机 Amoo 额度通道

> 2026-11-12 更新。目标：ZCode 借手机中转，用 Amoo 自带的模型额度对话。
> **无障碍方案仍可用（Amoo 需在前台）；新增 apex 方案，不依赖无障碍。**
> **App 内路径（khy-os app）Amoo 不必在前台；PC 路径每个 tick 会先唤醒屏幕再把 Amoo
> 拉到前台——详见「已知边界」。**

---

## 方案 A：apex 桥（推荐，2026-11-10 建成）

不依赖无障碍。Amoo 留在后台时 apex 照样读得到它的窗口（捕获管理器按 `targetFindPackage`
找窗口，不是只认焦点窗口），App 内路径正是靠这一点不每次拉前台。但 PC 路径（下面的「用法」）
每个 tick 都会先 `wakeScreen()` 再 `am start` 把 Amoo 拉到前台——「后台/熄屏」是被它主动
抹掉的起始状态，不是能一路保持到 apex 读取那一刻的状态。

```
ZCode (PC)
  │ node tools/khy-bridge/amoo-apex.js ask "你好"
  ▼ adb（无线调试），每次一个 am broadcast
手机 com.khyos.amoomitm/.TickReceiver          ← 应用本身不需要常驻前台
  │ ApexHost.tick() → StepOSViewContentUtils.apexRequest(Intent)
  ▼ 框架把 com.khyos.amoomitm.ApexTarget 这个类加载进 Amoo 的进程，
    在 Amoo 的 UI 线程上执行，拿到真实的 View 树
Amoo app (com.stepos.ailauncher) —— 用它自己的账号额度跑模型
  │ ApexTarget 在真正的输入框 setText()、点真正的发送按钮；
  │ 再把 Amoo 实时视图树渲染成 uiautomator 形状的 XML 回传
  ▼
ApexHost 在手机侧用 ChatText 从 XML 重建聊天区文本、按「prompt 之后」切出回复，
写 /sdcard/bridge-amoobridge/tick-result.json；PC 端只读已切好的 reply/chat，全程不碰 XML
```

### 用法

```bash
node tools/khy-bridge/amoo-apex.js status                  # apex 可用？Amoo 装着？
node tools/khy-bridge/amoo-apex.js ask "请用一句话介绍你自己"
node tools/khy-bridge/amoo-apex.js read --prompt "刚才那句"   # 单独读一次
```

输出是 JSON：`{"ok":true,"reply":"...","chat":"..."}`。`reply` 是切出来的回复，
`chat` 是聊天区全量文本（排查用）。

非 adb 环境变量：`KHY_SERIAL`（设备序列号）、`KHY_ADB`（adb 路径）、
`AMOO_TIMEOUT_MS`（等回复的上限，默认 420000）。

### 为什么长这样（三条都是实测逼出来的）

1. **targetSdk 必须锁在 26。** `apexRequest` 是 hidden API，targetSdk ≥ 28 的
   应用调它会被框架拒（logcat：`hiddenapi: ... api=blocked ... using reflection:
   denied`）。26 就放行。这是整个方案的地基，**不要**顺手升 targetSdk。
2. **每一步都是一个独立的广播，不能有长轮询。** StepOSFreeze 在本应用失去前台
   约 6 秒后就把它冻住（logcat：`[FREEZE] uid=... reason=REMOVE_FLAG(1)`）。广播能解冻
   （`[UNFREEZE] ... ADD_FLAG(2) ... FLAG_USING_BROADCAST`），所以每次操作只要求
   本应用活过一次 apex 调用（一秒量级）。早先做的 8897 HTTP 长轮询桥就是这么死的：
   请求处理到一半应用自己把 Amoo 拉到前台、自己退到后台，响应写不回去。
   apex 那侧的硬约束不是「Amoo 必须在前台」：捕获管理器按 `targetFindPackage`
   （= `com.stepos.ailauncher`）找窗口，Amoo 在后台时照样读得到。真正的要求是
   **Amoo 的活窗口**——聊天页被系统清出返回栈后，三次 apex 调用全部 12s 超时，
   且 Amoo 进程里没有任何 ApexTarget ENTER 日志。
3. **payload 必须 base64。** `adb shell am broadcast` 会把参数用空格重新join再分词，
   任何带空格的中文 payload 会被截成第一个词（实测只发出「你是」两个字）。

### 构建与安装

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\Portable\1-code\amoobridge\amoo-mitm-vpn\build.ps1
adb -s <serial> install -r D:\Portable\1-code\amoobridge\amoo-mitm-vpn\amoo-mitm-vpn.apk
adb -s <serial> shell appops set com.khyos.amoomitm MANAGE_EXTERNAL_STORAGE allow
adb -s <serial> shell am force-stop com.stepos.ailauncher
```

**每次安装/更新 amoomitm 之后必须重启一次 Amoo。** Amoo 进程缓存了从旧 APK 路径加载的
dex，重装换路径后 `apexRequest` 找不到目标类但框架不报错——表现是三次重试
× (0.6s + 12s) 后静默失败，且 Amoo 进程里没有任何 ApexTarget ENTER 日志。

`MANAGE_EXTERNAL_STORAGE` 是给结果文件（`/sdcard/bridge-amoobridge/tick-result.json`）
用的；重装/更新后会掉，掉了只是读不到结果文件，此时可退回 logcat（tag `AmooApex`）看
`tick-result {...}`。应用无需手动启动，广播会拉起进程。

`build.ps1` 里有三处注释解释它为什么长这样：纯 ASCII（PowerShell 5.1 无 BOM 的
.ps1 按 cp936 读，中文注释会让后面的行静默不执行）、绝对路径（`Set-Location`
不改 .NET 的 CurrentDirectory）、`$ErrorActionPreference='Continue'`（javac 的
弃用提示走 stderr，在 'Stop' 下会被当成致命错误）。

---

## 方案 B：无障碍桥（旧，仍可用）

```
ZCode (PC)
  │ node tools/khy-bridge/khy-call.js amoo_ask '{"prompt":"..."}'
  ▼ adb（无线调试）+ adb forward tcp:8896
手机 khy-os app (com.khyos.khy_os_client)
  │ 8896 HTTP 桥（Bearer token = /sdcard/bridge-amoobridge/token.txt）
  │ 工具 amoo_ask：无障碍读 Amoo 界面 → 输入框写 prompt → 点发送 → 轮询回复气泡
  ▼
Amoo app —— 用它自己的账号额度跑模型
```

**手机中转的本质**：Amoo 的模型额度只存在于 Amoo app 内部通道
（agentbus 本地 socket → stepclaw），云端没有对外的推理 API（150+ 方法名枚举证实）。
khy-os app 的 49 个工具里早有 `amoo_ask`/`amoo_result` + 11 个 UI 工具，
本目录只是把它们包成 ZCode 一行调用。

社区版 StepX Companion（github.com/xydzf520/stepx）验证了同一思路：
其 `AgentBusLease` 也是"借手机"（反射 AgentBus 保活），但开源部分**没有**
发消息实现——UI 自动化就是正路。

### 用法

```bash
node tools/khy-bridge/khy-call.js ping            # 探活
node tools/khy-bridge/khy-call.js amoo_ask '{"prompt":"你好"}'
node tools/khy-bridge/khy-call.js amoo_result     # 取上一句回复（异步）
node tools/khy-bridge/khy-call.js tools           # 工具目录
```

### 唯一待办：开无障碍（30 秒，必须用户手动）

StepOS 会回滚 adb 写的无障碍设置（实测：`settings put secure
enabled_accessibility_services ...` 几秒后变 null）。**必须用户操作**：

设置 → 无障碍 → 已下载的应用 → **khy App** → 打开开关

（或在 khy App 界面点"无障碍"授权项。开一次即持久，
但 force-stop khy App 后需重新开——findings/02 记录过。）

验证：`node tools/khy-bridge/khy-call.js ping` 返回的 `ui` 字段为 `true`。
然后 `amoo_ask` 即可全链路工作（Amoo 需在前台，脚本报
`amoo_not_foreground` 时先用 `adb shell am start -n
com.stepos.ailauncher/.chat.activity.ChatMainActivity`）。

---

## 已知边界（两条方案共有）

- 延迟：**PC 路径**（amoo-apex.js）每个 tick 都 wakeScreen + `am start` 把 Amoo 拉到前台；
  单次 tick 本身约 1.7s（apex 内重试间隔 1500ms→600ms 之后从约 2.6s 降下来），
  一轮 ask 要两次连续读取一致才算完成。**App 内路径**（AmooApexLink.kt）不再每次拉前台：
  先后台发送，读不到 Amoo 窗口才拉一次（发送路一次 `amoo_send` 失败就拉，读循环要连续两次；
  `foregroundedOnce` 保证一次 ask 最多一次），读气泡间隔 2.5s（原 4s）。
- **Amoo 被杀后会丢会话**：Amoo 退到后台被 StepOS 杀掉时，聊天历史清空。
  不影响正确性（prompt 自带前言，按「prompt 之后」切回复），但上下文不连续
- 无线调试端口每次开会变，脚本靠 mDNS 自动发现
- PC 路径下 Amoo 的界面会真实亮屏并被拉到前台（每个 tick 一次）——它确实"借"了手机的屏幕。
  App 内路径不保证：只有 Amoo 的聊天页已被清出返回栈时才拉一次前台。
- **apex 要的是 Amoo 的活窗口，不是前台。** Amoo 刚退后台时窗口还在，读得到；等系统把它的
  聊天 activity 清出返回栈，三次 apex 调用全部 12s 超时、Amoo 进程里没有任何 ApexTarget ENTER
  日志。此时 khy-os 会拉一次前台重试，PC 路径则每次 tick 都 `am start`。
- `am start` 之后 StepOS 有时把焦点留在通知栏（`mCurrentFocus=NotificationShade`），
  脚本每次 tick 前都会 `cmd statusbar collapse` 兜一下

## 目录

| 文件 | 作用 |
| --- | --- |
| `amoo-apex.js` | 方案 A 的 PC 端驱动（ask / read / status） |
| `khy-call.js` | 方案 B 的 PC 端驱动 |
| `../../../1-code/amoobridge/amoo-mitm-vpn/` | 方案 A 的手机端 app（`com.khyos.amoomitm`） |
| `../../findings/09-clawnode协议逆向.md` | botnode 协议逆向 |
| `../../findings/10-Amoo云API直连.md` | 为什么云端没有直连推理 API |

## 附：khy-os app 也接了这条桥

khy-os app 不走广播。StepOS 在入队时就丢 app→app 广播
（`skipped by policy at enqueue: Background execution not allowed 3rd app`），
接收方挂前台服务也不豁免；adb shell 发的广播带 shell 专有 flag 所以 PC 路径仍然用
`am broadcast`。App 内这条走 ContentProvider：`content://com.khyos.amoomitm.tick`，
方法 `amoo_send`/`amoo_read`/`amoo_status`，`contentResolver.call()` 同步返回 Bundle，
结果在 key `json` 里（AmooApexLink.kt:347、TickProvider.java:50）。不需要 adb，
也没有结果文件、没有 job 匹配。于是 khy-os 里出现两种用法：

- **Amoo 单独用**：底部输入框切到 Amoo 目标，和以前一样直接对话，但不再需要开无障碍。
  Amoo 的前后台是混合策略：先后台发送，读不到它的窗口才拉一次前台（发送路一次失败就拉，
  读循环要连续两次；`foregroundedOnce` 保证一次 ask 最多一次），不是 apex 每次都拉。回复以 `source:amoo`
  的聊天气泡呈现并带 amoo 徽章，不再只存在于反代卡片里。
- **你配置的模型和 Amoo 配合**：模型的多轮工具循环里多了一个 `amoo_ask` 工具
  （`lib/core/tools/builtin_tools.dart`），模型可以自己决定「这个我去问 Amoo」，
  把回复拿回同一轮对话继续推理。

apex app 没装时 `AmooApexLink.ask()` 返回 null，khy-os 自动回落到原来的无障碍路径，
行为与加这条之前完全一致。实现细节记在
`D:\Portable\khy-os\delivery\mobile\khy-os-client-app\AMOO-INTEGRATION.md` 的「通道 D」。

