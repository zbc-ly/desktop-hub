<div align="center">

<img src="docs/images/loft-v3-rest.png" alt="Desktop Hub · 阳光共享办公阁楼 AI 桌面小屋" width="100%" />

# Desktop Hub · 阳光共享办公阁楼

**旧手机变身真实生活着的日系治愈系 AI 共享办公阁楼 —— 三固定工位 × 三独立休闲区 · 92 张分层透明素材 · 局部呼吸/抖耳/抚摸养成交互 · 24h 昼夜与 8 种窗外天气 · 双机监控 · 锁屏秒熄屏 · 无蓝牙电脑 USB 蓝牙耳机音频桥**

[![Branch](https://img.shields.io/badge/branch-office--usb-c96b3b?style=flat-square&logo=git&logoColor=white)](https://github.com/zbc-ly/desktop-hub/tree/office-usb)
[![Python](https://img.shields.io/badge/Python-3.12+-5e8450?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-127.0.0.1%20Local--Only-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Android APK](https://img.shields.io/badge/Android%20Shell-15%20KB%20Native%20AudioTrack-a4c639?style=flat-square&logo=android&logoColor=white)](#4-红米-9a-旧手机端部署与原生沉浸全屏-apk)
[![Tests](https://img.shields.io/badge/Unit%20Tests-14%2F14%20Passing-467837?style=flat-square)](#🧪-运行测试)

**实机场景切换：** [☀️ 全员休闲](#preview-rest) | [💻 全员办公](#preview-work) | [🌙 深夜睡眠](#preview-sleep) | [🎬 实机抚摸与互动动图](#preview-demo) | [🌧 黄昏小雨（部分工作）](#preview-dusk) | [🚨 等待确认 & 异常](#preview-wait-err) | [📱 红米 9A 实拍](#preview-live)

[核心特性](#-核心特性) · [三工位 × 三休闲区与灵动引擎](#-三固定工位--三休闲区与灵动角色引擎) · [养成级分区触摸交互](#-养成级分区触摸与角色间联动) · [USB 蓝牙耳机音频桥](#-usb-蓝牙耳机音频桥为什么这么做--怎么实现的) · [系统架构](#-系统架构) · [快速上手](#-快速上手) · [接口与目录](#-接口与项目结构)

</div>

---

## 🖼️ 实机效果画廊（点击上方目录或下方标题展开 / 折叠切换）

> 以下均为 **1600×720（20:9 红米 9A 横屏）** 真实运行截图与物理真机触屏实录，支持三角色全部 **8 种工作/休息独立组合**。

<a id="preview-rest"></a>
<details open>
<summary><b>☀️ 全员清醒休闲 · 趴卧阅读 / 飘窗趴打掌机 / 深窝懒人沙发撸猫（点击收起 / 展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-v3-rest.png" alt="全员休闲实景" width="98%" />
</p>
<p align="center"><sub>左侧 <b>Antigravity .85</b> 趴在软垫长椅翻看兔兔绘本；中央 <b>Antigravity .245</b> 趴在宽敞紫飘窗翘脚打掌机；右侧 <b>ChatGPT .85</b> 蜷腿深窝在橙色懒人沙发中轻抚三花猫（沙发前沿实心遮挡包裹）；三台笔记本平放合盖，桌沿三工位嵌灯显示「休息中」</sub></p>
</details>

<a id="preview-work"></a>
<details open>
<summary><b>💻 全员办公 · 独立开盖笔记本 + 桌沿嵌入式指示灯 + 沙发独睡三花猫（点击收起 / 展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-v3-work.png" alt="全员办公实景" width="98%" />
</p>
<p align="center"><sub>收到真实 AI 任务后以 380ms 漫画烟雾/星光转场入座对应色系工位并开盖办公；ChatGPT .85 回到工位时，独立三花猫自动留在橙色懒人沙发上蜷睡；原木桌沿实时显示绿/蓝灯、耗时与细进度线</sub></p>
</details>

<a id="preview-demo"></a>
<details open>
<summary><b>🎬 红米 9A 物理真机实录 · 分区轻抚摸头 / 抬头微笑 / 举猫展示 / 实时工位联动（点击收起 / 展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-v3-living-demo.gif" alt="红米 9A 实机灵动交互实录 GIF" width="96%" />
</p>
<p align="center"><sub>红米 9A 1600×720 真机实录：长按左侧看书的 .85 抬头微笑回应 → 长按右侧懒人沙发 ChatGPT 微笑举起三花猫展示 → 轻抚工位 .245 与沙发 ChatGPT 头部触发闭眼折耳脸红享受 → 实时切换待确认提醒，全程零卡片弹跳、100% 实心不透明</sub></p>
</details>

<a id="preview-sleep"></a>
<details>
<summary><b>🌙 深夜睡眠模式 · 长椅盖毯侧睡 / 飘窗横躺抱花枕 / 沙发依偎小猫 + 深胡桃木底栏（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-v3-sleep-night.png" alt="深夜全员睡眠与胡桃木底栏" width="98%" />
</p>
<p align="center"><sub>长椅沿透视侧躺盖紫格子毯、飘窗横向舒展抱花朵抱枕、懒人沙发依偎三花猫入睡；夜晚落地灯与小台灯自动点亮暖光晕，底部双机栏同步切换深胡桃木暖棕配色，关灯不刺眼</sub></p>
</details>

<a id="preview-dusk"></a>
<details>
<summary><b>🌧 黄昏小雨 · 2 人办公 + 1 人阅读 + 窗外斜雨与晚霞光影（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-v3-dusk-rain.png" alt="黄昏小雨部分工作" width="98%" />
</p>
<p align="center"><sub>雨丝与玻璃水滴严格限制在透明窗洞后方（绝不穿透室内）；24 小时连续昼夜氛围可与 8 种天气自由叠加</sub></p>
</details>

<a id="preview-wait-err"></a>
<details>
<summary><b>🚨 等待确认 &amp; 任务异常 · 黄灯挥手提醒 + 红灯抱头晕眼（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-v3-wait-err.png" alt="等待确认与异常状态" width="98%" />
</p>
<p align="center"><sub>精确区分 <code>waiting</code>（黄色指示灯 + 挥手 <code>!</code>）与 <code>error</code>（红色指示灯 + 抱头晕眼 <code>!</code>）；点击桌沿文字展开工作便签或红色图钉提醒纸</sub></p>
</details>

<a id="preview-live"></a>
<details>
<summary><b>📱 红米 9A 真实在线运行截屏 · 蓝牙传声已开启 + USB 实时双机监控（点击展开）</b></summary>
<br />
<p align="center">
  <img src="docs/images/loft-v3-live-redmi.png" alt="红米 9A 真实在线运行截屏" width="98%" />
</p>
<p align="center"><sub>实机 1600×720 全屏运行：黑板实时显示北京天气、已连蓝牙传声状态与 USB 127.0.0.1 在线绿点，底部浮起圆角双行监控栏已去除冗余 Hz 显示</sub></p>
</details>

---

## 🎯 为什么做 `office-usb` 阳光共享办公阁楼？

公司工位往往有**内网隔离、不能外放声音、双机（主力机 + 副机）协同跑 AI 编程、台式机无蓝牙、以及锁屏离位需自动熄屏**五大痛点。`office-usb` 把闲置旧手机（红米 9A，20:9 横屏）通过单根 USB 数据线变成一间**有温度、有性格、真正生活着的二次元 AI 共享办公阁楼**：

| 维度 | 传统监控仪表盘 | 阳光共享办公阁楼（当前 V3 版本） |
| :--- | :--- | :--- |
| **整体构图** | 割裂卡片、数据堆砌 | **一幅完整日系治愈手绘阁楼插画**，固定三工位 + 三独立休闲区 + 底部浮起圆角双机栏 |
| **角色融合度** | 贴纸悬浮、穿模半透 | **100% 实心不透明** + 桌面/懒人沙发前沿真实物理遮挡 + 贴合透视的侧躺/横躺/趴卧/深窝坐姿 |
| **生命感与灵性** | 静态图或整图缩放 | **Canvas 2D 局部动画**：底端锚定不悬空、胸肩独立呼吸、左右猫耳独立轻抖、耳尾次级摆动 |
| **养成触摸交互** | 卡片高亮/机械弹跳 | **零卡片感分区手势**：轻抚摸头折耳脸红、拍猫耳惊讶、点看书抬头微笑、点撸猫举猫展示、**睡眠三段递进叫醒** |
| **状态展示** | 头顶大面积气泡遮挡 | **原木桌沿嵌入式 6 色指示灯 + 细进度线**，点击展开胶带便签详情；底栏取消 Hz、昼夜自动换色 |
| **电源与音频** | 手动开关、无蓝牙 | **Win+L 锁屏/关机 55ms 秒熄屏** + **USB 蓝牙耳机音频桥**（48kHz PCM → A2DP AAC + Windows 静音键同步） |

---

## ✨ 核心特性

- **🏡 三固定工位 × 三独立休闲区（全部 8 种组合独立运行）**：
  - **`Antigravity .245`（紫衣长发猫耳娘 · 活泼贪玩）**：左紫工位 ↔ 中央宽敞紫飘窗（趴卧翘脚打掌机、通关举手庆祝、横躺抱花朵抱枕熟睡）。
  - **`Antigravity .85`（薄荷绿短发猫耳娘 · 安静温柔）**：中绿工位 ↔ 左侧软垫长椅（趴卧翻看兔兔绘本、侧躺刷手机、盖紫格子毯侧躺熟睡）。
  - **`ChatGPT .85`（白衣银发精灵娘 · 慵懒优雅）**：右黄工位 ↔ 右侧橙色懒人沙发（蜷腿深窝撸三花猫、亲昵蹭猫、举猫展示、依偎小猫熟睡；去工位工作时三花猫自动留在沙发上蜷睡）。
  - 全界面统一显示 **`ChatGPT`**，底层保留 `codex` 进程/日志/唤起协议 100% 兼容。
- **⏱️ 真实任务驱动 + 20 秒工位防抖**：
  - 真实业务态绝对优先：收到任务先闪 `!` → 380ms 漫画烟雾/星光转场回工位 → 独立开盖办公（双帧交替打字、看键盘、点鼠标、托腮思考、久坐伸懒腰活动肩膀、待确认挥手、异常抱头、完成比耶）。
  - 连续任务不来回横跳，持续空闲 **20 秒** 后合盖并自然回到专属休闲区。
- **🌤️ 24 小时连续昼夜 × 8 种窗外实况天气**：
  - 晴、阴、小雨、暴雨、雷雨闪电、下雪积雪、大雾、大风均严格渲染在透明窗洞后方；窗外配备随风轻摆的阳光绿树冠、流动云层与夜间城市远景窗灯。
  - 天气代理 [server/weather.py](server/weather.py) 支持 **Open-Meteo + `wttr.in` 免 Key 双源自动容灾**（45 分钟缓存，默认 **北京**），抗共享出口 IP 限流。
- **🔒 锁屏 / 休眠 / 关机秒级手机熄屏**：
  - [tray.py](tray.py) 注册 Win32 `WTSRegisterSessionNotification` 实时监听 `Win+L` 锁屏/解锁并提升系统关机优先级（`0x3FF`），配合 [server/adb_guard.py](server/adb_guard.py) **55ms 异步熄屏指令**与 `_sleeping` 防唤醒锁，确保电脑一锁屏或关机，红米 9A 立刻黑屏休眠，解锁/开机自动亮屏恢复。
- **🎧 无蓝牙电脑 USB 蓝牙耳机音频桥（含 Windows 任务栏静音同步）**：
  - 实测 `beyerdynamic VERIO 200` A2DP AAC 立体声零电流声：戴上即连、入盒即停、多点静音 2.5s 自动让位、深空闲 `4 B/s` 省电保活、任务栏点静音 `🔇` 瞬间停推。

---

## 🧩 三固定工位 × 三休闲区与灵动角色引擎

```text
L1-L3 窗外天空与天气 (Canvas 15FPS) ──► 24h 昼夜天空、日月星辰、阳光树冠/夜城窗灯、8 种窗外天气粒子
L4    透明镂空阁楼主体 (Alpha WebP) ──► 固定书架、长椅、飘窗、懒人沙发、三把办公椅、原木长桌与三色桌垫
L5    物理层级交错 (z=36..68)       ──► 飘窗(36) / 长椅(42) / 沙发人物(55) / 独立三花猫(56)
                                        / 沙发前沿实心遮挡(57) / 办公人物(58) / 木桌遮挡(62) / 独立开合笔记本(68)
L6    局部灵动渲染 (Canvas 30FPS)   ──► LivingCharacterRenderer：底端接触锚定 + 胸肩局部呼吸
                                        + 左右猫耳独立轻抖 + 尾巴/发梢次级轻摆 + 视线微转 + 接触阴影
L7    前景常春藤装饰 (Alpha WebP)   ──► 四角藤蔓景深
L8    环境光影层 (Canvas 10FPS)     ──► 阳光光柱、浮尘、咖啡热气、屏幕面部微光、双灯暖晕（绝不透淡角色）
L9    融入式 UI 层 (HTML/CSS)       ──► 窗台电子钟、黑板控制台、原木桌沿 6 色嵌灯栏、浮起圆角双机监控栏
```

- **红米 9A 低功耗设计**：全套 V2/V3 场景、遮挡层、笔记本与三角色 92 张透明 WebP 合计仅 **1.9 MB**；零重型游戏引擎、零 CSS 整图缩放弹跳，角色 30 FPS / 窗外天气 15 FPS / 室内光影 10 FPS 独立分频。

---

## 🐾 养成级分区触摸与角色间联动

保留原有全部业务交互（单击角色唤起对应软件、点桌沿看工作便签、点电脑看设备详情、点窗户看天气日历、点时钟进全屏专注钟、点灯开关暖光、点黑板控蓝牙与设置、点显示器图标执行 `Win+D`），并新增零卡片感的桌宠级反馈：

| 手势 / 触发条件 | 角色实时灵动反馈 |
| :--- | :--- |
| **手指轻抚滑动（头/背部）** | 立即进入享受模式：闭眼微笑、双颊微红、猫耳/精灵耳轻压放松，持续抚摸保持响应 |
| **双击 / 长按猫耳区域** | 双耳轻抖、略微惊讶地转头看你 |
| **连续双击 / 长按熟睡角色** | **三段递进唤醒**：第 1 次轻皱眉动耳 → 第 2 次慢慢睁眼揉眼睛 → 第 3 次嘟嘴拉被子/抱花枕/抱猫遮脸抗议 |
| **双击 / 长按看书中的 `.85`** | 从兔兔绘本抬起视线看向你，温柔微笑后再低头继续翻页 |
| **双击 / 长按打游戏中的 `.245`** | 短暂分神俏皮看你一眼，随后回到掌机操作 |
| **双击 / 长按懒人沙发 `ChatGPT`** | 轻点猫区域触发低头蹭猫；轻点头身则微笑**把三花猫举起展示给你看** |
| **低频跨角色与环境联动** | 打哈欠偶尔互相传染、`.245` 游戏通关举手时邻居转头微笑、三花猫翻身叫唤时 `ChatGPT` 低头查看、下雨看窗外、雷雨闪电猫耳轻收、有人收到任务时闲置室友短暂看向她的工位 |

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
        APK["15 KB 原生 WebView + AudioTrack APK<br/>local.desktophub.office/.Hub<br/>阳光共享办公阁楼 · 蓝牙自动传声"]
        BT["🎧 蓝牙耳机<br/>A2DP AAC 立体声"]
        APK -- "蓝牙音频" --> BT
    end

    subgraph Primary["💻 主力机（.245 · Windows）"]
        TRAY["tray.py 托盘 + WTS 锁屏/电源监听<br/>Win+L/关机 55ms 熄屏 · 开机自启"]
        API["FastAPI 本地回环服务<br/>仅绑定 127.0.0.1:8789<br/>Host/Origin 校验 · WS 1s 推送"]
        ADB["AdbGuard 守护线程<br/>3s 拔插自愈 · adb reverse · 防误唤醒锁"]
        LMON["本机采集 · 天气容灾代理 · 音频桥<br/>CPU/RAM/IO/开机时间 · Antigravity<br/>CC-Switch SQLite · Open-Meteo/wttr.in<br/>WASAPI Loopback + 静音键同步"]
        TRAY --> API
        TRAY --> ADB
        API --> LMON
    end

    subgraph Secondary["🖥️ 副机（.85 · Windows）"]
        AGENT["hub-agent.exe 无黑窗托盘<br/>0.0.0.0:8790 · 开机自启<br/>1s 后台缓存 · 0ms 响应"]
        RMON["副机采集与切窗<br/>CPU/RAM/IO/开机时间<br/>Antigravity + ChatGPT(Codex) 日志<br/>CC-Switch SQLite · Win32 托盘唤醒"]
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
| 主力机 `:8789` | `GET /api/weather` · `POST /api/weather/config` | Open-Meteo + `wttr.in` 实时天气与 3 日预报代理（45 分钟缓存）及城市配置 |
| 主力机 `:8789` | `POST /api/ai/focus` · `POST /api/ai/event` · `POST /api/ai/ack` | 唤起对应软件、接收 Hook 状态（含 `waiting`）、确认清除完成/异常 |
| 主力机 `:8789` | `POST /api/desktop` | 触发主机或副机一键显示桌面（`Win+D`） |
| 主力机 `:8789` | `GET /api/audio/status` · `GET /api/audio/stream` | WASAPI Loopback 48kHz 无损 PCM 音频流（含 Windows 静音键联动） |
| 副机 `:8790` | `GET /metrics` · `POST /focus` · `POST /desktop` | 副机后台缓存指标、窗口唤醒与显示桌面 |

### 项目目录

```text
desktop-hub/
├── tray.py                     # 主力机 Windows 托盘入口（WTS 锁屏/电源联动 + 开机自启）
├── agent.py                    # 副机无黑窗托盘探针（支持单文件 EXE 打包）
├── start.bat                   # 主力机一键启动脚本
├── office.example.json         # 双机与天气配置模板
├── tests.py                    # 单元测试套件（14 项全覆盖）
├── server/
│   ├── main.py                 # FastAPI 本地回环服务、WS、天气与 PCM 音频流接口
│   ├── weather.py              # Open-Meteo + wttr.in 免 Key 双源实时天气缓存代理
│   ├── machine.py              # 本机 CPU/RAM/IO/开机时间/Token 采样
│   ├── remote.py               # 副机 HTTP 拉取（3 次离线防抖）与配置读写
│   ├── ai_tracker.py           # Antigravity + ChatGPT(Codex) 双通道追踪（超大行日志 & waiting）
│   ├── token_usage.py          # CC-Switch SQLite 只读统计与 10 分钟缓存
│   ├── audio_bridge.py         # Windows WASAPI Loopback 音频桥 + 任务栏静音键同步
│   ├── launcher.py             # Win32 托盘唤醒、强制置顶与 MSIX Codex 启动器
│   ├── adb_guard.py            # USB ADB 断线自愈守护与 55ms 锁屏/关机熄屏控制
│   └── autostart.py            # Windows HKCU Run 注册表开机自启管理
├── web/
│   ├── index.html              # 阳光共享办公阁楼分层结构、桌沿嵌灯栏与浮起双机监控栏
│   ├── app.js                  # 30/15/10 FPS 分频主循环、WS、音频桥与热点调度
│   ├── css/                    # loft.css（实心不透明与昼夜底栏）+ overlays.css（手账/日历/便签）
│   ├── js/                     # station-fsm / living-character / social-director / room-scene / weather-system / time-system / ui-hud / store / ambient-audio
│   └── assets/v2/              # manifest.json + 阁楼/桌面/沙发前沿遮挡 + 6 笔记本开合 + 3 角色全套卧姿与办公帧（92 张 WebP）
├── android/
│   ├── Hub.java                # 15 KB 零 Gradle 原生沉浸全屏 + AudioTrack 蓝牙传声壳
│   ├── AndroidManifest.xml     # 横屏锁定与硬件加速配置
│   └── build.py                # 一键编译签名 APK 脚本
└── docs/images/                # V3 实机场景图、触屏互动实录 GIF 与音频桥架构图
```

---

## 🧪 运行测试

```powershell
.\.venv\Scripts\python.exe -m unittest tests.py -v
```
