<div align="center">

<img src="docs/images/loft-day.png" alt="Desktop Hub · 阳光阁楼二次元 AI 桌面小屋" width="100%" />

# Desktop Hub · 阳光阁楼二次元 AI 桌面小屋

**旧手机变身真实生活着的 AI 桌宠小屋 —— 9 层手绘阁楼场景 · 24h 昼夜连续光影 · 8 种窗外实况天气 · 逐帧行走/触屏拖拽 · 双机监控 · 无蓝牙电脑 USB 蓝牙耳机音频桥**

[![Branch](https://img.shields.io/badge/branch-office--usb-c96b3b?style=flat-square&logo=git&logoColor=white)](https://github.com/zbc-ly/desktop-hub/tree/office-usb)
[![Python](https://img.shields.io/badge/Python-3.12+-5e8450?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-127.0.0.1%20Local--Only-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Android APK](https://img.shields.io/badge/Android%20Shell-15%20KB%20Native%20AudioTrack-a4c639?style=flat-square&logo=android&logoColor=white)](#4-红米-9a-旧手机端部署与原生沉浸全屏-apk)
[![Tests](https://img.shields.io/badge/Unit%20Tests-14%2F14%20Passing-467837?style=flat-square)](#🧪-运行测试)

**实拍场景切换：** [☀️ 白天晴朗](#preview-day) | [❄️ 雪夜胡桃木](#preview-night) | [🎬 移动与拖拽动图](#preview-motion) | [🌧 窗边天气日历](#preview-weather) | [📓 阁楼手账设置](#preview-settings) | [🚨 异常提醒](#preview-error)

[核心特性](#-核心特性) · [9 层渲染与角色系统](#-9-层分层渲染与桌宠角色系统) · [USB 蓝牙耳机音频桥](#-usb-蓝牙耳机音频桥为什么这么做--怎么实现的) · [系统架构](#-系统架构) · [快速上手](#-快速上手) · [接口与目录](#-接口与项目结构)

</div>

---

## 🖼️ 实机效果画廊（点击上方目录或下方标题展开 / 折叠切换）

> 以下全部为 **红米 9A（1600×720，20:9 横屏）** 物理真机运行实拍与实录，无任何后期 PS。

<a id="preview-day"></a>
<details open>
<summary><b>☀️ 白天晴朗 · 轻量 NPC 名牌 + 严格对齐浅木监控栏（点击收起 / 展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-day.png" alt="白天晴朗实拍" width="98%" />
</p>
<p align="center"><sub>清晨至午后明亮自然光、斜射窗格光斑、桌下三花猫打盹、轻量游戏 NPC 悬浮名牌、底部 20% 浅枫木对齐双机监控栏（已去除刷新率冗余信息）</sub></p>
</details>

<a id="preview-night"></a>
<details>
<summary><b>❄️ 雪夜模式 · 深胡桃木底栏 + 提灯暖光 + 窗外飘雪与月光（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-night-snow.png" alt="雪夜胡桃木实拍" width="98%" />
</p>
<p align="center"><sub>雪花严格限制在透明窗洞后方（绝不穿透室内）；夜晚提灯自动点亮暖光晕，底部监控栏同步切换为深胡桃木暖棕配色，关灯不刺眼</sub></p>
</details>

<a id="preview-motion"></a>
<details open>
<summary><b>🎬 角色真实逐帧移动 & 300ms 触屏拾取拖拽实录（点击收起 / 展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-walk-drag.gif" alt="角色行走与触屏拖拽实录 GIF" width="96%" />
</p>
<p align="center"><sub>真实 1600×720 触屏实录：逐帧步频奔跑 → 长按拾起 Codex 双脚离地悬空惯性摆动 → 靠近家具亮起暖色虚线高亮 → 松手重力下落屈膝缓冲 → 三花猫自主走近互动 → 主力机角色绕桌通道跑回工位办公</sub></p>
</details>

<a id="preview-weather"></a>
<details>
<summary><b>🌧 窗边天气日历 · 实时北京天气 + 3 日预报 + 8 种天气预览（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-weather-calendar.png" alt="窗边天气日历弹窗" width="96%" />
</p>
<p align="center"><sub>轻触落地窗或黑板天气胶囊即可打开窗边天气日历：支持中文城市切换（默认北京）与 8 种天气自由叠加任意昼夜时段</sub></p>
</details>

<a id="preview-settings"></a>
<details>
<summary><b>📓 阁楼手账设置 · 帧率档位 / 特效质量 / 昼夜与天气预览 / 环境音（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-notebook-settings.png" alt="阁楼手账设置弹窗" width="96%" />
</p>
<p align="center"><sub>内置 15 / 30 / 60 FPS 分档与特效质量开关，默认红米 30 FPS 低功耗长期常亮挂机</sub></p>
</details>

<a id="preview-error"></a>
<details>
<summary><b>🚨 任务异常提醒 · 抱头晕眼动画 + 红色感叹号 + 图钉提醒纸（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-error-state.png" alt="任务异常状态实拍" width="96%" />
</p>
<p align="center"><sub>真实捕捉任务中断或异常状态：角色立刻切换抱头晕眼动画并冒出红色感叹号，点击查看报错详情并一键切到对应软件排查</sub></p>
</details>

---

## 🎯 为什么做 `office-usb` 阳光阁楼版？

公司工位往往有**内网隔离、不能外放声音、双机（主力机 + 副机）协同跑 AI 编程、以及台式机没有蓝牙**四大痛点。`office-usb` 把闲置旧手机（红米 9A，20:9 横屏）通过单根 USB 数据线变成一间**真实生活着的二次元 AI 桌面小屋**：

| 维度 | 传统监控仪表盘 | 阳光阁楼 AI 桌面小屋（当前版本） |
| :--- | :--- | :--- |
| **日常观感** | 大面积深色卡片、割裂冰冷 | **80% 日系手绘治愈动态阁楼 + 20% 一体化木质桌沿底栏** |
| **环境沉浸** | 静态固定背景 | **24 小时连续昼夜渐变 + 8 种窗外实时天气**（雨夜/雪夜/黄昏小雨自由组合） |
| **AI 角色表现** | 静态卡片贴图 | **3 位独立角色 × 16 套逐帧动作**：起身→转身→逐帧走/跑→缓冲落座、绕桌避障、前后景真实遮挡 |
| **交互体验** | 只能机械点按钮 | **桌宠级 300ms 触屏拎起拖拽**（悬空摆动、家具暖光高亮、落点自动互动）+ 点击状态文字弹工作便签 |
| **夜间护眼** | 固定亮/暗色 | 提灯自动亮起暖光晕，**底栏自动切换深胡桃木色**，深夜柔和不刺眼 |
| **无蓝牙电脑音频** | — | **USB 蓝牙耳机音频桥**：借红米蓝牙听电脑原声（48kHz PCM → A2DP AAC + Windows 静音键实时同步） |

---

## ✨ 核心特性

- **🏡 真实 9 层分层阁楼场景**：
  - 窗外天空/日月星辰/流星/城市灯火/树影与 **8 种天气粒子（晴、阴、小雨、暴雨、雷雨闪电、下雪积雪、大雾、大风）** 严格渲染在透明窗洞后方，物理杜绝雨雪穿透室内。
  - 天气数据由主力机后端 [server/weather.py](server/weather.py) 通过免 Key 的 Open-Meteo 代理缓存（20 分钟 TTL，默认 **北京**），红米 9A 仅靠 USB 无 Wi-Fi 也能实时同步。
- **🐱 3 位辨识度鲜明的 AI 角色 + 桌下三花猫**：
  - **`.245 Antigravity`**：白卫衣猫爪紫发猫耳娘；
  - **`.85 Antigravity`**：薄荷针织衫 + 金星发卡紫发猫耳娘；
  - **`.85 Codex`**：银发金桂冠白衣精灵娘；
  - 各自拥有独立的双层状态机：真实业务态（思考 / 执行 / 冲刺 / 等待确认 / 完成 / 异常 / 离线）绝对优先，空闲时错峰自主生活（看窗听雨赏雪、浇水、翻书、逗猫、窝懒人沙发、深夜犯困睡觉）。
  - 同步升级 [server/ai_tracker.py](server/ai_tracker.py)：支持 `waiting` 真实确认信号、精准动作分类，并修复单行 >256 KB 超大 JSONL 日志尾部截断问题。
- **🏷️ 轻量游戏 NPC 悬浮信息 + 场景化弹窗**：
  - 去掉厚重漫画框与彩色胶囊堆砌，空闲仅显示细描边名牌与偶发 `Zzz / ♪ / 🐟 / ☕` 图标；工作态显示半透精简条与 3px 进度线；移动/拖拽时自动隐去或精简。
  - 6 类弹窗全部融入阁楼世界观：**窗边天气日历**、**阁楼手账设置**、**笔记本屏幕设备详情**、**胶带工作便签**、**红色图钉异常提醒**、**复古电子专注钟**。
- **📊 底部 20% 昼夜自适应木质双机监控栏**：
  - 严格 7 列对齐展示两台电脑的 `设备 IP`、`今日 Token (M)`、`CPU % + 主频/线程 + 极细使用率条`、`RAM % + 已用/总量 + 极细使用率条`、`今日最早开机时间`、`下行网速 / 磁盘写速` 与一键 **`显示桌面 (Win+D)`**。
- **🎧 无蓝牙电脑 USB 蓝牙耳机音频桥（含 Windows 任务栏静音联动）**：
  - 主力机无蓝牙也能用蓝牙耳机（实测 `beyerdynamic VERIO 200` A2DP AAC 立体声零电流声）：戴上即连、入盒即停、多点静音 2.5s 自动释放 A2DP、3 阶段 `4 B/s` 深空闲保活、以及 Windows 任务栏点击 `🔇 静音` 瞬间停推音频。
- **🔋 开关机全自动电源联动 & 无黑窗托盘**：
  - 主力机 [tray.py](tray.py) 监听 Win32 电源事件（开机自动亮屏打开、关机/休眠自动熄屏）；副机 [agent.py](agent.py) 支持打包为无 CMD 黑窗托盘 `hub-agent.exe`，均内置「☑ 开机自启动」。

---

## 🧩 9 层分层渲染与桌宠角色系统

```text
L1 天空远景层 (Canvas 15FPS) ──► 24h 连续插值天空、日月轨道、星辰闪烁、流星
L2 天气粒子层 (Canvas 15FPS) ──► 晴云/斜雨/玻璃水滴/飘雪积雪/雾气/雷电（严格窗外）
L3 窗外远景层 (Canvas 15FPS) ──► 远处城市窗灯 + 随风摇摆树冠剪影
L4 室内建筑层 (Alpha WebP)   ──► 透明镂空木质阁楼底图（窗洞真透明）
L5 家具遮挡层 (独立分层)      ──► 书架/绿植/提灯/电子钟/三花猫 + 桌面遮挡 + 沙发前缘遮挡
L6 角色动画层 (GPU 30FPS)    ──► 3 位角色 × 16 套动作图集 + 绕桌寻路 + 300ms 触屏拖拽物理
L7 前景装饰层 (Alpha WebP)   ──► 前景黑胶角与绿植景深
L8 环境光影层 (Canvas 10FPS) ──► 随时间旋转的斜射光斑、尘埃、杯子热气、屏幕微光、提灯暖晕
L9 轻量化 UI 层 (HTML/CSS)   ──► 游戏 NPC 悬浮名牌、墙面黑板控件、底部昼夜胡桃木双机栏
```

- **红米 9A 低功耗优化**：零重型游戏引擎、零 `backdrop-filter` 模糊、全部角色位移与拖拽走 GPU `translate3d`（零每帧 DOM 回流），角色 30 FPS / 天气 15 FPS / 光影 10 FPS 独立分频，全部 58 个视觉素材合计仅 **1.13 MB**。

---

## 🎧 USB 蓝牙耳机音频桥：为什么这么做 & 怎么实现的

> **一句话说清为什么做这个**：**因为公司电脑不支持蓝牙，没法直接连蓝牙耳机。** 既然工位上已经插着一台自带蓝牙的红米 9A，干脆直接把手机变成电脑的「有线蓝牙音频桥」，**不买新硬件、不装虚拟声卡驱动、不走公司 Wi-Fi**，让无蓝牙台式机直接用上蓝牙耳机。

<div align="center">
  <img src="docs/images/audio-bridge-architecture.png" alt="USB 蓝牙耳机音频桥架构与工程决策" width="100%" />
</div>

### 四段式全链路实现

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
        Win->>Srv: 实时系统音频帧（检测 Windows 静音键，静音立即停推）
        Srv->>Apk: 1536 kbps 原始 PCM（空闲 2.8s 后降为 4 B/s 深省电保活）
        Apk->>Apk: carry 余字节 4 字节对齐 → 140ms 平滑 AudioTrack
        Apk->>BT: Android USAGE_MEDIA → A2DP AAC 立体声输出
    end
    BT-->>Apk: 耳机入盒断开蓝牙
    Apk->>Srv: 自动断开 HTTP 流（防止手机外放）
    Srv->>Win: 无订阅客户端 → 立即释放 WASAPI（回到 0% CPU）
```

- **彻底消灭电流声**：服务端帧对齐 + 安卓端 `carry` 余字节 4 字节对齐 + 100ms 活跃宽限期 + 140ms 平滑缓冲（`underrun = 0`）。
- **多点耳机和平共处**：静音 2.5s 自动暂停 `AudioTrack` 让蓝牙通道进入 `Standby: yes` 让位给个人手机；离位返回每 20s 后台温和自动回连；Windows 任务栏点静音 `🔇` 通过 `IAudioEndpointVolume::GetMute()` 立即同步停推。
- **最佳音质建议**：Windows 播放设备保持默认 `16 位 48000 Hz` 且系统音量拉到 `100%`，平时直接用手机音量键或耳机触控调节音量。

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    subgraph Phone["📱 红米 9A（1600×720 20:9 横屏）"]
        APK["15 KB 原生 WebView + AudioTrack APK<br/>local.desktophub.office/.Hub<br/>阳光阁楼 9 层渲染 · 蓝牙自动传声"]
        BT["🎧 蓝牙耳机<br/>A2DP AAC 立体声"]
        APK -- "蓝牙音频" --> BT
    end

    subgraph Primary["💻 主力机（.245 · Windows）"]
        TRAY["tray.py 系统托盘 + PowerWatcher<br/>开关机/休眠自动亮熄屏 · 开机自启"]
        API["FastAPI 本地回环服务<br/>仅绑定 127.0.0.1:8789<br/>Host/Origin 严格校验 · WS 1s 推送"]
        ADB["AdbGuard 守护线程<br/>3s 拔插自愈 · adb reverse"]
        LMON["本机采集 · 天气代理 · 音频桥<br/>CPU/RAM/IO/开机时间 · Antigravity<br/>CC-Switch SQLite · Open-Meteo 天气<br/>WASAPI Loopback + 静音键同步"]
        TRAY --> API
        TRAY --> ADB
        API --> LMON
    end

    subgraph Secondary["🖥️ 副机（.85 · Windows）"]
        AGENT["hub-agent.exe 无黑窗托盘<br/>0.0.0.0:8790 · 开机自启<br/>1s 后台缓存 · 0ms 响应"]
        RMON["副机采集与切窗<br/>CPU/RAM/IO/开机时间<br/>Antigravity + Codex 日志<br/>CC-Switch SQLite · Win32 托盘唤醒"]
        AGENT --> RMON
    end

    APK <== "USB 数据线<br/>adb reverse tcp:8789" ==> ADB
    APK <== "WebSocket /ws + REST<br/>http://127.0.0.1:8789" ==> API
    API <== "局域网内读指标 & 切窗/显桌<br/>HTTP :8790 (3次离线防抖)" ==> AGENT
```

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
- 如需自定义副机 IP 或默认天气城市（默认 `北京`），复制 [office.example.json](office.example.json) 为 `office.json` 修改，或直接在页面点窗户切换城市。

### 2. 启动主力机系统托盘（推荐）

双击根目录 [start.bat](start.bat) 无黑窗驻留右下角托盘（右键可切换「☑ 开机自启动」、查看 USB 状态、手动亮/熄屏与刷新 Token）：

```powershell
.\start.bat
```

### 3. 副机（`.85`）部署无黑窗托盘探针

```powershell
.\.venv\Scripts\pyinstaller.exe --onefile --windowed --clean --name hub-agent `
  --icon server/hub.ico --add-data "server/hub.ico;server" `
  --hidden-import pystray._win32 --distpath . agent.py
```

将生成的 `hub-agent.exe` 复制到副机双击运行，右键托盘勾选 **「☑ 开机自启动」** 即可零黑窗常驻后台。

### 4. 红米 9A（旧手机端）部署与原生沉浸全屏 APK

手机开发者选项开启 **USB 调试**、**不锁定屏幕（充电常亮）** 并配对蓝牙耳机后，构建并安装原生壳：

```powershell
.\.venv\Scripts\python.exe android\build.py
.\platform-tools\adb.exe install -r web\desktop-hub-office.apk
```

---

## ⚙️ 配置与进阶

<details>
<summary><b>📄 <code>office.json</code> 双机与天气配置示例</b></summary>

```json
{
  "localName": "",
  "weather": {
    "city": "北京"
  },
  "remote": {
    "name": "",
    "host": "192.168.1.85",
    "port": 8790,
    "token": "",
    "timeout": 2.0
  }
}
```

</details>

<details>
<summary><b>🪝 安装 Antigravity 生命周期 Hook（毫秒级状态同步）</b></summary>

```powershell
.\.venv\Scripts\python.exe scripts\install_hooks.py
```

</details>

<details>
<summary><b>📊 CC-Switch Token 统计说明</b></summary>

- 只读查询 `~/.cc-switch/cc-switch.db`（SQLite `mode=ro`，不阻塞客户端），按 `input_token_semantics`（`0 / 1 / 2`）精准归一化，每 10 分钟刷新缓存且零值变化即时感知。

</details>

---

## 📡 接口与项目结构

### 主要接口

| 端 | 方法 & 路径 | 说明 |
| :--- | :--- | :--- |
| 主力机 `:8789` | `WS /ws` | 1 秒推送双机资源、AI 三角色状态/动作分类、今日 Token 与 ADB 状态 |
| 主力机 `:8789` | `GET /api/health` | 本机/副机连通性、Token、AI 与 ADB 健康快照 |
| 主力机 `:8789` | `GET /api/weather` · `POST /api/weather/config` | Open-Meteo 实时天气与 3 日预报代理（20 分钟缓存）及城市配置 |
| 主力机 `:8789` | `POST /api/ai/focus` · `POST /api/ai/event` · `POST /api/ai/ack` | 唤起对应软件、接收 Hook 状态（含 `waiting`）、确认清除完成/异常 |
| 主力机 `:8789` | `POST /api/desktop` | 触发主机或副机一键显示桌面（`Win+D`） |
| 主力机 `:8789` | `GET /api/audio/status` · `GET /api/audio/stream` | WASAPI Loopback 48kHz 无损 PCM 音频流（含 Windows 静音键联动） |
| 副机 `:8790` | `GET /metrics` · `POST /focus` · `POST /desktop` | 副机后台缓存指标、窗口唤醒与显示桌面 |

### 项目目录

```text
desktop-hub/
├── tray.py                     # 主力机 Windows 托盘入口（电源联动 + 开机自启）
├── agent.py                    # 副机无黑窗托盘探针（支持单文件 EXE 打包）
├── start.bat                   # 主力机一键启动脚本
├── office.example.json         # 双机与天气配置模板
├── tests.py                    # 单元测试套件（14 项全覆盖）
├── server/
│   ├── main.py                 # FastAPI 本地回环服务、WS、天气与 PCM 音频流接口
│   ├── weather.py              # Open-Meteo 免 Key 实时天气与 3 日预报缓存代理
│   ├── machine.py              # 本机 CPU/RAM/IO/开机时间/Token 采样
│   ├── remote.py               # 副机 HTTP 拉取（3 次离线防抖）与配置读写
│   ├── ai_tracker.py           # Antigravity + Codex 双通道追踪（支持超大行日志与 waiting）
│   ├── token_usage.py          # CC-Switch SQLite 只读统计与 10 分钟缓存
│   ├── audio_bridge.py         # Windows WASAPI Loopback 音频桥 + 任务栏静音键同步
│   ├── launcher.py             # Win32 托盘唤醒、强制置顶与 MSIX Codex 启动器
│   ├── adb_guard.py            # USB ADB 断线自愈守护与手机亮/熄屏控制
│   └── autostart.py            # Windows HKCU Run 注册表开机自启管理
├── web/
│   ├── index.html              # 9 层阁楼场景、6 类场景化弹窗与昼夜木质双机底栏
│   ├── app.js                  # 30/15/10 FPS 分频主循环、WS、音频桥与热点调度
│   ├── css/                    # loft.css（NPC 名牌与昼夜底栏）+ overlays.css（手账/日历/便签）
│   ├── js/                     # store / time-system / weather-system / room-nav / room-scene / character-fsm / ui-hud / ambient-audio
│   └── assets/                 # manifest.json + 分层透明阁楼底图/遮挡层 + 3 角色 48 帧动作 + 三花猫
├── android/
│   ├── Hub.java                # 15 KB 零 Gradle 原生沉浸全屏 + AudioTrack 蓝牙传声壳
│   ├── AndroidManifest.xml     # 横屏锁定与硬件加速配置
│   └── build.py                # 一键编译签名 APK 脚本
└── docs/images/                # 真机实拍图、移动拖拽实录 GIF 与架构图
```

---

## 🧪 运行测试

```powershell
.\.venv\Scripts\python.exe -m unittest tests.py -v
```
