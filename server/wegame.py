"""Short-lived launcher automation. Never interact with login or game windows."""
import ctypes
import time
import logging
from pathlib import Path

import cv2
import numpy as np
import psutil
import win32api
import win32con
import win32gui
import win32process
from PIL import ImageGrab

MARKS = dict(np.load(Path(__file__).with_name('delta_marks.npz')))
log = logging.getLogger('uvicorn.error')
class LaunchError(Exception):
    pass


def match(area, template, width, height):
    best = (0, 0, 0)
    for scale in (.80,.88,.94,1,1.06,1.13,1.2):
        w,h = max(1,round(width*scale)),max(1,round(height*scale))
        if h > area.shape[0] or w > area.shape[1]:
            continue
        needle = cv2.resize(template,(w,h),interpolation=cv2.INTER_AREA)
        scores = cv2.matchTemplate(area,needle,cv2.TM_CCOEFF_NORMED)
        _,score,_,(x,y) = cv2.minMaxLoc(scores)
        best = max(best,(score,x+w//2,y+h//2))
    return best


def detect(rgb, details=None):
    """Verify the Delta logo and launch label. Never select accounts."""
    h,w = rgb.shape[:2]
    if details is None:
        details={}
    details.update(size=(w,h),stage='窗口太小')
    if w<760 or h<390:
        return
    gray = cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    # Work at the reference resolution. Search for the lightning + text
    # first, independent of the orange fill, HDR and desktop scaling.
    view=cv2.resize(gray,(1220,686),interpolation=cv2.INTER_AREA)
    roi=view[565:680,875:1215]
    details.update(stage='未匹配到启动图样，请检查是否在更新或等待登录',
                   contrast=int(roi.max())-int(roi.min()))
    if details['contrast']<45:
        details.update(stage='启动区域画面为空或被遮挡')
        return
    best=(0,0,0,0)
    for scale in (.65,.75,.85,.95,1,1.05,1.15,1.25,1.4):
        tw,th=round(61*scale),round(23*scale)
        needle=cv2.resize(MARKS['start'],(tw,th),interpolation=cv2.INTER_LINEAR)
        _,score,_,(x,y)=cv2.minMaxLoc(cv2.matchTemplate(roi,needle,cv2.TM_CCOEFF_NORMED))
        best=max(best,(score,x+tw//2+875,y+th//2+565,scale))
    score,x,y,scale=best
    details.update(start=round(score,3))
    if score<.73:
        return
    logo=match(view[:189,:220],MARKS['logo'],31*scale,27*scale)[0]
    details.update(logo=round(logo,3),stage='未确认左上角三角洲标志')
    if logo<.65:
        return
    # Check both sides of the text for a bright, warm, enabled button.
    side=round(58*scale)
    for at in (x-side,x+side):
        if not 5<=at<1215:
            return
        patch=rgb[round((y-4)*h/686):round((y+4)*h/686),round((at-5)*w/1220):round((at+5)*w/1220)]
        red,green,blue=map(float,patch.mean(axis=(0,1)))
        if red<145 or green<85 or red-blue<42:
            details.update(stage='启动按钮尚不可用')
            return
    point=round(x*w/1220),round(y*h/686)
    details.update(stage='已识别',button=point)
    return point


def owner(hwnd,root):
    if not hwnd:
        return False
    try:
        pid = win32process.GetWindowThreadProcessId(hwnd)[1]
        path = Path(psutil.Process(pid).exe()).resolve()
        return path.is_relative_to(root) and path.name.lower() in {
            'wegame.exe','browser.exe','wegameweb.exe','tgp_daemon.exe'}
    except (psutil.Error, OSError, win32gui.error):
        return False



def find_window(root):
    windows=[]
    def collect(hwnd,_):
        if not win32gui.IsWindowVisible(hwnd):
            return
        title=win32gui.GetWindowText(hwnd).strip().lower()
        if title!='wegame' or not owner(hwnd,root):
            return
        x,y,r,b=win32gui.GetWindowRect(hwnd)
        if win32gui.IsIconic(hwnd) or (r-x>=760 and b-y>=390):
            windows.append(((r-x)*(b-y),hwnd))
    win32gui.EnumWindows(collect,None)
    return max(windows,default=(0,None))[1]


class Window:
    def __init__(self,root,hwnd):
        self.root=root
        self.hwnd=hwnd

    def foreground(self):
        return win32gui.GetForegroundWindow()==self.hwnd

    def raise_once(self):
        if not owner(self.hwnd,self.root):
            return
        if win32gui.IsIconic(self.hwnd):
            win32gui.ShowWindow(self.hwnd,win32con.SW_RESTORE)
        if self.foreground():
            return
        # Temporary topmost only. Restore the original flag even on failure.
        flags=win32con.SWP_NOMOVE|win32con.SWP_NOSIZE
        pinned=win32gui.GetWindowLong(self.hwnd,win32con.GWL_EXSTYLE)&win32con.WS_EX_TOPMOST
        try:
            win32gui.SetWindowPos(self.hwnd,win32con.HWND_TOPMOST,0,0,0,0,flags)
            win32gui.BringWindowToTop(self.hwnd)
            win32gui.SetForegroundWindow(self.hwnd)
        except win32gui.error as exc:
            if exc.winerror==5:
                raise LaunchError('Windows 拒绝置前 WeGame，请以管理员身份启动中控台') from exc
            log.info('WeGame foreground request declined: %r',exc)
        finally:
            if not pinned and win32gui.IsWindow(self.hwnd):
                try:
                    win32gui.SetWindowPos(self.hwnd,win32con.HWND_NOTOPMOST,0,0,0,0,flags|win32con.SWP_NOACTIVATE)
                except win32gui.error as exc:
                    log.info('WeGame restore z order: %r',exc)

    def inspect(self,details):
        rect=win32gui.GetWindowRect(self.hwnd)
        if win32gui.IsIconic(self.hwnd) or not owner(self.hwnd,self.root):
            return
        for method in ('desktop','window'):
            if method=='desktop' and not self.foreground():
                continue
            try:
                frame=(ImageGrab.grab(bbox=rect,include_layered_windows=True,all_screens=True)
                       if method=='desktop' else ImageGrab.grab(window=self.hwnd))
            except (OSError,ValueError) as exc:
                log.info('capture %s: %r',method,exc)
                continue
            if frame.size!=(rect[2]-rect[0],rect[3]-rect[1]):
                continue
            scores={}
            point=detect(np.asarray(frame),scores)
            details[method]=scores
            if point:
                return rect,point

    def click(self,state):
        rect,(x,y)=state
        pos=rect[0]+x,rect[1]+y
        def verify():
            target=win32gui.WindowFromPoint(pos)
            if (not self.foreground() or not owner(self.hwnd,self.root)
                or win32gui.GetWindowRect(self.hwnd)!=rect or not target
                or win32gui.GetAncestor(target,2)!=self.hwnd or not owner(target,self.root)):
                raise LaunchError('WeGame 不在前台或按钮被遮挡，已取消点击')
        verify()
        try:
            win32api.SetCursorPos(pos)
        except win32gui.error as exc:
            if win32api.GetCursorPos()!=pos:
                raise LaunchError('已找到启动按钮，但 Windows 无法移动鼠标，请检查权限和桌面锁定状态') from exc
        time.sleep(.08)
        verify()
        if win32api.GetCursorPos()!=pos:
            raise LaunchError('鼠标正在使用，已取消自动点击')
        win32api.mouse_event(win32con.MOUSEEVENTF_LEFTDOWN,0,0,0,0)
        win32api.mouse_event(win32con.MOUSEEVENTF_LEFTUP,0,0,0,0)


def launch(root,open_game,diagnose=False):
    initial=find_window(root)
    log.info('WeGame entry: %s', 'restore' if initial else 'shortcut')
    if initial:
        Window(root,initial).raise_once()
    else:
        open_game()
    opened=not initial
    start=time.monotonic()
    last_raise=start if initial else start-3
    last=None
    reason='未找到 WeGame 主窗口'
    while time.monotonic()-start<20:
        time.sleep(.4)
        hwnd=find_window(root)
        if hwnd:
            win=Window(root,hwnd)
            if not win.foreground() and time.monotonic()-last_raise>2:
                win.raise_once()
                last_raise=time.monotonic()
                time.sleep(.25)
            details={'foreground':win.foreground()}
            state=win.inspect(details)
            if last!=details:
                log.info('WeGame %s',details)
                last=details
            scores=details.get('desktop',details.get('window',{}))
            reason=scores.get('stage','无法读取 WeGame 窗口') if win.foreground() else 'WeGame 未能置前'
            if state:
                if not win.foreground():
                    reason='已找到启动按钮，但 Windows 未允许窗口置前'
                    continue
                time.sleep(.2)
                if win.inspect({})!=state:
                    continue
                if diagnose:
                    return '已识别三角洲启动按钮，检测结束，未点击'
                win.click(state)
                log.info('WeGame clicked start once')
                time.sleep(1.2)
                if win.foreground() and win.inspect({})==state:
                    log.info('WeGame start still visible, no repeated click')
                    return '已单击启动，按钮仍可见，请查看 WeGame 提示'
                log.info('WeGame start no longer visible in foreground')
                return '已点击启动，沿用 WeGame 当前账号'
        if not opened and time.monotonic()-start>1.8:
            open_game()
            opened=True
    raise LaunchError(f'{reason}，未启动游戏。请检查更新或登录提示。')


def run(executable,open_game,diagnose=False):
    dpi=ctypes.windll.user32.SetThreadDpiAwarenessContext
    dpi.argtypes=[ctypes.c_void_p]
    dpi.restype=ctypes.c_void_p
    previous=dpi(-4)
    try:
        return launch(Path(executable).resolve().parent,open_game,diagnose)
    finally:
        if previous:
            dpi(previous)
