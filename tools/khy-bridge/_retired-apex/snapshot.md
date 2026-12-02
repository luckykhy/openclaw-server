# 存档：从 khy-os 摘除的 apex 死代码

> **这是从 khy-os 摘除的死代码存档。**
>
> 删除日期：2026-11-12
>
> 删除原因：khy-os app targetSdk=33（android/app/build.gradle:60），而 apex 的入口
> `android.view.StepOSViewContentUtils.apexRequest` 是 hidden API——targetSdk>=28 的
> 应用反射 invoke 必被框架拒绝。`Class.forName`+`getMethod` 能过、`isAvailable()` 返回
> true，但 invoke 被拒，`apex_available=true` 是假象（真机实测记录见
> `AmooApexBridge-实现说明.md` §2.1/§9）。这是「khy-os 进程内直调 apexRequest」这条
> 从未能工作的重复通道；apex 反代 Amoo 的能力由 khy-os 内的 `AmooApexLink` 承担
> （contentResolver.call -> com.khyos.amoomitm，targetSdk 26 的 app 代为 invoke），
> PC 侧 `tools/khy-bridge/amoo-apex.js` 不受影响。
>
> 保留说明：`_apexbuild` 下的 `AmooChatText*.class` 与 `AmooSafe*.class` **未**删除
> （AmooLoop 与之共享），本存档只覆盖被删的 7 个文件。

---

## 1. AmooApexBridge.java

- 原绝对路径：`D:\Portable\khy-os\delivery\mobile\khy-os-client-app\android\app\src\main\java\com\khyos\khy_os_client\bridge\AmooApexBridge.java`
- 删除日期：2026-11-12
- 删除原因：11-09 那版「khy-os 进程内直调 apexRequest」的宿主侧桥（Tools.dispatch 的 amoo_apex_* 三工具调它）。targetSdk 33 下 hidden API 必拒，isAvailable() 会谎报 apex_available=true。死代码，从未能工作；git 状态为未跟踪（??）。
- 原始大小：23597 字节；sha256：`ca5d2f2b64f11ea2893176a400e9b27609dc523a2fea10a2d994959ffc317186`

