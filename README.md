# Desktop Hub

Windows 个人桌面中控台。Vue 3 和 Vite 位于 web，FastAPI 位于 server。本机按 Python 3.14、Node 16.20 构建，日常运行无需 Node。

## 从源码运行

在 Windows 上安装 Python 3.14 和 Node.js，首次克隆后在项目根目录运行以下 PowerShell 命令。

~~~powershell
Copy-Item apps.example.json apps.json
New-Item -ItemType Directory -Force shortcuts
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Set-Location web
npm ci
npm run build
Set-Location ..
.\.venv\Scripts\python.exe tray.py
~~~

启动前请按本机安装位置修改 apps.json。浏览器版可直接使用。安卓安装包需要按下文说明自行构建，并在构建后重新执行前端构建命令，才能通过网页下载安装和运行安装包测试。启动音乐、个人快捷方式、配对记录和签名密钥均不随仓库分发。

## 日常使用

- 如需登录自启，将 Desktop Hub.exe 的快捷方式放入当前用户的 Windows 启动文件夹，工作目录为项目根目录。任务管理器的启动应用中可禁用，也可以用 Win+R 打开 shell:startup 删除该快捷方式。退出托盘仅停止本次服务。移动项目路径后要更新快捷方式。
- 电脑托盘单击绿色三斜杠图标查看当前内网地址和一次性六位码。右键可打开本机网页、取消所有配对或退出。日志在 tray.log。请在可信家庭局域网使用，HTTP 明文，监听所有 IPv4 接口的 8788 端口，不要映射公网。
- 平板浏览器打开 http://电脑局域网IP:8788/desktop-hub.apk 安装，或从页面设置下载。安装前请确认来自自己的电脑。安装后从桌面打开 Desktop Hub，默认横屏沉浸模式、前台常亮，按系统返回键设置地址、常亮或退出。电脑 IP 变动后按返回键输入新地址。也可直接浏览器访问首页，浏览器全屏与常亮受环境限制。
- 浏览器与安装版分别配对。同一地址下记住 30 天，换地址、清除数据或撤销配对需要重配。电脑端只保存令牌摘要和有效期，位于 %LOCALAPPDATA%\DesktopHub\devices.db。安卓签名文件在同目录的 pad.p12 和 signing.txt，请妥善保管，不能放入 web 目录。
- 普通权限无法控制管理员 WeGame 时，请先退出托盘，右键桌面的 Desktop Hub 以管理员身份运行并同意 UAC（也可以双击 tablet.bat 并保留控制台），不要同时运行两个 8788 服务。管理员模式启动的其他应用也可能提权。仅电脑本地调试可使用 start.bat 和 http://127.0.0.1:8787/ 。已有可信证书可用 start.bat --lan --port 8788 --cert cert.pem --key key.pem，安卓安装版仅支持家庭内网 HTTP。
- 重新构建安卓版可运行 .venv\Scripts\python.exe android/build.py，然后重新构建 web。依赖 JDK 21（可设 HUB_JDK）、.sdk/android-15 下的 Android Build Tools 35 及 .sdk/android-35/android.jar。后续更新请递增 manifest 版本号并保留签名。
## 配置

- 沿用 WeGame 当前账号，不切换微信或 QQ。已有窗口时先还原置前，未打开或未找到目标页面时用 shortcuts/delta.lnk 或 apps.json 的 delta 项打开三角洲专用启动器。预览特效不发启动指令。
- 保持 Windows 已解锁，等待期间不要移动鼠标、切窗口或遮挡启动区。最多等待约 20 秒，核对启动图样、游戏标志和按钮状态后单击一次。设置中的检测按钮仅识别，不点击。控制台模式 wegame-status.log、托盘模式 tray.log 记录匹配分数，不保存截图。登录、扫码、更新和权限弹窗由本人处理。
- WeGame 目录变动时请更新 apps.json 的 WeGame 项和游戏启动器路径。若游戏页面布局、缩放或权限导致识别失败，程序会中止，仍可在电脑端手动启动。
- 其他 .lnk 放在同一目录，点“添加”选择。同名快捷方式优先。只放自己信任的快捷方式。内置路径在 apps.json，改完重启。ChatGPT 默认在电脑上打开网页版。每个浏览器单独保存三个页面的选项，每页最多八个应用。
- CPU 温度可选接入仅本机可访问的 LibreHardwareMonitor 服务 127.0.0.1:8085/data.json。GPU 通过 NVML，内存为系统可用物理总量口径。断线自动重连，无连接时停止采集。普通模式约 2 秒，游戏模式约 5 秒。
- 媒体键发给 Windows，播放器需要支持媒体键。歌曲和进度依赖系统媒体会话，封面为固定占位图。休眠和锁屏在弹窗确认后会实际执行。
- 启动音乐放在项目根目录 launch.wav，刷新即可生效。横幅右下角“预览特效”仅播放动画与音乐。局部金色流光结束后音乐继续，可以点“停止音乐”。开启系统减少动态效果时，启动游戏会跳过动画。音乐不放入公开的静态目录。
- 金色流光仅覆盖横幅的豪字，由 web/src/gold.mjs 根据笔画绘制。

## Windows EXE

桌面图标和登录启动项应指向项目根目录 Desktop Hub.exe。网页、安卓安装包和识别模板已内置。请保留旁边的 apps.json、shortcuts 文件夹和 launch.wav。配对记录仍在当前用户的本地应用数据目录。若启动时提示端口占用，请使用现有托盘图标。

重新打包前退出托盘，在项目虚拟环境安装 PyInstaller 6.22.3，更新前端构建产物，然后在 PowerShell 运行 .\build-exe.ps1。脚本会复制 EXE 到项目根目录并执行 --check，结果写入 tray.log。只调整应用配置、音乐和快捷方式无需重新打包。

## 开发与测试

在 web 下运行 npm ci 和 npm run build，然后从项目根目录运行 .venv\Scripts\python.exe tests.py。测试模拟启动、音量和电源操作。修改前端后重新构建并刷新页面即可。前端与后端由同一服务托管，请勿单独暴露 Vite 开发服务器。
