# AmooApexBridge 实现说明（路1）

> 2026-11-10 定稿。目标：**Amoo 不在前台、甚至锁屏/熄屏时，ZCode 也能向 Amoo 提问并读走回复**，用 Amoo 账号自带的模型额度。
> 机制：StepOS 框架级 `StepOSViewContentUtils.apexRequest`（社区版 StepX Companion 在同款 PZ261A 固件上验证过，用于微信黑屏秒回）。
>
> **状态：已真机跑通。** 三态（前台 / 后台 / 熄屏）各问一句都拿到了正确回复。
> 但实现从 11-09 的「khy-os app 内嵌 + 8896 长轮询」换成了 11-10 的「独立 app +
> 广播驱动」，原因见 §2.3。11-09 那版在真机上被 hidden API 挡死，**已作废**。

## 1. 架构（现行）

```
ZCode (PC)
  │ node tools/khy-bridge/amoo-apex.js ask "你好"
  ▼ adb（无线调试），每个 apex 操作发一个 am broadcast
com.khyos.amoomitm/.TickReceiver          ← 独立 app，无需常驻、无需前台
  │ ApexHost.tick() → StepOSViewContentUtils.apexRequest(Intent)
  ▼ 框架把 com.khyos.amoomitm.ApexTarget 这个类加载进 Amoo 的进程，
    在 Amoo 的 UI 线程上调用它，并把 Amoo 真实窗口的根 View 传进来
Amoo 进程（UI 线程）——ApexTarget.handleApexRequest(rootView, intent)
  │ amoo_send：真实 EditText.setText + 发送钮 performClick
  │ amoo_read：把真实 View 树渲染成 uiautomator 形状的 XML
  ▼ 回调 Binder（code 1，writeInterfaceToken + writeString(json)）
ApexHost 收到 → ChatText 提取聊天区文本 → 按「prompt 之后」切出回复
  ▼ 写 /sdcard/bridge-amoobridge/tick-result.json
PC 端读文件 → {"ok":true,"reply":"..."}
```

## 2. 三条实测逼出来的设计约束

### 2.1 targetSdk 必须锁在 26（地基，勿动）

`apexRequest` 是 hidden API。targetSdk ≥ 28 的应用调它，框架直接拒：

```
hiddenapi: StepOSViewContentUtils->apexRequest ... api=blocked ... using reflection: denied
```

targetSdk 26 就放行。11-09 那版做在 khy-os app 里（targetSdk 33），
`Class.forName` + `getMethod` 都能过（`apex_available=true`），
但 `invoke` 被拒——**`apex_available=true` 不代表能调**，这是最容易误判的一点。
现代 Android 上 `settings put global hidden_api_policy 0` 已无效（该设置项被移除）。

`AndroidManifest.xml` 里的 `<uses-sdk>` 带注释说明，**不要顺手升 targetSdk**。

### 2.2 每个操作一个广播，不能有长轮询

StepOSFreeze 在本应用失去前台约 6 秒后就把它冻住：

```
StepOSFreeze[Manager]: updateFreezeLock: uid 10219 ... scheduled freeze in 6000ms
StepOSFreeze[Logging]: [FREEZE] uid=10219 ... reason=REMOVE_FLAG(1) detail=freeze due to none flags
```

而 apex 的捕获管理器按 `targetFindPackage=com.stepos.ailauncher` 找窗口，Amoo 在后台也
看得见（2026-11-11 实测推翻了「只读前台窗口」的旧判断）。与 StepOSFreeze 直接冲突的那条
仍然成立，但冲突对象是「Amoo 的活窗口」——聊天页被清出返回栈后三次 12s 全超时——
而不是「Amoo 必须在前台」。
电池白名单、standby bucket、doze disable 都试过，拦不住冻结。

但广播能解冻：

```
StepOSFreeze[Logging]: [UNFREEZE] uid=... reason=ADD_FLAG(2) detail=add flag: FLAG_USING_BROADCAST
```

所以：**每次 apex 操作都是独立的一次广播**，应用只需要活过一次 apex 调用
（一秒量级）。这也正是 11-09 那版 8896/8897 HTTP 长轮询桥死掉的原因——
请求处理到一半，应用自己把 Amoo 拉到前台、自己退到后台，响应写不回去
（logcat：`handle failed: java.net.SocketException: Broken pipe`）。
HTTP 桥已从 app 里删掉。现在有两个入口：`TickReceiver`（PC 的 `am broadcast`，带 shell
专有 flag 所以能过）和 `TickProvider`（khy-os app 的 `contentResolver.call`，authority
`com.khyos.amoomitm.tick`，同步返回、无结果文件、无 job 匹配）。

### 2.3 payload 必须 base64

`adb shell am broadcast` 会把 argv 用空格 join 成一条命令，设备侧 shell 再分词。
任何带空格的 payload 会被截成第一个词。实测发中文前言时只发出「你是」两个字，
Amoo 回「消息似乎只发出来一半」。