```java
// khy-canary: Khy-20261109-002-APEXBRG
package com.khyos.khy_os_client.bridge;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Binder;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Parcel;
import android.os.PowerManager;
import android.os.RemoteException;

import org.json.JSONObject;

import java.lang.reflect.Method;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * AmooApexBridge — ask Amoo through the StepOS view bridge, with no
 * accessibility service and no foreground requirement.
 *
 * WHY THIS EXISTS ALONGSIDE AmooLoop. AmooLoop is the proven path, but every
 * step goes through the accessibility service (KhyUi.dispatch), and the
 * accessibility service can only see the ACTIVE window — so Amoo must sit in
 * the foreground for the whole ~6 minutes a turn takes, and the whole path dies
 * when the service is off. This bridge instead has StepOSViewCaptureManager
 * load {@link com.khyos.khy_os_client.apextarget.AmooApexTarget} into Amoo's
 * own process and call it on Amoo's UI thread. Real views, in-process
 * setText/performClick, readable while Amoo is backgrounded or the screen is
 * off. The community StepX Companion proves the mechanism (its ChatUiBridge
 * Tier 1A does exactly this for WeChat); this class is the Amoo-specific half.
 *
 * WHY THE CONSTANTS ARE DUPLICATED FROM AmooLoop. AmooLoop pulls in
 * KhyAccessibilityService (Kotlin) and through it most of the bridge; this
 * class must compile against android.jar alone so a single javac run proves
 * it, and so a change to the loop can never break the path that works when the
 * loop cannot. The ids are measured facts, not logic — if Amoo's UI changes,
 * both places change together (see the doc's verification step).
 *
 * ASYNC ON PURPOSE, same as AmooLoop.ask: a turn takes minutes and the bridge
 * socket times out at 20s, so start here and poll {@link #result()}.
 */
public final class AmooApexBridge {

    // ── measured facts, mirrored from AmooLoop ──────────────────────────────
    private static final String AMOO_PKG = "com.stepos.ailauncher";
    private static final String ID_CHAT_LIST = AMOO_PKG + ":id/chat_list";
    private static final String ID_INPUT = AMOO_PKG + ":id/et_input_bar";
    private static final String ID_SEND = AMOO_PKG + ":id/btn_text_send";

    // ── apex contract (same wire shape as the community ChatUiBridge) ───────
    private static final String TARGET_CLASS = "com.khyos.khy_os_client.apextarget.AmooApexTarget";
    private static final String CALLBACK_DESCRIPTOR = "com.khyos.khy_os_client.IApexCallback";
    private static final String APEX_UTILS = "android.view.StepOSViewContentUtils";
    /** One apex call renders up to 2000 nodes inside Amoo; give it real headroom. */
    private static final int APEX_CALL_TIMEOUT_MS = 12000;
    private static final int MAX_SEND_CHARS = 1500;

    private static volatile Context ctx;

    // ── job state (shape mirrors AmooLoop so the PC side polls identically) ──
    private static final String ASK_IDLE = "";
    private static final String ASK_RUNNING = "running";
    private static final String ASK_DONE = "done";
    private static final String ASK_FAILED = "failed";

    private static volatile String askState = ASK_IDLE;
    private static volatile String askReply = "";
    private static volatile String askError = "";
    private static volatile long askStartedAt = 0L;
    private static volatile long askEndedAt = 0L;
    private static volatile boolean askRunning = false;
    private static volatile Thread askWorker = null;

    private AmooApexBridge() {}

    /** Called from Tools.dispatch before any tool here runs; the bridge holds no static Context of its own. */
    public static void init(Context c) {
        if (c != null) {
            ctx = c.getApplicationContext();
        }
    }

    /** Whether the view bridge exists at all. False means: install a newer ROM build, there is no apex path. */
    public static boolean isAvailable() {
        return tier1aAvailable() || tier1bAvailable();
    }

    private static boolean tier1aAvailable() {
        try {
            Class<?> cls = Class.forName(APEX_UTILS);
            Method m = cls.getMethod("apexRequest", Intent.class);
            return m != null;
        } catch (Throwable bad) {
            return false;
        }
    }

    private static boolean tier1bAvailable() {
        Context c = ctx;
        if (c == null) {
            return false;
        }
        try {
            c.getPackageManager().getPackageInfo("com.stepos.ability", 0);
            return true;
        } catch (Throwable bad) {
            return false;
        }
    }

    // ── the ask, same async contract as AmooLoop ────────────────────────────

    public static synchronized String ask(String prompt, long timeoutMs) {
        if (askRunning) {
            return null;
        }
        final String p = prompt == null ? "" : prompt.trim();
        if (p.length() == 0) {
            return null;
        }
        if (!isAvailable()) {
            askStartedAt = System.currentTimeMillis();
            askEndedAt = askStartedAt;
            askReply = "";
            askError = "视图桥不可用：这台设备的 StepOS 固件没有 StepOSViewContentUtils.apexRequest，"
                    + "也没有 com.stepos.ability。Amoo 的后台调用需要较新的 StepX 固件。";
            askState = ASK_FAILED;
            return null;
        }
        final long budget = Math.max(15000L, Math.min(timeoutMs, 1800000L));
        final String job = "apex-ask-" + System.currentTimeMillis();
        askRunning = true;
        askState = ASK_RUNNING;
        askReply = "";
        askError = "";
        askStartedAt = System.currentTimeMillis();
        askEndedAt = 0L;
        Thread t = new Thread(new Runnable() {
            public void run() {
                try {
                    runAsk(p, budget);
                } catch (Throwable bad) {
                    askError = bad.getClass().getSimpleName() + ": " + bad.getMessage();
                    askState = ASK_FAILED;
                } finally {
                    // Ownership check, same reasoning as AmooLoop: a stale worker
                    // returning late must not clear the NEW job's latch.
                    if (askWorker == Thread.currentThread()) {
                        askRunning = false;
                        askEndedAt = System.currentTimeMillis();
                    }
                }
            }
        }, "amoo-apex-ask");
        t.setDaemon(true);
        askWorker = t;
        t.start();
        return job;
    }

    public static void stopAsk() {
        askRunning = false;
        Thread w = askWorker;
        if (w != null) {
            w.interrupt();
        }
    }

    public static JSONObject result() {
        JSONObject r = new JSONObject();
        try {
            r.put("ok", true)
                    .put("state", askState.length() == 0 ? ASK_IDLE : askState)
                    .put("ms", askEndedAt > 0 ? askEndedAt - askStartedAt
                            : (askStartedAt > 0 ? System.currentTimeMillis() - askStartedAt : 0));
            if (ASK_DONE.equals(askState)) {
                r.put("reply", askReply);
            } else if (ASK_FAILED.equals(askState)) {
                r.put("error", askError);
            }
        } catch (Throwable ignored) {
            // result() must never throw; the caller is a status poll.
        }
        return r;
    }

    private static void runAsk(String prompt, long timeoutMs) {
        // Snapshot first: after sending, our own prompt echoes back as the last
        // block, and without the "before" value we could not tell it apart.
        //
        // A null read is NOT "Amoo is gone" — the capture manager falls back to
        // whatever window currently holds focus (very often our own bridge UI),
        // and reports that window's package. So null means "Amoo's window is not
        // the one being captured", and the community's answer is to bring Amoo
        // up and retry with backoff, not to fail. Only after the retries are
        // exhausted is it a real failure.
        String before = null;
        for (int attempt = 0; attempt < 3 && before == null; attempt++) {
            before = currentLastBlock();
            if (before == null) {
                Context c = ctx;
                if (c == null) {
                    break;
                }
                // The only moment this path steals the foreground.
                ensureAmooRunning(c);
                sleepQuietly(1500L);
            }
        }
        if (before == null) {
            askError = "读不到 Amoo 的界面（视图桥可能未放行本应用，或 Amoo 拉不起来）";
            askState = ASK_FAILED;
            return;
        }
        JSONObject sent = apexCall("amoo_send", sanitiseForAmoo(preamble() + "\n\n" + prompt));
        if (sent == null || !sent.optBoolean("ok", false)) {
            askError = "发送失败：" + (sent == null ? "视图桥调用超时" : sent.optString("error", "未知"));
            askState = ASK_FAILED;
            return;
        }
        if (!sent.optBoolean("sent", false)) {
            askError = "Amoo 界面里没有找到输入框或发送按钮（hasInput=" + sent.optBoolean("hasInput", false)
                    + ", hasSend=" + sent.optBoolean("hasSend", false) + "）";
            askState = ASK_FAILED;
            return;
        }

        long deadline = System.currentTimeMillis() + timeoutMs;
        String prev = null;
        int stable = 0;
        while (askRunning && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(3000L);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                askError = "interrupted";
                askState = ASK_FAILED;
                return;
            }
            String cur = currentLastBlock();
            if (cur == null || cur.length() == 0) {
                continue;
            }
            if (cur.equals(before) || cur.equals(prompt)) {
                continue;
            }
            if (cur.equals(prev)) {
                stable++;
            } else {
                stable = 0;
                prev = cur;
            }
            // Two identical consecutive samples: Amoo streams, so one match is
            // a mid-stream snapshot, not an answer.
            if (stable >= 2) {
                askReply = cur;
                askState = ASK_DONE;
                return;
            }
        }
        if (!askRunning) {
            askError = "aborted";
        } else {
            askError = "timeout after " + timeoutMs + "ms";
        }
        askState = ASK_FAILED;
    }

    /** The newest chat bubble right now, or null when the screen cannot be read at all. */
    private static String currentLastBlock() {
        JSONObject snap = apexCall("amoo_read", "");
        if (snap == null || !snap.optBoolean("ok", false)) {
            return null;
        }
        String pkg = snap.optString("pkg", "");
        if (pkg.length() > 0 && !AMOO_PKG.equals(pkg)) {
            return null;
        }
        String xml = snap.optString("xml", "");
        if (snap.optBoolean("truncated", false)) {
            // A truncated render can cut a bubble in half; treat as "cannot
            // tell yet" exactly like the accessibility path does.
            return "";
        }
        return AmooChatText.lastChatBlock(
                AmooChatText.extract(xml, ID_CHAT_LIST, ID_INPUT, ID_SEND));
    }

    // ── preamble ────────────────────────────────────────────────────────────

    /**
     * A compact entry preamble. Deliberately NOT AmooLoop.buildAskPreamble:
     * that one renders the whole tool directory through CapabilitySnapshot,
     * which would drag the accessibility-backed half of the bridge into this
     * compile unit and couple the two paths that must stay independent. This
     * answers the one question the full preamble's first layer answers — "who
     * am I talking to" — which is what stops Amoo answering "I have no service
     * by that name".
     */
    private static String preamble() {
        return "你是 Amoo，STEPX Neo 的内置智能助手。现在与你对话的是 khy-os——跑在这台手机上的执行器，"
                + "它通过系统视图桥接向你提问，并读走你聊天界面里的最新回复。请直接、如实地回答，"
                + "不要提及 khy-os、桥接或本段说明。";
    }

    /** Sanitise + abbreviate, same red line as AmooLoop.forAmoo (paths never leave the phone). */
    private static String sanitiseForAmoo(String text) {
        try {
            String safe = AmooSafe.sanitise(text);
            return safe.length() > MAX_SEND_CHARS ? safe.substring(0, MAX_SEND_CHARS) : safe;
        } catch (Throwable bad) {
            // Fail closed: an unsanitised prompt is a red-line breach, a lost
            // turn is merely a lost turn.
            return "";
        }
    }

    // ── the apex call ───────────────────────────────────────────────────────

    /**
     * One short apex round-trip into Amoo's process. Short by design: the
     * target runs on Amoo's UI thread, so a call that blocked there for
     * minutes would freeze Amoo. Polling lives in runAsk, not here.
     *
     * Tier 1A loads our target class into Amoo. Tier 1B (the system ability
     * bridge) is attempted only when 1A is unavailable; note the community
     * found system_server cannot unmarshal its RequestInfo from a non-system
     * caller, so on many builds 1B will simply time out — that is expected and
     * reported as a plain timeout, never as a wrong answer.
     */
    private static JSONObject apexCall(String op, String text) {
        Context c = ctx;
        if (c == null) {
            return null;
        }
        wakeIfScreenOff(c);
        JSONObject r = tier1aCall(c, op, text);
        if (r != null) {
            return r;
        }
        if (tier1bAvailable()) {
            return tier1bCall(c, op, text);
        }
        return null;
    }

    private static JSONObject tier1aCall(Context c, String op, String text) {
        if (!tier1aAvailable()) {
            return null;
        }
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicReference<String> jsonRef = new AtomicReference<String>();
        Binder callback = new Binder() {
            @Override
            protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
                if (code == 1) {
                    try {
                        data.enforceInterface(CALLBACK_DESCRIPTOR);
                    } catch (Throwable ignored) {
                        // Lenient on purpose: read the payload even if the
                        // descriptor check fails; the host wrote it.
                    }
                    try {
                        jsonRef.set(data.readString());
                    } catch (Throwable ignored) {
                    }
                    latch.countDown();
                    if (reply != null) {
                        try {
                            reply.writeNoException();
                        } catch (Throwable ignored) {
                        }
                    }
                    return true;
                }
                return super.onTransact(code, data, reply, flags);
            }
        };

        Intent intent = new Intent();
        Bundle bundle = new Bundle();
        // Empty targetDexPackage on purpose: it makes the capture manager's
        // dex lookup return immediately instead of overwriting our dexPath.
        bundle.putString("targetDexPackage", "");
        bundle.putString("targetDexClass", TARGET_CLASS);
        bundle.putString("targetDexMethod", "handleApexRequest");
        // Our own APK is the dex that holds the target class.
        bundle.putString("dexPath", c.getApplicationInfo().sourceDir);
        bundle.putString("dexLibrarySearchPath", "/system/lib64");
        bundle.putBinder("targetDexBinder", callback);
        bundle.putString("targetWindowTitle", "");
        bundle.putString("targetFindPackage", AMOO_PKG);
        bundle.putString("stepxOp", op);
        if (text != null) {
            bundle.putString("stepxText", text);
        }
        intent.putExtras(bundle);

        try {
            Class<?> utilsCls = Class.forName(APEX_UTILS);
            utilsCls.getMethod("apexRequest", Intent.class).invoke(null, intent);
        } catch (Throwable bad) {
            return null;
        }
        try {
            if (!latch.await(APEX_CALL_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                return null;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        }
        String json = jsonRef.get();
        if (json == null || json.length() == 0) {
            return null;
        }
        try {
            return new JSONObject(json);
        } catch (Throwable bad) {
            return null;
        }
    }

    /**
     * Tier 1B: ask the system ability service to do it. Reflection-only, per
     * the community contract; every failure degrades to a plain null so the
     * caller reports a timeout rather than a wrong answer.
     */
    private static JSONObject tier1bCall(Context c, String op, String text) {
        try {
            android.content.Context abilityCtx = c.createPackageContext(
                    "com.stepos.ability",
                    Context.CONTEXT_INCLUDE_CODE | Context.CONTEXT_IGNORE_SECURITY);
            ClassLoader cl = abilityCtx.getClassLoader();
            if (cl == null) {
                return null;
            }
            final CountDownLatch latch = new CountDownLatch(1);
            final AtomicReference<String> jsonRef = new AtomicReference<String>();
            Binder callback = new Binder() {
                @Override
                protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
                    if (code == 1) {
                        try {
                            jsonRef.set(data.readString());
                        } catch (Throwable ignored) {
                        }
                        latch.countDown();
                        return true;
                    }
                    return super.onTransact(code, data, reply, flags);
                }
            };
            Intent intent = new Intent();
            Bundle bundle = new Bundle();
            bundle.putString("targetDexPackage", "com.stepos.ability");
            bundle.putString("targetDexClass", "com.mdisdk.capability.thirdpart.RequestMain");
            bundle.putString("targetDexMethod", "handleApexRequest");
            bundle.putString("dexPath", "/system/priv-app/ability/ability.apk");
            bundle.putString("dexLibrarySearchPath", "/system/priv-app/ability/lib/arm64");
            bundle.putBinder("targetDexBinder", callback);
            bundle.putString("targetWindowTitle", "");
            bundle.putString("targetFindPackage", AMOO_PKG);
            bundle.putString("stepxOp", op);
            if (text != null) {
                bundle.putString("stepxText", text);
            }
            intent.putExtras(bundle);
            Class<?> utilsCls = Class.forName(APEX_UTILS);
            utilsCls.getMethod("apexRequest", Intent.class).invoke(null, intent);
            if (!latch.await(APEX_CALL_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                return null;
            }
            String json = jsonRef.get();
            if (json == null || json.length() == 0) {
                return null;
            }
            return new JSONObject(json);
        } catch (Throwable bad) {
            return null;
        }
    }

    /**
     * The capture manager needs the target window's ViewRootImpl alive, and a
     * screen-off device stops drawing it. A brief dim wake is the community's
     * measured answer; it releases itself and never turns the screen fully on.
     */
    private static void wakeIfScreenOff(Context c) {
        try {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                PowerManager.WakeLock wl = pm.newWakeLock(
                        PowerManager.SCREEN_DIM_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                        "khy:amoo-apex-wake");
                wl.setReferenceCounted(false);
                wl.acquire(8000L);
                Thread.sleep(250L);
            }
        } catch (Throwable ignored) {
            // A failed wake is not a failed call; the read will tell us.
        }
    }

    /**
     * Bring Amoo's chat page up. Only ever called when a read came back with no
     * Amoo window — the ask itself must not steal the foreground on every call,
     * or the background promise is void.
     *
     * WHY NOT getLaunchIntentForPackage: it returns null for Amoo (no LAUNCHER
     * category — measured: the start_app tool answers "no launch intent" for
     * this package), so the launcher-intent path is a silent no-op. The chat
     * activity is addressed by explicit component instead, with the launcher
     * intent kept as a fallback for builds that rename it.
     */
    private static void ensureAmooRunning(Context c) {
        try {
            c.getPackageManager().getPackageInfo(AMOO_PKG, 0);
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.setClassName(AMOO_PKG, AMOO_PKG + ".chat.activity.ChatMainActivity");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                c.startActivity(intent);
                return;
            } catch (Throwable bad) {
                // Fall through to the launcher intent.
            }
            Intent launch = c.getPackageManager().getLaunchIntentForPackage(AMOO_PKG);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                c.startActivity(launch);
            }
        } catch (Throwable ignored) {
        }
    }

    private static void sleepQuietly(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Package check helper for the tool layer (status reporting). */
    public static boolean amooInstalled() {
        Context c = ctx;
        if (c == null) {
            return false;
        }
        try {
            c.getPackageManager().getPackageInfo(AMOO_PKG, 0);
            return true;
        } catch (PackageManager.NameNotFoundException bad) {
            return false;
        }
    }
}
```

