<div align="center">

<img src="docs/images/hero-banner.png" alt="Desktop Hub · Office USB Edition" width="100%" />

# Desktop Hub · 工位双机与 AI 出击中控台

**旧手机变身公司工位生产力副屏 —— 单线 USB 闭环 · 双机资源监控 · AI 实时状态看板 · CC-Switch Token 雷达 · 无蓝牙电脑 USB 蓝牙耳机音频桥**

[![Branch](https://img.shields.io/badge/branch-office--usb-38e8ff?style=flat-square&logo=git&logoColor=white)](https://github.com/zbc-ly/desktop-hub/tree/office-usb)
[![Python](https://img.shields.io/badge/Python-3.12+-4afa99?style=flat-square&logo=python&logoColor=0b121b)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-127.0.0.1%20Local--Only-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Android APK](https://img.shields.io/badge/Android%20Shell-15%20KB%20Native%20AudioTrack-a4c639?style=flat-square&logo=android&logoColor=white)](#4-红米-9a-旧手机端部署与原生沉浸全屏-apk)
[![Windows Tray](https://img.shields.io/badge/Windows-Silent%20Tray%20%2B%20Autostart-58b8ff?style=flat-square&logo=windows&logoColor=white)](#快速上手)

[核心特性](#-核心特性) • [界面与实机展示](#-界面与实机展示) • [USB 蓝牙耳机音频桥](#-usb-蓝牙耳机音频桥为什么这么做--怎么实现的) • [系统架构](#-系统架构) • [快速上手](#-快速上手) • [接口与目录](#-接口与项目结构)

</div>

---

## 🎯 为什么单独做 `office-usb` 分支？

家里用平板可以随意走局域网 Wi-Fi 播音效，但**公司工位环境**有完全不同的痛点：内网隔离、防火墙弹窗、需要绝对静音、同时操作主力机 + 副机双终端跑 AI 编程任务。`office-usb` 专为**闲置旧手机（红米 9A，6.53 寸 20:9 横屏）+ USB 有线直连**量身打造：

| 对比维度 | 家里方案（`main` 分支 · 小米平板 6 Pro） | 公司方案（`office-usb` 分支 · 红米 9A 有线版） |
| :--- | :--- | :--- |
| **连接通道** | 局域网 Wi-Fi（绑定 `0.0.0.0`） | **USB + `adb reverse`**（后端仅监听 `127.0.0.1:8789`） |
| **内网与合规** | 需开放防火墙入站规则 | **零内网端口暴露**、不走公司 Wi-Fi、无防火墙弹窗 |
| **提醒策略** | 四扬声器音效 + 动效 | **完全静音**：完成时轻震动（`navigator.vibrate`）+ 屏幕边框高亮 |
| **双机与 AI 协同** | 单机监控 | **双机聚合**（`.245` + `.85`）+ **3 路 AI 实时状态卡** + **一键切窗/显示桌面** |
| **Token 统计** | — | 各自直连本机 **CC-Switch SQLite**（只读 10 分钟缓存），实时高亮今日 `M` 消耗 |
| **无蓝牙电脑音频** | — | **USB 蓝牙耳机音频桥**：借手机蓝牙听电脑声音（48kHz 无损 PCM → A2DP AAC，戴上即连、入盒即停） |
| **供电与作息** | 随拿随用 | USB 2.0 慢充，**电脑开机/唤醒自动亮屏进全屏，关机/休眠自动熄屏** |

---

## ✨ 核心特性

- **🔌 单线 USB 断线自愈闭环**：内置 `AdbGuard` 守护线程（3s 轮询），接口碰松重插后自动重建 `adb reverse tcp:8789 tcp:8789` 并拉起全屏界面；手机端访问 `127.0.0.1` 天然具备安全上下文。
- **🖥️ 左栏 35% · 双机硬件圆环 + Token 雷达**：
  - 主机（`.245`）与副机（`.85`）以 IP 尾段直接命名，双 SVG 环形表盘实时展示 **CPU（主频/线程）** 与 **RAM（已用/总量）**，高负载自动黄/红告警。
  - 顶部嵌入式 **今日消耗 Token（`M`）** 高亮条，各机独立只读查询 `~/.cc-switch/cc-switch.db`（按 `input_token_semantics` 精准归一化、每 10 分钟低频刷新、零值变动自动感知）。
  - 底部展示 Windows 事件日志解析的**今日最早开机时间**、实时网速/磁盘写入，右上角配有一键 **显示桌面（`Win+D`）** 快捷触控按钮。
- **⚡ 右栏 65% · 三路二次元 AI 出击看板**：
  - 实时追踪 **`.245 Antigravity`**、**`.85 Antigravity`**、**`.85 Codex (GPT)`** 运行态（待机 / 奔跑中 / 已完成 / 异常 / 离线），融合 Hook 事件 + 256 KB 尾部多会话日志解析，精准识别 Codex 桌面版长思考与完成事件。
  - 内置 **Gemini 娘** 与 **GPT 白龙娘** 六套透明背景多帧 **Animated WebP** 循环动效，针对红米 9A（Helio G25 / Chromium 97 WebView）零毛玻璃极致优化，全天冰凉不掉帧。
  - **点卡直达软件**：轻触任意 AI 卡片，自动将对应电脑上的 Antigravity / Codex 窗口从最小化或右下角系统托盘直接恢复并置顶（支持 MSIX `OpenAI.Codex_*`），若未启动则静默拉起。
- **🎧 电脑不支持蓝牙？借手机蓝牙连蓝牙耳机（戴上即连、入盒即停）**：
  - **核心原因：办公台式机本身不支持蓝牙，无法直连蓝牙耳机。** 既然桌面上红米 9A 已经常连 USB，直接把手机当成零成本「USB 蓝牙声卡桥」（实测 `beyerdynamic VERIO 200` 自动协商 `AAC` 立体声，清澈零电流声）。
  - 电脑端通过 **Windows WASAPI Loopback** 免驱抓声，经现有 USB 隧道传输 **48 kHz / 16-bit 无损 PCM（1536 kbps）**，红米 9A 原生 `AudioTrack` 播放；**蓝牙耳机一连上自动开启传声、放回耳机盒自动停播**（绝不在办公室意外外放）。
- **🕒 专注时钟屏保**：轻触顶部居中时间胶囊，一键切换极简黑底大字号专注时钟；轻触屏幕任意位置秒回监控。
- **🔋 开关机全自动电源联动 & 无黑窗托盘**：
  - 主力机 [tray.py](tray.py) 监听 Win32 `WM_QUERYENDSESSION` / `WM_ENDSESSION` / `WM_POWERBROADCAST`：开机/唤醒自动亮屏打开，关机/休眠/退出托盘立即熄屏。
  - 副机 [agent.py](agent.py) 打包为 **无 CMD 黑窗的系统托盘单文件 `hub-agent.exe`**，主副机托盘右键菜单均内置 **「☑ 开机自启动」** 一键开关与「立即刷新 Token 统计」。

---

## 🖼️ 界面与实机展示

### 1. 全状态主看板（奔跑中 · 待机中 · 已完成）

> 左侧 35% 紧凑展示双机今日消耗 Token（`M`）、CPU / RAM 环形表盘、今日开机时间与一键显示桌面；右侧 65% 三张竖卡同时呈现 **奔跑冲刺**、**摸鱼待机** 与 **完成庆祝** 状态。

<div align="center">
  <img src="docs/images/ui-showcase-states.png" alt="全状态主看板" width="96%" />
</div>

### 2. 红米 9A 物理机实拍截图（`adb screencap` 原图）

> 真实运行在 **红米 9A（800×360 逻辑横屏）** 原生沉浸全屏壳中的实时画面：顶部已自动点亮绿色 **`🎧 蓝牙传声`**（连接 `beyerdynamic VERIO 200`），双机实时监控与今日 Token 同步呈现。

<div align="center">
  <img src="docs/images/live-redmi9a.png" alt="红米 9A 实机运行截图" width="96%" />
</div>

### 3. 二次元 AI 角色多帧 Animated WebP 状态库

> 每位角色均包含 **待机 / 奔跑 / 完成** 三态循环透明动效（非静态贴图），任务从 `running → done` 切换时自动切换庆祝动画并触发桌面轻震动。

<div align="center">
  <img src="docs/images/mascot-sprites.png" alt="AI 角色多帧状态库" width="96%" />
</div>

### 4. 专注时钟屏保模式

> 轻触顶部时钟胶囊进入极简纯黑专注时钟，午休或深度编码免打扰；轻触任意区域瞬间返回双机监控。

<div align="center">
  <img src="docs/images/zen-clock-mode.png" alt="专注时钟模式" width="76%" />
</div>

---

## 🎧 USB 蓝牙耳机音频桥：为什么这么做 & 怎么实现的

> **一句话说清为什么做这个**：**因为公司电脑不支持蓝牙，没法直接连蓝牙耳机。** 既然工位上已经插着一台自带蓝牙的红米 9A，干脆直接把手机变成电脑的「有线蓝牙音频桥」，**不买新硬件、不装虚拟声卡驱动、不走公司 Wi-Fi**，让无蓝牙台式机直接用上蓝牙耳机。

<div align="center">
  <img src="docs/images/audio-bridge-architecture.png" alt="USB 蓝牙耳机音频桥架构与工程决策" width="100%" />
</div>

### 为什么这么做？
- **根本原因：电脑不支持蓝牙**：公司台式机主板本身没有蓝牙模块，想在工位戴蓝牙耳机听歌、看视频、听微信语音或开会根本连不上；而一直用 USB 线插在电脑上的红米 9A 天生自带蓝牙，刚好把手机的蓝牙能力「借」给电脑。
- **零成本复用现有 USB 隧道**：不需要另买蓝牙适配器，也不用装带广告或走 Wi-Fi 易被内网隔离拦住的第三方音频转发软件——直接复用现有的 `adb reverse tcp:8789` 隧道，立刻多出一条 **1536 kbps 无损 USB 音频通道**。
- **和监控屏融为一体**：戴上耳机自动传声、放回耳机盒自动断开防外放，不需要额外开软件、不需要手动点连接。

### 它是怎么实现的？（四段式全链路）

```mermaid
sequenceDiagram
    autonumber
    participant Win as Windows 主力机 (.245)
    participant Srv as FastAPI + AudioBridge (127.0.0.1:8789)
    participant Apk as 红米 9A 原生壳 (Hub.java AudioTrack)
    participant BT as 蓝牙耳机 (VERIO 200 · A2DP AAC)

    BT-->>Apk: 蓝牙耳机连上手机 (AudioDeviceCallback)
    Apk->>Srv: 自动发起 GET /api/audio/stream (经 USB adb reverse)
    Srv->>Win: 按需开启 WASAPI Loopback (10ms 回调, 48kHz/16-bit/立体声)
    Srv-->>Apk: 响应头 X-Audio-Rate/Channels + 严格 4 字节对齐无损 PCM 流
    loop 持续低延迟播放
        Win->>Srv: 实时系统音频帧 (活跃期 100ms 宽限不插静音)
        Srv->>Apk: 1536 kbps 原始 PCM (零编解码压缩)
        Apk->>Apk: carry 余字节 4 字节对齐 → 140ms 平滑 AudioTrack
        Apk->>BT: Android USAGE_MEDIA → A2DP AAC 立体声输出
    end
    BT-->>Apk: 耳机入盒断开蓝牙
    Apk->>Srv: 自动断开 HTTP 流 (防止手机外放社死)
    Srv->>Win: 无订阅客户端 → 立即释放 WASAPI (回到 0% CPU)
```

### 实测踩坑与关键工程优化
1. **为什么直接传原始 PCM 而不做 Opus/MP3 压缩？**
   - USB 2.0 理论带宽 480 Mbps，`48 kHz / 16-bit / 立体声` 未压缩 PCM 仅占 **192 KB/s（1.5 Mbps）**，连 USB 带宽的 1% 都不到；
   - 省去两端编解码既换来 **电脑 → 手机 100% 无损原声**，也避免红米 9A 弱算力 Helio G25 解码发烫。
2. **为什么必须放进原生 [Hub.java](android/Hub.java) `AudioTrack`，而不是网页 WebAudio？**
   - 网页播放受浏览器手势激活限制、容易因 JS GC 爆音，且无法感知系统蓝牙设备插拔；
   - 原生 `AudioTrack` 跑在 `THREAD_PRIORITY_URGENT_AUDIO` 独立线程，结合 `AudioManager.AudioDeviceCallback` 与 `BluetoothA2dp` Profile 代理实现三大体验：
     - **戴上即连、入盒即停**：耳机连上自动开播，断开自动停播防外放；
     - **多点耳机和平共处（智能静音释放 A2DP）**：电脑静音超过 `2.5s` 自动 `pause/flush` 暂停 `AudioTrack`，让蓝牙 `AudioOut` 进入 `Standby: yes` 释放通道给你的主力手机；电脑一出声瞬间唤醒；
     - **离位返回自动回连**：持久化记住上次连接的蓝牙耳机 MAC（如 `beyerdynamic VERIO 200`），离位断开后后台每 `20s` 温和尝试 A2DP 回连，也可轻触顶栏 **`🎧 重连耳机`** 一键拉回。
3. **如何彻底消灭「大电流声 / 咔哒杂音」？**
   - **TCP 4 字节 PCM 帧对齐**：16-bit 立体声每帧 4 字节，`InputStream.read()` 任意拆包一旦差 1 字节就会让高低字节错位变成刺耳电流白噪。我们在服务端按帧打包，并在安卓端加入 `carry` 余字节拼接缓冲，保证写入 `AudioTrack` 的每笔数据严格 4 字节对齐；
   - **100ms 活跃宽限期**：WASAPI 回调在真实播放时偶尔会抖动 0.5ms，过去超时立刻塞 20ms 静音会在正弦波中间切出噪点；改为 **10ms 回调 + 100ms 活跃宽限期** 后，440 Hz 连续正弦波实测 **零丢帧、零跳变**；
   - **平滑缓冲适配**：针对 Helio G25 与蓝牙 A2DP（44.1 kHz 重采样）采用 `140ms` 常规混音缓冲（关闭易欠载的 `LOW_LATENCY` 标志），`AudioFlinger` 实测 `underrun = 0`。
4. **最佳音质设置建议**
   - Windows 播放设备保持默认 **`16 位，48000 Hz`**，把 **Windows 系统主音量拉到 `100%`**（让 WASAPI Loopback 捕获完整 16-bit 动态范围，避免系统音量过低 + 手机蓝牙音量过低叠加导致 `-45 dB` 衰减），平时只用**手机音量键或耳机触控**调节音量即可。

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    subgraph Phone["📱 红米 9A（800×360 横屏）"]
        APK["15 KB 原生 WebView + AudioTrack APK<br/>local.desktophub.office/.Hub<br/>沉浸全屏 · 常亮 · 蓝牙自动传声"]
        BT["🎧 蓝牙耳机<br/>A2DP AAC 立体声"]
        APK -- "蓝牙音频" --> BT
    end

    subgraph Primary["💻 主力机（.245 · Windows）"]
        TRAY["tray.py 系统托盘 + PowerWatcher<br/>开关机/休眠自动亮熄屏 · 开机自启"]
        API["FastAPI 本地回环服务<br/>仅绑定 127.0.0.1:8789<br/>Host/Origin 严格校验 · WS 1s 推送"]
        ADB["AdbGuard 守护线程<br/>3s 拔插自愈 · adb reverse"]
        LMON["本机采集与音频桥<br/>CPU/RAM/Hz/开机时间 · Antigravity<br/>CC-Switch SQLite (10m 缓存)<br/>WASAPI Loopback 无损音频流"]
        TRAY --> API
        TRAY --> ADB
        API --> LMON
    end

    subgraph Secondary["🖥️ 副机（.85 · Windows）"]
        AGENT["hub-agent.exe 无黑窗托盘<br/>0.0.0.0:8790 · 开机自启<br/>1s 后台缓存 · 0ms 响应"]
        RMON["副机采集与切窗<br/>CPU/RAM/Hz/开机时间<br/>Antigravity + Codex 日志<br/>CC-Switch SQLite · Win32 托盘唤醒"]
        AGENT --> RMON
    end

    APK <== "USB 数据线<br/>adb reverse tcp:8789" ==> ADB
    APK <== "WebSocket /ws + REST<br/>http://127.0.0.1:8789" ==> API
    API <== "局域网内读指标 & 切窗/显桌<br/>HTTP :8790 (3次离线防抖)" ==> AGENT
```

### 安全与合规设计
- **严格回环绑定**：主力机后端固定监听 `127.0.0.1:8789`，所有 HTTP / WebSocket 请求校验 `Host` 与 `Origin`，绝不暴露到公司局域网。
- **白名单操作**：远程/本地切窗接口严格限定白名单应用（`antigravity` / `codex`）与 `Win+D` 显示桌面，不执行任意命令。
- **只读无锁访问**：读取 CC-Switch 数据库统一使用 SQLite URI `mode=ro`（2s 超时），绝不阻塞或干扰运行中的 CC-Switch 客户端。

---

## 🚀 快速上手

### 1. 环境准备（主力机 `.245`）

```powershell
git clone -b office-usb https://github.com/zbc-ly/desktop-hub.git
cd desktop-hub
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
```

- 将 Android `platform-tools`（含 `adb.exe`）放入项目根目录 `platform-tools/`（或加入系统 `PATH` / `HUB_ADB` 环境变量）。
- 如需自定义副机 IP、端口或安全 Token，复制 [office.example.json](office.example.json) 为 `office.json` 修改（默认指向 `192.168.1.85:8790`）。

### 2. 启动主力机系统托盘（推荐）

双击根目录 [start.bat](start.bat) 即可无黑窗驻留右下角托盘（调试可加 `--console`）：

```powershell
.\start.bat
```

右键右下角绿色托盘图标即可操作：
- **查看 USB 连接状态**（双击图标直达）
- **唤醒并打开手机全屏** / **立即熄灭手机屏幕**
- **立即刷新 Token 统计**
- **☑ 开机自启动**（勾选写入当前用户注册表 `HKCU\...\Run`，免管理员权限）

### 3. 副机（`.85`）部署无黑窗托盘探针

在主力机一键打包单文件无黑窗 EXE（内含图标、托盘菜单与 SQLite 依赖）：

```powershell
.\.venv\Scripts\pyinstaller.exe --onefile --windowed --clean --name hub-agent `
  --icon server/hub.ico --add-data "server/hub.ico;server" `
  --hidden-import pystray._win32 --distpath . agent.py
```

将生成的 `hub-agent.exe` 复制到副机任意目录双击运行：
- 零 CMD 黑窗，直接常驻右下角托盘；
- 右键托盘图标勾选 **「☑ 开机自启动」** 即可重启自动后台运行（移动 EXE 目录后会自动更新自启路径）；
- 也可直接源码调试运行：`python agent.py --port 8790 --no-tray`（可选 `--token <密钥> --allow <主力机IP>`）。

### 4. 红米 9A（旧手机端）部署与原生沉浸全屏 APK

**手机端一次性设置（开发者选项）**：
1. 打开 **USB 调试**、**USB 安装**；
2. 打开 **不锁定屏幕（充电时屏幕不会休眠）** 与 **直接进入系统（关闭锁屏密码）**；
3. 关闭三项系统动画缩放，保持低功耗流畅；
4. 在手机系统蓝牙里配对你的蓝牙耳机（后续戴上耳机自动连上手机，App 会自动进入 **`🎧 蓝牙传声`**，放回耳机盒自动停播）。

**构建并安装 15 KB 零 Gradle 原生全屏与音频壳**（锁定横屏、隐藏状态栏/导航条、屏幕常亮、断线自动重试、原生 `AudioTrack` 蓝牙传声）：

```powershell
.\.venv\Scripts\python.exe android\build.py
.\platform-tools\adb.exe install -r web\desktop-hub-office.apk
```

插上带数据传输功能的 Micro-USB 线，主力机 `AdbGuard` 会在 3 秒内自动建立隧道并拉起全屏控制台。

---

## ⚙️ 配置与进阶

<details>
<summary><b>📄 <code>office.json</code> 双机配置示例</b></summary>

```json
{
  "localName": "",
  "remote": {
    "name": "",
    "host": "192.168.1.85",
    "port": 8790,
    "token": "",
    "timeout": 2.0
  }
}
```
> `localName` / `remote.name` 留空时默认直接使用 IP 尾段（如 `.245` / `.85`），界面最简洁。

</details>

<details>
<summary><b>🪝 安装 Antigravity 生命周期 Hook（毫秒级状态同步）</b></summary>

运行脚本将非阻塞上报钩子写入 `~/.gemini/config/hooks.json`，结合底层日志解析实现双保险：

```powershell
.\.venv\Scripts\python.exe scripts\install_hooks.py
```

</details>

<details>
<summary><b>📊 CC-Switch Token 统计说明</b></summary>

- 默认读取当前用户的 `~/.cc-switch/cc-switch.db`（可通过环境变量 `CC_SWITCH_DB` 自定义路径）。
- 兼容 `proxy_request_logs` 与 `usage_daily_rollups`，严格按 CC-Switch 的 `input_token_semantics`（`0 / 1 / 2`）避免缓存 Token 重复计算。
- 每 **10 分钟（600s）** 后台刷新一次；跨零点自动重置，若启动初值为 `0` 且检测到数据库变动会即时刷新一次。

</details>

---

## 📡 接口与项目结构

### 主要接口

| 端 | 方法 & 路径 | 说明 |
| :--- | :--- | :--- |
| 主力机 `:8789` | `WS /ws` | 1 秒推送双机资源、AI 三卡状态、今日 Token 与 ADB 隧道状态 |
| 主力机 `:8789` | `GET /api/health` | 本机/副机连通性、Token 缓存、AI 卡与 ADB 健康快照 |
| 主力机 `:8789` | `POST /api/ai/focus` | 恢复/置顶/启动对应主机上的 `antigravity` 或 `codex` |
| 主力机 `:8789` | `POST /api/desktop` | 触发主机或副机一键显示桌面（`Win+D`） |
| 主力机 `:8789` | `POST /api/ai/event` | 接收本机 Antigravity Hook 实时事件 |
| 主力机 `:8789` | `GET /api/audio/status` | 查询本机 WASAPI Loopback 设备、采样率与当前传声客户端数 |
| 主力机 `:8789` | `GET /api/audio/stream` | 流式推送 48kHz / 16-bit 立体声无损 PCM 供手机端 `AudioTrack` 播放 |
| 副机 `:8790` | `GET /metrics` | 0ms 返回后台缓存的副机硬件、AI 状态与 CC-Switch Token |
| 副机 `:8790` | `POST /focus` · `POST /desktop` | 副机窗口置顶/托盘唤醒/启动与显示桌面 |

### 项目目录

```text
desktop-hub/
├── tray.py                     # 主力机 Windows 托盘入口（含开关机电源监听与自启开关）
├── agent.py                    # 副机独立探针（无黑窗托盘 EXE 源码，内置自启与日志轮转）
├── start.bat                   # 主力机一键启动脚本
├── office.example.json         # 双机配置模板
├── tests.py                    # 单元测试套件（12 项全覆盖）
├── server/
│   ├── main.py                 # FastAPI 本地回环服务、WS 推送与 PCM 音频流接口
│   ├── machine.py              # 本机 CPU/RAM/IO/刷新率/开机时间/Token 采样
│   ├── remote.py               # 副机 HTTP 拉取（3 次离线防抖）与切窗转发
│   ├── ai_tracker.py           # Antigravity + Codex 桌面版双通道状态追踪引擎
│   ├── token_usage.py          # CC-Switch SQLite 只读统计与 10 分钟缓存
│   ├── audio_bridge.py         # Windows WASAPI Loopback 免驱音频捕获与广播器
│   ├── launcher.py             # Win32 托盘唤醒、强制置顶与 MSIX Codex 启动器
│   ├── adb_guard.py            # USB ADB 断线自愈守护与手机亮/熄屏控制
│   ├── autostart.py            # Windows HKCU Run 注册表开机自启管理
│   └── hub.ico                 # 应用与托盘图标
├── web/
│   ├── index.html              # 零构建极简暗色前端（800×360 适配）
│   ├── style.css               # 环形表盘 + Token 高亮条 + 蓝牙按钮 + AI 竖卡
│   ├── app.js                  # ES2018 原生脚本（Chromium 97 兼容）
│   └── sprites/                # Gemini 娘 & GPT 白龙娘 6 套透明 Animated WebP
├── android/
│   ├── Hub.java                # 15 KB 零 Gradle 原生沉浸全屏 + AudioTrack 蓝牙传声壳
│   ├── AndroidManifest.xml     # 横屏锁定与硬件加速配置
│   └── build.py                # 一键编译签名 APK 脚本
├── scripts/
│   ├── agy_hook.py             # Antigravity 非阻塞事件上报脚本
│   ├── install_hooks.py        # 自动注入 hooks.json
│   └── install_startup.py      # 命令行开机自启辅助脚本
└── docs/images/                # README 展示图与实机截图
```

---

## 🧪 运行测试

```powershell
.\.venv\Scripts\python.exe -m unittest tests.py -v
```

涵盖本地回环 Host/Origin 守卫、WebSocket 双机与 AI 三卡推送、Codex 长思考/完成日志解析、CC-Switch 三种语义 Token 统计与缓存、WASAPI 音频桥声道归一化与接口保护、ADB 隧道与熄屏控制、以及 Windows 注册表开机自启动全链路。
