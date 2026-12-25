# Desktop Hub · 工位监控版（`office-usb` 分支）

面向公司工位场景的 **红米 9A + USB（`adb reverse`）** 轻量化电脑资源性能监控面板。

- **零内网暴露**：后端仅监听 `127.0.0.1:8789`，走 USB 数据线反向隧道，不经过公司局域网、不触发防火墙入站弹窗。
- **断线自愈**：后台每 3 秒检测 USB 连接状态；插线或 Micro-USB 松动重连后自动重建 `adb reverse tcp:8789 tcp:8789`、唤醒屏幕并拉起手机浏览器。
- **极简低耗前端**：零构建、原生 HTML + CSS + ES2018 JS，适配红米 9A 20:9（800×360）细长横屏与老版本 Android WebView，纯黑底色、无毛玻璃、1 秒局部刷新。
- **当前监控指标**：CPU 利用率（核心数/主频/历史曲线）、内存水位（已用/总量/分段条/历史曲线）、实时上下行网速、磁盘实时读写速度与系统盘容量、开机运行时长，以及可选的 NVIDIA GPU 状态（无独显自动隐藏）。

## 快速启动

1. **准备 `adb.exe`**（三选一）：
   - 将 Android `platform-tools` 解压到项目根目录的 `platform-tools/` 文件夹下；
   - 或确保系统 `PATH` 中有 `adb`；
   - 或设置环境变量 `HUB_ADB` 指向 `adb.exe`。
2. **手机端准备（红米 9A）**：
   - 开发者选项中开启「USB 调试」与「不锁定屏幕（充电时不休眠）」；
   - 用带数据传输功能的 Micro-USB 线连接电脑并点击「一律允许此计算机调试」。
3. **启动电脑端**：
   - 双击 `start.bat` 启动托盘版（静默常驻右下角托盘，日志写入 `tray.log`）；
   - 或命令行调试运行：
     ```powershell
     .\start.bat --console
     ```
   - 本机浏览器可直接访问 `http://127.0.0.1:8789/` 预览。

## 可选环境变量

| 变量 | 说明 |
| --- | --- |
| `HUB_ADB` | 自定义 `adb.exe` 完整路径 |
| `HUB_ADB_SERIAL` | 多台安卓设备连接电脑时指定目标设备序列号 |
| `HUB_ANDROID_PACKAGE` | 指定拉起页面时使用的手机浏览器包名（如 Via 为 `mark.via`） |

## 常用启动参数

```powershell
# 控制台模式，自定义端口
.\.venv\Scripts\python.exe -m server.main --port 8789

# 仅本机预览，不启动 ADB 守护线程
.\.venv\Scripts\python.exe -m server.main --no-adb

# 检测到手机后只建隧道，不自动拉起手机浏览器
.\.venv\Scripts\python.exe tray.py --no-auto-open
```

## 运行测试

```powershell
.\.venv\Scripts\python.exe -m unittest tests.py -v
```