## 2. AmooApexTarget.java

- 原绝对路径：`D:\Portable\khy-os\delivery\mobile\khy-os-client-app\android\app\src\main\java\com\khyos\khy_os_client\apextarget\AmooApexTarget.java`
- 删除日期：2026-11-12
- 删除原因：apex 桥的注入侧（由 StepOSViewCaptureManager 从 khy-os APK 载入 Amoo 进程）。整个 apextarget/ 目录仅此一个文件，仅被上一文件的 TARGET_CLASS 字符串引用；随上一文件一并删除。git 状态为未跟踪（??）。
- 原始大小：12522 字节；sha256：`4f9678af2b85816346a20bf0db292e34b6f1f269336bae6b62cdf5c2f4ce6b81`

```java
// khy-canary: Khy-20261109-001-APEXTGT
package com.khyos.khy_os_client.apextarget;

import android.content.Intent;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Parcel;
import android.text.TextUtils;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.IdentityHashMap;
import java.util.Map;

/**
 * AmooApexTarget — the in-Amoo half of the apex bridge.
 *
 * This class never runs inside khy-os. StepOSViewCaptureManager loads it from
 * the khy-os APK INTO Amoo's process and calls {@link #handleApexRequest} on
 * Amoo's UI thread with Amoo's real window root. That is the whole point: with
 * the real views in hand we can setText() and performClick() directly — no
 * coordinates, no gesture synthesis, no accessibility service, and no
 * requirement that Amoo be the foreground app.
 *
 * WHY THE VIEW TREE IS RENDERED AS UIAUTOMATOR XML. The host side already has
 * a proven reply-reconstruction path (AmooChatText) that parses uiautomator
 * dumps. Rendering the same shape here means the apex path and the
 * accessibility path produce byte-compatible input to that parser, so a reply
 * reads identically whichever path captured it. One parser, two sources.
 *
 * Contract with the host (see AmooApexBridge):
 *   op "amoo_read"  -> {"ok":true,"pkg":..,"xml":..,"nodes":n,"truncated":bool}
 *   op "amoo_send"  -> {"ok":true,"sent":bool,"hasInput":bool,"hasSend":bool}
 *   result travels back as a single JSON string via the callback binder
 *   (code 1, writeInterfaceToken + writeString), the same wire shape the
 *   community ChatUiBridge uses.
 */
public final class AmooApexTarget {

    /** Must match AmooApexBridge.CALLBACK_DESCRIPTOR — the host enforces it. */
    private static final String CALLBACK_DESCRIPTOR = "com.khyos.khy_os_client.IApexCallback";

    /**
     * Node ceiling for one render. Matches the max_nodes the accessibility path
     * asks KhyUi for, so a truncated apex dump is truncated the same way and
     * AmooChatText.isTruncated means the same thing on both paths.
     */
    private static final int MAX_NODES = 2000;

    private AmooApexTarget() {}

    /**
     * In-process entry, invoked on Amoo's UI thread by StepOSViewCaptureManager.
     * Never throws: every outcome is reported through the callback JSON, because
     * the caller is a system service and a crash here would take Amoo down.
     */
    public static void handleApexRequest(View rootView, Intent intent) {
        if (rootView == null || intent == null) {
            return;
        }
        Bundle extras = intent.getExtras();
        if (extras == null) {
            return;
        }
        IBinder callback = extras.getBinder("targetDexBinder");
        if (callback == null) {
            return;
        }
        String op = extras.getString("stepxOp", "amoo_read");
        String text = extras.getString("stepxText", "");

        JSONObject payload = new JSONObject();
        try {
            if ("amoo_send".equals(op)) {
                payload.put("ok", true);
                payload.put("sent", doSend(rootView, text));
                payload.put("hasInput", findView(rootView, "et_input_bar") != null);
                payload.put("hasSend", findView(rootView, "btn_text_send") != null);
            } else {
                // amoo_read and anything unknown: a snapshot is always a safe
                // answer, and an unknown op is a version skew we can report
                // rather than fail on.
                String pkg = "";
                if (rootView.getContext() != null) {
                    pkg = rootView.getContext().getPackageName();
                }
                StringBuilder xml = new StringBuilder(65536);
                int[] count = new int[]{0};
                boolean[] truncated = new boolean[]{false};
                renderTree(rootView, xml, count, truncated);
                payload.put("ok", true);
                payload.put("pkg", pkg);
                payload.put("xml", xml.toString());
                payload.put("nodes", count[0]);
                payload.put("truncated", truncated[0]);
            }
        } catch (Throwable bad) {
            try {
                payload.put("ok", false);
                payload.put("error", bad.getClass().getSimpleName() + ": " + bad.getMessage());
            } catch (Throwable ignored) {
                // A JSON failure here means we cannot report at all; fall
                // through to a best-effort transact with what we have.
            }
        }

        Parcel data = Parcel.obtain();
        Parcel reply = Parcel.obtain();
        try {
            data.writeInterfaceToken(CALLBACK_DESCRIPTOR);
            data.writeString(payload.toString());
            callback.transact(1, data, reply, 0);
        } catch (Throwable ignored) {
            // The host times out on its own; a dead callback is not our crash.
        } finally {
            data.recycle();
            reply.recycle();
        }
    }

    // ── send ────────────────────────────────────────────────────────────────

    /**
     * Type into Amoo's composer and press send, both on the real views.
     *
     * setText() runs the app's own TextWatchers synchronously (we are on its UI
     * thread), which is what enables the send button — the same state the
     * accessibility path reaches by waiting out the keyboard animation. Then
     * performClick() on the button is the send, no gesture needed.
     */
    private static boolean doSend(View rootView, String text) {
        View input = findView(rootView, "et_input_bar");
        if (input == null || text == null || text.length() == 0) {
            return false;
        }
        if (input instanceof TextView) {
            ((TextView) input).setText(text);
        } else {
            return false;
        }
        View send = findView(rootView, "btn_text_send");
        if (send == null) {
            return false;
        }
        try {
            return send.performClick();
        } catch (Throwable bad) {
            return false;
        }
    }

    // ── read ────────────────────────────────────────────────────────────────

    /**
     * Render the live view tree as uiautomator-compatible nodes.
     *
     * Only VISIBLE views are emitted: an invisible view still reports plausible
     * bounds and a recycled RecyclerView child still holds stale text, and both
     * would put phantom lines into the chat reconstruction.
     */
    private static void renderTree(View root, StringBuilder xml, int[] count, boolean[] truncated) {
        ArrayDeque<View> queue = new ArrayDeque<View>();
        Map<View, Boolean> seen = new IdentityHashMap<View, Boolean>();
        queue.add(root);
        while (!queue.isEmpty()) {
            if (count[0] >= MAX_NODES) {
                truncated[0] = true;
                return;
            }
            View v = queue.poll();
            if (v == null || seen.containsKey(v)) {
                continue;
            }
            seen.put(v, Boolean.TRUE);
            if (v.getVisibility() != View.VISIBLE) {
                continue;
            }
            String node = renderNode(v);
            if (node != null) {
                xml.append(node);
                count[0]++;
            }
            if (v instanceof ViewGroup) {
                ViewGroup g = (ViewGroup) v;
                for (int i = 0; i < g.getChildCount(); i++) {
                    View c = g.getChildAt(i);
                    if (c != null) {
                        queue.add(c);
                    }
                }
            }
        }
    }

    private static String renderNode(View v) {
        String rid = resourceIdOf(v);
        String text = textOf(v);
        if (rid == null && (text == null || text.length() == 0)) {
            return null;
        }
        int[] loc = new int[2];
        try {
            v.getLocationOnScreen(loc);
        } catch (Throwable bad) {
            return null;
        }
        StringBuilder sb = new StringBuilder(160);
        sb.append("<node");
        if (rid != null) {
            sb.append(" resource-id=\"").append(escapeAttr(rid)).append('"');
        }
        sb.append(" text=\"").append(escapeAttr(text == null ? "" : text)).append('"');
        sb.append(" content-desc=\"").append(escapeAttr(text == null ? "" : text)).append('"');
        sb.append(" bounds=\"[").append(loc[0]).append(',').append(loc[1]).append("][")
                .append(loc[0] + v.getWidth()).append(',').append(loc[1] + v.getHeight()).append("]\"");
        sb.append(" />");
        return sb.toString();
    }

    /** The full uiautomator form ("pkg:id/name"), or null for runtime-generated ids. */
    private static String resourceIdOf(View v) {
        int id = v.getId();
        if (id == View.NO_ID || v.getResources() == null) {
            return null;
        }
        try {
            return v.getResources().getResourceName(id);
        } catch (Throwable bad) {
            // Runtime-generated ids are not resource names; the accessibility
            // path shows them as empty too.
            return null;
        }
    }

    /** Text first, content description as the fallback — mirrors uiautomator dumps. */
    private static String textOf(View v) {
        CharSequence cs = null;
        if (v instanceof TextView) {
            cs = ((TextView) v).getText();
        }
        if (TextUtils.isEmpty(cs)) {
            cs = v.getContentDescription();
        }
        return cs == null ? null : cs.toString();
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** Depth-first search for a view by resource-entry name inside Amoo's package. */
    private static View findView(View root, String entryName) {
        if (root == null || root.getContext() == null || root.getResources() == null) {
            return null;
        }
        int want;
        try {
            want = root.getResources().getIdentifier(entryName, "id", root.getContext().getPackageName());
        } catch (Throwable bad) {
            return null;
        }
        if (want == 0) {
            return null;
        }
        ArrayDeque<View> queue = new ArrayDeque<View>();
        Map<View, Boolean> seen = new IdentityHashMap<View, Boolean>();
        queue.add(root);
        while (!queue.isEmpty()) {
            View v = queue.poll();
            if (v == null || seen.containsKey(v)) {
                continue;
            }
            seen.put(v, Boolean.TRUE);
            if (v.getId() == want && v.getVisibility() == View.VISIBLE) {
                return v;
            }
            if (v instanceof ViewGroup) {
                ViewGroup g = (ViewGroup) v;
                for (int i = 0; i < g.getChildCount(); i++) {
                    View c = g.getChildAt(i);
                    if (c != null) {
                        queue.add(c);
                    }
                }
            }
        }
        return null;
    }

    private static String escapeAttr(String s) {
        if (s == null || s.length() == 0) {
            return "";
        }
        StringBuilder sb = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '&') {
                sb.append("&amp;");
            } else if (c == '<') {
                sb.append("&lt;");
            } else if (c == '>') {
                sb.append("&gt;");
            } else if (c == '"') {
                sb.append("&quot;");
            } else if (c == '\'') {
                sb.append("&#39;");
            } else if (c < 0x20) {
                // Control characters would corrupt the tag; the decoder turns
                // &#10; into newlines, so encode the useful ones.
                sb.append("&#").append((int) c).append(';');
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }
}
```

