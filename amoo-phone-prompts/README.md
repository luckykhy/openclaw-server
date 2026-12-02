# Amoo 提示词

Amoo 的提示词有**两套**，内容不同、用途不同，都在这里。

## 1. 部署版（手机上实际注入的）

`amoo_pending.json.txt` — 32,544 字节 / 15,200 字符 / 22 个轮次

来源：`/sdcard/bridge-amoobridge/amoo_pending.json.txt`（StepX 手机）

这是 khy-os 每次通过 `amoo_ask` 向 Amoo 提问时**真实注入**的提示词包，
按时间戳分段（`===== <epoch_ms> =====`）。它比仓库模板多出几个段落：

| 段落 | 作用 |
|---|---|
| 【khy-os 是什么】 | 说明 khy-os 是跑在这台手机上的执行器 |
| 【可用的工具】 | 文件 / 执行 / 应用与系统 / 屏幕与手势 / 循环控制 / 反代与记忆 / 探活 七类工具清单 |
| 【分工：你出指令，khy-os 执行】 | Amoo 自己不能点按，必须把界面操作写成命令交给 khy-os |
| 【怎么下达命令】 | 单独占一行、恰好一个 JSON 对象、**不要用 ``` 代码块包裹**（这设备上围栏会被渲染器吃掉） |
| 【你不需要连那个桥——这条最容易被搞错】 | 边界澄清 |
| 【此刻能用什么】 | 当期实际可用的工具子集 |
| 【边界，先说清楚免得白跑】 | Amoo 的执行环境在云端，手机存储对它不存在 |

关键的一句（解释了这整条链路为什么是「Amoo 出指令、khy-os 执行」）：

> 你自己不能在 App 界面里点按、不能滑动、不能逐级进入深层目录、也不能点开一个文件开始读。
> 这些你一律回答做不到——但「做不到」只限于你自己，不限于这件事。

## 2. 仓库模板

`amooPrompts.repo-template.md` — 14,056 字节 / 7,648 字符
`amooPrompts.repo-template.html` — 24,182 字节（孪生）

来源：`runtime/node/backend/src/services/domain/network/amoo/prompts/amooPrompts.md`

这是人/智能体填写任务用的**交接模板**，段落是：【填写任务】、【khy-os 交接记忆地址】、
【地址】、【一整行，恰好是一个 JSON 对象…】、【单独占行】、【实际结果】。
用 `khy amoo prompts` 可打出路径。

生成链路：`runtime/node/backend/src/cli/handlers/amoo.js` → `amooDispatchRunner.js`。

## 3. 服务器侧的系统提示词

Amoo 云端 agent 的系统提示词**不在手机上，在服务器上**，已随主目录下载：

- `../openclaw-state/workspace/AGENTS.md` — 「STEPX Neo Assistant Guidelines」，56,035 字节 / 25,309 字符
- `../openclaw-state/workspace/AGENTS.taskv2.md` — Task V2 版本
- `../openclaw-state/workspace/{SOUL,IDENTITY,TOOLS,USER,HEARTBEAT}.md`
- `../openclaw-state/workspace-task/AGENTS.md` + 同名五个文件 + `BOOTSTRAP.md`
- `../openclaw-app/docs/concepts/system-prompt.md` — OpenClaw 系统提示词机制文档
- `../openclaw-app/docs/reference/AGENTS.default.md` — 默认 AGENTS 模板

## 其它文件

| 文件 | 说明 |
|---|---|
| `amoo_memory.json` | khy-os ↔ Amoo 共享记忆（2 条：`已废弃`、`本机 adb 序列以 adb mdns services 为准`） |
| `status.json` | 手机桥状态（running / ui / tools 列表） |
| `result_khy*.json` | 4 个历史命令回执 |
| `shot_1793173527107.png` | Amoo 聊天界面截图（289KB） |
| `tunnel-20261026-2114.tar.gz` | 旧 localhost.run 隧道备份 |
