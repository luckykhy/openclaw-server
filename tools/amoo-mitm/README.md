# amoo-mitm — 无 root 抓取 Amoo Bearer token 的完整方案

> 2026-11-09。依据：Amoo APK 的 `network_security_config.xml`
> **信任用户 CA、无证书 pinning、允许明文流量**（反编译实锤，见 findings/09）。
> 因此无需 root/Frida：DNS 劫持 + TLS 中间人即可拿到 `Authorization: Bearer`。

## 架构

```
Amoo app
  │ ① DNS 查询 *.stepos.com / *.stepaos.com / *.zyql.com
  ▼
[AmooMITM VPN app]  ← 只加三条路由：系统 DNS /32 + 10.24.0.2 /32，其余流量不受影响
  │ ② 劫持应答 → 10.24.0.2；TCP 443 到 10.24.0.2 的连接 → 127.0.0.1:8443
  ▼
adb reverse tcp:8443（USB/无线调试均可，无需同一 Wi-Fi）
  │ ③ TLS 终止（预签域名证书）→ 记录 Authorization → 转发真实上游
  ▼
[PC amoo-mitm.js]  node 服务，8443 数据面 + 8444 控制面（GET /tokens）
  │ ④
  ▼
otter-gateway.stepos.com 等真实服务（对 app 完全透明）
```

## 组件

| 文件 | 说明 |
|---|---|
| `amoo-mitm-vpn/`（`D:\Portable\1-code\amoobridge\amoo-mitm-vpn`） | Android VPN app 源码，`bash build.sh` 产出 `amoo-mitm-vpn.apk` |
| `gen-certs.js` | node-forge 生成 CA + 8 个域名的叶子证书 → `certs/` |
| `amoo-mitm.js` | PC 侧 TLS 中间人（node，无第三方依赖运行） |
| `certs/ca.crt` | **要装到手机的 CA 证书**（PEM） |
| `certs/tokens.log` / `tokens.json` | 抓到的 token 实时落盘 |

## 部署步骤（用户侧操作约 5 分钟）

```bash
# 0. PC 侧（已完成则跳过）
node tools/amoo-mitm/amoo-mitm.js --verbose     # 8443 + 8444 控制面

# 1. 手机连 adb（无线调试：开发者选项里配对，或 USB）
adb connect <ip>:<port>          # 或插 USB
adb devices                      # 看到设备即可

# 2. 推送并安装 CA 证书（必须用户在 UI 操作）
adb push tools/amoo-mitm/certs/ca.crt /sdcard/ca.crt
#    手机：设置 → 安全 → 加密与凭据 → 安装证书 → CA 证书 → 选 ca.crt
#    （锁屏密码验证；Android 会警告"可能被监控"，确认即可）

# 3. 反代隧道：让手机的 127.0.0.1:8443 直达 PC
adb reverse tcp:8443 tcp:8443

# 4. 装 VPN app 并启动
adb install D:\Portable\1-code\amoobridge\amoo-mitm-vpn\amoo-mitm-vpn.apk
#    打开 AmooMITM → "启动 DNS 劫持" → 系统 VPN 授权弹窗点确定

# 5. 触发流量：打开 Amoo，随便发一条消息
```

## 查看结果

```bash
curl http://127.0.0.1:8444/tokens      # 所有抓到的 Bearer（JSON）
type tools\amoo-mitm\certs\tokens.log  # 追加式日志
```

PC 控制台每抓到新 token 会打印 `[TOKEN] <host> -> eyJ...`。

## 拿到 token 之后

1. **直接用**：ZCode/curl 带 `Authorization: Bearer <token>` 调
   `https://otter-gateway.stepos.com/clawphone-agentproxy/...`（findings/08 端点表）
2. **token 会过期**：app 的 refresh 由 app 自己做；保持反代在线，
   每次 Amoo 发请求都会刷新 `tokens.json`，取 `lastSeen` 最新的即可
3. **用完关闭 VPN**：AmooMITM app 里点"停止"，流量恢复直连

## 风险与边界（如实说明）

- **TLS 指纹变化**：中间人握手由 node 完成，JA3 与 OkHttp 不同。
  若 stepos 服务端校验客户端指纹会 403/401——国内厂商极少做，先试。
- **账号风控**：token 在 PC 环境使用可能触发平台异地/异常调用提醒。
  这是自己的账号，自用研究可接受；发现异常立即停用并轮换。
- **明文流量**：该 app 允许 cleartext，但线上端点全是 https，此特性用不上。
- **只劫持三个域名后缀 + DNS**，微信/系统更新等其他流量走原路径，
  不会把手机整体网络拖垮（真出问题：关 VPN 即恢复）。

## 故障排查

| 症状 | 原因 | 处理 |
|---|---|---|
| Amoo 转圈/请求失败 | 反代没跑或 adb reverse 断了 | 检查 8443/8444 监听；重跑 `adb reverse` |
| TLS 握手失败 | CA 没装好 | 重装 ca.crt（用户 CA，非 Wi-Fi 证书） |
| 抓不到 token | Amoo 没发新请求 | 在 Amoo 里发条消息；或杀掉 Amoo 重开 |
| app 提示网络异常 | 域名不在证书清单 | 看 PC 日志里 `tlsClientError` 的 SNI，跑 `gen-certs.js` 补签 |
| 手机完全没网 | DNS 透传失败 | 关 VPN 恢复；检查系统 DNS 获取（需 ACCESS_NETWORK_STATE） |