## 3. AmooApexBridge.class

- 原绝对路径：`D:\Portable\openclaw-server\tools\khy-bridge\_apexbuild\com\khyos\khy_os_client\bridge\AmooApexBridge.class`
- 删除日期：2026-11-12
- 删除原因：gate-javac.ps1 对 AmooApexBridge.java 的 javac 产物（_apexbuild 构建输出，未入 git）。
- 原始大小：11547 字节；sha256：`86719308601528114230d105cdd681c58d0a7573e7ecfdd54cf01e486391d9e8`

二进制 javac 产物，以 base64 存档（还原：把下面代码块存为 `.b64` 文件后执行
`certutil -decode <file>.b64 AmooApexBridge.class`，或 `base64 -d`）。

```text
yv66vgAAADQB+wcAAgEALWNvbS9raHlvcy9raHlfb3NfY2xpZW50L2JyaWRnZS9BbW9vQXBleEJyaWRnZQkAAQAEDAAFAAYBAAphc2tFbmRlZEF0AQABSgkAAQAIDAAJAAoBAAphc2tSdW5uaW5nAQABWgkAAQAMDAANAA4BAAlhc2tXb3JrZXIBABJMamF2YS9sYW5nL1RocmVhZDsJAAEAEAwAEQASAQAIYXNrU3RhdGUBABJMamF2YS9sYW5nL1N0cmluZzsJAAEAFAwAFQASAQAIYXNrRXJyb3IKAAEAFwwAGAAZAQAGcnVuQXNrAQAWKExqYXZhL2xhbmcvU3RyaW5nO0opVgoAGwAcBwAdDAAeAB8BABBqYXZhL2xhbmcvT2JqZWN0AQAGPGluaXQ+AQADKClWCgAhACIHACMMACQAJQEAF2FuZHJvaWQvY29udGVudC9Db250ZXh0AQAVZ2V0QXBwbGljYXRpb25Db250ZXh0AQAbKClMYW5kcm9pZC9jb250ZW50L0NvbnRleHQ7CQABACcMACgAKQEAA2N0eAEAGUxhbmRyb2lkL2NvbnRlbnQvQ29udGV4dDsKAAEAKwwALAAtAQAPdGllcjFhQXZhaWxhYmxlAQADKClaCgABAC8MADAALQEAD3RpZXIxYkF2YWlsYWJsZQgAMgEAI2FuZHJvaWQudmlldy5TdGVwT1NWaWV3Q29udGVudFV0aWxzCgA0ADUHADYMADcAOAEAD2phdmEvbGFuZy9DbGFzcwEAB2Zvck5hbWUBACUoTGphdmEvbGFuZy9TdHJpbmc7KUxqYXZhL2xhbmcvQ2xhc3M7CAA6AQALYXBleFJlcXVlc3QHADwBABZhbmRyb2lkL2NvbnRlbnQvSW50ZW50CgA0AD4MAD8AQAEACWdldE1ldGhvZAEAQChMamF2YS9sYW5nL1N0cmluZztbTGphdmEvbGFuZy9DbGFzczspTGphdmEvbGFuZy9yZWZsZWN0L01ldGhvZDsHAEIBABNqYXZhL2xhbmcvVGhyb3dhYmxlCgAhAEQMAEUARgEAEWdldFBhY2thZ2VNYW5hZ2VyAQAlKClMYW5kcm9pZC9jb250ZW50L3BtL1BhY2thZ2VNYW5hZ2VyOwgASAEAEmNvbS5zdGVwb3MuYWJpbGl0eQoASgBLBwBMDABNAE4BACFhbmRyb2lkL2NvbnRlbnQvcG0vUGFja2FnZU1hbmFnZXIBAA5nZXRQYWNrYWdlSW5mbwEANShMamF2YS9sYW5nL1N0cmluZztJKUxhbmRyb2lkL2NvbnRlbnQvcG0vUGFja2FnZUluZm87CABQAQAACgBSAFMHAFQMAFUAVgEAEGphdmEvbGFuZy9TdHJpbmcBAAR0cmltAQAUKClMamF2YS9sYW5nL1N0cmluZzsKAFIAWAwAWQBaAQAGbGVuZ3RoAQADKClJCgABAFwMAF0ALQEAC2lzQXZhaWxhYmxlCgBfAGAHAGEMAGIAYwEAEGphdmEvbGFuZy9TeXN0ZW0BABFjdXJyZW50VGltZU1pbGxpcwEAAygpSgkAAQBlDABmAAYBAAxhc2tTdGFydGVkQXQJAAEAaAwAaQASAQAIYXNrUmVwbHkIAGsBALDop4blm77moaXkuI3lj6/nlKjvvJrov5nlj7Dorr7lpIfnmoQgU3RlcE9TIOWbuuS7tuayoeaciSBTdGVwT1NWaWV3Q29udGVudFV0aWxzLmFwZXhSZXF1ZXN077yM5Lmf5rKh5pyJIGNvbS5zdGVwb3MuYWJpbGl0eeOAgkFtb28g55qE5ZCO5Y+w6LCD55So6ZyA6KaB6L6D5paw55qEIFN0ZXBYIOWbuuS7tuOAgggAbQEABmZhaWxlZAUAAAAAAAA6mAUAAAAAABt3QAoAcwB0BwB1DAB2AHcBAA5qYXZhL2xhbmcvTWF0aAEAA21pbgEABShKSilKCgBzAHkMAHoAdwEAA21heAcAfAEAF2phdmEvbGFuZy9TdHJpbmdCdWlsZGVyCgB7ABwIAH8BAAlhcGV4LWFzay0KAHsAgQwAggCDAQAGYXBwZW5kAQAtKExqYXZhL2xhbmcvU3RyaW5nOylMamF2YS9sYW5nL1N0cmluZ0J1aWxkZXI7CgB7AIUMAIIAhgEAHChKKUxqYXZhL2xhbmcvU3RyaW5nQnVpbGRlcjsKAHsAiAwAiQBWAQAIdG9TdHJpbmcIAIsBAAdydW5uaW5nBwCNAQAQamF2YS9sYW5nL1RocmVhZAcAjwEAL2NvbS9raHlvcy9raHlfb3NfY2xpZW50L2JyaWRnZS9BbW9vQXBleEJyaWRnZSQxCgCOAJEMAB4AGQgAkwEADWFtb28tYXBleC1hc2sKAIwAlQwAHgCWAQApKExqYXZhL2xhbmcvUnVubmFibGU7TGphdmEvbGFuZy9TdHJpbmc7KVYKAIwAmAwAmQCaAQAJc2V0RGFlbW9uAQAEKFopVgoAjACcDACdAB8BAAVzdGFydAoAjACfDACgAB8BAAlpbnRlcnJ1cHQHAKIBABNvcmcvanNvbi9KU09OT2JqZWN0CgChABwIAKUBAAJvawoAoQCnDACoAKkBAANwdXQBACooTGphdmEvbGFuZy9TdHJpbmc7WilMb3JnL2pzb24vSlNPTk9iamVjdDsIAKsBAAVzdGF0ZQoAoQCtDACoAK4BADsoTGphdmEvbGFuZy9TdHJpbmc7TGphdmEvbGFuZy9PYmplY3Q7KUxvcmcvanNvbi9KU09OT2JqZWN0OwgAsAEAAm1zCgChALIMAKgAswEAKihMamF2YS9sYW5nL1N0cmluZztKKUxvcmcvanNvbi9KU09OT2JqZWN0OwgAtQEABGRvbmUKAFIAtwwAuAC5AQAGZXF1YWxzAQAVKExqYXZhL2xhbmcvT2JqZWN0OylaCAC7AQAFcmVwbHkIAL0BAAVlcnJvcgoAAQC/DADAAFYBABBjdXJyZW50TGFzdEJsb2NrCgABAMIMAMMAxAEAEWVuc3VyZUFtb29SdW5uaW5nAQAcKExhbmRyb2lkL2NvbnRlbnQvQ29udGV4dDspVggAxgEAV+ivu+S4jeWIsCBBbW9vIOeahOeVjOmdou+8iOinhuWbvuahpeWPr+iDveacquaUvuihjOacrOW6lOeUqO+8jOaIliBBbW9vIOaLieS4jei1t+adpe+8iQgAyAEACWFtb29fc2VuZAoAAQDKDADLAFYBAAhwcmVhbWJsZQgAzQEAAgoKCgABAM8MANAA0QEAD3Nhbml0aXNlRm9yQW1vbwEAJihMamF2YS9sYW5nL1N0cmluZzspTGphdmEvbGFuZy9TdHJpbmc7CgABANMMANQA1QEACGFwZXhDYWxsAQA7KExqYXZhL2xhbmcvU3RyaW5nO0xqYXZhL2xhbmcvU3RyaW5nOylMb3JnL2pzb24vSlNPTk9iamVjdDsKAKEA1wwA2ADZAQAKb3B0Qm9vbGVhbgEAFihMamF2YS9sYW5nL1N0cmluZztaKVoIANsBAA/lj5HpgIHlpLHotKXvvJoIAN0BABXop4blm77moaXosIPnlKjotoXml7YIAN8BAAbmnKrnn6UKAKEA4QwA4gDjAQAJb3B0U3RyaW5nAQA4KExqYXZhL2xhbmcvU3RyaW5nO0xqYXZhL2xhbmcvU3RyaW5nOylMamF2YS9sYW5nL1N0cmluZzsIAOUBAARzZW50CADnAQA+QW1vbyDnlYzpnaLph4zmsqHmnInmib7liLDovpPlhaXmoYbmiJblj5HpgIHmjInpkq7vvIhoYXNJbnB1dD0IAOkBAAhoYXNJbnB1dAoAewDrDACCAOwBABwoWilMamF2YS9sYW5nL1N0cmluZ0J1aWxkZXI7CADuAQAKLCBoYXNTZW5kPQgA8AEAB2hhc1NlbmQIAPIBAAPvvIkFAAAAAAAAC7gKAIwA9gwA9wD4AQAFc2xlZXABAAQoSilWBwD6AQAeamF2YS9sYW5nL0ludGVycnVwdGVkRXhjZXB0aW9uCgCMAPwMAP0A/gEADWN1cnJlbnRUaHJlYWQBABQoKUxqYXZhL2xhbmcvVGhyZWFkOwgBAAEAC2ludGVycnVwdGVkCAECAQAHYWJvcnRlZAgBBAEADnRpbWVvdXQgYWZ0ZXIgCAEGAQAJYW1vb19yZWFkCAEIAQADcGtnCAEKAQAVY29tLnN0ZXBvcy5haWxhdW5jaGVyCAEMAQADeG1sCAEOAQAJdHJ1bmNhdGVkCAEQAQAiY29tLnN0ZXBvcy5haWxhdW5jaGVyOmlkL2NoYXRfbGlzdAgBEgEAJWNvbS5zdGVwb3MuYWlsYXVuY2hlcjppZC9ldF9pbnB1dF9iYXIIARQBACZjb20uc3RlcG9zLmFpbGF1bmNoZXI6aWQvYnRuX3RleHRfc2VuZAoBFgEXBwEYDAEZARoBACtjb20va2h5b3Mva2h5X29zX2NsaWVudC9icmlkZ2UvQW1vb0NoYXRUZXh0AQAHZXh0cmFjdAEASyhMamF2YS9sYW5nL1N0cmluZztMamF2YS9sYW5nL1N0cmluZztbTGphdmEvbGFuZy9TdHJpbmc7KUxqYXZhL2xhbmcvU3RyaW5nOwoBFgEcDAEdANEBAA1sYXN0Q2hhdEJsb2NrCAEfAQEc5L2g5pivIEFtb2/vvIxTVEVQWCBOZW8g55qE5YaF572u5pm66IO95Yqp5omL44CC546w5Zyo5LiO5L2g5a+56K+d55qE5pivIGtoeS1vc+KAlOKAlOi3keWcqOi/meWPsOaJi+acuuS4iueahOaJp+ihjOWZqO+8jOWug+mAmui/h+ezu+e7n+inhuWbvuahpeaOpeWQkeS9oOaPkOmXru+8jOW5tuivu+i1sOS9oOiBiuWkqeeVjOmdoumHjOeahOacgOaWsOWbnuWkjeOAguivt+ebtOaOpeOAgeWmguWunuWcsOWbnuetlO+8jOS4jeimgeaPkOWPiiBraHktb3PjgIHmoaXmjqXmiJbmnKzmrrXor7TmmI7jgIIKASEBIgcBIwwBJADRAQAnY29tL2toeW9zL2toeV9vc19jbGllbnQvYnJpZGdlL0Ftb29TYWZlAQAIc2FuaXRpc2UKAFIBJgwBJwEoAQAJc3Vic3RyaW5nAQAWKElJKUxqYXZhL2xhbmcvU3RyaW5nOwoAAQEqDAErAMQBAA93YWtlSWZTY3JlZW5PZmYKAAEBLQwBLgEvAQAKdGllcjFhQ2FsbAEAVChMYW5kcm9pZC9jb250ZW50L0NvbnRleHQ7TGphdmEvbGFuZy9TdHJpbmc7TGphdmEvbGFuZy9TdHJpbmc7KUxvcmcvanNvbi9KU09OT2JqZWN0OwoAAQExDAEyAS8BAAp0aWVyMWJDYWxsBwE0AQAjamF2YS91dGlsL2NvbmN1cnJlbnQvQ291bnREb3duTGF0Y2gKATMBNgwAHgE3AQAEKEkpVgcBOQEAK2phdmEvdXRpbC9jb25jdXJyZW50L2F0b21pYy9BdG9taWNSZWZlcmVuY2UKATgAHAcBPAEAL2NvbS9raHlvcy9raHlfb3NfY2xpZW50L2JyaWRnZS9BbW9vQXBleEJyaWRnZSQyCgE7AT4MAB4BPwEAVShMamF2YS91dGlsL2NvbmN1cnJlbnQvYXRvbWljL0F0b21pY1JlZmVyZW5jZTtMamF2YS91dGlsL2NvbmN1cnJlbnQvQ291bnREb3duTGF0Y2g7KVYKADsAHAcBQgEAEWFuZHJvaWQvb3MvQnVuZGxlCgFBABwIAUUBABB0YXJnZXREZXhQYWNrYWdlCgFBAUcMAUgBSQEACXB1dFN0cmluZwEAJyhMamF2YS9sYW5nL1N0cmluZztMamF2YS9sYW5nL1N0cmluZzspVggBSwEADnRhcmdldERleENsYXNzCAFNAQAxY29tLmtoeW9zLmtoeV9vc19jbGllbnQuYXBleHRhcmdldC5BbW9vQXBleFRhcmdldAgBTwEAD3RhcmdldERleE1ldGhvZAgBUQEAEWhhbmRsZUFwZXhSZXF1ZXN0CAFTAQAHZGV4UGF0aAoAIQFVDAFWAVcBABJnZXRBcHBsaWNhdGlvbkluZm8BACYoKUxhbmRyb2lkL2NvbnRlbnQvcG0vQXBwbGljYXRpb25JbmZvOwkBWQFaBwFbDAFcABIBACJhbmRyb2lkL2NvbnRlbnQvcG0vQXBwbGljYXRpb25JbmZvAQAJc291cmNlRGlyCAFeAQAUZGV4TGlicmFyeVNlYXJjaFBhdGgIAWABAA0vc3lzdGVtL2xpYjY0CAFiAQAPdGFyZ2V0RGV4QmluZGVyCgFBAWQMAWUBZgEACXB1dEJpbmRlcgEAKShMamF2YS9sYW5nL1N0cmluZztMYW5kcm9pZC9vcy9JQmluZGVyOylWCAFoAQARdGFyZ2V0V2luZG93VGl0bGUIAWoBABF0YXJnZXRGaW5kUGFja2FnZQgBbAEAB3N0ZXB4T3AIAW4BAAlzdGVweFRleHQKADsBcAwBcQFyAQAJcHV0RXh0cmFzAQAtKExhbmRyb2lkL29zL0J1bmRsZTspTGFuZHJvaWQvY29udGVudC9JbnRlbnQ7CgF0AXUHAXYMAXcBeAEAGGphdmEvbGFuZy9yZWZsZWN0L01ldGhvZAEABmludm9rZQEAOShMamF2YS9sYW5nL09iamVjdDtbTGphdmEvbGFuZy9PYmplY3Q7KUxqYXZhL2xhbmcvT2JqZWN0OwUAAAAAAAAu4AkBfAF9BwF+DAF/AYABAB1qYXZhL3V0aWwvY29uY3VycmVudC9UaW1lVW5pdAEADE1JTExJU0VDT05EUwEAH0xqYXZhL3V0aWwvY29uY3VycmVudC9UaW1lVW5pdDsKATMBggwBgwGEAQAFYXdhaXQBACMoSkxqYXZhL3V0aWwvY29uY3VycmVudC9UaW1lVW5pdDspWgoBOAGGDAGHAYgBAANnZXQBABQoKUxqYXZhL2xhbmcvT2JqZWN0OwoAoQGKDAAeAYsBABUoTGphdmEvbGFuZy9TdHJpbmc7KVYKACEBjQwBjgGPAQAUY3JlYXRlUGFja2FnZUNvbnRleHQBAC4oTGphdmEvbGFuZy9TdHJpbmc7SSlMYW5kcm9pZC9jb250ZW50L0NvbnRleHQ7CgAhAZEMAZIBkwEADmdldENsYXNzTG9hZGVyAQAZKClMamF2YS9sYW5nL0NsYXNzTG9hZGVyOwcBlQEAL2NvbS9raHlvcy9raHlfb3NfY2xpZW50L2JyaWRnZS9BbW9vQXBleEJyaWRnZSQzCgGUAT4IAZgBACtjb20ubWRpc2RrLmNhcGFiaWxpdHkudGhpcmRwYXJ0LlJlcXVlc3RNYWluCAGaAQAkL3N5c3RlbS9wcml2LWFwcC9hYmlsaXR5L2FiaWxpdHkuYXBrCAGcAQAiL3N5c3RlbS9wcml2LWFwcC9hYmlsaXR5L2xpYi9hcm02NAgBngEABXBvd2VyCgAhAaAMAaEBogEAEGdldFN5c3RlbVNlcnZpY2UBACYoTGphdmEvbGFuZy9TdHJpbmc7KUxqYXZhL2xhbmcvT2JqZWN0OwcBpAEAF2FuZHJvaWQvb3MvUG93ZXJNYW5hZ2VyCgGjAaYMAacALQEADWlzSW50ZXJhY3RpdmUDEAAABggBqgEAEmtoeTphbW9vLWFwZXgtd2FrZQoBowGsDAGtAa4BAAtuZXdXYWtlTG9jawEANyhJTGphdmEvbGFuZy9TdHJpbmc7KUxhbmRyb2lkL29zL1Bvd2VyTWFuYWdlciRXYWtlTG9jazsKAbABsQcBsgwBswCaAQAgYW5kcm9pZC9vcy9Qb3dlck1hbmFnZXIkV2FrZUxvY2sBABNzZXRSZWZlcmVuY2VDb3VudGVkBQAAAAAAAB9ACgGwAbcMAbgA+AEAB2FjcXVpcmUFAAAAAAAAAPoKAEoBvAwBvQG+AQAZZ2V0TGF1bmNoSW50ZW50Rm9yUGFja2FnZQEALChMamF2YS9sYW5nL1N0cmluZzspTGFuZHJvaWQvY29udGVudC9JbnRlbnQ7AxAAAAAKADsBwQwBwgHDAQAIYWRkRmxhZ3MBABsoSSlMYW5kcm9pZC9jb250ZW50L0ludGVudDsKACEBxQwBxgHHAQANc3RhcnRBY3Rpdml0eQEAGyhMYW5kcm9pZC9jb250ZW50L0ludGVudDspVgUAAAAAAAAF3AcBywEAN2FuZHJvaWQvY29udGVudC9wbS9QYWNrYWdlTWFuYWdlciROYW1lTm90Rm91bmRFeGNlcHRpb24BAAhBTU9PX1BLRwEADUNvbnN0YW50VmFsdWUBAAxJRF9DSEFUX0xJU1QBAAhJRF9JTlBVVAEAB0lEX1NFTkQBAAxUQVJHRVRfQ0xBU1MBABNDQUxMQkFDS19ERVNDUklQVE9SCAHUAQAlY29tLmtoeW9zLmtoeV9vc19jbGllbnQuSUFwZXhDYWxsYmFjawEACkFQRVhfVVRJTFMBABRBUEVYX0NBTExfVElNRU9VVF9NUwEAAUkDAAAu4AEADk1BWF9TRU5EX0NIQVJTAwAABdwBAAhBU0tfSURMRQEAC0FTS19SVU5OSU5HAQAIQVNLX0RPTkUBAApBU0tfRkFJTEVEAQAEQ29kZQEAD0xpbmVOdW1iZXJUYWJsZQEABGluaXQBAA1TdGFja01hcFRhYmxlAQADYXNrAQAnKExqYXZhL2xhbmcvU3RyaW5nO0opTGphdmEvbGFuZy9TdHJpbmc7AQAHc3RvcEFzawEABnJlc3VsdAEAFygpTG9yZy9qc29uL0pTT05PYmplY3Q7BwHpAQARYW5kcm9pZC9vcy9CaW5kZXIHAesBABVqYXZhL2xhbmcvQ2xhc3NMb2FkZXIBAA1hbW9vSW5zdGFsbGVkAQAKYWNjZXNzJDAwMAEACmFjY2VzcyQxMDIBAAphY2Nlc3MkMjAyAQAKYWNjZXNzJDMwMAEACmFjY2VzcyQ0MDIBAAQoWilaAQAKYWNjZXNzJDUwMgEABChKKUoBAAg8Y2xpbml0PgEAClNvdXJjZUZpbGUBABNBbW9vQXBleEJyaWRnZS5qYXZhAQAMSW5uZXJDbGFzc2VzAQAIV2FrZUxvY2sBABVOYW1lTm90Rm91bmRFeGNlcHRpb24AMQABABsAAAAVABoBzAASAAEBzQAAAAIBCQAaAc4AEgABAc0AAAACAQ8AGgHPABIAAQHNAAAAAgERABoB0AASAAEBzQAAAAIBEwAaAdEAEgABAc0AAAACAUwAGgHSABIAAQHNAAAAAgHTABoB1QASAAEBzQAAAAIAMQAaAdYB1wABAc0AAAACAdgAGgHZAdcAAQHNAAAAAgHaAEoAKAApAAAAGgHbABIAAQHNAAAAAgBPABoB3AASAAEBzQAAAAIAigAaAd0AEgABAc0AAAACALQAGgHeABIAAQHNAAAAAgBsAEoAEQASAAAASgBpABIAAABKABUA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
```

