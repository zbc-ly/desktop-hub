# Desktop Hub · 工位双机监控版（`office-usb` 分支）

面向公司工位场景的 **红米 9A + USB（`adb reverse`）双机对称性能监控中控台**。

- **单线 USB 闭环**：红米 9A 通过 USB 数据线连接主力机 `127.0.0.1:8789`，不走手机 Wi-Fi、不暴露主力机局域网端口。
- **双机聚合监控**：主力机后端自动在局域网内拉取副机（默认 `192.168.1.85:8790`）的只读资源指标，左右 50% / 50% 对称同屏展示；副机离线时优雅降级为待机态，不影响本机监控。
- **原生横屏真沉浸全屏**：内置 12 KB 轻量原生 Android WebView 套壳（`android/Hub.java`），锁定横屏、隐藏状态栏与导航条、无浏览器地址栏、前台常亮，插线后由 `AdbGuard` 自动唤醒拉起。
- **监控指标**：CPU（占用/核心/主频/面积波形）、内存（占用/已用与总量/波形与刻度条）、实时上下行网速与磁盘读写（附 12 格动态柱状图）、系统盘容量刻度、主屏刷新率（Hz）、开机运行时长及可选 NVIDIA GPU 状态。

## 主力机启动

1. 确保 `platform-tools/adb.exe` 存在（或在 `PATH` / `HUB_ADB` 中）。
2. 如需自定义副机 IP、端口或校验 Token，复制 `office.example.json` 为 `office.json` 修改即可（默认指向 `192.168.1.85:8790`）。
3. 双击 `start.bat` 启动托盘版，或命令行调试：
   ```powershell
   .\start.bat --console
   ```

## 副机（`192.168.1.85`）部署只读探针

将项目根目录的单个文件 `agent.py` 拷贝到副机上运行（仅依赖 `psutil`）：

```powershell
pip install psutil
python agent.py --port 8790
```

如需加安全限制（可选）：
```powershell
python agent.py --port 8790 --token your-secret --allow 主力机局域网IP
```
若设置了 `--token`，在主力机 `office.json` 的 `remote.token` 中填入相同值即可。

## 重新构建红米 9A 原生全屏 APK

```powershell
.\.venv\Scripts\python.exe android\build.py
.\platform-tools\adb.exe install -r web\desktop-hub-office.apk
```

## 运行测试

```powershell
.\.venv\Scripts\python.exe -m unittest tests.py -v
```