现在 PC 端一律 `Buffer.from(s,'utf8').toString('base64')` 走 `b64text`/`b64prompt`，
app 侧 `TickReceiver.decode()` 解开；裸 `text`/`prompt` 只作为无空格 payload 的兜底。

## 3. 文件清单

| 文件 | 说明 |
|---|---|
| `amoobridge/amoo-mitm-vpn/src/com/khyos/amoomitm/ApexHost.java` | 宿主侧：apex Intent、回调 Binder、`tick()` 单次操作 + 三次重试（重试间隔 600ms，2026-11-11 从 1500ms 降下来）、前言、路径脱敏 |
| `amoobridge/amoo-mitm-vpn/src/com/khyos/amoomitm/ApexTarget.java` | 注入侧：被系统加载进 Amoo 进程，在 Amoo UI 线程跑；setText/performClick 作用在真实 View 上；渲染视图树 |
| `amoobridge/amoo-mitm-vpn/src/com/khyos/amoomitm/ChatText.java` | 从 uiautomator 形状 XML 重建聊天区文本；切气泡、剔工具条、按 prompt 切回复 |
| `amoobridge/amoo-mitm-vpn/src/com/khyos/amoomitm/TickReceiver.java` | PC 唯一入口；`goAsync()` 保活；结果写共享存储 + logcat |
| `amoobridge/amoo-mitm-vpn/src/com/khyos/amoomitm/TickProvider.java` | khy-os app 的入口：ContentProvider，call() 分派 amoo_send / amoo_read / amoo_status，同步返回 Bundle(json) |
| `amoobridge/amoo-mitm-vpn/src/com/khyos/amoomitm/MainActivity.java` | 状态页：`apex_available` + 两个手动 tick 按钮 |
| `amoobridge/amoo-mitm-vpn/build.ps1` | 构建（见 §5） |
| `tools/khy-bridge/amoo-apex.js` | PC 端驱动：ask / read / status |

全部只依赖 `android.*` / `org.json` / `java.*`。

## 4. apex 契约要点（照抄社区版，勿改键名）

- 宿主 extras：`targetDexPackage=""`（让 capture manager 的 dex 查找立即返回，不覆盖我们的 dexPath）、`targetDexClass=com.khyos.amoomitm.ApexTarget`、`targetDexMethod=handleApexRequest`、`dexPath=本 APK sourceDir`、`dexLibrarySearchPath=/system/lib64`、`targetDexBinder=回调 Binder`、`targetFindPackage=com.stepos.ailauncher`、`stepxOp/stepxText`
- 目标方法：`public static void handleApexRequest(View rootView, Intent intent)`
- 回调：`data.writeInterfaceToken("com.khyos.amoomitm.IApexCallback") + data.writeString(json) + callback.transact(1, data, reply, 0)`
- 熄屏：调用前短暂 `SCREEN_DIM_WAKE_LOCK | ACQUIRE_CAUSES_WAKEUP`（8s 自释放）
- Tier 1B 兜底（`com.stepos.ability` + `com.mdisdk.capability.thirdpart.RequestMain`）：社区实测 system_server 无法为非系统调用方 unmarshal RequestInfo，多数构建只会超时。未实现，也不依赖。