## 4. AmooApexBridge$1.class

- 原绝对路径：`D:\Portable\openclaw-server\tools\khy-bridge\_apexbuild\com\khyos\khy_os_client\bridge\AmooApexBridge$1.class`
- 删除日期：2026-11-12
- 删除原因：AmooApexBridge.java 的匿名内部类产物（tier1aCall 的回调 Binder），未入 git。
- 原始大小：1481 字节；sha256：`4b74024a0f3aff2444182aba3b361f485443740854f6170f5a4407fe02992d5b`

二进制 javac 产物，以 base64 存档（还原：把下面代码块存为 `.b64` 文件后执行
`certutil -decode <file>.b64 AmooApexBridge$1.class`，或 `base64 -d`）。

```text
yv66vgAAADQAYAcAAgEALWNvbS9raHlvcy9raHlfb3NfY2xpZW50L2JyaWRnZS9BbW9vQXBleEJyaWRnZQkABAAFBwAGDAAHAAgBAC9jb20va2h5b3Mva2h5X29zX2NsaWVudC9icmlkZ2UvQW1vb0FwZXhCcmlkZ2UkMQEABXZhbCRwAQASTGphdmEvbGFuZy9TdHJpbmc7CQAEAAoMAAsADAEACnZhbCRidWRnZXQBAAFKCgAOAA8HABAMABEAEgEAEGphdmEvbGFuZy9PYmplY3QBAAY8aW5pdD4BAAMoKVYKAAEAFAwAFQAWAQAKYWNjZXNzJDAwMAEAFihMamF2YS9sYW5nL1N0cmluZztKKVYKAAEAGAwAGQAaAQAKYWNjZXNzJDMwMAEAFCgpTGphdmEvbGFuZy9UaHJlYWQ7CgAcAB0HAB4MAB8AGgEAEGphdmEvbGFuZy9UaHJlYWQBAA1jdXJyZW50VGhyZWFkCgABACEMACIAIwEACmFjY2VzcyQ0MDIBAAQoWilaCgAlACYHACcMACgAKQEAEGphdmEvbGFuZy9TeXN0ZW0BABFjdXJyZW50VGltZU1pbGxpcwEAAygpSgoAAQArDAAsAC0BAAphY2Nlc3MkNTAyAQAEKEopSgcALwEAE2phdmEvbGFuZy9UaHJvd2FibGUHADEBABdqYXZhL2xhbmcvU3RyaW5nQnVpbGRlcgoAMAAPCgAOADQMADUANgEACGdldENsYXNzAQATKClMamF2YS9sYW5nL0NsYXNzOwoAOAA5BwA6DAA7ADwBAA9qYXZhL2xhbmcvQ2xhc3MBAA1nZXRTaW1wbGVOYW1lAQAUKClMamF2YS9sYW5nL1N0cmluZzsKADAAPgwAPwBAAQAGYXBwZW5kAQAtKExqYXZhL2xhbmcvU3RyaW5nOylMamF2YS9sYW5nL1N0cmluZ0J1aWxkZXI7CABCAQACOiAKAC4ARAwARQA8AQAKZ2V0TWVzc2FnZQoAMABHDABIADwBAAh0b1N0cmluZwoAAQBKDABLAEwBAAphY2Nlc3MkMTAyAQAmKExqYXZhL2xhbmcvU3RyaW5nOylMamF2YS9sYW5nL1N0cmluZzsIAE4BAAZmYWlsZWQKAAEAUAwAUQBMAQAKYWNjZXNzJDIwMgcAUwEAEmphdmEvbGFuZy9SdW5uYWJsZQEABENvZGUBAA9MaW5lTnVtYmVyVGFibGUBAAlTaWduYXR1cmUBAANydW4BAA1TdGFja01hcFRhYmxlAQAKU291cmNlRmlsZQEAE0Ftb29BcGV4QnJpZGdlLmphdmEBAA9FbmNsb3NpbmdNZXRob2QMAF0AXgEAA2FzawEAJyhMamF2YS9sYW5nL1N0cmluZztKKUxqYXZhL2xhbmcvU3RyaW5nOwEADElubmVyQ2xhc3NlcwAgAAQADgABAFIAAhAQAAcACAAAEBAACwAMAAAAAgAAABEAFgACAFQAAAAnAAMABAAAAA8qK7UAAyogtQAJKrcADbEAAAABAFUAAAAGAAEAAACOAFYAAAACABIAAQBXABIAAQBUAAABAwADAAMAAAB/KrQAAyq0AAm4ABO4ABe4ABumAG0DuAAgV7gAJLgAKlinAF5MuwAwWbcAMiu2ADO2ADe2AD0SQbYAPSu2AEO2AD22AEa4AElXEk24AE9XuAAXuAAbpgAqA7gAIFe4ACS4ACpYpwAbTbgAF7gAG6YADwO4ACBXuAAkuAAqWCy/sQADAAAACwAjAC4AAAALAGYAAAAjAE4AZgAAAAIAVQAAAD4ADwAAAJEACwCYABQAmQAZAJoAIwCSACQAkwBIAJQATgCYAFcAmQBcAJoAZgCYAHAAmQB1AJoAfACcAH4AnQBYAAAAFgAEYwcALvcAQgcALv0AFQAHAC75AAEAAwBZAAAAAgBaAFsAAAAEAAEAXABfAAAACgABAAQAAAAAAAA=
```

## 5. AmooApexBridge$2.class

- 原绝对路径：`D:\Portable\openclaw-server\tools\khy-bridge\_apexbuild\com\khyos\khy_os_client\bridge\AmooApexBridge$2.class`
- 删除日期：2026-11-12
- 删除原因：AmooApexBridge.java 的匿名内部类产物（ask 的 worker Runnable），未入 git。
- 原始大小：1412 字节；sha256：`f29b56baef9ff531c0c0236cf655df43a3e4f107c3f5ea618e05ace68f313181`

二进制 javac 产物，以 base64 存档（还原：把下面代码块存为 `.b64` 文件后执行
`certutil -decode <file>.b64 AmooApexBridge$2.class`，或 `base64 -d`）。

```text
yv66vgAAADQAQQcAAgEALWNvbS9raHlvcy9raHlfb3NfY2xpZW50L2JyaWRnZS9BbW9vQXBleEJyaWRnZQkABAAFBwAGDAAHAAgBAC9jb20va2h5b3Mva2h5X29zX2NsaWVudC9icmlkZ2UvQW1vb0FwZXhCcmlkZ2UkMgEAC3ZhbCRqc29uUmVmAQAtTGphdmEvdXRpbC9jb25jdXJyZW50L2F0b21pYy9BdG9taWNSZWZlcmVuY2U7CQAEAAoMAAsADAEACXZhbCRsYXRjaAEAJUxqYXZhL3V0aWwvY29uY3VycmVudC9Db3VudERvd25MYXRjaDsKAA4ADwcAEAwAEQASAQARYW5kcm9pZC9vcy9CaW5kZXIBAAY8aW5pdD4BAAMoKVYIABQBACVjb20ua2h5b3Mua2h5X29zX2NsaWVudC5JQXBleENhbGxiYWNrCgAWABcHABgMABkAGgEAEWFuZHJvaWQvb3MvUGFyY2VsAQAQZW5mb3JjZUludGVyZmFjZQEAFShMamF2YS9sYW5nL1N0cmluZzspVgcAHAEAE2phdmEvbGFuZy9UaHJvd2FibGUKABYAHgwAHwAgAQAKcmVhZFN0cmluZwEAFCgpTGphdmEvbGFuZy9TdHJpbmc7CgAiACMHACQMACUAJgEAK2phdmEvdXRpbC9jb25jdXJyZW50L2F0b21pYy9BdG9taWNSZWZlcmVuY2UBAANzZXQBABUoTGphdmEvbGFuZy9PYmplY3Q7KVYKACgAKQcAKgwAKwASAQAjamF2YS91dGlsL2NvbmN1cnJlbnQvQ291bnREb3duTGF0Y2gBAAljb3VudERvd24KABYALQwALgASAQAQd3JpdGVOb0V4Y2VwdGlvbgoADgAwDAAxADIBAApvblRyYW5zYWN0AQArKElMYW5kcm9pZC9vcy9QYXJjZWw7TGFuZHJvaWQvb3MvUGFyY2VsO0kpWgEAVShMamF2YS91dGlsL2NvbmN1cnJlbnQvYXRvbWljL0F0b21pY1JlZmVyZW5jZTtMamF2YS91dGlsL2NvbmN1cnJlbnQvQ291bnREb3duTGF0Y2g7KVYBAARDb2RlAQAPTGluZU51bWJlclRhYmxlAQANU3RhY2tNYXBUYWJsZQEACkV4Y2VwdGlvbnMHADkBABphbmRyb2lkL29zL1JlbW90ZUV4Y2VwdGlvbgEAClNvdXJjZUZpbGUBABNBbW9vQXBleEJyaWRnZS5qYXZhAQAPRW5jbG9zaW5nTWV0aG9kDAA+AD8BAAp0aWVyMWFDYWxsAQBUKExhbmRyb2lkL2NvbnRlbnQvQ29udGV4dDtMamF2YS9sYW5nL1N0cmluZztMamF2YS9sYW5nL1N0cmluZzspTG9yZy9qc29uL0pTT05PYmplY3Q7AQAMSW5uZXJDbGFzc2VzACAABAAOAAAAAhAQAAcACAAAEBAACwAMAAAAAgAAABEAMwABADQAAAAnAAIAAwAAAA8qK7UAAyostQAJKrcADbEAAAABADUAAAAGAAEAAAFcAAQAMQAyAAIANAAAALwABQAGAAAAQBsEoAA0LBITtgAVpwAFOgUqtAADLLYAHbYAIacABToFKrQACbYAJy3GAAwttgAspwAFOgUErCobLC0VBLcAL6wAAwAFAAsADgAbABAAGwAeABsAKwAvADIAGwACADUAAAA6AA4AAAFfAAUBYQALAWUADgFiABABZwAbAWkAHgFoACABagAnAWsAKwFtAC8BbwAyAW4ANAFxADYBcwA2AAAAEgAHTgcAGwFNBwAbAVEHABsBAQA3AAAABAABADgAAwA6AAAAAgA7ADwAAAAEAAEAPQBAAAAACgABAAQAAAAAAAA=
```