## 5. 构建与安装

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\Portable\1-code\amoobridge\amoo-mitm-vpn\build.ps1
adb -s <serial> install -r D:\Portable\1-code\amoobridge\amoo-mitm-vpn\amoo-mitm-vpn.apk
adb -s <serial> shell appops set com.khyos.amoomitm MANAGE_EXTERNAL_STORAGE allow
```

`build.ps1` 有三处注释解释它为什么长这样，都是踩过的坑：

1. **纯 ASCII**。PowerShell 5.1 读无 BOM 的 `.ps1` 用系统 ANSI 代码页（本机 cp936），
   UTF-8 中文注释会被按 GBK 解析，**注释后面的行会静默不执行**——表现为
   `aapt2 link exit=0` 但没产出 APK。改完后整个文件不含中文。
2. **全绝对路径 + 显式设 `[Environment]::CurrentDirectory`**。
   `Set-Location` 只改 PowerShell 的位置，不改 .NET 进程目录，
   `[ZipFile]::OpenRead("build\x.apk")` 会解析到调用方的 cwd 上去。
3. **`$ErrorActionPreference='Continue'` + 每步查 `$LASTEXITCODE`**。
   'Stop' 下 javac 写到 stderr 的弃用提示会被 PowerShell 当成致命错误。
   另外 javac 的报错是中文（`错误:`），错误匹配要同时认 `error:` 和 `错误:`。

`MANAGE_EXTERNAL_STORAGE` 是给结果文件用的；重装/更新后会掉，
掉了只是 PC 读不到结果文件，此时可退回 logcat（`adb logcat -s AmooApex`）看
`tick-result {...}` 一行。应用无需手动启动，广播会拉起进程。

## 6. 验收结果（2026-11-10，PZ261A / Android 16）

| 状态 | 提问 | Amoo 回复 |
|---|---|---|
| Amoo 前台 | 请用一句话介绍你自己，不超过30个字 | 我是 Amoo，STEPX Neo 的内置智能助手，随时帮你办事。 |
| Amoo 后台（Home，launcher3 持焦点） | 后台真实测试，请回复：通过 | 通过 |
| 熄屏 + 通知栏卡住 | 锁屏状态下请回复：正常 | 正常 |
| 熄屏（最终验收，精简版 app） | 最终验收：请回复 OK | OK |

`amoo_status` → `{"ok":true,"apex_available":true,"last_error":"","amoo_installed":true}`

**khy-os App 内（2026-11-11 复测）**：卡片走完「已发给 amoo → amoo 已回复」全过程并显示
回复原文，`amoo_send` 返回 `sent:true, hasInput:true, hasSend:true`，轮询第 1 次即拿到回复、
第 2 次确认稳定。

**一次典型时序（2026-11-12）**：14:15:57 发送 → 14:16:17 / 14:16:29 / 14:16:42 三次 12s
后台超时 → 14:16:42 拉一次前台 → 14:16:43 apex 回调 21ms → 44s 后回复落进气泡。
已交付 canary：Khy-1.1.17+2-202611121147-YGXRT6NY。

## 7. 回复解析的几个细节

- **剔工具条**：Amoo 每条消息下面都挂一条 复制/赞/踩/换一个 工具条
  （容器 id `action_layout`），不剔的话「换一个」会被当成回复的一部分。
- **切气泡**：相邻两个节点纵向间距 > 48px 算新气泡（同一泡内换行不分）。
- **按 prompt 切**：`replyAfter(chat, prompt)` 取 prompt 最后一次出现之后的全部内容。
  比「取最后一个气泡」可靠——Amoo 长回复是流式写进同一个泡的。
  找不到 prompt 时退回最后一个气泡。
- **防误捕**：launcher 和聊天界面是同一个包名（`com.stepos.ailauncher`），
  光靠包名判断不够。`tick()` 要求 XML 里必须出现 `chat_list` 或 `et_input_bar`，
  否则重试。曾经在 Amoo 被 StepOS 杀掉后读到过 launcher 桌面的
  「Amoo，你的全能伙伴」。

## 8. 已知边界

- **Amoo 被杀会丢会话**：退后台被 StepOS 杀掉后聊天历史清空。不影响正确性
  （prompt 自带前言，按 prompt 之后切回复），但上下文不连续。
- **PC 路径会真实亮屏并把 Amoo 拉到前台**（每个 tick 一次）——它确实"借"了手机的屏幕。
  khy-os app 内那条不每次拉：先后台，只有 Amoo 的聊天页被清出返回栈时才拉一次。
- `am start` 之后 StepOS 有时把焦点留在通知栏
  （`mCurrentFocus=NotificationShade`），`amoo-apex.js` 每次 tick 前都
  `cmd statusbar collapse` 兜一下。
- Amoo 界面改版（资源 ID 变化）时需同步 `ChatText` 顶部的常量。
- 无线调试端口每次开会变，脚本靠 mDNS 自动发现。

## 9. 11-09 那版（已作废，留档）

`khy-os/.../bridge/AmooApexBridge.java` + `apextarget/AmooApexTarget.java` +
`Tools.java` 的 4 处加法接线：javac 门禁能过，`apex_available=true`，
但 invoke 被 hidden API 拒（§2.1）。**不要**往 khy-os app 里加「自己 invoke
`apexRequest`」的代码（targetSdk 33，invoke 被 hidden API 拒）；但由 khy-os app 发起、
经 `com.khyos.amoomitm` 代为 invoke 的**客户端**代码已经加了，就是 `AmooApexLink.kt`
（ContentProvider，不经 apexRequest）。`AmooApexBridge.java` / `AmooApexTarget.java`
与 Tools.java 的 4 处接线仍是死代码，保留仅为留档；
门禁脚本 `tools/khy-bridge/gate-javac.ps1` 仍可复跑。

> **2026-11-12 更新（已删除）**：上述两份文件（`bridge/AmooApexBridge.java`、
> `apextarget/AmooApexTarget.java`）、`Tools.java` / `LoopModes.java` 的
> `amoo_apex_*` 接线、`gate-javac.ps1` 的对应编译项、`_apexbuild` 下的产物 class
> 均已删除——targetSdk 33 下 hidden API 必拒（`Class.forName`+`getMethod` 能过、
> `invoke` 被拒，`apex_available=true` 是假象），apex 反代 Amoo 的能力由
> `AmooApexLink`（经 `com.khyos.amoomitm` 代为 invoke）承担，PC 侧
> `tools/khy-bridge/amoo-apex.js` 不受影响。原文存档于
> `tools/khy-bridge/_retired-apex/snapshot.md`。