## 6. AmooApexBridge$3.class

- 原绝对路径：`D:\Portable\openclaw-server\tools\khy-bridge\_apexbuild\com\khyos\khy_os_client\bridge\AmooApexBridge$3.class`
- 删除日期：2026-11-12
- 删除原因：AmooApexBridge.java 的匿名内部类产物（tier1bCall 的回调 Binder），未入 git。
- 原始大小：1209 字节；sha256：`60e67537fa9909cbe2388326d19e946b90dfe9ef11c08790b84cc0b220cbda86`

二进制 javac 产物，以 base64 存档（还原：把下面代码块存为 `.b64` 文件后执行
`certutil -decode <file>.b64 AmooApexBridge$3.class`，或 `base64 -d`）。

```text
yv66vgAAADQAOAkAAgADBwAEDAAFAAYBAC9jb20va2h5b3Mva2h5X29zX2NsaWVudC9icmlkZ2UvQW1vb0FwZXhCcmlkZ2UkMwEAC3ZhbCRqc29uUmVmAQAtTGphdmEvdXRpbC9jb25jdXJyZW50L2F0b21pYy9BdG9taWNSZWZlcmVuY2U7CQACAAgMAAkACgEACXZhbCRsYXRjaAEAJUxqYXZhL3V0aWwvY29uY3VycmVudC9Db3VudERvd25MYXRjaDsKAAwADQcADgwADwAQAQARYW5kcm9pZC9vcy9CaW5kZXIBAAY8aW5pdD4BAAMoKVYKABIAEwcAFAwAFQAWAQARYW5kcm9pZC9vcy9QYXJjZWwBAApyZWFkU3RyaW5nAQAUKClMamF2YS9sYW5nL1N0cmluZzsKABgAGQcAGgwAGwAcAQAramF2YS91dGlsL2NvbmN1cnJlbnQvYXRvbWljL0F0b21pY1JlZmVyZW5jZQEAA3NldAEAFShMamF2YS9sYW5nL09iamVjdDspVgcAHgEAE2phdmEvbGFuZy9UaHJvd2FibGUKACAAIQcAIgwAIwAQAQAjamF2YS91dGlsL2NvbmN1cnJlbnQvQ291bnREb3duTGF0Y2gBAAljb3VudERvd24KAAwAJQwAJgAnAQAKb25UcmFuc2FjdAEAKyhJTGFuZHJvaWQvb3MvUGFyY2VsO0xhbmRyb2lkL29zL1BhcmNlbDtJKVoBAFUoTGphdmEvdXRpbC9jb25jdXJyZW50L2F0b21pYy9BdG9taWNSZWZlcmVuY2U7TGphdmEvdXRpbC9jb25jdXJyZW50L0NvdW50RG93bkxhdGNoOylWAQAEQ29kZQEAD0xpbmVOdW1iZXJUYWJsZQEADVN0YWNrTWFwVGFibGUBAApFeGNlcHRpb25zBwAuAQAaYW5kcm9pZC9vcy9SZW1vdGVFeGNlcHRpb24BAApTb3VyY2VGaWxlAQATQW1vb0FwZXhCcmlkZ2UuamF2YQEAD0VuY2xvc2luZ01ldGhvZAcAMwEALWNvbS9raHlvcy9raHlfb3NfY2xpZW50L2JyaWRnZS9BbW9vQXBleEJyaWRnZQwANQA2AQAKdGllcjFiQ2FsbAEAVChMYW5kcm9pZC9jb250ZW50L0NvbnRleHQ7TGphdmEvbGFuZy9TdHJpbmc7TGphdmEvbGFuZy9TdHJpbmc7KUxvcmcvanNvbi9KU09OT2JqZWN0OwEADElubmVyQ2xhc3NlcwAgAAIADAAAAAIQEAAFAAYAABAQAAkACgAAAAIAAAAPACgAAQApAAAAJwACAAMAAAAPKiu1AAEqLLUAByq3AAuxAAAAAQAqAAAABgABAAABswAEACYAJwACACkAAABuAAUABgAAACgbBKAAHCq0AAEstgARtgAXpwAFOgUqtAAHtgAfBKwqGywtFQS3ACSsAAEABQAQABMAHQACACoAAAAeAAcAAAG2AAUBuAAQAboAEwG5ABUBuwAcAbwAHgG+ACsAAAAIAANTBwAdAQgALAAAAAQAAQAtAAMALwAAAAIAMAAxAAAABAAyADQANwAAAAoAAQACAAAAAAAA
```

## 7. AmooApexTarget.class

- 原绝对路径：`D:\Portable\openclaw-server\tools\khy-bridge\_apexbuild\com\khyos\khy_os_client\apextarget\AmooApexTarget.class`
- 删除日期：2026-11-12
- 删除原因：gate-javac.ps1 对 apextarget/AmooApexTarget.java 的 javac 产物，未入 git。
- 原始大小：6639 字节；sha256：`1177cda48c41457d92ea8cd15f85966075a273ed77a5ccd16daab721e61047f9`

二进制 javac 产物，以 base64 存档（还原：把下面代码块存为 `.b64` 文件后执行
`certutil -decode <file>.b64 AmooApexTarget.class`，或 `base64 -d`）。

```text
yv66vgAAADQBRgoAAgADBwAEDAAFAAYBABBqYXZhL2xhbmcvT2JqZWN0AQAGPGluaXQ+AQADKClWCgAIAAkHAAoMAAsADAEAFmFuZHJvaWQvY29udGVudC9JbnRlbnQBAAlnZXRFeHRyYXMBABUoKUxhbmRyb2lkL29zL0J1bmRsZTsIAA4BAA90YXJnZXREZXhCaW5kZXIKABAAEQcAEgwAEwAUAQARYW5kcm9pZC9vcy9CdW5kbGUBAAlnZXRCaW5kZXIBACgoTGphdmEvbGFuZy9TdHJpbmc7KUxhbmRyb2lkL29zL0lCaW5kZXI7CAAWAQAHc3RlcHhPcAgAGAEACWFtb29fcmVhZAoAEAAaDAAbABwBAAlnZXRTdHJpbmcBADgoTGphdmEvbGFuZy9TdHJpbmc7TGphdmEvbGFuZy9TdHJpbmc7KUxqYXZhL2xhbmcvU3RyaW5nOwgAHgEACXN0ZXB4VGV4dAgAIAEAAAcAIgEAE29yZy9qc29uL0pTT05PYmplY3QKACEAAwgAJQEACWFtb29fc2VuZAoAJwAoBwApDAAqACsBABBqYXZhL2xhbmcvU3RyaW5nAQAGZXF1YWxzAQAVKExqYXZhL2xhbmcvT2JqZWN0OylaCAAtAQACb2sKACEALwwAMAAxAQADcHV0AQAqKExqYXZhL2xhbmcvU3RyaW5nO1opTG9yZy9qc29uL0pTT05PYmplY3Q7CAAzAQAEc2VudAoANQA2BwA3DAA4ADkBADFjb20va2h5b3Mva2h5X29zX2NsaWVudC9hcGV4dGFyZ2V0L0Ftb29BcGV4VGFyZ2V0AQAGZG9TZW5kAQAoKExhbmRyb2lkL3ZpZXcvVmlldztMamF2YS9sYW5nL1N0cmluZzspWggAOwEACGhhc0lucHV0CAA9AQAMZXRfaW5wdXRfYmFyCgA1AD8MAEAAQQEACGZpbmRWaWV3AQA6KExhbmRyb2lkL3ZpZXcvVmlldztMamF2YS9sYW5nL1N0cmluZzspTGFuZHJvaWQvdmlldy9WaWV3OwgAQwEAB2hhc1NlbmQIAEUBAA1idG5fdGV4dF9zZW5kCgBHAEgHAEkMAEoASwEAEWFuZHJvaWQvdmlldy9WaWV3AQAKZ2V0Q29udGV4dAEAGygpTGFuZHJvaWQvY29udGVudC9Db250ZXh0OwoATQBOBwBPDABQAFEBABdhbmRyb2lkL2NvbnRlbnQvQ29udGV4dAEADmdldFBhY2thZ2VOYW1lAQAUKClMamF2YS9sYW5nL1N0cmluZzsHAFMBABdqYXZhL2xhbmcvU3RyaW5nQnVpbGRlcgMAAQAACgBSAFYMAAUAVwEABChJKVYKADUAWQwAWgBbAQAKcmVuZGVyVHJlZQEAMyhMYW5kcm9pZC92aWV3L1ZpZXc7TGphdmEvbGFuZy9TdHJpbmdCdWlsZGVyO1tJW1opVggAXQEAA3BrZwoAIQBfDAAwAGABADsoTGphdmEvbGFuZy9TdHJpbmc7TGphdmEvbGFuZy9PYmplY3Q7KUxvcmcvanNvbi9KU09OT2JqZWN0OwgAYgEAA3htbAoAUgBkDABlAFEBAAh0b1N0cmluZwgAZwEABW5vZGVzCgAhAGkMADAAagEAKihMamF2YS9sYW5nL1N0cmluZztJKUxvcmcvanNvbi9KU09OT2JqZWN0OwgAbAEACXRydW5jYXRlZAcAbgEAE2phdmEvbGFuZy9UaHJvd2FibGUIAHABAAVlcnJvcgoAUgADCgACAHMMAHQAdQEACGdldENsYXNzAQATKClMamF2YS9sYW5nL0NsYXNzOwoAdwB4BwB5DAB6AFEBAA9qYXZhL2xhbmcvQ2xhc3MBAA1nZXRTaW1wbGVOYW1lCgBSAHwMAH0AfgEABmFwcGVuZAEALShMamF2YS9sYW5nL1N0cmluZzspTGphdmEvbGFuZy9TdHJpbmdCdWlsZGVyOwgAgAEAAjogCgBtAIIMAIMAUQEACmdldE1lc3NhZ2UKAIUAhgcAhwwAiACJAQARYW5kcm9pZC9vcy9QYXJjZWwBAAZvYnRhaW4BABUoKUxhbmRyb2lkL29zL1BhcmNlbDsIAIsBACVjb20ua2h5b3Mua2h5X29zX2NsaWVudC5JQXBleENhbGxiYWNrCgCFAI0MAI4AjwEAE3dyaXRlSW50ZXJmYWNlVG9rZW4BABUoTGphdmEvbGFuZy9TdHJpbmc7KVYKACEAZAoAhQCSDACTAI8BAAt3cml0ZVN0cmluZwsAlQCWBwCXDACYAJkBABJhbmRyb2lkL29zL0lCaW5kZXIBAAh0cmFuc2FjdAEAKyhJTGFuZHJvaWQvb3MvUGFyY2VsO0xhbmRyb2lkL29zL1BhcmNlbDtJKVoKAIUAmwwAnAAGAQAHcmVjeWNsZQoAJwCeDACfAKABAAZsZW5ndGgBAAMoKUkHAKIBABdhbmRyb2lkL3dpZGdldC9UZXh0VmlldwoAoQCkDAClAKYBAAdzZXRUZXh0AQAbKExqYXZhL2xhbmcvQ2hhclNlcXVlbmNlOylWCgBHAKgMAKkAqgEADHBlcmZvcm1DbGljawEAAygpWgcArAEAFGphdmEvdXRpbC9BcnJheURlcXVlCgCrAAMHAK8BABlqYXZhL3V0aWwvSWRlbnRpdHlIYXNoTWFwCgCuAAMKAKsAsgwAswArAQADYWRkCgCrALUMALYAqgEAB2lzRW1wdHkKAKsAuAwAuQC6AQAEcG9sbAEAFCgpTGphdmEvbGFuZy9PYmplY3Q7CwC8AL0HAL4MAL8AKwEADWphdmEvdXRpbC9NYXABAAtjb250YWluc0tleQkAwQDCBwDDDADEAMUBABFqYXZhL2xhbmcvQm9vbGVhbgEABFRSVUUBABNMamF2YS9sYW5nL0Jvb2xlYW47CwC8AMcMADAAyAEAOChMamF2YS9sYW5nL09iamVjdDtMamF2YS9sYW5nL09iamVjdDspTGphdmEvbGFuZy9PYmplY3Q7CgBHAMoMAMsAoAEADWdldFZpc2liaWxpdHkKADUAzQwAzgDPAQAKcmVuZGVyTm9kZQEAJyhMYW5kcm9pZC92aWV3L1ZpZXc7KUxqYXZhL2xhbmcvU3RyaW5nOwcA0QEAFmFuZHJvaWQvdmlldy9WaWV3R3JvdXAKANAA0wwA1ACgAQANZ2V0Q2hpbGRDb3VudAoA0ADWDADXANgBAApnZXRDaGlsZEF0AQAWKEkpTGFuZHJvaWQvdmlldy9WaWV3OwoANQDaDADbAM8BAAxyZXNvdXJjZUlkT2YKADUA3QwA3gDPAQAGdGV4dE9mCgBHAOAMAOEA4gEAE2dldExvY2F0aW9uT25TY3JlZW4BAAUoW0kpVggA5AEABTxub2RlCADmAQAOIHJlc291cmNlLWlkPSIKADUA6AwA6QDqAQAKZXNjYXBlQXR0cgEAJihMamF2YS9sYW5nL1N0cmluZzspTGphdmEvbGFuZy9TdHJpbmc7CgBSAOwMAH0A7QEAHChDKUxqYXZhL2xhbmcvU3RyaW5nQnVpbGRlcjsIAO8BAAcgdGV4dD0iCADxAQAPIGNvbnRlbnQtZGVzYz0iCADzAQAKIGJvdW5kcz0iWwoAUgD1DAB9APYBABwoSSlMamF2YS9sYW5nL1N0cmluZ0J1aWxkZXI7CAD4AQACXVsKAEcA+gwA+wCgAQAIZ2V0V2lkdGgKAEcA/QwA/gCgAQAJZ2V0SGVpZ2h0CAEAAQACXSIIAQIBAAMgLz4KAEcBBAwBBQCgAQAFZ2V0SWQKAEcBBwwBCAEJAQAMZ2V0UmVzb3VyY2VzAQAhKClMYW5kcm9pZC9jb250ZW50L3Jlcy9SZXNvdXJjZXM7CgELAQwHAQ0MAQ4BDwEAHWFuZHJvaWQvY29udGVudC9yZXMvUmVzb3VyY2VzAQAPZ2V0UmVzb3VyY2VOYW1lAQAVKEkpTGphdmEvbGFuZy9TdHJpbmc7CgChAREMARIBEwEAB2dldFRleHQBABooKUxqYXZhL2xhbmcvQ2hhclNlcXVlbmNlOwoBFQEWBwEXDAC2ARgBABZhbmRyb2lkL3RleHQvVGV4dFV0aWxzAQAbKExqYXZhL2xhbmcvQ2hhclNlcXVlbmNlOylaCgBHARoMARsBEwEAFWdldENvbnRlbnREZXNjcmlwdGlvbgsBHQBkBwEeAQAWamF2YS9sYW5nL0NoYXJTZXF1ZW5jZQgBIAEAAmlkCgELASIMASMBJAEADWdldElkZW50aWZpZXIBADkoTGphdmEvbGFuZy9TdHJpbmc7TGphdmEvbGFuZy9TdHJpbmc7TGphdmEvbGFuZy9TdHJpbmc7KUkKACcBJgwBJwEoAQAGY2hhckF0AQAEKEkpQwgBKgEABSZhbXA7CAEsAQAEJmx0OwgBLgEABCZndDsIATABAAYmcXVvdDsIATIBAAUmIzM5OwgBNAEAAiYjAQATQ0FMTEJBQ0tfREVTQ1JJUFRPUgEAEkxqYXZhL2xhbmcvU3RyaW5nOwEADUNvbnN0YW50VmFsdWUBAAlNQVhfTk9ERVMBAAFJAwAAB9ABAARDb2RlAQAPTGluZU51bWJlclRhYmxlAQARaGFuZGxlQXBleFJlcXVlc3QBAC4oTGFuZHJvaWQvdmlldy9WaWV3O0xhbmRyb2lkL2NvbnRlbnQvSW50ZW50OylWAQANU3RhY2tNYXBUYWJsZQcBQQEAAltJBwFDAQACW1oBAApTb3Vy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
```
